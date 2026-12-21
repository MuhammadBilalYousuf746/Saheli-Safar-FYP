import mongoose from "mongoose";

import Trip from "../models/trip.model.js";
import Stop from "../models/stop.model.js";
import DriverProfile from "../../driver/models/driver.model.js";
import Booking from "../../booking/models/booking.model.js";
import BoardingScan from "../../booking/models/boarding-scan.model.js";
import { ticketCodeMatches, ticketWindow, verifyTicket } from "../../booking/ticket.js";
import { createError } from "../../../utils/app-error.js";
import { addMinutes, toKarachiTime } from "../transport-time.js";
import { endTripTracking, publishTripStatus } from "../../tracking/tracking.service.js";

// Driver trip operations: assigned trips, roster, QR check-in and the trip
// lifecycle (SRS 4.16 – 4.18, 4.30, 4.31, 4.32).
//
//   scheduled --start boarding--> boarding --start trip--> in-progress --complete--> completed
//
// - Boarding opens BOARDING_OPENS_MINUTES before departure. Starting it
//   closes booking, so seats and passenger cancellations freeze (REQ-051).
// - During boarding the driver checks passengers in by QR ticket (or by the
//   roster, if the camera cannot read a ticket): confirmed -> checked-in.
// - Starting the trip closes boarding: confirmed bookings that never boarded
//   become no-show, so their tickets stop working (4.30, 4.32).
// - Completing the trip completes every checked-in booking.
// Every status change is a conditional update on the current status, and the
// trip and booking changes of one step share a transaction.

export const BOARDING_OPENS_MINUTES = 30;

const assertId = (id, label) => {
  if (!mongoose.isObjectIdOrHexString(id)) throw createError(`${label} not found.`, 404);
};

const idOf = (value) => (value?._id || value)?.toString?.() || null;

// The driver profile behind a logged-in driver account; only approved
// drivers operate trips (REQ-164).
const driverProfileOf = async (userId) => {
  const profile = await DriverProfile.findOne({ user: userId }).select("_id verificationStatus").lean();
  if (!profile || profile.verificationStatus !== "approved") {
    throw createError("Only approved drivers can operate trips.", 403, "DRIVER_NOT_APPROVED");
  }
  return profile;
};

const findDriverTrip = async (profileId, tripId) => {
  assertId(tripId, "Trip");
  // A driver only ever sees trips assigned to her.
  const trip = await Trip.findOne({ _id: tripId, driver: profileId })
    .populate("route", "routeName routeGeometry")
    .populate("vehicle", "plateNumber type make model color seatingCapacity")
    .lean();
  if (!trip) throw createError("Trip not found.", 404);
  return trip;
};

// ---------- Pure rules (unit tested) ----------

export const boardingOpensAt = (trip) => addMinutes(new Date(trip.departureAt), -BOARDING_OPENS_MINUTES);

// Why boarding cannot start now, or null.
export const startBoardingProblem = (trip, now = new Date()) => {
  if (trip.tripStatus !== "scheduled") return `This trip is already ${trip.tripStatus}.`;
  if (!trip.driver || !trip.vehicle) return "This trip has no vehicle assigned. Contact the administrator.";
  if (now < boardingOpensAt(trip)) {
    return `Boarding opens at ${toKarachiTime(boardingOpensAt(trip))}, ${BOARDING_OPENS_MINUTES} minutes before departure.`;
  }
  if (trip.expectedArrivalAt && now >= new Date(trip.expectedArrivalAt)) {
    return "This trip's time has passed. Contact the administrator.";
  }
  return null;
};

export const tripActions = (trip, now = new Date()) => ({
  canStartBoarding: !startBoardingProblem(trip, now),
  canCheckIn: trip.tripStatus === "boarding",
  canStartTrip: trip.tripStatus === "boarding",
  canCompleteTrip: trip.tripStatus === "in-progress",
});

// ---------- DTOs ----------

