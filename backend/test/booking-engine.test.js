// Booking engine tests (SRS 4.6, 4.7, 4.25, 4.29, 4.30) on a throwaway
// in-memory MongoDB replica set (transactions need one). No real database.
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
import Booking, { BOOKING_TRANSITIONS, canTransition } from "../src/modules/booking/models/booking.model.js";
import { createRoute } from "../src/modules/transport/services/route.service.js";
import { createSchedule } from "../src/modules/transport/services/schedule.service.js";
import { assignTrip, cancelTrip, generateTrips, updateTrip } from "../src/modules/transport/services/trip.service.js";
import { getPassengerTrip } from "../src/modules/transport/services/passenger-transport.service.js";
import {
  cancelBooking,
  createBooking,
  getBookingOptions,
  getPassengerBooking,
  listAdminBookings,
  listPassengerBookings,
} from "../src/modules/booking/services/booking.service.js";
import { createBookingSchema } from "../src/modules/booking/validators/booking.validation.js";
import { addDays, toKarachiDate } from "../src/modules/transport/transport-time.js";
import { getAdminOverview } from "../src/modules/admin/services/admin.service.js";

// Test-only signing key for QR tickets (4.32).
process.env.QR_TICKET_SECRET = "test-qr-ticket-secret-0123456789abcdef";

let mongo;
const MODELS = [User, PassengerProfile, DriverProfile, Vehicle, Route, Stop, Schedule, Trip, Booking];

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

const STOPS = [
  { stopName: "Gulshan Chowrangi", latitude: 24.9229, longitude: 67.0937 },
  { stopName: "Hassan Square", latitude: 24.9036, longitude: 67.0751 },
  { stopName: "Gurumandir", latitude: 24.8826, longitude: 67.0393 },
  { stopName: "Saddar", latitude: 24.8606, longitude: 67.0291 },
];
const EVERY_DAY = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

let counter = 0;
const n2 = () => String(++counter).padStart(3, "0");

const newPassenger = async (verificationStatus = "approved") => {
  const n = n2();
  const user = await User.create({
    fullName: `Passenger ${n}`, email: `p${n}@example.com`, phone: `+92300100${n.padStart(4, "0")}`,
    role: "passenger", status: "active", isEmailVerified: true,
  });
  await PassengerProfile.create({ user: user._id, verificationStatus });
  return user._id.toString();
};

const newDriver = async (type = "suzuki") => {
  const n = n2();
  const user = await User.create({
    fullName: `Driver ${n}`, email: `d${n}@example.com`, phone: `+92311100${n.padStart(4, "0")}`,
    role: "driver", status: "active", isEmailVerified: true,
  });
  const plateNumber = `KHI-${n}`;
  const profile = await DriverProfile.create({
    user: user._id, cnic: `42101-0000${n}-1`, licenseNumber: `LIC${n}`,
    vehicle: { type, make: "Suzuki", model: "Bolan", year: 2020, color: "White", plateNumber, seatingCapacity: 6 },
    verificationStatus: "approved",
  });
  const vehicle = await Vehicle.create({
    driver: profile._id, plateNumber, make: "Suzuki", model: "Bolan", year: 2020, color: "White",
    type, seatingCapacity: 0, verificationStatus: "approved",
  });
  return { driverProfileId: profile._id.toString(), vehicleId: vehicle._id.toString() };
};

// One published trip tomorrow (suzuki = 6 seats unless a bigger vehicle).
const openTrip = async (type = "suzuki") => {
  const route = await createRoute({ routeName: `Route ${n2()}`, description: "", estimatedDurationMinutes: 50, stops: STOPS });
  const schedule = await createSchedule(route.id, { departureTime: "07:30", operatingDays: EVERY_DAY, fareAmount: 150 });
  const from = addDays(toKarachiDate(new Date()), 1);
  const { created } = await generateTrips(schedule.id, { fromDate: from, toDate: from, plannedSeats: 6 });
  await assignTrip(created[0].id, await newDriver(type));
  return { tripId: created[0].id, stops: route.stops, routeId: route.id };
};

