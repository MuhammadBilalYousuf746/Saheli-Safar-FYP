// Integration tests for admin transport management (SRS 4.24, 4.31) against a
// throwaway in-memory MongoDB. No real database is touched.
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
import {
  addStop,
  createRoute,
  getRouteDetail,
  reorderStops,
  setRouteStatus,
  setStopStatus,
} from "../src/modules/transport/services/route.service.js";
import { createSchedule, updateSchedule } from "../src/modules/transport/services/schedule.service.js";
import {
  assignTrip,
  cancelTrip,
  generateTrips,
  getAssignmentOptions,
  listTrips,
  setTripBooking,
  updateTrip,
} from "../src/modules/transport/services/trip.service.js";
import { addDays, operatingDatesBetween, toKarachiDate } from "../src/modules/transport/transport-time.js";

let mongo;

before(async () => {
  // A replica set: trip cancellation uses a transaction.
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([User, DriverProfile, Vehicle, Route, Stop, Schedule, Trip].map((model) => model.init()));
});

after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

beforeEach(async () => {
  await Promise.all([User, DriverProfile, Vehicle, Route, Stop, Schedule, Trip].map((model) => model.deleteMany({})));
});

const rejection = (promise) => promise.then(() => assert.fail("expected an error"), (error) => error);

const STOPS = [
  { stopName: "Gulshan Chowrangi", latitude: 24.9229, longitude: 67.0937 },
  { stopName: "Hassan Square", latitude: 24.9036, longitude: 67.0751 },
  { stopName: "Saddar", latitude: 24.8606, longitude: 67.0291 },
];

const newRoute = (name = "Gulshan to Saddar", duration = 50) =>
  createRoute({ routeName: name, description: "", estimatedDurationMinutes: duration, stops: STOPS });

let counter = 0;
const newDriver = async ({ approved = true, type = "hiace", vehicleApproved = true } = {}) => {
  counter += 1;
  const n = String(counter).padStart(2, "0");
  const user = await User.create({
    fullName: `Driver ${n}`,
    email: `driver${n}@example.com`,
    phone: `+9230000000${n}`,
    role: "driver",
    status: "active",
    isEmailVerified: true,
  });
  const plateNumber = `KHI-${1000 + counter}`;
  const profile = await DriverProfile.create({
    user: user._id,
    cnic: `42101-00000${n}-1`,
    licenseNumber: `LIC${1000 + counter}`,
    vehicle: { type, make: "Toyota", model: "Hiace", year: 2020, color: "White", plateNumber, seatingCapacity: 10 },
    verificationStatus: approved ? "approved" : "pending",
  });
  const vehicle = await Vehicle.create({
    driver: profile._id,
    plateNumber,
    make: "Toyota",
    model: "Van",
    year: 2020,
    color: "White",
    type,
    seatingCapacity: 0,
    verificationStatus: vehicleApproved ? "approved" : "pending",
  });
  return { profile, vehicle };
};

const tomorrow = () => addDays(toKarachiDate(new Date()), 1);
const EVERY_DAY = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

const routeWithTrips = async ({ name = "Gulshan to Saddar", time = "07:30", days = EVERY_DAY, span = 2, fare = 150 } = {}) => {
  const route = await newRoute(name);
  const schedule = await createSchedule(route.id, { departureTime: time, operatingDays: days, fareAmount: fare });
  const from = tomorrow();
  const result = await generateTrips(schedule.id, { fromDate: from, toDate: addDays(from, span - 1), plannedSeats: 10 });
  return { route, schedule, result, from };
};

// ---------- Routes and stops (REQ-160, REQ-161) ----------

test("a new route stores ordered stops and a line through them", async () => {
  const route = await newRoute();
  assert.deepEqual(route.stops.map((stop) => [stop.stopOrder, stop.stopName]), [[1, "Gulshan Chowrangi"], [2, "Hassan Square"], [3, "Saddar"]]);
  assert.deepEqual(route.path, STOPS.map((stop) => [stop.longitude, stop.latitude]));
  assert.equal(route.status, "active");
});

test("route names are unique, ignoring case", async () => {
  await newRoute("Gulshan to Saddar");
  const error = await rejection(newRoute("gulshan TO saddar"));
  assert.equal(error.statusCode, 409);
});