const toDriverTripSummary = (trip, now) => ({
  id: trip._id.toString(),
  tripDate: trip.tripDate,
  departureAt: trip.departureAt,
  departureTime: toKarachiTime(trip.departureAt),
  expectedArrivalTime: trip.expectedArrivalAt ? toKarachiTime(trip.expectedArrivalAt) : null,
  tripStatus: trip.tripStatus,
  route: { id: idOf(trip.route), routeName: trip.route?.routeName || "Route" },
  vehicle: trip.vehicle?.plateNumber
    ? { plateNumber: trip.vehicle.plateNumber, type: trip.vehicle.type, make: trip.vehicle.make, model: trip.vehicle.model, color: trip.vehicle.color }
    : null,
  totalSeats: trip.totalSeats,
  bookedSeats: trip.totalSeats - trip.availableSeats,
  boardingOpensAt: boardingOpensAt(trip),
  boardingOpensTime: toKarachiTime(boardingOpensAt(trip)),
  boardingStartedAt: trip.boardingStartedAt || null,
  startedAt: trip.startedAt || null,
  completedAt: trip.completedAt || null,
  cancellationReason: trip.tripStatus === "cancelled" ? trip.cancellationReason : null,
  actions: tripActions(trip, now),
});

// Roster entry: what a driver needs to seat a passenger. No phone or email.
const toRosterEntry = (booking) => ({
  id: booking._id.toString(),
  seatNumber: booking.seatNumber,
  passengerName: booking.passenger?.fullName || "Passenger",
  pickupStop: { id: idOf(booking.pickupStop.stop), stopName: booking.pickupStop.stopName, stopOrder: booking.pickupStop.stopOrder },
  dropoffStop: { id: idOf(booking.dropoffStop.stop), stopName: booking.dropoffStop.stopName, stopOrder: booking.dropoffStop.stopOrder },
  status: booking.status,
  checkedInAt: booking.checkedInAt || null,
});

const ROSTER_STATUSES = ["confirmed", "checked-in", "completed", "no-show"];

const loadRoster = (tripId) => Booking.find({ trip: tripId, status: { $in: ROSTER_STATUSES } })
  .sort({ seatNumber: 1 })
  .populate("passenger", "fullName")
  .lean();

const rosterCounts = (roster) => ({
  total: roster.length,
  waiting: roster.filter((entry) => entry.status === "confirmed").length,
  checkedIn: roster.filter((entry) => ["checked-in", "completed"].includes(entry.status)).length,
  noShow: roster.filter((entry) => entry.status === "no-show").length,
});

// ---------- Read ----------

export const listDriverTrips = async (userId, { scope = "upcoming" } = {}, now = new Date()) => {
  const profile = await driverProfileOf(userId);
  const upcoming = scope === "upcoming";
  const filter = upcoming
    ? { driver: profile._id, tripStatus: { $in: ["scheduled", "boarding", "in-progress"] } }
    : { driver: profile._id, tripStatus: { $in: ["completed", "cancelled"] } };
  const trips = await Trip.find(filter)
    .sort({ departureAt: upcoming ? 1 : -1 })
    .limit(upcoming ? 50 : 30)
    .populate("route", "routeName")
    .populate("vehicle", "plateNumber type make model color")
    .lean();
  return { trips: trips.map((trip) => toDriverTripSummary(trip, now)) };
};

export const getDriverTrip = async (userId, tripId, now = new Date()) => {
  const profile = await driverProfileOf(userId);
  const trip = await findDriverTrip(profile._id, tripId);
  const [stops, bookings] = await Promise.all([
    Stop.find({ route: idOf(trip.route), status: "active" }).sort({ stopOrder: 1 }).lean(),
    loadRoster(trip._id),
  ]);
  const roster = bookings.map(toRosterEntry);
  return {
    trip: {
      ...toDriverTripSummary(trip, now),
      stops: stops.map((stop) => ({
        id: stop._id.toString(), stopName: stop.stopName, stopOrder: stop.stopOrder,
        latitude: stop.latitude, longitude: stop.longitude,
      })),
      // Route line for the map: [longitude, latitude] pairs (GeoJSON order).
      path: trip.route?.routeGeometry?.coordinates?.length >= 2
        ? trip.route.routeGeometry.coordinates
        : stops.map((stop) => [stop.longitude, stop.latitude]),
      roster,
      counts: rosterCounts(roster),
    },
  };
};

