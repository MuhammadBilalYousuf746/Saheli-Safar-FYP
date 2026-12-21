// Live tracking tests (SRS 4.10, 4.19, 4.27, 4.33, 4.34) on a throwaway
// in-memory MongoDB replica set, including a real Socket.io server.
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { io as connectClient } from "socket.io-client";

import User from "../src/modules/auth/models/user.model.js";
import PassengerProfile from "../src/modules/passenger/models/passenger.model.js";
import DriverProfile from "../src/modules/driver/models/driver.model.js";
import Vehicle from "../src/modules/vehicle/models/vehicle.model.js";
import Route from "../src/modules/transport/models/route.model.js";
import Stop from "../src/modules/transport/models/stop.model.js";
import Schedule from "../src/modules/transport/models/schedule.model.js";
import Trip from "../src/modules/transport/models/trip.model.js";
import Booking from "../src/modules/booking/models/booking.model.js";
import BoardingScan from "../src/modules/booking/models/boarding-scan.model.js";
import AdminNotification from "../src/modules/admin/models/admin-notification.model.js";
import TripLocation from "../src/modules/tracking/models/trip-location.model.js";
import DeviationAlert from "../src/modules/tracking/models/deviation-alert.model.js";
import { createRoute } from "../src/modules/transport/services/route.service.js";
import { createSchedule } from "../src/modules/transport/services/schedule.service.js";
import { assignTrip, cancelTrip, generateTrips } from "../src/modules/transport/services/trip.service.js";
import { createBooking } from "../src/modules/booking/services/booking.service.js";
import { checkInPassenger, completeTrip, startBoarding, startTrip } from "../src/modules/transport/services/trip-lifecycle.service.js";
import {
  DEVIATION_DURATION_SECONDS,
  STALE_AFTER_SECONDS,
  buildTrackingState,
  flagStaleTrips,
  getTrackingSnapshot,
  listActiveTrips,
  listDeviationAlerts,
  recordDriverLocations,
} from "../src/modules/tracking/tracking.service.js";
import { computeEta, haversineMeters, projectOnPath } from "../src/modules/tracking/geo.js";
import { createSocketServer } from "../src/modules/tracking/socket.js";
import { createAccessToken } from "../src/modules/auth/services/token.service.js";
import { addDays, addMinutes, toKarachiDate } from "../src/modules/transport/transport-time.js";

process.env.QR_TICKET_SECRET = "test-qr-ticket-secret-0123456789abcdef";
process.env.JWT_ACCESS_SECRET ||= "test-access-secret-0123456789abcdefghij";

let mongo;
const MODELS = [User, PassengerProfile, DriverProfile, Vehicle, Route, Stop, Schedule, Trip, Booking, BoardingScan, AdminNotification, TripLocation, DeviationAlert];

