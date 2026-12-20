import mongoose from "mongoose";

import Booking, { ACTIVE_BOOKING_STATUSES, canTransition, newTicketCode } from "../models/booking.model.js";
import { signTicket, ticketWindow } from "../ticket.js";
import User from "../../auth/models/user.model.js";
import PassengerProfile from "../../passenger/models/passenger.model.js";
import Route from "../../transport/models/route.model.js";
import Stop from "../../transport/models/stop.model.js";
import Trip from "../../transport/models/trip.model.js";
import { createError } from "../../../utils/app-error.js";
import { toKarachiTime } from "../../transport/transport-time.js";

// Booking engine (SRS 4.6, 4.7, 4.25, 4.29, 4.30).
//
// Guarantees:
//   - A seat is taken and its booking created in one MongoDB transaction
//     (REQ-194, REQ-199); a failure leaves neither.
//   - Trip.availableSeats is decremented only while > 0, so confirmed
//     bookings never exceed capacity, even under concurrent requests (REQ-195).
//   - Unique partial indexes stop two active bookings on one seat and two
//     active bookings by one passenger on one trip (REQ-048, REQ-197).
//   - A repeated request key returns the original booking (REQ-196).
//   - Cancelling changes status and returns the seat in one transaction, and
//     only a "confirmed" booking can be cancelled, so a seat is released at
//     most once (REQ-203, REQ-204, REQ-207).
//
// QR tickets (4.32) are shown while the booking can still board; the
// waitlist (4.9) comes later, so a full trip answers "no seats available".

const PASSENGER_CANCELLABLE_TRIP_STATUSES = ["scheduled"];
// A ticket is shown only while it can still be scanned (4.32).
const TICKET_TRIP_STATUSES = ["scheduled", "boarding"];

const assertId = (id, label, status = 404) => {
  if (!mongoose.isObjectIdOrHexString(id)) throw createError(`${label} not found.`, status);
};

const idOf = (value) => (value?._id || value)?.toString?.() || null;

const pagination = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });

const DUPLICATE_INDEX = (error, name) =>
  error?.code === 11000 && (error.keyPattern
    ? Object.keys(error.keyPattern).join(",") === name
    : String(error.message).includes(name));

// ---------- DTOs ----------

const stopDto = (stop) => ({ id: idOf(stop.stop), stopName: stop.stopName, stopOrder: stop.stopOrder });

// Whether the passenger may still cancel (REQ-051).
export const isPassengerCancellable = (booking, trip, now = new Date()) =>
  booking.status === "confirmed" &&
  PASSENGER_CANCELLABLE_TRIP_STATUSES.includes(trip?.tripStatus) &&
  (!trip?.departureAt || new Date(trip.departureAt) > now);

// The signed QR ticket and its validity window (4.8, 4.32), only while the
// booking can still board; otherwise no usable code is shown (REQ: 4.8 Alt A).
const passengerTicket = (booking, trip, departureAt) => {
  if (booking.status !== "confirmed" || !booking.ticketCode || !TICKET_TRIP_STATUSES.includes(trip?.tripStatus)) {
    return { ticket: null, ticketValidFrom: null, ticketValidUntil: null };
  }
  const { validFrom, validUntil } = ticketWindow(departureAt);
  return {
    ticket: signTicket({ bookingId: booking._id.toString(), tripId: idOf(booking.trip), ticketCode: booking.ticketCode }),
    ticketValidFrom: toKarachiTime(validFrom),
    ticketValidUntil: toKarachiTime(validUntil),
  };
};