test("stops can be inserted, reordered and removed while keeping 1..n order", async () => {
  const route = await newRoute();
  let detail = await addStop(route.id, { stopName: "Civic Centre", latitude: 24.9008, longitude: 67.0726, position: 2 });
  assert.deepEqual(detail.stops.map((stop) => stop.stopName), ["Gulshan Chowrangi", "Civic Centre", "Hassan Square", "Saddar"]);

  const reversed = [...detail.stops].reverse().map((stop) => stop.id);
  detail = await reorderStops(route.id, reversed);
  assert.deepEqual(detail.stops.map((stop) => [stop.stopOrder, stop.stopName]), [[1, "Saddar"], [2, "Hassan Square"], [3, "Civic Centre"], [4, "Gulshan Chowrangi"]]);

  detail = await setStopStatus(route.id, detail.stops[1].id, "inactive");
  assert.deepEqual(detail.stops.map((stop) => [stop.stopOrder, stop.stopName]), [[1, "Saddar"], [2, "Civic Centre"], [3, "Gulshan Chowrangi"]]);
  assert.equal(detail.inactiveStops.length, 1);

  detail = await setStopStatus(route.id, detail.inactiveStops[0].id, "active");
  assert.equal(detail.stops.at(-1).stopName, "Hassan Square");
  assert.equal(detail.stops.at(-1).stopOrder, 4);
});

test("reorder must list every active stop exactly once", async () => {
  const route = await newRoute();
  const error = await rejection(reorderStops(route.id, route.stops.slice(0, 2).map((stop) => stop.id)));
  assert.equal(error.statusCode, 400);
});

test("a route keeps at least 2 active stops", async () => {
  const route = await newRoute();
  await setStopStatus(route.id, route.stops[0].id, "inactive");
  const detail = await getRouteDetail(route.id);
  const error = await rejection(setStopStatus(route.id, detail.stops[0].id, "inactive"));
  assert.equal(error.statusCode, 409);
});

// ---------- Schedules and trips (REQ-162, REQ-163) ----------

test("schedules need an active route and a unique time", async () => {
  const route = await newRoute();
  await createSchedule(route.id, { departureTime: "07:30", operatingDays: ["monday"], fareAmount: 150 });
  const duplicate = await rejection(createSchedule(route.id, { departureTime: "07:30", operatingDays: ["friday"], fareAmount: 100 }));
  assert.equal(duplicate.statusCode, 409);

  await setRouteStatus(route.id, "inactive");
  const inactive = await rejection(createSchedule(route.id, { departureTime: "17:30", operatingDays: ["monday"], fareAmount: 150 }));
  assert.equal(inactive.statusCode, 409);
});

test("trips are generated for operating days only, with Karachi time, fare and arrival", async () => {
  const from = tomorrow();
  const to = addDays(from, 6);
  const days = ["monday", "wednesday", "friday"];
  const { result } = await routeWithTrips({ days, span: 7 });
  const expected = operatingDatesBetween(from, to, days);
  assert.equal(result.created.length, expected.length);

  const trip = await Trip.findOne({ tripDate: expected[0] });
  assert.equal(trip.departureAt.toISOString(), `${expected[0]}T02:30:00.000Z`); // 07:30 PKT
  assert.equal(trip.expectedArrivalAt - trip.departureAt, 50 * 60 * 1000);
  assert.equal(trip.fareAmount, 150);
  assert.equal(trip.totalSeats, 10);
  assert.equal(trip.availableSeats, 10);
  assert.equal(trip.isOpenForBooking, false);
});

test("generating the same dates again creates no duplicates", async () => {
  const { schedule, from } = await routeWithTrips({ span: 3 });
  const again = await generateTrips(schedule.id, { fromDate: from, toDate: addDays(from, 2), plannedSeats: 10 });
  assert.equal(again.created.length, 0);
  assert.equal(again.skipped.length, 3);
  assert.equal(await Trip.countDocuments(), 3);
});

test("trip dates in the past are refused", async () => {
  const route = await newRoute();
  const schedule = await createSchedule(route.id, { departureTime: "07:30", operatingDays: EVERY_DAY, fareAmount: 150 });
  const yesterday = addDays(toKarachiDate(new Date()), -1);
  const error = await rejection(generateTrips(schedule.id, { fromDate: yesterday, toDate: tomorrow(), plannedSeats: 10 }));
  assert.equal(error.statusCode, 400);
});