let keyCounter = 0;
const request = (tripId, stops, seatNumber, overrides = {}) => ({
  tripId,
  seatNumber,
  pickupStopId: stops[0].id,
  dropoffStopId: stops[stops.length - 1].id,
  idempotencyKey: `key-${Date.now()}-${++keyCounter}`,
  ...overrides,
});

const seatsLeft = async (tripId) => (await Trip.findById(tripId)).availableSeats;

// ---------- Booking (4.6, 4.29) ----------

test("an approved passenger books a seat with pickup and drop-off; one seat is taken", async () => {
  const { tripId, stops } = await openTrip();
  const passenger = await newPassenger();
  const { booking, created } = await createBooking(passenger, request(tripId, stops, 3, { pickupStopId: stops[1].id, dropoffStopId: stops[3].id }));
  assert.equal(created, true);
  assert.equal(booking.status, "confirmed");
  assert.equal(booking.seatNumber, 3);
  assert.equal(booking.pickupStop.stopName, "Hassan Square");
  assert.equal(booking.dropoffStop.stopName, "Saddar");
  assert.equal(booking.fareAmount, 150);
  assert.equal(booking.departureTime, "07:30");
  assert.equal(booking.canCancel, true);
  assert.equal(booking.vehicle.plateNumber.startsWith("KHI-"), true);
  assert.equal(await seatsLeft(tripId), 5);

  const trip = await getPassengerTrip(tripId, { passengerId: passenger });
  assert.equal(trip.availableSeats, 5);
  assert.deepEqual(trip.myBooking, { id: booking.id, seatNumber: 3, status: "confirmed" });
});

test("only approved passengers may book (REQ-040, Alternate Flow C)", async () => {
  const { tripId, stops } = await openTrip();
  for (const status of ["not_submitted", "pending_review", "rejected"]) {
    const passenger = await newPassenger(status);
    const error = await rejection(createBooking(passenger, request(tripId, stops, 1)));
    assert.equal(error.statusCode, 403, status);
    assert.equal(error.code, "VERIFICATION_REQUIRED");
    assert.equal(error.data.verificationStatus, status);
  }
  assert.equal(await seatsLeft(tripId), 6);
  assert.equal(await Booking.countDocuments(), 0);
});

test("trips closed for booking, departed or cancelled cannot be booked (REQ-041)", async () => {
  const { tripId, stops } = await openTrip();
  const passenger = await newPassenger();
  await Trip.updateOne({ _id: tripId }, { $set: { isOpenForBooking: false } });
  assert.equal((await rejection(createBooking(passenger, request(tripId, stops, 1)))).code, "TRIP_NOT_BOOKABLE");

  await Trip.updateOne({ _id: tripId }, { $set: { isOpenForBooking: true } });
  const departed = new Date(Date.now() + 3 * 24 * 3600 * 1000);
  assert.equal((await rejection(createBooking(passenger, request(tripId, stops, 1), departed))).code, "TRIP_NOT_BOOKABLE");

  await cancelTrip(tripId, new mongoose.Types.ObjectId(), "Road closed");
  const error = await rejection(createBooking(passenger, request(tripId, stops, 1)));
  assert.equal(error.code, "TRIP_NOT_BOOKABLE");
  assert.match(error.message, /cancelled/);
});

test("pickup must come before drop-off on the trip's own route, and the seat must exist", async () => {
  const { tripId, stops } = await openTrip();
  const other = await openTrip();
  const passenger = await newPassenger();
  const reversed = await rejection(createBooking(passenger, request(tripId, stops, 1, { pickupStopId: stops[3].id, dropoffStopId: stops[1].id })));
  assert.equal(reversed.statusCode, 400);
  const same = await rejection(createBooking(passenger, request(tripId, stops, 1, { pickupStopId: stops[1].id, dropoffStopId: stops[1].id })));
  assert.equal(same.statusCode, 400);
  const foreign = await rejection(createBooking(passenger, request(tripId, stops, 1, { dropoffStopId: other.stops[3].id })));
  assert.equal(foreign.statusCode, 400);
  const seat = await rejection(createBooking(passenger, request(tripId, stops, 7)));
  assert.equal(seat.statusCode, 400);
  assert.equal(await seatsLeft(tripId), 6);
});

