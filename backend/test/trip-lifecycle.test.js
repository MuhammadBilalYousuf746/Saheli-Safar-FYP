// Driver trip lifecycle and QR boarding tests (SRS 4.16 – 4.18, 4.30 – 4.32)
// on a throwaway in-memory MongoDB replica set. No real database.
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
import { createRoute } from "../src/modules/transport/services/route.service.js";
import { createSchedule } from "../src/modules/transport/services/schedule.service.js";
import { assignTrip, generateTrips } from "../src/modules/transport/services/trip.service.js";
import { cancelBooking, createBooking, getPassengerBooking } from "../src/modules/booking/services/booking.service.js";
import { signTicket, verifyTicket } from "../src/modules/booking/ticket.js";
import BoardingScan from "../src/modules/booking/models/boarding-scan.model.js";
import {
  BOARDING_OPENS_MINUTES,
  checkInPassenger,
  completeTrip,
  getDriverTrip,
  listDriverTrips,
  startBoarding,
  startBoardingProblem,
  startTrip,
} from "../src/modules/transport/services/trip-lifecycle.service.js";
import { addDays, addMinutes, toKarachiDate } from "../src/modules/transport/transport-time.js";

// Test-only signing key; tickets are signed with HMAC-SHA256 (4.32).
process.env.QR_TICKET_SECRET = "test-qr-ticket-secret-0123456789abcdef";

let mongo;
const MODELS = [User, PassengerProfile, DriverProfile, Vehicle, Route, Stop, Schedule, Trip, Booking, BoardingScan];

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
  { stopName: "Saddar", latitude: 24.8606, longitude: 67.0291 },
];
const EVERY_DAY = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

let counter = 0;
const n3 = () => String(++counter).padStart(3, "0");

const newPassenger = async () => {
  const n = n3();
  const user = await User.create({
    fullName: `Passenger ${n}`, email: `lp${n}@example.com`, phone: `+92300200${n.padStart(4, "0")}`,
    role: "passenger", status: "active", isEmailVerified: true,
  });
  await PassengerProfile.create({ user: user._id, verificationStatus: "approved" });
  return user._id.toString();
};

const newDriver = async () => {
  const n = n3();
  const user = await User.create({
    fullName: `Driver ${n}`, email: `ld${n}@example.com`, phone: `+92311200${n.padStart(4, "0")}`,
    role: "driver", status: "active", isEmailVerified: true,
  });
  const plateNumber = `LKH-${n}`;
  const profile = await DriverProfile.create({
    user: user._id, cnic: `42201-0000${n}-1`, licenseNumber: `LLC${n}`,
    vehicle: { type: "suzuki", make: "Suzuki", model: "Bolan", year: 2020, color: "White", plateNumber, seatingCapacity: 6 },
    verificationStatus: "approved",
  });
  const vehicle = await Vehicle.create({
    driver: profile._id, plateNumber, make: "Suzuki", model: "Bolan", year: 2020, color: "White",
    type: "suzuki", seatingCapacity: 0, verificationStatus: "approved",
  });
  return { userId: user._id.toString(), driverProfileId: profile._id.toString(), vehicleId: vehicle._id.toString() };
};

// A trip tomorrow at 07:30 with an assigned driver, and two booked passengers.
const bookedTrip = async () => {
  const route = await createRoute({ routeName: `Route ${n3()}`, description: "", estimatedDurationMinutes: 50, stops: STOPS });
  const schedule = await createSchedule(route.id, { departureTime: "07:30", operatingDays: EVERY_DAY, fareAmount: 120 });
  const day = addDays(toKarachiDate(new Date()), 1);
  const { created } = await generateTrips(schedule.id, { fromDate: day, toDate: day, plannedSeats: 6 });
  const driver = await newDriver();
  await assignTrip(created[0].id, { driverProfileId: driver.driverProfileId, vehicleId: driver.vehicleId });
  const tripId = created[0].id;
  const stops = route.stops;
  const book = async (seatNumber) => {
    const passenger = await newPassenger();
    const { booking } = await createBooking(passenger, {
      tripId, seatNumber, pickupStopId: stops[0].id, dropoffStopId: stops[2].id, idempotencyKey: `life-${n3()}-key`,
    });
    return { passenger, booking };
  };
  const first = await book(1);
  const second = await book(2);
  const trip = await Trip.findById(tripId).lean();
  // "Now" for the driver: 10 minutes before departure, inside the boarding window.
  const boardingTime = addMinutes(trip.departureAt, -10);
  return { tripId, driver, first, second, trip, boardingTime };
};

test("a confirmed booking carries a signed QR ticket bound to its booking and trip", async () => {
  const { first, tripId } = await bookedTrip();
  assert.ok(first.booking.ticket);
  assert.equal(first.booking.ticketValidFrom, "07:00");
  assert.equal(first.booking.ticketValidUntil, "07:45");
  const parsed = verifyTicket(first.booking.ticket);
  assert.equal(parsed.bookingId, first.booking.id);
  assert.equal(parsed.tripId, tripId);
  assert.equal(verifyTicket("hello"), null);
  // Any change to the token breaks the signature (REQ-216).
  const tampered = first.booking.ticket.replace(tripId, "0".repeat(24));
  assert.equal(verifyTicket(tampered), null);
  // A different key signs differently.
  const saved = process.env.QR_TICKET_SECRET;
  process.env.QR_TICKET_SECRET = "another-secret-another-secret-0000000";
  assert.equal(verifyTicket(first.booking.ticket), null);
  process.env.QR_TICKET_SECRET = saved;
});

