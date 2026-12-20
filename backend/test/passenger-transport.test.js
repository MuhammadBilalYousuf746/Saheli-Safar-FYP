// Integration tests for passenger discovery (SRS 4.5, REQ-033 – REQ-039)
// against a throwaway in-memory MongoDB. No real database is touched.
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

import User from "../src/modules/auth/models/user.model.js";
import DriverProfile from "../src/modules/driver/models/driver.model.js";
import Vehicle from "../src/modules/vehicle/models/vehicle.model.js";
import Route from "../src/modules/transport/models/route.model.js";
import Stop from "../src/modules/transport/models/stop.model.js";
import Schedule from "../src/modules/transport/models/schedule.model.js";
import Trip from "../src/modules/transport/models/trip.model.js";
import { createRoute, setRouteStatus } from "../src/modules/transport/services/route.service.js";
import { createSchedule } from "../src/modules/transport/services/schedule.service.js";
import { assignTrip, cancelTrip, generateTrips, setTripBooking } from "../src/modules/transport/services/trip.service.js";
import {
  getPassengerRoute,
  getPassengerTrip,
  isBookable,
  listPassengerRoutes,
} from "../src/modules/transport/services/passenger-transport.service.js";
import { passengerRouteListQuerySchema, passengerRouteQuerySchema } from "../src/modules/transport/validators/transport.validation.js";
import { addDays, toKarachiDate } from "../src/modules/transport/transport-time.js";

let mongo;
const MODELS = [User, DriverProfile, Vehicle, Route, Stop, Schedule, Trip];