export const toPassengerBookingDto = (booking, now = new Date()) => {
  const trip = booking.trip && booking.trip.tripStatus ? booking.trip : null;
  const route = booking.route && booking.route.routeName ? booking.route : null;
  const vehicle = trip?.vehicle && trip.vehicle.plateNumber ? trip.vehicle : null;
  const driver = trip?.driver && trip.driver.user ? trip.driver : null;
  const departureAt = trip?.departureAt || booking.departureAt;
  return {
    id: booking._id.toString(),
    status: booking.status,
    seatNumber: booking.seatNumber,
    pickupStop: stopDto(booking.pickupStop),
    dropoffStop: stopDto(booking.dropoffStop),
    fareAmount: booking.fareAmount,
    tripDate: trip?.tripDate || booking.tripDate,
    departureAt,
    departureTime: toKarachiTime(departureAt),
    expectedArrivalTime: trip?.expectedArrivalAt ? toKarachiTime(trip.expectedArrivalAt) : null,
    route: { id: idOf(booking.route), routeName: route?.routeName || "Route" },
    trip: {
      id: idOf(booking.trip),
      tripStatus: trip?.tripStatus || null,
      cancellationReason: trip?.tripStatus === "cancelled" ? trip.cancellationReason : null,
    },
    vehicle: vehicle ? { typeLabel: vehicle.type, make: vehicle.make, model: vehicle.model, color: vehicle.color, plateNumber: vehicle.plateNumber } : null,
    driver: driver ? { fullName: driver.user.fullName } : null,
    canCancel: isPassengerCancellable(booking, trip, now),
    ...passengerTicket(booking, trip, departureAt),
    checkedInAt: booking.checkedInAt || null,
    completedAt: booking.completedAt || null,
    noShowAt: booking.noShowAt || null,
    cancelledAt: booking.cancelledAt,
    cancelledByRole: booking.cancelledByRole,
    cancellationReason: booking.cancellationReason,
    createdAt: booking.createdAt,
  };
};

const toAdminBookingDto = (booking) => {
  const passenger = booking.passenger && booking.passenger.email !== undefined ? booking.passenger : null;
  const trip = booking.trip && booking.trip.tripStatus ? booking.trip : null;
  return {
    id: booking._id.toString(),
    status: booking.status,
    seatNumber: booking.seatNumber,
    pickupStop: stopDto(booking.pickupStop),
    dropoffStop: stopDto(booking.dropoffStop),
    fareAmount: booking.fareAmount,
    tripDate: booking.tripDate,
    departureAt: booking.departureAt,
    departureTime: toKarachiTime(booking.departureAt),
    passenger: passenger ? { id: idOf(passenger), fullName: passenger.fullName, phone: passenger.phone, email: passenger.email } : { id: idOf(booking.passenger) },
    route: { id: idOf(booking.route), routeName: booking.route?.routeName || null },
    trip: { id: idOf(booking.trip), tripStatus: trip?.tripStatus || null },
    canCancel: booking.status === "confirmed" && trip?.tripStatus === "scheduled",
    cancelledAt: booking.cancelledAt,
    cancelledByRole: booking.cancelledByRole,
    cancellationReason: booking.cancellationReason,
    createdAt: booking.createdAt,
  };
};

const populatePassengerBooking = (query) => query
  .populate("route", "routeName")
  .populate({
    path: "trip",
    select: "tripDate departureAt expectedArrivalAt tripStatus cancellationReason vehicle driver",
    populate: [
      { path: "vehicle", select: "plateNumber type make model color" },
      { path: "driver", select: "user", populate: { path: "user", select: "fullName" } },
    ],
  });

// ---------- Eligibility ----------

// REQ-040: only active passengers whose identity an administrator approved.
export const getBookingEligibility = async (passengerId) => {
  const [user, profile] = await Promise.all([
    User.findOne({ _id: passengerId, role: "passenger" }).select("status").lean(),
    PassengerProfile.findOne({ user: passengerId }).select("verificationStatus").lean(),
  ]);
  const verificationStatus = profile?.verificationStatus || "not_submitted";
  return {
    canBook: user?.status === "active" && verificationStatus === "approved",
    verificationStatus,
  };
};

const VERIFICATION_MESSAGES = {
  not_submitted: "Verify your identity before booking. Submit your CNIC and selfie from your profile.",
  pending_review: "Your identity verification is under review. You can book as soon as it is approved.",
  rejected: "Your identity verification was not approved. Submit it again from your profile to book.",
};

