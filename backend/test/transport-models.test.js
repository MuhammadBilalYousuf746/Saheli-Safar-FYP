// Transport model rules from SRS 4.24, 4.29, 4.31 and 4.32.
// Runs without a database: document validation is local, and query
// validation fails before any connection is needed.
import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import Route from "../src/modules/transport/models/route.model.js";
import Stop from "../src/modules/transport/models/stop.model.js";
import Schedule from "../src/modules/transport/models/schedule.model.js";
import Trip, { MAX_TRIP_SEATS, toKarachiDate } from "../src/modules/transport/models/trip.model.js";

mongoose.set("bufferCommands", false);

const id = () => new mongoose.Types.ObjectId();

// 08:00 in Karachi on 2026-12-20 is 03:00 UTC.
const baseTrip = () => ({
  schedule: id(),
  route: id(),
  departureAt: new Date("2026-12-20T03:00:00.000Z"),
  tripDate: "2026-12-20",
  fareAmount: 150,
  totalSeats: 10,
});

const errorsOf = async (doc) => {
  try {
    await doc.validate();
    return [];
  } catch (error) {
    return Object.keys(error.errors || {});
  }
};

// Runs Mongoose update validators through the real query path. A validation
// failure is returned; passing validation reaches the (absent) connection.
const updateErrors = async (update) => {
  try {
    await Trip.findOneAndUpdate({ _id: id() }, update, { runValidators: true });
    return [];
  } catch (error) {
    if (error.name === "ValidationError") return Object.keys(error.errors);
    return []; // passed validation, failed only for lack of a connection
  }
};

test("a new trip defaults to scheduled, closed, with all seats available", async () => {
  const trip = new Trip(baseTrip());
  assert.equal(trip.tripStatus, "scheduled");
  assert.equal(trip.isOpenForBooking, false);
  assert.equal(trip.availableSeats, 10);
  assert.deepEqual(await errorsOf(trip), []);
});

test("availableSeats cannot exceed totalSeats on a document", async () => {
  assert.ok((await errorsOf(new Trip({ ...baseTrip(), availableSeats: 11 }))).includes("availableSeats"));
});

test("a valid availableSeats update passes update validators (regression)", async () => {
  assert.deepEqual(await updateErrors({ $set: { availableSeats: 5 } }), []);
});

test("update validators still reject impossible seat counts", async () => {
  assert.ok((await updateErrors({ $set: { availableSeats: -1 } })).includes("availableSeats"));
  assert.ok((await updateErrors({ $set: { availableSeats: MAX_TRIP_SEATS + 1 } })).includes("availableSeats"));
});

test("totalSeats is capped at the largest vehicle capacity", async () => {
  assert.ok((await errorsOf(new Trip({ ...baseTrip(), totalSeats: 500 }))).includes("totalSeats"));
});

test("fare must be whole rupees", async () => {
  assert.ok((await errorsOf(new Trip({ ...baseTrip(), fareAmount: 99.5 }))).includes("fareAmount"));
});

test("tripDate must be a real calendar date", async () => {
  assert.ok((await errorsOf(new Trip({ ...baseTrip(), tripDate: "2026-02-30" }))).includes("tripDate"));
});

test("departureAt must fall on tripDate in Asia/Karachi", async () => {
  // 20:00 UTC on 2026-12-20 is already 2026-12-21 in Karachi.
  assert.equal(toKarachiDate(new Date("2026-12-20T20:00:00.000Z")), "2026-12-21");
  const trip = new Trip({ ...baseTrip(), departureAt: new Date("2026-12-20T20:00:00.000Z") });
  assert.ok((await errorsOf(trip)).includes("departureAt"));
});

test("only a scheduled trip can be open for booking", async () => {
  const trip = new Trip({
    ...baseTrip(), tripStatus: "cancelled", isOpenForBooking: true,
    cancelledAt: new Date(), cancellationReason: "Vehicle breakdown",
  });
  assert.ok((await errorsOf(trip)).includes("isOpenForBooking"));
});

