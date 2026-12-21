// Real-device GPS proof of concept tests (FYP-I, SRS 4.19) on a throwaway
// in-memory MongoDB replica set.
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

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
import TripLocation from "../src/modules/tracking/models/trip-location.model.js";
import { createRoute } from "../src/modules/transport/services/route.service.js";
import { createSchedule } from "../src/modules/transport/services/schedule.service.js";
import { assignTrip, cancelTrip, generateTrips } from "../src/modules/transport/services/trip.service.js";
import { createBooking } from "../src/modules/booking/services/booking.service.js";
import { checkInPassenger, completeTrip, startBoarding, startTrip } from "../src/modules/transport/services/trip-lifecycle.service.js";
import { recordDriverLocations } from "../src/modules/tracking/tracking.service.js";
import { addDays, addMinutes, toKarachiDate } from "../src/modules/transport/transport-time.js";

process.env.QR_TICKET_SECRET = "test-qr-ticket-secret-0123456789abcdef";

let mongo;
const MODELS = [User, PassengerProfile, DriverProfile, Vehicle, Route, Stop, Schedule, Trip, Booking, BoardingScan, TripLocation];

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

// Gulshan Chowrangi -> Hassan Square -> Saddar.
const STOPS = [
  { stopName: "Gulshan Chowrangi", latitude: 24.9229, longitude: 67.0937 },
  { stopName: "Hassan Square", latitude: 24.9036, longitude: 67.0751 },
  { stopName: "Saddar", latitude: 24.8606, longitude: 67.0291 },
];
const EVERY_DAY = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const ON_ROUTE = { latitude: 24.9133, longitude: 67.0844 };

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

const newDriver = async (verificationStatus = "approved") => {
  const user = await newUser("driver");
  const n = n3();
  const plateNumber = `TRK-${n}`;
  const profile = await DriverProfile.create({
    user: user._id, cnic: `42301-0000${n}-1`, licenseNumber: `TRK${n}`,
    vehicle: { type: "suzuki", make: "Suzuki", model: "Bolan", year: 2020, color: "White", plateNumber, seatingCapacity: 6 },
    verificationStatus,
  });
  const vehicle = await Vehicle.create({
    driver: profile._id, plateNumber, make: "Suzuki", model: "Bolan", year: 2020, color: "White",
    type: "suzuki", seatingCapacity: 0, verificationStatus: "approved",
  });
  return { user, driverProfileId: profile._id.toString(), vehicleId: vehicle._id.toString() };
};

// A trip tomorrow 07:30 with one booked passenger.
const assignedTrip = async () => {
  const route = await createRoute({ routeName: `Route ${n3()}`, description: "", estimatedDurationMinutes: 30, stops: STOPS });
  const schedule = await createSchedule(route.id, { departureTime: "07:30", operatingDays: EVERY_DAY, fareAmount: 120 });
  const day = addDays(toKarachiDate(new Date()), 1);
  const { created } = await generateTrips(schedule.id, { fromDate: day, toDate: day, plannedSeats: 6 });
  const tripId = created[0].id;
  const driver = await newDriver();
  await assignTrip(tripId, { driverProfileId: driver.driverProfileId, vehicleId: driver.vehicleId });
  const passenger = await newPassenger();
  const { booking } = await createBooking(passenger._id.toString(), {
    tripId, seatNumber: 1, pickupStopId: route.stops[0].id, dropoffStopId: route.stops[2].id, idempotencyKey: `trk-${n3()}-key`,
  });
  const trip = await Trip.findById(tripId).lean();
  return { tripId, driver, booking, boardingTime: addMinutes(trip.departureAt, -10) };
};

// Boarding, QR check-in and start: the steps before GPS sharing begins.
const startJourney = async (ctx) => {
  const driverId = ctx.driver.user._id.toString();
  await startBoarding(driverId, ctx.tripId, ctx.boardingTime);
  await checkInPassenger(driverId, ctx.tripId, { ticket: ctx.booking.ticket }, ctx.boardingTime);
  await startTrip(driverId, ctx.tripId, addMinutes(ctx.boardingTime, 10));
  return addMinutes(ctx.boardingTime, 15);
};

const send = (ctx, point, now, extra = {}) =>
  recordDriverLocations(ctx.driver.user._id.toString(), ctx.tripId, [{ ...point, accuracy: 10, ...extra }], now);

test("only the assigned driver of an in-progress trip can send locations", async () => {
  const ctx = await assignedTrip();
  const before = await rejection(send(ctx, ON_ROUTE, ctx.boardingTime));
  assert.equal(before.code, "TRIP_NOT_ACTIVE");

  const now = await startJourney(ctx);
  const other = await newDriver();
  const stranger = await rejection(recordDriverLocations(other.user._id.toString(), ctx.tripId, [ON_ROUTE], now));
  assert.equal(stranger.statusCode, 404);
  const pending = await newDriver("pending");
  const unapproved = await rejection(recordDriverLocations(pending.user._id.toString(), ctx.tripId, [ON_ROUTE], now));
  assert.equal(unapproved.code, "DRIVER_NOT_APPROVED");
  assert.equal((await rejection(recordDriverLocations(ctx.driver.user._id.toString(), "nope", [ON_ROUTE], now))).statusCode, 404);

  const { accepted } = await send(ctx, ON_ROUTE, now);
  assert.equal(accepted, 1);
  assert.equal(await TripLocation.countDocuments({ trip: ctx.tripId }), 1);

  await completeTrip(ctx.driver.user._id.toString(), ctx.tripId, addMinutes(now, 30));
  const after = await rejection(send(ctx, ON_ROUTE, addMinutes(now, 31)));
  assert.equal(after.code, "TRIP_NOT_ACTIVE");
  assert.match(after.message, /ended/);
});

test("location history keeps every fix, the trip only the newest", async () => {
  const ctx = await assignedTrip();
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
  assert.equal(trip.lastLocation.accuracy, null);

  const [stored] = await TripLocation.find({ trip: ctx.tripId }).sort({ recordedAt: 1 }).lean();
  assert.equal(stored.driver.toString(), ctx.driver.user._id.toString());
  assert.ok(stored.receivedAt instanceof Date);
});

test("a phone clock ahead of the server is clamped to the server time", async () => {
  const ctx = await assignedTrip();
  const now = await startJourney(ctx);
  await send(ctx, ON_ROUTE, now, { recordedAt: addMinutes(now, 60).getTime() });
  const trip = await Trip.findById(ctx.tripId).lean();
  assert.equal(trip.lastLocation.recordedAt.getTime(), now.getTime());
});

test("a cancelled trip refuses locations", async () => {
  const ctx = await assignedTrip();
  await cancelTrip(ctx.tripId, new mongoose.Types.ObjectId(), "Vehicle breakdown");
  const error = await rejection(send(ctx, ON_ROUTE, ctx.boardingTime));
  assert.equal(error.code, "TRIP_NOT_ACTIVE");
  assert.equal(await TripLocation.countDocuments({ trip: ctx.tripId }), 0);
});