const assertCanBook = async (passengerId) => {
  const eligibility = await getBookingEligibility(passengerId);
  if (!eligibility.canBook) {
    throw createError(
      VERIFICATION_MESSAGES[eligibility.verificationStatus] || "Your account cannot book trips right now.",
      403,
      "VERIFICATION_REQUIRED",
      { verificationStatus: eligibility.verificationStatus }
    );
  }
};

// Why a trip cannot take a booking right now (REQ-041, REQ-049).
const notBookableReason = (trip, route, now) => {
  if (!trip) return "This trip is not available.";
  if (trip.tripStatus === "cancelled") return "This trip has been cancelled.";
  if (trip.tripStatus !== "scheduled") return "Boarding for this trip has already started, so it can no longer be booked.";
  if (new Date(trip.departureAt) <= now) return "This trip has already departed.";
  if (!trip.isOpenForBooking || route?.status !== "active") return "This trip is not open for booking right now.";
  return null;
};

// ---------- Booking options (seat map) ----------

// Seats, stops and eligibility for the booking screen (4.6 Step 1).
export const getBookingOptions = async (passengerId, tripId, now = new Date()) => {
  assertId(tripId, "Trip");
  const trip = await Trip.findById(tripId).lean();
  if (!trip) throw createError("Trip not found.", 404);
  const route = await Route.findById(trip.route).select("routeName status").lean();

  const [stops, taken, mine, eligibility] = await Promise.all([
    Stop.find({ route: trip.route, status: "active" }).sort({ stopOrder: 1 }).lean(),
    Booking.find({ trip: trip._id, status: { $in: ACTIVE_BOOKING_STATUSES } }).select("seatNumber").lean(),
    Booking.findOne({ trip: trip._id, passenger: passengerId, status: { $in: ACTIVE_BOOKING_STATUSES } }).select("_id seatNumber").lean(),
    getBookingEligibility(passengerId),
  ]);
  const takenSeats = new Set(taken.map((booking) => booking.seatNumber));
  const reason = notBookableReason(trip, route, now);

  return {
    trip: {
      id: trip._id.toString(),
      tripDate: trip.tripDate,
      departureTime: toKarachiTime(trip.departureAt),
      fareAmount: trip.fareAmount,
      totalSeats: trip.totalSeats,
      availableSeats: trip.availableSeats,
      tripStatus: trip.tripStatus,
      route: { id: idOf(trip.route), routeName: route?.routeName || "Route" },
    },
    stops: stops.map((stop) => ({ id: stop._id.toString(), stopName: stop.stopName, stopOrder: stop.stopOrder })),
    seats: Array.from({ length: trip.totalSeats }, (_, index) => ({
      seatNumber: index + 1,
      isAvailable: !takenSeats.has(index + 1),
    })),
    canBook: eligibility.canBook && !reason && !mine && trip.availableSeats > 0,
    verificationStatus: eligibility.verificationStatus,
    notBookableReason: reason,
    existingBookingId: mine ? mine._id.toString() : null,
  };
};

// ---------- Create (4.6, 4.29) ----------

const samePayload = (booking, { tripId, seatNumber, pickupStopId, dropoffStopId }) =>
  booking.trip.toString() === tripId &&
  booking.seatNumber === seatNumber &&
  booking.pickupStop.stop.toString() === pickupStopId &&
  booking.dropoffStop.stop.toString() === dropoffStopId;

const replay = async (passengerId, input) => {
  const existing = await Booking.findOne({ passenger: passengerId, idempotencyKey: input.idempotencyKey });
  if (!existing) return null;
  if (!samePayload(existing, input)) {
    throw createError("This booking request key was already used for a different booking. Start the booking again.", 422, "IDEMPOTENCY_KEY_REUSED");
  }
  return existing;
};