test("an operating trip requires driver, vehicle and lifecycle times", async () => {
  const errors = await errorsOf(new Trip({ ...baseTrip(), tripStatus: "in-progress" }));
  for (const path of ["driver", "vehicle", "boardingStartedAt", "boardingClosedAt", "startedAt"]) {
    assert.ok(errors.includes(path), `missing error for ${path}`);
  }
});

test("a completed trip with a full, ordered lifecycle is valid", async () => {
  const trip = new Trip({
    ...baseTrip(), driver: id(), vehicle: id(), tripStatus: "completed",
    boardingStartedAt: new Date("2026-12-20T02:40:00.000Z"),
    boardingClosedAt: new Date("2026-12-20T03:00:00.000Z"),
    startedAt: new Date("2026-12-20T03:01:00.000Z"),
    completedAt: new Date("2026-12-20T04:00:00.000Z"),
  });
  assert.deepEqual(await errorsOf(trip), []);
});

test("lifecycle timestamps must not go backwards", async () => {
  const trip = new Trip({
    ...baseTrip(), driver: id(), vehicle: id(), tripStatus: "completed",
    boardingStartedAt: new Date("2026-12-20T02:40:00.000Z"),
    boardingClosedAt: new Date("2026-12-20T03:00:00.000Z"),
    startedAt: new Date("2026-12-20T03:01:00.000Z"),
    completedAt: new Date("2026-12-20T02:00:00.000Z"),
  });
  assert.ok((await errorsOf(trip)).includes("completedAt"));
});

test("a cancelled trip needs a time and reason; others carry none", async () => {
  const missing = await errorsOf(new Trip({ ...baseTrip(), tripStatus: "cancelled" }));
  assert.ok(missing.includes("cancelledAt") && missing.includes("cancellationReason"));
  const stray = await errorsOf(new Trip({ ...baseTrip(), cancellationReason: "x" }));
  assert.ok(stray.includes("cancelledAt"));
});

test("trip slot is unique per schedule and date, excluding cancelled trips", () => {
  const index = Trip.schema.indexes().find(([fields]) => fields.schedule === 1 && fields.tripDate === 1);
  assert.ok(index, "schedule/tripDate index missing");
  assert.equal(index[1].unique, true);
  assert.ok(!index[1].partialFilterExpression.tripStatus.$in.includes("cancelled"));
});

test("schedule requires a whole-rupee default fare", async () => {
  const base = { route: id(), departureTime: "08:00", operatingDays: ["monday"] };
  assert.ok((await errorsOf(new Schedule(base))).includes("fareAmount"));
  assert.ok((await errorsOf(new Schedule({ ...base, fareAmount: 10.5 }))).includes("fareAmount"));
  assert.deepEqual(await errorsOf(new Schedule({ ...base, fareAmount: 120 })), []);
});

test("schedule rejects invalid times and days", async () => {
  const base = { route: id(), fareAmount: 100 };
  assert.ok((await errorsOf(new Schedule({ ...base, departureTime: "24:00", operatingDays: ["monday"] }))).includes("departureTime"));
  assert.ok((await errorsOf(new Schedule({ ...base, departureTime: "08:00", operatingDays: [] }))).includes("operatingDays"));
  assert.ok((await errorsOf(new Schedule({ ...base, departureTime: "08:00", operatingDays: ["monday", "monday"] }))).includes("operatingDays"));
});

test("stops are soft-deleted and ordered uniquely among active stops", async () => {
  const stop = new Stop({ route: id(), stopName: "Gulshan Chowrangi", latitude: 24.92, longitude: 67.09, stopOrder: 1 });
  assert.equal(stop.status, "active");
  assert.deepEqual(await errorsOf(stop), []);
  const [, options] = Stop.schema.indexes().find(([fields]) => fields.route === 1 && fields.stopOrder === 1);
  assert.equal(options.unique, true);
  assert.deepEqual(options.partialFilterExpression, { status: "active" });
});

test("route geometry needs at least two valid points", async () => {
  const route = new Route({ routeName: "R1", routeGeometry: { type: "LineString", coordinates: [[67.0, 24.8]] } });
  assert.ok((await errorsOf(route)).includes("routeGeometry.coordinates"));
});