// ---------- Lifecycle ----------

const stateChanged = () => createError("This trip was just changed. Refresh and try again.", 409, "TRIP_CHANGED");

export const startBoarding = async (userId, tripId, now = new Date()) => {
  const profile = await driverProfileOf(userId);
  const trip = await findDriverTrip(profile._id, tripId);
  const problem = startBoardingProblem(trip, now);
  if (problem) throw createError(problem, 409, "BOARDING_NOT_OPEN");

  // Closing booking and opening boarding happen together, and only from
  // "scheduled": a booking or a cancellation racing this either finishes
  // first or is refused (both require a scheduled trip).
  const updated = await Trip.findOneAndUpdate(
    { _id: trip._id, driver: profile._id, tripStatus: "scheduled", vehicle: { $ne: null } },
    { $set: { tripStatus: "boarding", isOpenForBooking: false, boardingStartedAt: now } },
    { returnDocument: "after" }
  );
  if (!updated) throw stateChanged();
  publishTripStatus(tripId, "boarding");
  return getDriverTrip(userId, tripId, now);
};

// Boarding record check (4.18, 4.32). input: { ticket } (scanned QR text)
// or { bookingId } (roster fallback when the camera cannot read a ticket).
// Order: signature, trip binding, booking state and reference, validity
// window, then a conditional confirmed -> checked-in update, so a ticket is
// used at most once (REQ-219) even when scanned twice at the same moment.
const validateAndCheckIn = async (profile, trip, userId, input, now, scan) => {
  if (trip.tripStatus !== "boarding") {
    throw createError(
      trip.tripStatus === "scheduled" ? "Start boarding before checking passengers in." : "Boarding for this trip is closed.",
      409,
      "BOARDING_NOT_OPEN"
    );
  }

  let bookingId = input.bookingId;
  let ticket = null;
  if (input.ticket !== undefined) {
    ticket = verifyTicket(input.ticket);
    if (!ticket) throw createError("This QR code is not a valid Saheli Safar ticket.", 400, "TICKET_INVALID");
    bookingId = ticket.bookingId;
  }
  assertId(bookingId, "Booking");
  scan.booking = bookingId;

  const booking = await Booking.findById(bookingId).populate("passenger", "fullName").lean();
  if (!booking || (ticket && !ticketCodeMatches(booking.ticketCode, ticket.ticketCode))) {
    throw createError("This ticket is not valid.", 400, "TICKET_INVALID");
  }
  if (booking.trip.toString() !== trip._id.toString() || (ticket && ticket.tripId !== trip._id.toString())) {
    throw createError(
      `This ticket is for a different trip (${booking.tripDate} at ${toKarachiTime(booking.departureAt)}).`,
      409,
      "TICKET_WRONG_TRIP"
    );
  }
  if (booking.status === "checked-in") {
    throw createError(
      `${booking.passenger?.fullName || "This passenger"} (seat ${booking.seatNumber}) is already checked in.`,
      409,
      "ALREADY_CHECKED_IN",
      { bookingId: booking._id.toString(), seatNumber: booking.seatNumber }
    );
  }
  if (booking.status !== "confirmed") {
    throw createError(`This booking is ${booking.status} and cannot board.`, 409, "TICKET_INVALID");
  }

  const { validFrom, validUntil } = ticketWindow(trip.departureAt);
  if (now < validFrom || now > validUntil) {
    throw createError(
      `This ticket is valid from ${toKarachiTime(validFrom)} to ${toKarachiTime(validUntil)} only.`,
      409,
      "TICKET_EXPIRED"
    );
  }

  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, trip: trip._id, status: "confirmed" },
    { $set: { status: "checked-in", checkedInAt: now, checkedInBy: userId } },
    { returnDocument: "after" }
  ).populate("passenger", "fullName").lean();
  if (!updated) {
    const latest = await Booking.findById(booking._id).select("status").lean();
    if (latest?.status === "checked-in") {
      throw createError("This passenger is already checked in.", 409, "ALREADY_CHECKED_IN", { bookingId: booking._id.toString(), seatNumber: booking.seatNumber });
    }
    throw createError("This booking was just changed. Refresh and try again.", 409, "TICKET_INVALID");
  }
  return { booking: toRosterEntry(updated) };
};