const resolveStops = async (trip, pickupStopId, dropoffStopId) => {
  if (pickupStopId === dropoffStopId) throw createError("Pickup and drop-off must be different stops.", 400);
  const ids = [pickupStopId, dropoffStopId];
  if (!ids.every((id) => mongoose.isObjectIdOrHexString(id))) throw createError("Choose pickup and drop-off stops on this route.", 400);
  const stops = await Stop.find({ _id: { $in: ids }, route: trip.route, status: "active" }).lean();
  const pickup = stops.find((stop) => stop._id.toString() === pickupStopId);
  const dropoff = stops.find((stop) => stop._id.toString() === dropoffStopId);
  if (!pickup || !dropoff) throw createError("Choose pickup and drop-off stops on this route.", 400);
  if (pickup.stopOrder >= dropoff.stopOrder) throw createError("Your drop-off stop must come after your pickup stop on this route.", 400);
  const snap = (stop) => ({ stop: stop._id, stopName: stop.stopName, stopOrder: stop.stopOrder });
  return { pickupStop: snap(pickup), dropoffStop: snap(dropoff) };
};

const activeBookingOf = (passengerId, tripId) =>
  Booking.findOne({ trip: tripId, passenger: passengerId, status: { $in: ACTIVE_BOOKING_STATUSES } }).select("_id").lean();

const alreadyBooked = (bookingId) => createError(
  "You already have a booking on this trip.",
  409,
  "ALREADY_BOOKED",
  { bookingId: bookingId.toString() }
);

// Returns { booking, created }: created=false when the same request was
// already processed (idempotent retry, REQ-196).
export const createBooking = async (passengerId, input, now = new Date()) => {
  const { tripId, seatNumber, idempotencyKey } = input;

  const previous = await replay(passengerId, input);
  if (previous) return { booking: await getPassengerBooking(passengerId, previous._id.toString(), now), created: false };

  await assertCanBook(passengerId);

  assertId(tripId, "Trip");
  const trip = await Trip.findById(tripId).lean();
  const route = trip ? await Route.findById(trip.route).select("status").lean() : null;
  const reason = notBookableReason(trip, route, now);
  if (reason) throw createError(reason, trip ? 409 : 404, trip ? "TRIP_NOT_BOOKABLE" : undefined);

  if (seatNumber > trip.totalSeats) throw createError(`Choose a seat from 1 to ${trip.totalSeats}.`, 400);
  const stops = await resolveStops(trip, input.pickupStopId, input.dropoffStopId);

  const existing = await activeBookingOf(passengerId, trip._id);
  if (existing) throw alreadyBooked(existing._id);

  let bookingId;
  try {
    bookingId = await mongoose.connection.transaction(async (session) => {
      // Take one seat only while the trip is still bookable and not full.
      const taken = await Trip.findOneAndUpdate(
        {
          _id: trip._id,
          tripStatus: "scheduled",
          isOpenForBooking: true,
          departureAt: { $gt: now },
          totalSeats: { $gte: seatNumber },
          availableSeats: { $gt: 0 },
        },
        { $inc: { availableSeats: -1 } },
        { session, returnDocument: "after", projection: { _id: 1, fareAmount: 1, departureAt: 1, tripDate: 1, route: 1 } }
      );
      if (!taken) {
        const latest = await Trip.findById(trip._id).session(session).lean();
        if (latest && latest.availableSeats === 0 && !notBookableReason(latest, route, now)) {
          throw createError("No seats are available on this trip. Another passenger took the last seat.", 409, "TRIP_FULL");
        }
        throw createError(notBookableReason(latest, route, now) || "This trip changed. Reload and try again.", 409, "TRIP_NOT_BOOKABLE");
      }

      const [booking] = await Booking.create([{
        passenger: passengerId,
        trip: taken._id,
        route: taken.route,
        tripDate: taken.tripDate,
        departureAt: taken.departureAt,
        fareAmount: taken.fareAmount,
        seatNumber,
        ...stops,
        status: "confirmed",
        idempotencyKey,
      }], { session });
      return booking._id;
    });
  } catch (error) {
    // The losing side of a race on a unique index (transaction rolled back).
    if (DUPLICATE_INDEX(error, "passenger,idempotencyKey")) {
      const winner = await replay(passengerId, input);
      if (winner) return { booking: await getPassengerBooking(passengerId, winner._id.toString(), now), created: false };
    }
    if (DUPLICATE_INDEX(error, "trip,passenger")) {
      const mine = await activeBookingOf(passengerId, trip._id);
      throw alreadyBooked(mine?._id || "");
    }
    if (DUPLICATE_INDEX(error, "trip,seatNumber")) {
      throw createError(`Seat ${seatNumber} was just taken by another passenger. Choose another seat.`, 409, "SEAT_TAKEN");
    }
    throw error;
  }

  return { booking: await getPassengerBooking(passengerId, bookingId.toString(), now), created: true };
};