test("a passenger cannot hold two active bookings on one trip (REQ-048, REQ-197)", async () => {
  const { tripId, stops } = await openTrip();
  const passenger = await newPassenger();
  const { booking } = await createBooking(passenger, request(tripId, stops, 1));
  const error = await rejection(createBooking(passenger, request(tripId, stops, 2)));
  assert.equal(error.code, "ALREADY_BOOKED");
  assert.equal(error.data.bookingId, booking.id);
  assert.equal(await seatsLeft(tripId), 5);
});

test("a seat already taken is refused (no double-booking)", async () => {
  const { tripId, stops } = await openTrip();
  await createBooking(await newPassenger(), request(tripId, stops, 4));
  const error = await rejection(createBooking(await newPassenger(), request(tripId, stops, 4)));
  assert.equal(error.code, "SEAT_TAKEN");
  assert.equal(await seatsLeft(tripId), 5, "the failed attempt left no seat change (REQ-199)");
  assert.equal(await Booking.countDocuments(), 1);
});

test("a retried request with the same key returns the first booking (REQ-196)", async () => {
  const { tripId, stops } = await openTrip();
  const passenger = await newPassenger();
  const body = request(tripId, stops, 2);
  const first = await createBooking(passenger, body);
  const second = await createBooking(passenger, body);
  assert.equal(second.created, false);
  assert.equal(second.booking.id, first.booking.id);
  assert.equal(await Booking.countDocuments(), 1);
  assert.equal(await seatsLeft(tripId), 5);

  // The same key for a different booking is refused.
  const misuse = await rejection(createBooking(passenger, { ...body, seatNumber: 5 }));
  assert.equal(misuse.code, "IDEMPOTENCY_KEY_REUSED");
});

test("CONCURRENCY: 20 passengers race for the last seat, exactly one booking is made (REQ-195, REQ-200)", async () => {
  const { tripId, stops } = await openTrip();
  // Fill 5 of 6 seats first.
  for (let seat = 1; seat <= 5; seat += 1) await createBooking(await newPassenger(), request(tripId, stops, seat));
  assert.equal(await seatsLeft(tripId), 1);

  const passengers = await Promise.all(Array.from({ length: 20 }, () => newPassenger()));
  // Different seats are requested on purpose: only the seat count can stop them.
  const results = await Promise.allSettled(passengers.map((passenger, index) =>
    createBooking(passenger, request(tripId, stops, 6 - (index % 2)))));

  const won = results.filter((result) => result.status === "fulfilled");
  const lost = results.filter((result) => result.status === "rejected");
  assert.equal(won.length, 1, "exactly one booking succeeds");
  assert.equal(lost.length, 19);
  for (const { reason } of lost) assert.ok(["TRIP_FULL", "SEAT_TAKEN"].includes(reason.code), reason.message);

  const trip = await Trip.findById(tripId);
  assert.equal(trip.availableSeats, 0);
  assert.equal(await Booking.countDocuments({ trip: tripId, status: "confirmed" }), 6, "never more bookings than seats");
});

test("CONCURRENCY: 10 passengers race for the same seat on an empty trip, one wins and the rest keep their seats", async () => {
  const { tripId, stops } = await openTrip();
  const passengers = await Promise.all(Array.from({ length: 10 }, () => newPassenger()));
  const results = await Promise.allSettled(passengers.map((passenger) => createBooking(passenger, request(tripId, stops, 1))));
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  for (const result of results.filter((r) => r.status === "rejected")) assert.equal(result.reason.code, "SEAT_TAKEN");
  assert.equal(await seatsLeft(tripId), 5, "losers did not consume seats");
});