test("a driver sees only her own trips, with the roster and no passenger contact details", async () => {
  const { tripId, driver } = await bookedTrip();
  const other = await newDriver();

  const { trips } = await listDriverTrips(driver.userId, { scope: "upcoming" });
  assert.equal(trips.length, 1);
  assert.equal(trips[0].bookedSeats, 2);
  assert.equal((await listDriverTrips(other.userId)).trips.length, 0);

  const { trip } = await getDriverTrip(driver.userId, tripId);
  assert.equal(trip.roster.length, 2);
  assert.deepEqual(trip.counts, { total: 2, waiting: 2, checkedIn: 0, noShow: 0 });
  assert.equal(trip.roster[0].phone, undefined);
  assert.equal(trip.stops.length, 3);
  // Map data: stop coordinates and the route line ([longitude, latitude]).
  assert.equal(trip.stops[0].latitude, 24.9229);
  assert.ok(trip.path.length >= 2 && trip.path.every((pair) => pair.length === 2));
  assert.equal((await rejection(getDriverTrip(other.userId, tripId))).statusCode, 404);
});

test("boarding opens only within the window before departure and closes booking", async () => {
  const { tripId, driver, trip, boardingTime } = await bookedTrip();
  const early = addMinutes(trip.departureAt, -(BOARDING_OPENS_MINUTES + 5));
  assert.match(startBoardingProblem(trip, early), /Boarding opens at/);
  const error = await rejection(startBoarding(driver.userId, tripId, early));
  assert.equal(error.code, "BOARDING_NOT_OPEN");

  const result = await startBoarding(driver.userId, tripId, boardingTime);
  assert.equal(result.trip.tripStatus, "boarding");
  assert.equal(result.trip.actions.canCheckIn, true);
  const saved = await Trip.findById(tripId).lean();
  assert.equal(saved.isOpenForBooking, false);

  // Passengers can no longer cancel once boarding has started.
  const [booking] = await Booking.find({ trip: tripId, seatNumber: 1 }).lean();
  const cancelError = await rejection(cancelBooking(booking._id.toString(), { userId: booking.passenger.toString(), role: "passenger" }));
  assert.equal(cancelError.code, "BOOKING_NOT_CANCELLABLE");

  assert.equal((await rejection(startBoarding(driver.userId, tripId, boardingTime))).code, "BOARDING_NOT_OPEN");
});

test("QR check-in: valid, repeated, forged, wrong trip and before boarding", async () => {
  const { tripId, driver, first, boardingTime } = await bookedTrip();
  const other = await bookedTrip();

  // Before boarding starts.
  assert.equal((await rejection(checkInPassenger(driver.userId, tripId, { ticket: first.booking.ticket }, boardingTime))).code, "BOARDING_NOT_OPEN");

  await startBoarding(driver.userId, tripId, boardingTime);
  const { booking } = await checkInPassenger(driver.userId, tripId, { ticket: first.booking.ticket }, boardingTime);
  assert.equal(booking.status, "checked-in");
  assert.equal(booking.seatNumber, 1);

  const again = await rejection(checkInPassenger(driver.userId, tripId, { ticket: first.booking.ticket }, boardingTime));
  assert.equal(again.code, "ALREADY_CHECKED_IN");

  // Correctly signed, but not the booking's stored ticket reference.
  const stale = signTicket({ bookingId: other.first.booking.id, tripId: other.tripId, ticketCode: "0".repeat(32) });
  assert.equal((await rejection(checkInPassenger(driver.userId, tripId, { ticket: stale }, boardingTime))).code, "TICKET_INVALID");
  const tampered = first.booking.ticket.slice(0, -2) + (first.booking.ticket.endsWith("AA") ? "BB" : "AA");
  assert.equal((await rejection(checkInPassenger(driver.userId, tripId, { ticket: tampered }, boardingTime))).code, "TICKET_INVALID");
  assert.equal((await rejection(checkInPassenger(driver.userId, tripId, { ticket: "not a ticket" }, boardingTime))).code, "TICKET_INVALID");
  const wrongTrip = await rejection(checkInPassenger(driver.userId, tripId, { ticket: other.first.booking.ticket }, boardingTime));
  assert.equal(wrongTrip.code, "TICKET_WRONG_TRIP");

  // Accepted and rejected scans are recorded.
  assert.equal(await BoardingScan.countDocuments({ trip: tripId, result: "accepted" }), 1);
  assert.ok(await BoardingScan.countDocuments({ trip: tripId, result: "rejected" }) >= 4);

  // The passenger's ticket disappears once checked in.
  const seen = await getPassengerBooking(first.passenger, first.booking.id);
  assert.equal(seen.status, "checked-in");
  assert.equal(seen.ticket, null);
});