test("editing a schedule does not change trips already created (4.24 Alt C)", async () => {
  const { schedule } = await routeWithTrips();
  const before = await Trip.find().sort({ departureAt: 1 });
  await updateSchedule(schedule.id, { departureTime: "09:00", fareAmount: 200 });
  const afterUpdate = await Trip.find().sort({ departureAt: 1 });
  assert.deepEqual(afterUpdate.map((trip) => [trip.departureAt.getTime(), trip.fareAmount]), before.map((trip) => [trip.departureAt.getTime(), trip.fareAmount]));
});

// ---------- Assignment (REQ-164, REQ-165, REQ-156) ----------

test("only approved drivers and approved, active vehicles can be assigned", async () => {
  await routeWithTrips();
  const trip = await Trip.findOne();
  const approved = await newDriver();
  const unapprovedDriver = await newDriver({ approved: false });
  const unapprovedVehicle = await newDriver({ vehicleApproved: false });

  const driverError = await rejection(assignTrip(trip.id, { driverProfileId: unapprovedDriver.profile.id, vehicleId: approved.vehicle.id }));
  assert.equal(driverError.statusCode, 409);
  assert.match(driverError.message, /not approved/);

  const vehicleError = await rejection(assignTrip(trip.id, { driverProfileId: approved.profile.id, vehicleId: unapprovedVehicle.vehicle.id }));
  assert.equal(vehicleError.statusCode, 409);
  assert.match(vehicleError.message, /not approved/);

  await Vehicle.updateOne({ _id: approved.vehicle._id }, { isActive: false });
  const inactiveError = await rejection(assignTrip(trip.id, { driverProfileId: approved.profile.id, vehicleId: approved.vehicle.id }));
  assert.match(inactiveError.message, /deactivated/);
});

test("a full assignment sets seats from the vehicle and opens booking", async () => {
  await routeWithTrips();
  const trip = await Trip.findOne();
  const { profile, vehicle } = await newDriver({ type: "coaster" });
  const result = await assignTrip(trip.id, { driverProfileId: profile.id, vehicleId: vehicle.id });
  assert.equal(result.totalSeats, 22);
  assert.equal(result.availableSeats, 22);
  assert.equal(result.isOpenForBooking, true);
  assert.equal(result.driver.fullName.startsWith("Driver"), true);
  assert.equal(result.vehicle.plateNumber, vehicle.plateNumber);

  const cleared = await assignTrip(trip.id, { driverProfileId: null, vehicleId: null });
  assert.equal(cleared.isOpenForBooking, false);
  assert.equal(cleared.driver, null);
});

test("a vehicle smaller than the booked seats is refused", async () => {
  await routeWithTrips();
  const trip = await Trip.findOne();
  await Trip.updateOne({ _id: trip._id }, { availableSeats: 2 }); // 8 of 10 booked
  const { profile, vehicle } = await newDriver({ type: "suzuki" });
  const error = await rejection(assignTrip(trip.id, { driverProfileId: profile.id, vehicleId: vehicle.id }));
  assert.equal(error.statusCode, 409);
  assert.equal(error.code, "TRIP_HAS_BOOKINGS");
});

test("a driver or vehicle cannot be on two overlapping trips", async () => {
  await routeWithTrips({ name: "Route A", time: "07:30" });
  await routeWithTrips({ name: "Route B", time: "08:00" });
  await routeWithTrips({ name: "Route C", time: "11:00" });
  const date = tomorrow();
  const [tripA, tripB, tripC] = await Promise.all(["07:30", "08:00", "11:00"].map(async (time) => {
    const schedules = await Schedule.find({ departureTime: time });
    return Trip.findOne({ schedule: schedules[0]._id, tripDate: date });
  }));
  const { profile, vehicle } = await newDriver();
  const other = await newDriver();

  await assignTrip(tripA.id, { driverProfileId: profile.id, vehicleId: vehicle.id });

  const driverClash = await rejection(assignTrip(tripB.id, { driverProfileId: profile.id, vehicleId: other.vehicle.id }));
  assert.equal(driverClash.statusCode, 409);
  assert.match(driverClash.message, /driver already has a trip/);

  const vehicleClash = await rejection(assignTrip(tripB.id, { driverProfileId: other.profile.id, vehicleId: vehicle.id }));
  assert.match(vehicleClash.message, /vehicle already has a trip/);

  // 07:30 + 50 min + turnaround ends well before 11:00.
  const later = await assignTrip(tripC.id, { driverProfileId: profile.id, vehicleId: vehicle.id });
  assert.equal(later.driverProfileId, profile.id);

  const options = await getAssignmentOptions(tripB.id);
  assert.equal(options.drivers.find((driver) => driver.id === profile.id).busy, true);
  assert.equal(options.drivers.find((driver) => driver.id === other.profile.id).busy, false);
  assert.equal(options.vehicles.find((item) => item.id === vehicle.id).busy, true);
});