test("CONCURRENCY: the same request sent 5 times at once creates one booking (REQ-196)", async () => {
  const { tripId, stops } = await openTrip();
  const passenger = await newPassenger();
  const body = request(tripId, stops, 2);
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => createBooking(passenger, body)));
  const ids = new Set(results.filter((r) => r.status === "fulfilled").map((r) => r.value.booking.id));
  assert.equal(ids.size, 1, "every successful reply names the same booking");
  assert.equal(await Booking.countDocuments(), 1);
  assert.equal(await seatsLeft(tripId), 5);
});

// ---------- Booking options ----------

test("booking options show taken seats, stops and why booking is not possible", async () => {
  const { tripId, stops } = await openTrip();
  await createBooking(await newPassenger(), request(tripId, stops, 2));
  const unverified = await newPassenger("pending_review");
  const options = await getBookingOptions(unverified, tripId);
  assert.equal(options.seats.length, 6);
  assert.deepEqual(options.seats.filter((seat) => !seat.isAvailable).map((seat) => seat.seatNumber), [2]);
  assert.equal(options.stops.length, 4);
  assert.equal(options.canBook, false);
  assert.equal(options.verificationStatus, "pending_review");

  const approved = await newPassenger();
  assert.equal((await getBookingOptions(approved, tripId)).canBook, true);
});

// ---------- Cancel and seat release (4.7, 4.30) ----------

test("a passenger cancels her booking: the seat is released once and the seat can be booked again", async () => {
  const { tripId, stops } = await openTrip();
  const passenger = await newPassenger();
  const { booking } = await createBooking(passenger, request(tripId, stops, 3));
  assert.equal(await seatsLeft(tripId), 5);

  const cancelled = await cancelBooking(booking.id, { userId: passenger, role: "passenger" });
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.canCancel, false);
  assert.equal(cancelled.cancelledByRole, "passenger");
  assert.equal(await seatsLeft(tripId), 6);

  const again = await rejection(cancelBooking(booking.id, { userId: passenger, role: "passenger" }));
  assert.equal(again.code, "BOOKING_NOT_CANCELLABLE");
  assert.equal(await seatsLeft(tripId), 6, "no second release (REQ-204)");

  // The released seat and the trip itself are bookable again.
  await createBooking(passenger, request(tripId, stops, 3));
  assert.equal(await seatsLeft(tripId), 5);
});

test("CONCURRENCY: two cancels of one booking at once release the seat only once (REQ-204)", async () => {
  const { tripId, stops } = await openTrip();
  const passenger = await newPassenger();
  const { booking } = await createBooking(passenger, request(tripId, stops, 1));
  const results = await Promise.allSettled([1, 2, 3].map(() => cancelBooking(booking.id, { userId: passenger, role: "passenger" })));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(await seatsLeft(tripId), 6);
});

test("passengers cannot cancel someone else's booking, or after boarding starts (REQ-051, REQ-055)", async () => {
  const { tripId, stops } = await openTrip();
  const owner = await newPassenger();
  const { booking } = await createBooking(owner, request(tripId, stops, 1));
  const stranger = await newPassenger();
  assert.equal((await rejection(cancelBooking(booking.id, { userId: stranger, role: "passenger" }))).statusCode, 404);
  assert.equal((await rejection(getPassengerBooking(stranger, booking.id))).statusCode, 404, "REQ-059: only the owner sees it");

  await Trip.updateOne({ _id: tripId }, { $set: { tripStatus: "boarding", isOpenForBooking: false, boardingStartedAt: new Date() } });
  const error = await rejection(cancelBooking(booking.id, { userId: owner, role: "passenger" }));
  assert.equal(error.code, "BOOKING_NOT_CANCELLABLE");
  assert.match(error.message, /Boarding/);
  assert.equal((await Booking.findById(booking.id)).status, "confirmed", "the booking is unchanged");
});