before(async () => {
  // A replica set: trip cancellation uses a transaction.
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

const STOPS = [
  { stopName: "Gulshan Chowrangi", latitude: 24.9229, longitude: 67.0937 },
  { stopName: "Hassan Square", latitude: 24.9036, longitude: 67.0751 },
  { stopName: "Saddar", latitude: 24.8606, longitude: 67.0291 },
];
const EVERY_DAY = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const tomorrow = () => addDays(toKarachiDate(new Date()), 1);

let counter = 0;
const newDriver = async () => {
  counter += 1;
  const n = String(counter).padStart(2, "0");
  const user = await User.create({
    fullName: `Driver ${n}`, email: `driver${n}@example.com`, phone: `+9230000000${n}`,
    role: "driver", status: "active", isEmailVerified: true,
  });
  const plateNumber = `KHI-${2000 + counter}`;
  const profile = await DriverProfile.create({
    user: user._id, cnic: `42101-00000${n}-1`, licenseNumber: `LIC${2000 + counter}`,
    vehicle: { type: "hiace", make: "Toyota", model: "Hiace", year: 2020, color: "White", plateNumber, seatingCapacity: 10 },
    verificationStatus: "approved",
  });
  const vehicle = await Vehicle.create({
    driver: profile._id, plateNumber, make: "Toyota", model: "Hiace", year: 2020, color: "White",
    type: "hiace", seatingCapacity: 0, verificationStatus: "approved",
  });
  return { profile, vehicle };
};

// A route with one schedule and `span` days of trips; open=true assigns a
// driver and vehicle, which publishes the trips (opens booking).
const publishedRoute = async ({ name = "Gulshan to Saddar", fare = 150, span = 2, open = true, time = "07:30" } = {}) => {
  const route = await createRoute({ routeName: name, description: "Via University Road", estimatedDurationMinutes: 50, stops: STOPS });
  const schedule = await createSchedule(route.id, { departureTime: time, operatingDays: EVERY_DAY, fareAmount: fare });
  const from = tomorrow();
  const result = await generateTrips(schedule.id, { fromDate: from, toDate: addDays(from, span - 1), plannedSeats: 10 });
  const tripIds = result.created.map((trip) => trip.id);
  if (open) {
    const { profile, vehicle } = await newDriver();
    for (const id of tripIds) await assignTrip(id, { driverProfileId: profile._id.toString(), vehicleId: vehicle._id.toString() });
  }
  return { route, schedule, tripIds, from };
};

// ---------- Routes list (REQ-033) ----------

test("passengers see active routes with ordered stops, fares and the next trip", async () => {
  const { from } = await publishedRoute({ fare: 150 });
  const { routes } = await listPassengerRoutes({});
  assert.equal(routes.length, 1);
  const [route] = routes;
  assert.deepEqual(route.stops.map((stop) => [stop.stopOrder, stop.stopName]), [[1, "Gulshan Chowrangi"], [2, "Hassan Square"], [3, "Saddar"]]);
  assert.deepEqual(route.fare, { min: 150, max: 150 });
  assert.deepEqual(route.departureTimes, ["07:30"]);
  assert.equal(route.upcomingTripCount, 2);
  assert.equal(route.nextTrip.tripDate, from);
  assert.equal(route.nextTrip.departureTime, "07:30");
  assert.equal(route.nextTrip.isBookable, true);
  assert.equal("status" in route.stops[0], false, "stop DTO leaves out admin fields");
});

test("inactive routes are hidden from passengers", async () => {
  const { route } = await publishedRoute();
  await setRouteStatus(route.id, "inactive");
  assert.equal((await listPassengerRoutes({})).routes.length, 0);
  const error = await rejection(getPassengerRoute(route.id));
  assert.equal(error.statusCode, 404);
});

test("search matches the route name or any of its stops, ignoring case", async () => {
  await publishedRoute({ name: "Gulshan to Saddar" });
  await createRoute({
    routeName: "Jauhar to Clifton", description: "", estimatedDurationMinutes: 60,
    stops: [{ stopName: "Jauhar Chowrangi", latitude: 24.915, longitude: 67.133 }, { stopName: "Teen Talwar", latitude: 24.8335, longitude: 67.0333 }],
  });
  assert.deepEqual((await listPassengerRoutes({ search: "teen talwar" })).routes.map((r) => r.routeName), ["Jauhar to Clifton"]);
  assert.deepEqual((await listPassengerRoutes({ search: "HASSAN" })).routes.map((r) => r.routeName), ["Gulshan to Saddar"]);
  assert.deepEqual((await listPassengerRoutes({ search: "clif" })).routes.map((r) => r.routeName), ["Jauhar to Clifton"]);
  assert.equal((await listPassengerRoutes({ search: "Malir" })).routes.length, 0);
  // Regex characters are treated as text.
  assert.equal((await listPassengerRoutes({ search: ".*" })).routes.length, 0);
});

test("a route without published trips is listed with no next trip (REQ-038)", async () => {
  await publishedRoute({ open: false });
  const [route] = (await listPassengerRoutes({})).routes;
  assert.equal(route.nextTrip, null);
  assert.equal(route.upcomingTripCount, 0);
});

// ---------- Route detail and trips (REQ-034, REQ-037) ----------

test("route detail has the map line, schedules, fares and only published trips", async () => {
  const { route, tripIds, from } = await publishedRoute({ span: 3 });
  // Closing booking unpublishes a trip; cancelling removes it.
  await setTripBooking(tripIds[1], false);
  const admin = new mongoose.Types.ObjectId();
  await cancelTrip(tripIds[2], admin, "Road closed for repairs");

  const detail = await getPassengerRoute(route.id);
  assert.equal(detail.route.path.length, 3);
  assert.deepEqual(detail.route.path[0], [67.0937, 24.9229]);
  assert.deepEqual(detail.schedules.map((s) => [s.departureTime, s.fareAmount]), [["07:30", 150]]);
  assert.equal(detail.schedules[0].operatingDays[0], "monday", "days start on Monday");
  assert.deepEqual(detail.trips.map((trip) => trip.id), [tripIds[0]]);
  assert.deepEqual(detail.dates, [from]);
});

test("route trips can be filtered by date", async () => {
  const { route, from } = await publishedRoute({ span: 3 });
  const day2 = addDays(from, 1);
  const detail = await getPassengerRoute(route.id, { date: day2 });
  assert.deepEqual(detail.trips.map((trip) => trip.tripDate), [day2]);
  assert.equal(detail.dates.length, 3, "all dates stay listed for the date picker");
  assert.equal((await getPassengerRoute(route.id, { date: addDays(from, 10) })).trips.length, 0);
});

test("departed and far-future trips are not listed", async () => {
  const { route, tripIds } = await publishedRoute({ span: 1 });
  const trip = await Trip.findById(tripIds[0]);
  // A passenger looking after the departure time no longer sees it.
  const afterDeparture = new Date(trip.departureAt.getTime() + 60 * 1000);
  assert.equal((await getPassengerRoute(route.id, {}, afterDeparture)).trips.length, 0);
  // Nor more than DISCOVERY_DAYS ahead.
  const longBefore = new Date(trip.departureAt.getTime() - 20 * 24 * 60 * 60 * 1000);
  assert.equal((await getPassengerRoute(route.id, {}, longBefore)).trips.length, 0);
});

test("trips already boarding or in progress stay visible with their status", async () => {
  const { route, tripIds } = await publishedRoute({ span: 1 });
  await Trip.updateOne({ _id: tripIds[0] }, { $set: { tripStatus: "boarding", isOpenForBooking: false } });
  const [trip] = (await getPassengerRoute(route.id)).trips;
  assert.equal(trip.tripStatus, "boarding");
  assert.equal(trip.isBookable, false);
});

// ---------- Trip detail (REQ-035, REQ-036) ----------

test("trip detail shows seats, stops, the verified driver and vehicle, without the driver's phone", async () => {
  const { tripIds } = await publishedRoute({ span: 1, fare: 180 });
  const trip = await getPassengerTrip(tripIds[0]);
  assert.equal(trip.fareAmount, 180);
  assert.equal(trip.totalSeats, 10);
  assert.equal(trip.availableSeats, 10);
  assert.equal(trip.tripStatus, "scheduled");
  assert.equal(trip.isBookable, true);
  assert.equal(trip.isFull, false);
  assert.equal(trip.departureTime, "07:30");
  assert.equal(trip.expectedArrivalTime, "08:20");
  assert.equal(trip.stops.length, 3);
  assert.equal(trip.route.routeName, "Gulshan to Saddar");
  assert.match(trip.driver.fullName, /^Driver \d+$/);
  assert.equal(trip.driver.isVerified, true);
  assert.deepEqual(Object.keys(trip.driver).sort(), ["fullName", "isVerified"]);
  assert.equal(trip.vehicle.typeLabel, "Hiace");
  assert.equal(trip.vehicle.seatingCapacity, 10);
  assert.equal(trip.vehicle.color, "White");
});

test("a full trip shows no seats and cannot be booked (Alternate Flow B)", async () => {
  const { tripIds } = await publishedRoute({ span: 1 });
  await Trip.updateOne({ _id: tripIds[0] }, { $set: { availableSeats: 0 } });
  const trip = await getPassengerTrip(tripIds[0]);
  assert.equal(trip.isFull, true);
  assert.equal(trip.isBookable, false);
  assert.equal(trip.availableSeats, 0);
});

test("unpublished, cancelled, unknown or malformed trips are not available", async () => {
  const { tripIds } = await publishedRoute({ span: 2 });
  await setTripBooking(tripIds[0], false);
  await cancelTrip(tripIds[1], new mongoose.Types.ObjectId(), "Driver unavailable today");
  for (const id of [tripIds[0], tripIds[1], new mongoose.Types.ObjectId().toString(), "not-an-id"]) {
    const error = await rejection(getPassengerTrip(id));
    assert.equal(error.statusCode, 404, id);
  }
});

test("isBookable needs a scheduled, open, future trip with a free seat", () => {
  const now = new Date("2026-12-20T00:00:00Z");
  const base = { tripStatus: "scheduled", isOpenForBooking: true, availableSeats: 3, departureAt: new Date("2026-12-21T02:30:00Z") };
  assert.equal(isBookable(base, now), true);
  assert.equal(isBookable({ ...base, availableSeats: 0 }, now), false);
  assert.equal(isBookable({ ...base, isOpenForBooking: false }, now), false);
  assert.equal(isBookable({ ...base, tripStatus: "boarding" }, now), false);
  assert.equal(isBookable({ ...base, departureAt: new Date("2026-12-19T00:00:00Z") }, now), false);
});

// ---------- Query validation ----------

test("discovery queries are validated", () => {
  assert.equal(passengerRouteListQuerySchema.parse({ search: "  Saddar " }).search, "Saddar");
  assert.equal(passengerRouteListQuerySchema.safeParse({ search: "x".repeat(61) }).success, false);
  assert.equal(passengerRouteListQuerySchema.safeParse({ page: "2" }).success, false);
  assert.equal(passengerRouteQuerySchema.safeParse({ date: "2026-02-30" }).success, false);
  assert.equal(passengerRouteQuerySchema.parse({ date: "2026-12-21" }).date, "2026-12-21");
});