const recordScan = (entry) => BoardingScan.create(entry).catch(() => {
  // The audit entry must never change the check-in result.
});

export const checkInPassenger = async (userId, tripId, input, now = new Date()) => {
  const profile = await driverProfileOf(userId);
  const trip = await findDriverTrip(profile._id, tripId);
  const scan = { trip: trip._id, driver: userId, booking: null, method: input.ticket !== undefined ? "qr" : "roster", scannedAt: now };
  try {
    const result = await validateAndCheckIn(profile, trip, userId, input, now, scan);
    await recordScan({ ...scan, result: "accepted" });
    return result;
  } catch (error) {
    await recordScan({ ...scan, booking: mongoose.isObjectIdOrHexString(scan.booking) ? scan.booking : null, result: "rejected", code: error.code || "ERROR" });
    throw error;
  }
};

// Closes boarding and departs: unchecked confirmed bookings become no-show.
export const startTrip = async (userId, tripId, now = new Date()) => {
  const profile = await driverProfileOf(userId);
  const trip = await findDriverTrip(profile._id, tripId);
  if (trip.tripStatus !== "boarding") {
    throw createError(trip.tripStatus === "scheduled" ? "Start boarding first." : `This trip is already ${trip.tripStatus}.`, 409, "TRIP_CHANGED");
  }

  let noShows = 0;
  await mongoose.connection.transaction(async (session) => {
    const updated = await Trip.findOneAndUpdate(
      { _id: trip._id, driver: profile._id, tripStatus: "boarding" },
      { $set: { tripStatus: "in-progress", boardingClosedAt: now, startedAt: now } },
      { session, returnDocument: "after" }
    );
    if (!updated) throw stateChanged();
    const result = await Booking.updateMany(
      { trip: trip._id, status: "confirmed" },
      { $set: { status: "no-show", noShowAt: now } },
      { session }
    );
    noShows = result.modifiedCount;
  });
  // Live GPS sharing starts now (4.17 Step 3).
  publishTripStatus(tripId, "in-progress");
  return { ...(await getDriverTrip(userId, tripId, now)), noShows };
};

export const completeTrip = async (userId, tripId, now = new Date()) => {
  const profile = await driverProfileOf(userId);
  const trip = await findDriverTrip(profile._id, tripId);
  if (trip.tripStatus !== "in-progress") {
    throw createError(
      ["scheduled", "boarding"].includes(trip.tripStatus) ? "Start the trip before completing it." : `This trip is already ${trip.tripStatus}.`,
      409,
      "TRIP_CHANGED"
    );
  }

  let completedBookings = 0;
  await mongoose.connection.transaction(async (session) => {
    const updated = await Trip.findOneAndUpdate(
      { _id: trip._id, driver: profile._id, tripStatus: "in-progress" },
      { $set: { tripStatus: "completed", completedAt: now } },
      { session, returnDocument: "after" }
    );
    if (!updated) throw stateChanged();
    const result = await Booking.updateMany(
      { trip: trip._id, status: "checked-in" },
      { $set: { status: "completed", completedAt: now } },
      { session }
    );
    completedBookings = result.modifiedCount;
  });
  // Live tracking stops and the trip's channel closes (REQ-132, REQ-228).
  await endTripTracking(tripId, "completed", now);
  return { ...(await getDriverTrip(userId, tripId, now)), completedBookings };
};