test("tickets are valid only from 30 minutes before to 15 minutes after departure", async () => {
  const { tripId, driver, first, trip, boardingTime } = await bookedTrip();
  await startBoarding(driver.userId, tripId, boardingTime);
  const late = addMinutes(trip.departureAt, 16);
  const error = await rejection(checkInPassenger(driver.userId, tripId, { ticket: first.booking.ticket }, late));
  assert.equal(error.code, "TICKET_EXPIRED");
  const { booking } = await checkInPassenger(driver.userId, tripId, { ticket: first.booking.ticket }, addMinutes(trip.departureAt, 15));
  assert.equal(booking.status, "checked-in");
});

test("roster check-in works without a camera, for this trip's bookings only", async () => {
  const { tripId, driver, second, boardingTime } = await bookedTrip();
  await startBoarding(driver.userId, tripId, boardingTime);
  const { booking } = await checkInPassenger(driver.userId, tripId, { bookingId: second.booking.id }, boardingTime);
  assert.equal(booking.seatNumber, 2);
});

test("starting the trip marks unboarded passengers no-show; completing completes the boarded ones", async () => {
  const { tripId, driver, first, second, boardingTime } = await bookedTrip();
  assert.equal((await rejection(startTrip(driver.userId, tripId, boardingTime))).code, "TRIP_CHANGED");

  await startBoarding(driver.userId, tripId, boardingTime);
  await checkInPassenger(driver.userId, tripId, { ticket: first.booking.ticket }, boardingTime);

  const departure = addMinutes(boardingTime, 10);
  const started = await startTrip(driver.userId, tripId, departure);
  assert.equal(started.noShows, 1);
  assert.equal(started.trip.tripStatus, "in-progress");
  assert.deepEqual(started.trip.counts, { total: 2, waiting: 0, checkedIn: 1, noShow: 1 });

  // A no-show's ticket no longer works.
  const late = await rejection(checkInPassenger(driver.userId, tripId, { ticket: second.booking.ticket }, departure));
  assert.equal(late.code, "BOARDING_NOT_OPEN");

  const completed = await completeTrip(driver.userId, tripId, addMinutes(departure, 50));
  assert.equal(completed.completedBookings, 1);
  assert.equal(completed.trip.tripStatus, "completed");
  assert.equal((await getPassengerBooking(first.passenger, first.booking.id)).status, "completed");
  assert.equal((await getPassengerBooking(second.passenger, second.booking.id)).status, "no-show");

  // Saved trip passes the model's lifecycle rules.
  const saved = await Trip.findById(tripId);
  await saved.validate();
  assert.equal((await listDriverTrips(driver.userId, { scope: "past" })).trips.length, 1);
  assert.equal((await rejection(completeTrip(driver.userId, tripId))).code, "TRIP_CHANGED");
});

test("two concurrent scans of one ticket check the passenger in once", async () => {
  const { tripId, driver, first, boardingTime } = await bookedTrip();
  await startBoarding(driver.userId, tripId, boardingTime);
  const results = await Promise.allSettled(
    Array.from({ length: 4 }, () => checkInPassenger(driver.userId, tripId, { ticket: first.booking.ticket }, boardingTime))
  );
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.ok(results.filter((result) => result.status === "rejected").every((result) => result.reason.code === "ALREADY_CHECKED_IN"));
});

test("an unapproved driver cannot operate trips", async () => {
  const { tripId, driver, boardingTime } = await bookedTrip();
  await DriverProfile.updateOne({ _id: driver.driverProfileId }, { $set: { verificationStatus: "rejected" } });
  assert.equal((await rejection(startBoarding(driver.userId, tripId, boardingTime))).code, "DRIVER_NOT_APPROVED");
});

// Regression: driver onboarding failed for every vehicle type because the
// Vehicle seating-capacity validator read "this.type" from a Query.
test("a new driver can complete onboarding and gets a pending vehicle record", async () => {
  process.env.JWT_ACCESS_SECRET ||= "test-access-secret-0123456789abcdefghij";
  const { completeDriverProfile } = await import("../src/modules/driver/services/driver.service.js");
  for (const [index, type] of ["suzuki", "hiace", "coaster"].entries()) {
    const user = await User.create({
      fullName: "New Driver", email: `onboard${index}@example.com`, phone: `+9234500000${index}0`,
      role: "driver", status: "pending", isEmailVerified: true,
    });
    const result = await completeDriverProfile({
      userId: user._id.toString(), password: "Abcdefg12", confirmPassword: "Abcdefg12",
      cnic: `42101-123456${index}-1`, licenseNumber: `LIC-ONB-${index}`,
      vehicle: { type, make: "Toyota", model: "Hiace", color: "White", year: 2018, plateNumber: `ONB-10${index}` },
    });
    assert.equal(result.user.verificationStatus, "pending");
    const vehicle = await Vehicle.findOne({ plateNumber: `ONB-10${index}` }).lean();
    assert.equal(vehicle.verificationStatus, "pending");
    assert.equal(vehicle.seatingCapacity, { suzuki: 6, hiace: 10, coaster: 22 }[type]);
  }
});