// ---------- Read ----------

export const getPassengerBooking = async (passengerId, bookingId, now = new Date()) => {
  assertId(bookingId, "Booking");
  // REQ-059: a passenger only ever sees her own bookings.
  const booking = await populatePassengerBooking(Booking.findOne({ _id: bookingId, passenger: passengerId })).lean();
  if (!booking) throw createError("Booking not found.", 404);
  if (!booking.ticketCode && booking.status === "confirmed") {
    // Bookings made before QR tickets existed get their ticket now.
    const code = newTicketCode();
    await Booking.updateOne({ _id: booking._id, ticketCode: { $in: [null, ""] } }, { $set: { ticketCode: code } });
    booking.ticketCode = (await Booking.findById(booking._id).select("ticketCode").lean())?.ticketCode || null;
  }
  return toPassengerBookingDto(booking, now);
};

// REQ-050: current (confirmed / checked-in) and past bookings.
export const listPassengerBookings = async (passengerId, { scope = "upcoming", page = 1, limit = 20 } = {}, now = new Date()) => {
  const filter = { passenger: passengerId };
  if (scope === "upcoming") filter.status = { $in: ACTIVE_BOOKING_STATUSES };
  else filter.status = { $nin: ACTIVE_BOOKING_STATUSES };
  const sort = scope === "upcoming" ? { departureAt: 1 } : { departureAt: -1, createdAt: -1 };

  const [bookings, total] = await Promise.all([
    populatePassengerBooking(Booking.find(filter).sort(sort).skip((page - 1) * limit).limit(limit)).lean(),
    Booking.countDocuments(filter),
  ]);
  return { bookings: bookings.map((booking) => toPassengerBookingDto(booking, now)), pagination: pagination(page, limit, total) };
};

// ---------- Cancel (4.7, 4.25, 4.30) ----------

const cancellationRefusal = (booking, trip, { role, now }) => {
  if (booking.status === "cancelled") return "This booking is already cancelled.";
  if (booking.status === "checked-in") return "You have already boarded with this booking, so it can no longer be cancelled.";
  if (!canTransition(booking.status, "cancelled")) return `A ${booking.status} booking cannot be cancelled.`;
  if (!trip || trip.tripStatus === "cancelled") return "This trip was cancelled.";
  if (trip.tripStatus !== "scheduled") return "Boarding for this trip has started, so the booking can no longer be cancelled.";
  if (role === "passenger" && new Date(trip.departureAt) <= now) return "This trip has already departed.";
  return null;
};