test("generation with a driver and vehicle assigns every free trip", async () => {
  const route = await newRoute();
  const schedule = await createSchedule(route.id, { departureTime: "07:30", operatingDays: EVERY_DAY, fareAmount: 150 });
  const { profile, vehicle } = await newDriver();
  const from = tomorrow();
  const result = await generateTrips(schedule.id, { fromDate: from, toDate: addDays(from, 2), plannedSeats: 22, driverProfileId: profile.id, vehicleId: vehicle.id });
  assert.equal(result.created.length, 3);
  assert.ok(result.created.every((trip) => trip.assigned));
  const trips = await Trip.find();
  assert.ok(trips.every((trip) => trip.totalSeats === 10 && trip.isOpenForBooking));
});

// ---------- Editing, booking and cancellation (4.24 Alt C, REQ-167, 4.31) ----------

test("changing time or fare of a trip with bookings needs confirmation", async () => {
  await routeWithTrips();
  const trip = await Trip.findOne();
  await Trip.updateOne({ _id: trip._id }, { availableSeats: 7 }); // 3 booked

  const error = await rejection(updateTrip(trip.id, { fareAmount: 180 }));
  assert.equal(error.code, "TRIP_HAS_BOOKINGS");

  const updated = await updateTrip(trip.id, { fareAmount: 180, departureTime: "08:15", confirmAffectedBookings: true });
  assert.equal(updated.fareAmount, 180);
  assert.equal(updated.departureTime, "08:15");
  assert.equal(updated.bookedSeats, 3);

  // 3 booked seats fit in 6; 8 booked seats do not.
  const smaller = await updateTrip(trip.id, { totalSeats: 6 });
  assert.deepEqual([smaller.totalSeats, smaller.availableSeats], [6, 3]);
  await Trip.updateOne({ _id: trip._id }, { totalSeats: 10, availableSeats: 2 });
  const shrink = await rejection(updateTrip(trip.id, { totalSeats: 6 }));
  assert.equal(shrink.statusCode, 409);
  assert.equal(shrink.code, "TRIP_HAS_BOOKINGS");
});

test("booking opens only for a fully assigned scheduled trip", async () => {
  await routeWithTrips();
  const trip = await Trip.findOne();
  const error = await rejection(setTripBooking(trip.id, true));
  assert.equal(error.statusCode, 409);
});

test("cancelling records who and why, is final, and frees the date", async () => {
  const { schedule } = await routeWithTrips({ span: 1 });
  const trip = await Trip.findOne();
  const adminId = new mongoose.Types.ObjectId().toString();

  const { trip: cancelled, cancelledBookings } = await cancelTrip(trip.id, adminId, "Road closed for repairs");
  assert.equal(cancelledBookings, 0);
  assert.equal(cancelled.tripStatus, "cancelled");
  assert.equal(cancelled.cancellationReason, "Road closed for repairs");
  assert.equal(cancelled.isOpenForBooking, false);
  assert.equal((await Trip.findById(trip.id)).cancelledBy.toString(), adminId);

  const again = await rejection(cancelTrip(trip.id, adminId, "Second try"));
  assert.equal(again.statusCode, 409);

  const editAfter = await rejection(updateTrip(trip.id, { fareAmount: 100 }));
  assert.equal(editAfter.statusCode, 409);

  // The cancelled trip no longer holds its schedule/date slot.
  const regenerated = await generateTrips(schedule.id, { fromDate: trip.tripDate, toDate: trip.tripDate, plannedSeats: 10 });
  assert.equal(regenerated.created.length, 1);
});

test("trip list filters by status and assignment", async () => {
  await routeWithTrips({ span: 3 });
  const [first] = await Trip.find().sort({ departureAt: 1 });
  await cancelTrip(first.id, new mongoose.Types.ObjectId().toString(), "Driver unavailable");
  const page = { page: 1, limit: 20 };
  assert.equal((await listTrips({ ...page, status: "cancelled" })).trips.length, 1);
  assert.equal((await listTrips({ ...page, status: "scheduled" })).trips.length, 2);
  assert.equal((await listTrips({ ...page, assignment: "unassigned" })).trips.length, 3);
});