test("a checked-in booking cannot be cancelled (REQ-055)", async () => {
  const { tripId, stops } = await openTrip();
  const owner = await newPassenger();
  const { booking } = await createBooking(owner, request(tripId, stops, 1));
  await Booking.updateOne({ _id: booking.id }, { $set: { status: "checked-in", checkedInAt: new Date() } });
  const error = await rejection(cancelBooking(booking.id, { userId: owner, role: "passenger" }));
  assert.equal(error.code, "BOOKING_NOT_CANCELLABLE");
  assert.match(error.message, /boarded/);
});

test("an admin cancels a booking with a reason and the seat is released (REQ-172)", async () => {
  const { tripId, stops } = await openTrip();
  const passenger = await newPassenger();
  const { booking } = await createBooking(passenger, request(tripId, stops, 5));
  const adminId = new mongoose.Types.ObjectId().toString();
  const cancelled = await cancelBooking(booking.id, { userId: adminId, role: "admin" }, "Passenger asked by phone");
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.cancelledByRole, "admin");
  assert.equal(cancelled.cancellationReason, "Passenger asked by phone");
  assert.equal(await seatsLeft(tripId), 6);
  const mine = await getPassengerBooking(passenger, booking.id);
  assert.equal(mine.cancellationReason, "Passenger asked by phone");
});

test("cancelling a trip cancels its active bookings in the same step (REQ-206)", async () => {
  const { tripId, stops } = await openTrip();
  const a = await newPassenger();
  const b = await newPassenger();
  const { booking: first } = await createBooking(a, request(tripId, stops, 1));
  const { booking: second } = await createBooking(b, request(tripId, stops, 2));
  await cancelBooking(second.id, { userId: b, role: "passenger" });

  const { cancelledBookings } = await cancelTrip(tripId, new mongoose.Types.ObjectId(), "Heavy rain, roads flooded");
  assert.equal(cancelledBookings, 1, "only the still-active booking");
  const mine = await getPassengerBooking(a, first.id);
  assert.equal(mine.status, "cancelled");
  assert.equal(mine.cancelledByRole, "system");
  assert.match(mine.cancellationReason, /Heavy rain/);
  assert.equal(mine.trip.tripStatus, "cancelled");
  assert.equal(mine.canCancel, false);
});

// ---------- History (4.7) and admin list (4.25) ----------

test("booking history splits upcoming and past, and the admin list filters by trip", async () => {
  const { tripId, stops } = await openTrip();
  const other = await openTrip();
  const passenger = await newPassenger();
  const { booking: kept } = await createBooking(passenger, request(tripId, stops, 1));
  const { booking: dropped } = await createBooking(passenger, request(other.tripId, other.stops, 1));
  await cancelBooking(dropped.id, { userId: passenger, role: "passenger" });

  const upcoming = await listPassengerBookings(passenger, { scope: "upcoming" });
  assert.deepEqual(upcoming.bookings.map((booking) => booking.id), [kept.id]);
  const past = await listPassengerBookings(passenger, { scope: "past" });
  assert.deepEqual(past.bookings.map((booking) => booking.id), [dropped.id]);

  const forTrip = await listAdminBookings({ tripId, page: 1, limit: 25 });
  assert.equal(forTrip.bookings.length, 1);
  assert.equal(forTrip.bookings[0].passenger.email.endsWith("@example.com"), true);
  assert.equal(forTrip.bookings[0].pickupStop.stopName, "Gulshan Chowrangi");
  const cancelledOnly = await listAdminBookings({ status: "cancelled", page: 1, limit: 25 });
  assert.deepEqual(cancelledOnly.bookings.map((booking) => booking.id), [dropped.id]);
});

// ---------- Capacity changes keep booked seats (Phase 1 integration) ----------