// actor: { userId, role: "passenger" | "admin" }
export const cancelBooking = async (bookingId, actor, reason = null, now = new Date()) => {
  assertId(bookingId, "Booking");
  const ownFilter = actor.role === "passenger" ? { passenger: actor.userId } : {};

  await mongoose.connection.transaction(async (session) => {
    const booking = await Booking.findOne({ _id: bookingId, ...ownFilter }).session(session);
    if (!booking) throw createError("Booking not found.", 404);
    const trip = await Trip.findById(booking.trip).session(session).lean();

    const refusal = cancellationRefusal(booking, trip, { role: actor.role, now });
    if (refusal) throw createError(refusal, 409, "BOOKING_NOT_CANCELLABLE");

    // Status change and seat release together (REQ-207); the status filter
    // makes a second cancel of the same booking a no-op (REQ-204).
    const updated = await Booking.findOneAndUpdate(
      { _id: booking._id, status: "confirmed", seatReleased: false },
      {
        $set: {
          status: "cancelled",
          cancelledAt: now,
          cancelledBy: actor.userId,
          cancelledByRole: actor.role,
          cancellationReason: reason,
          seatReleased: true,
        },
      },
      { session, returnDocument: "after" }
    );
    if (!updated) throw createError("This booking was changed at the same time. Reload and try again.", 409, "BOOKING_NOT_CANCELLABLE");

    const released = await Trip.updateOne(
      { _id: booking.trip, tripStatus: "scheduled", $expr: { $lt: ["$availableSeats", "$totalSeats"] } },
      { $inc: { availableSeats: 1 } },
      { session }
    );
    if (released.modifiedCount !== 1) {
      throw createError("The seat could not be released. The booking was not cancelled; please try again.", 409, "BOOKING_NOT_CANCELLABLE");
    }
  });

  return actor.role === "passenger"
    ? getPassengerBooking(actor.userId, bookingId, now)
    : getAdminBooking(bookingId);
};

// REQ-206: cancelling a trip cancels its active bookings, inside the
// caller's transaction. Seats are not released: the trip no longer runs.
export const cancelTripBookings = async (tripId, { adminId, reason, now = new Date() }, session) => {
  const result = await Booking.updateMany(
    { trip: tripId, status: { $in: ACTIVE_BOOKING_STATUSES } },
    {
      $set: {
        status: "cancelled",
        cancelledAt: now,
        cancelledBy: adminId,
        cancelledByRole: "system",
        cancellationReason: `Trip cancelled: ${reason}`.slice(0, 300),
      },
    },
    { session }
  );
  return result.modifiedCount;
};

// Highest seat number held by an active booking (0 if none); a vehicle or
// seat change must keep every booked seat (Phase 1 assignment rules).
export const highestBookedSeat = async (tripId) => {
  const [top] = await Booking.find({ trip: tripId, status: { $in: ACTIVE_BOOKING_STATUSES } })
    .sort({ seatNumber: -1 }).limit(1).select("seatNumber").lean();
  return top?.seatNumber || 0;
};

// ---------- Admin (4.25) ----------

const populateAdminBooking = (query) => query
  .populate("passenger", "fullName phone email")
  .populate("route", "routeName")
  .populate("trip", "tripStatus");

export const getAdminBooking = async (bookingId) => {
  assertId(bookingId, "Booking");
  const booking = await populateAdminBooking(Booking.findById(bookingId)).lean();
  if (!booking) throw createError("Booking not found.", 404);
  return toAdminBookingDto(booking);
};

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// REQ-169, REQ-170: bookings with passenger, trip, points and status.
export const listAdminBookings = async ({ tripId, status, search, page = 1, limit = 25 }) => {
  const filter = {};
  if (tripId) {
    assertId(tripId, "Trip", 400);
    filter.trip = tripId;
  }
  if (status) filter.status = status;
  if (search) {
    const pattern = { $regex: escapeRegex(search), $options: "i" };
    const users = await User.find({ role: "passenger", $or: [{ fullName: pattern }, { email: pattern }, { phone: pattern }] }).select("_id").limit(200).lean();
    filter.passenger = { $in: users.map((user) => user._id) };
  }
  const sort = tripId ? { seatNumber: 1 } : { departureAt: -1, seatNumber: 1 };
  const [bookings, total] = await Promise.all([
    populateAdminBooking(Booking.find(filter).sort(sort).skip((page - 1) * limit).limit(limit)).lean(),
    Booking.countDocuments(filter),
  ]);
  return { bookings: bookings.map(toAdminBookingDto), pagination: pagination(page, limit, total) };
};