before(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all(MODELS.map((model) => model.init()));
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

beforeEach(async () => {
  await Promise.all(MODELS.map((model) => model.deleteMany({})));
});

const rejection = (promise) => promise.then(() => assert.fail("expected an error"), (error) => error);

// Gulshan Chowrangi -> Hassan Square -> Saddar (straight-line route ~9 km).
const STOPS = [
  { stopName: "Gulshan Chowrangi", latitude: 24.9229, longitude: 67.0937 },
  { stopName: "Hassan Square", latitude: 24.9036, longitude: 67.0751 },
  { stopName: "Saddar", latitude: 24.8606, longitude: 67.0291 },
];
const EVERY_DAY = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const ON_ROUTE = { latitude: 24.9133, longitude: 67.0844 }; // between stops 1 and 2
const OFF_ROUTE = { latitude: 24.9300, longitude: 67.0600 }; // ~2.5 km away

let counter = 0;
const n3 = () => String(++counter).padStart(3, "0");

const newUser = async (role, extra = {}) => {
  const n = n3();
  return User.create({
    fullName: `${role} ${n}`, email: `tr-${role}${n}@example.com`, phone: `+92300300${n.padStart(4, "0")}`,
    role, status: "active", isEmailVerified: true, ...extra,
  });
};

const newPassenger = async () => {
  const user = await newUser("passenger");
  await PassengerProfile.create({ user: user._id, verificationStatus: "approved" });
  return user;
};

const newDriver = async () => {
  const user = await newUser("driver");
  const n = n3();
  const plateNumber = `TRK-${n}`;
  const profile = await DriverProfile.create({
    user: user._id, cnic: `42301-0000${n}-1`, licenseNumber: `TRK${n}`,
    vehicle: { type: "suzuki", make: "Suzuki", model: "Bolan", year: 2020, color: "White", plateNumber, seatingCapacity: 6 },
    verificationStatus: "approved",
  });
  const vehicle = await Vehicle.create({
    driver: profile._id, plateNumber, make: "Suzuki", model: "Bolan", year: 2020, color: "White",
    type: "suzuki", seatingCapacity: 0, verificationStatus: "approved",
  });
  return { user, driverProfileId: profile._id.toString(), vehicleId: vehicle._id.toString() };
};

// A trip tomorrow 07:30 with a boarded passenger, a no-show passenger, and
// the trip started. Returns the simulated "now" during the journey.
const activeTrip = async () => {
  const route = await createRoute({ routeName: `Route ${n3()}`, description: "", estimatedDurationMinutes: 30, stops: STOPS });
  const schedule = await createSchedule(route.id, { departureTime: "07:30", operatingDays: EVERY_DAY, fareAmount: 120 });
  const day = addDays(toKarachiDate(new Date()), 1);
  const { created } = await generateTrips(schedule.id, { fromDate: day, toDate: day, plannedSeats: 6 });
  const tripId = created[0].id;
  const driver = await newDriver();
  await assignTrip(tripId, { driverProfileId: driver.driverProfileId, vehicleId: driver.vehicleId });
  const book = async (seatNumber) => {
    const passenger = await newPassenger();
    const { booking } = await createBooking(passenger._id.toString(), {
      tripId, seatNumber, pickupStopId: route.stops[0].id, dropoffStopId: route.stops[2].id, idempotencyKey: `trk-${n3()}-key`,
    });
    return { passenger, booking };
  };
  const boarded = await book(1);
  const missed = await book(2);
  const trip = await Trip.findById(tripId).lean();
  const boardingTime = addMinutes(trip.departureAt, -10);
  return { tripId, route, driver, boarded, missed, trip, boardingTime, book };
};

const startJourney = async (ctx) => {
  await startBoarding(ctx.driver.user._id.toString(), ctx.tripId, ctx.boardingTime);
  await checkInPassenger(ctx.driver.user._id.toString(), ctx.tripId, { ticket: ctx.boarded.booking.ticket }, ctx.boardingTime);
  await startTrip(ctx.driver.user._id.toString(), ctx.tripId, addMinutes(ctx.boardingTime, 10));
  return addMinutes(ctx.boardingTime, 15); // five minutes into the journey
};

const send = (ctx, point, now, extra = {}) =>
  recordDriverLocations(ctx.driver.user._id.toString(), ctx.tripId, [{ ...point, accuracy: 10, ...extra }], now);

// ---------- Geometry ----------

test("geometry: distance from the route and a basic ETA that falls as the vehicle advances", () => {
  const path = STOPS.map((stop) => [stop.longitude, stop.latitude]);
  assert.ok(projectOnPath(path, path[1]).distance < 1);
  assert.ok(projectOnPath(path, [OFF_ROUTE.longitude, OFF_ROUTE.latitude]).distance > 1500);

  const total = haversineMeters(path[0], path[1]) + haversineMeters(path[1], path[2]);
  const early = computeEta({ path, stops: STOPS.map((stop, i) => ({ ...stop, id: `s${i}` })), estimatedDurationMinutes: 30, point: path[0], now: new Date(0) });
  assert.ok(Math.abs(early.remainingMeters - total) < 5);
  assert.equal(early.finalEtaSeconds, 30 * 60); // planned average speed
  const later = computeEta({ path, stops: STOPS.map((stop, i) => ({ ...stop, id: `s${i}` })), estimatedDurationMinutes: 30, point: path[1], now: new Date(0) });
  assert.ok(later.finalEtaSeconds < early.finalEtaSeconds);
  assert.equal(later.stops[0].passed, true);
  assert.equal(later.stops[2].passed, false);
});

// ---------- Sending locations (4.19, REQ-222) ----------

test("only the assigned driver of an in-progress trip can send locations", async () => {
  const ctx = await activeTrip();
  const before = await rejection(send(ctx, ON_ROUTE, ctx.boardingTime));
  assert.equal(before.code, "TRIP_NOT_ACTIVE");

  const now = await startJourney(ctx);
  const other = await newDriver();
  const stranger = await rejection(recordDriverLocations(other.user._id.toString(), ctx.tripId, [ON_ROUTE], now));
  assert.equal(stranger.statusCode, 404);

  const { accepted, tracking } = await send(ctx, ON_ROUTE, now);
  assert.equal(accepted, 1);
  assert.equal(tracking.isActive, true);
  assert.equal(tracking.isStale, false);
  assert.ok(tracking.eta.finalEtaTime);
  assert.equal(await TripLocation.countDocuments({ trip: ctx.tripId }), 1);

  await completeTrip(ctx.driver.user._id.toString(), ctx.tripId, addMinutes(now, 30));
  const after = await rejection(send(ctx, ON_ROUTE, addMinutes(now, 31)));
  assert.equal(after.code, "TRIP_NOT_ACTIVE");
});

test("location history keeps every fix, the live marker only the newest", async () => {
  const ctx = await activeTrip();
  const now = await startJourney(ctx);
  await recordDriverLocations(ctx.driver.user._id.toString(), ctx.tripId, [
    { ...ON_ROUTE, recordedAt: addMinutes(now, -0.5).toISOString() },
    { latitude: 24.9036, longitude: 67.0751, recordedAt: now.getTime() },
  ], now);
  // An older fix arriving late is history only.
  await send(ctx, ON_ROUTE, addMinutes(now, 0.1), { recordedAt: addMinutes(now, -1).getTime() });
  assert.equal(await TripLocation.countDocuments({ trip: ctx.tripId }), 3);
  const trip = await Trip.findById(ctx.tripId).lean();
  assert.equal(trip.lastLocation.latitude, 24.9036);
});

// ---------- Who may see it (REQ-069, REQ-073, REQ-223) ----------

test("tracking is shown only to boarded/confirmed passengers, the driver and admins", async () => {
  const ctx = await activeTrip();
  const now = await startJourney(ctx);
  await send(ctx, ON_ROUTE, now);

  const boarded = await getTrackingSnapshot(ctx.tripId, { id: ctx.boarded.passenger._id.toString(), role: "passenger" }, now);
  assert.equal(boarded.tracking.location.latitude, ON_ROUTE.latitude);
  assert.equal(boarded.booking.status, "checked-in");
  assert.equal(boarded.stops.length, 3);

  // A passenger who missed the trip (no-show) and a stranger get nothing.
  const missed = await rejection(getTrackingSnapshot(ctx.tripId, { id: ctx.missed.passenger._id.toString(), role: "passenger" }, now));
  assert.equal(missed.code, "TRACKING_FORBIDDEN");
  const stranger = await newPassenger();
  assert.equal((await rejection(getTrackingSnapshot(ctx.tripId, { id: stranger._id.toString(), role: "passenger" }, now))).code, "TRACKING_FORBIDDEN");
  const otherDriver = await newDriver();
  assert.equal((await rejection(getTrackingSnapshot(ctx.tripId, { id: otherDriver.user._id.toString(), role: "driver" }, now))).code, "TRACKING_FORBIDDEN");

  assert.ok((await getTrackingSnapshot(ctx.tripId, { id: ctx.driver.user._id.toString(), role: "driver" }, now)).tracking.location);
  const admin = await newUser("admin");
  assert.ok((await getTrackingSnapshot(ctx.tripId, { id: admin._id.toString(), role: "admin" }, now)).tracking.location);

  const { trips } = await listActiveTrips(now);
  assert.equal(trips.length, 1);
  assert.equal(trips[0].tracking.location.latitude, ON_ROUTE.latitude);
});

test("before the trip starts a booked passenger sees its status but no location (REQ-074)", async () => {
  const ctx = await activeTrip();
  const snapshot = await getTrackingSnapshot(ctx.tripId, { id: ctx.boarded.passenger._id.toString(), role: "passenger" });
  assert.equal(snapshot.trip.tripStatus, "scheduled");
  assert.equal(snapshot.tracking.isActive, false);
  assert.equal(snapshot.tracking.location, null);
});

// ---------- Stale GPS (REQ-226) ----------

test("a location older than 30 seconds is stale, and viewers are told once", async () => {
  const ctx = await activeTrip();
  const now = await startJourney(ctx);
  await send(ctx, ON_ROUTE, now);
  const trip = await Trip.findById(ctx.tripId).lean();
  const geometry = { path: STOPS.map((stop) => [stop.longitude, stop.latitude]), stops: [], route: { estimatedDurationMinutes: 30 } };
  assert.equal(buildTrackingState({ trip, geometry, now: new Date(now.getTime() + STALE_AFTER_SECONDS * 1000) }).isStale, false);
  assert.equal(buildTrackingState({ trip, geometry, now: new Date(now.getTime() + (STALE_AFTER_SECONDS + 1) * 1000) }).isStale, true);

  const later = new Date(now.getTime() + 31000);
  assert.equal(await flagStaleTrips(later), 1);
  assert.equal(await flagStaleTrips(later), 0);
  // A fresh location clears the flag.
  await send(ctx, ON_ROUTE, addMinutes(later, 0.1));
  assert.equal((await Trip.findById(ctx.tripId).lean()).staleNotified, false);
});

// ---------- Route deviation (4.34) ----------

test("a sustained deviation raises exactly one alert, which ends back on route", async () => {
  const ctx = await activeTrip();
  const now = await startJourney(ctx);
  const at = (seconds) => new Date(now.getTime() + seconds * 1000);

  await send(ctx, OFF_ROUTE, at(0));
  await send(ctx, OFF_ROUTE, at(30));
  assert.equal(await DeviationAlert.countDocuments(), 0); // brief deviation: no alert yet

  await send(ctx, OFF_ROUTE, at(DEVIATION_DURATION_SECONDS + 1));
  await send(ctx, OFF_ROUTE, at(DEVIATION_DURATION_SECONDS + 20));
  assert.equal(await DeviationAlert.countDocuments(), 1); // REQ-231
  assert.equal(await AdminNotification.countDocuments({ type: "route_deviation" }), 1);
  assert.equal((await getTrackingSnapshot(ctx.tripId, { id: ctx.driver.user._id.toString(), role: "driver" }, at(80))).tracking.offRoute, true);

  await send(ctx, ON_ROUTE, at(DEVIATION_DURATION_SECONDS + 40));
  const [alert] = (await listDeviationAlerts()).alerts;
  assert.equal(alert.endReason, "back_on_route");
  assert.ok(alert.distanceMeters > 1500);
});

test("a poor GPS fix or a short excursion does not raise an alert; trip end closes an open one", async () => {
  const ctx = await activeTrip();
  const now = await startJourney(ctx);
  const at = (seconds) => new Date(now.getTime() + seconds * 1000);
  await send(ctx, OFF_ROUTE, at(0), { accuracy: 500 });
  await send(ctx, OFF_ROUTE, at(90), { accuracy: 500 });
  assert.equal(await DeviationAlert.countDocuments(), 0);

  await send(ctx, OFF_ROUTE, at(100));
  await send(ctx, ON_ROUTE, at(130)); // back before the duration: timer resets
  await send(ctx, OFF_ROUTE, at(140));
  assert.equal(await DeviationAlert.countDocuments(), 0);
  await send(ctx, OFF_ROUTE, at(210));
  assert.equal(await DeviationAlert.countDocuments(), 1);

  const admin = await newUser("admin");
  await cancelTrip(ctx.tripId, admin._id.toString(), "Vehicle breakdown on the way");
  const [alert] = (await listDeviationAlerts()).alerts;
  assert.equal(alert.endReason, "trip_ended");
});

// ---------- Socket.io channel (REQ-223, REQ-224, REQ-228) ----------

const waitFor = (socket, event) => new Promise((resolve) => socket.once(event, resolve));
const connect = (port, token) => new Promise((resolve, reject) => {
  const socket = connectClient(`http://127.0.0.1:${port}`, { auth: token ? { token } : {}, transports: ["websocket"], reconnection: false });
  socket.once("connect", () => resolve(socket));
  socket.once("connect_error", (error) => { socket.close(); reject(error); });
});

test("socket channel: authenticated joins only, live updates, and closing when the trip ends", async () => {
  const ctx = await activeTrip();
  const now = await startJourney(ctx);
  const server = createServer();
  const io = createSocketServer(server, { origin: false });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const sockets = [];
  try {
    await assert.rejects(connect(port, null), /UNAUTHORIZED/);
    await assert.rejects(connect(port, "not-a-token"), /UNAUTHORIZED/);

    const passengerSocket = await connect(port, createAccessToken(ctx.boarded.passenger));
    const strangerSocket = await connect(port, createAccessToken(await newPassenger()));
    sockets.push(passengerSocket, strangerSocket);

    const joined = await passengerSocket.emitWithAck("trip:join", { tripId: ctx.tripId });
    assert.equal(joined.ok, true);
    assert.equal(joined.snapshot.trip.id, ctx.tripId);
    const refused = await strangerSocket.emitWithAck("trip:join", { tripId: ctx.tripId });
    assert.equal(refused.ok, false);
    assert.equal(refused.code, "TRACKING_FORBIDDEN");
    assert.equal((await strangerSocket.emitWithAck("admin:monitor", {})).ok, false);

    let strangerGotLocation = false;
    strangerSocket.on("trip:location", () => { strangerGotLocation = true; });
    const update = waitFor(passengerSocket, "trip:location");
    await send(ctx, ON_ROUTE, now);
    const event = await update;
    assert.equal(event.tripId, ctx.tripId);
    assert.equal(event.tracking.location.latitude, ON_ROUTE.latitude);

    const ended = waitFor(passengerSocket, "trip:ended");
    await completeTrip(ctx.driver.user._id.toString(), ctx.tripId, addMinutes(now, 30));
    assert.equal((await ended).tripStatus, "completed");
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(strangerGotLocation, false);
    assert.equal(io.sockets.adapter.rooms.get(`trip:${ctx.tripId}`), undefined);
  } finally {
    sockets.forEach((socket) => socket.close());
    io.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