test("a smaller vehicle or fewer seats is refused while a higher seat number is booked", async () => {
  const { tripId, stops } = await openTrip("hiace"); // 10 seats
  await createBooking(await newPassenger(), request(tripId, stops, 9));
  const smaller = await newDriver("suzuki"); // 6 seats
  const error = await rejection(assignTrip(tripId, smaller));
  assert.equal(error.code, "TRIP_HAS_BOOKINGS");
  assert.match(error.message, /Seat 9/);
  // Editing fare with a booking still needs confirmation (4.24 Alternate Flow C).
  const fare = await rejection(updateTrip(tripId, { fareAmount: 200 }));
  assert.equal(fare.code, "TRIP_HAS_BOOKINGS");
});

// ---------- Lifecycle rules and validation ----------

test("booking states change only through allowed transitions (REQ-201)", () => {
  assert.equal(canTransition("confirmed", "cancelled"), true);
  assert.equal(canTransition("confirmed", "checked-in"), true);
  assert.equal(canTransition("checked-in", "completed"), true);
  assert.equal(canTransition("cancelled", "confirmed"), false);
  assert.equal(canTransition("completed", "cancelled"), false);
  assert.equal(canTransition("no-show", "checked-in"), false);
  assert.deepEqual(Object.keys(BOOKING_TRANSITIONS), ["confirmed", "checked-in", "completed", "cancelled", "no-show"]);
});

test("booking requests are validated", () => {
  const id = new mongoose.Types.ObjectId().toString();
  const ok = { tripId: id, seatNumber: 2, pickupStopId: id, dropoffStopId: id, idempotencyKey: "abcDEF12-34" };
  assert.equal(createBookingSchema.safeParse(ok).success, true);
  assert.equal(createBookingSchema.safeParse({ ...ok, seatNumber: 0 }).success, false);
  assert.equal(createBookingSchema.safeParse({ ...ok, seatNumber: 2.5 }).success, false);
  assert.equal(createBookingSchema.safeParse({ ...ok, idempotencyKey: "short" }).success, false);
  assert.equal(createBookingSchema.safeParse({ ...ok, idempotencyKey: "has spaces in it" }).success, false);
  assert.equal(createBookingSchema.safeParse({ ...ok, tripId: "nope" }).success, false);
  assert.equal(createBookingSchema.safeParse({ ...ok, extra: 1 }).success, false);
});

// ---------- Admin overview ----------

test("admin overview reports routes, upcoming bookings, cancellations and upcoming trips", async () => {
  const empty = await getAdminOverview();
  assert.equal(empty.transport.activeRoutes, 0);
  assert.equal(empty.transport.tripsToday.total, 0);
  assert.deepEqual(empty.upcomingTrips, []);

  const { tripId, stops } = await openTrip();
  const kept = await newPassenger();
  const leaving = await newPassenger();
  await newPassenger("pending_review");
  await createBooking(kept, request(tripId, stops, 1));
  const { booking } = await createBooking(leaving, request(tripId, stops, 2));
  await cancelBooking(booking.id, { userId: leaving, role: "passenger" });

  const overview = await getAdminOverview();
  assert.equal(overview.stats.passengerPending, 1);
  assert.equal(overview.today, toKarachiDate(new Date()));
  assert.equal(overview.transport.activeRoutes, 1);
  assert.equal(overview.transport.upcomingBookings, 1);
  assert.equal(overview.transport.cancelledBookingsToday, 1);
  assert.equal(overview.upcomingTrips.length, 1);
  assert.deepEqual(
    { id: overview.upcomingTrips[0].id, departureTime: overview.upcomingTrips[0].departureTime, bookedSeats: overview.upcomingTrips[0].bookedSeats, totalSeats: overview.upcomingTrips[0].totalSeats, isAssigned: overview.upcomingTrips[0].isAssigned },
    { id: tripId, departureTime: "07:30", bookedSeats: 1, totalSeats: 6, isAssigned: true },
  );
});
