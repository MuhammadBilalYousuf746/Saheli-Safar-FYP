import * as Crypto from "expo-crypto";
import { apiRequest } from "../../../config/api";

// Passenger bookings (SRS 4.6, 4.7). Every call sends the signed-in
// passenger's token; the server only ever returns her own bookings.

const text = (value, fallback = "") => (typeof value === "string" ? value : fallback);
const num = (value, fallback = 0) => (Number.isFinite(value) ? value : fallback);

const ensureSuccess = (response) => {
  if (response?.success !== true) throw new Error("The booking information could not be read. Please retry.");
  return response;
};

// REQ-196: one key per booking attempt. A retry of the same attempt (e.g.
// after a network timeout) reuses it, so the server never books twice.
export const newBookingRequestKey = () => Crypto.randomUUID();

const parseStop = (stop) => ({ id: text(stop?.id), stopName: text(stop?.stopName, "Stop"), stopOrder: num(stop?.stopOrder) });

export const parseBooking = (booking) => ({
  id: text(booking?.id),
  status: text(booking?.status, "confirmed"),
  seatNumber: num(booking?.seatNumber),
  pickupStop: parseStop(booking?.pickupStop),
  dropoffStop: parseStop(booking?.dropoffStop),
  fareAmount: num(booking?.fareAmount),
  tripDate: text(booking?.tripDate),
  departureTime: text(booking?.departureTime),
  expectedArrivalTime: booking?.expectedArrivalTime ? text(booking.expectedArrivalTime) : null,
  route: { id: text(booking?.route?.id), routeName: text(booking?.route?.routeName, "Route") },
  trip: {
    id: text(booking?.trip?.id),
    tripStatus: booking?.trip?.tripStatus ? text(booking.trip.tripStatus) : null,
    cancellationReason: booking?.trip?.cancellationReason ? text(booking.trip.cancellationReason) : null,
  },
  vehicle: booking?.vehicle && typeof booking.vehicle.plateNumber === "string" ? {
    type: text(booking.vehicle.typeLabel),
    make: text(booking.vehicle.make),
    model: text(booking.vehicle.model),
    color: text(booking.vehicle.color),
    plateNumber: booking.vehicle.plateNumber,
  } : null,
  driver: booking?.driver?.fullName ? { fullName: text(booking.driver.fullName) } : null,
  canCancel: booking?.canCancel === true,
  // QR boarding ticket text (SRS 4.32); null once it can no longer be used.
  ticket: typeof booking?.ticket === "string" && booking.ticket.startsWith("SAHELI-TICKET:") ? booking.ticket : null,
  ticketValidFrom: booking?.ticketValidFrom ? text(booking.ticketValidFrom) : null,
  ticketValidUntil: booking?.ticketValidUntil ? text(booking.ticketValidUntil) : null,
  checkedInAt: booking?.checkedInAt ? text(booking.checkedInAt) : null,
  cancelledByRole: booking?.cancelledByRole ? text(booking.cancelledByRole) : null,
  cancellationReason: booking?.cancellationReason ? text(booking.cancellationReason) : null,
});

export async function getBookingOptions(tripId) {
  const response = ensureSuccess(await apiRequest(`/passenger/bookings/options/${encodeURIComponent(tripId)}`, { authenticated: true }));
  const trip = response.trip || {};
  return {
    trip: {
      id: text(trip.id),
      tripDate: text(trip.tripDate),
      departureTime: text(trip.departureTime),
      fareAmount: num(trip.fareAmount),
      totalSeats: num(trip.totalSeats),
      availableSeats: num(trip.availableSeats),
      tripStatus: text(trip.tripStatus),
      route: { id: text(trip.route?.id), routeName: text(trip.route?.routeName, "Route") },
    },
    stops: (Array.isArray(response.stops) ? response.stops : []).map(parseStop).filter((stop) => stop.id),
    seats: (Array.isArray(response.seats) ? response.seats : []).map((seat) => ({ seatNumber: num(seat.seatNumber), isAvailable: seat.isAvailable === true })),
    canBook: response.canBook === true,
    verificationStatus: text(response.verificationStatus, "not_submitted"),
    notBookableReason: response.notBookableReason ? text(response.notBookableReason) : null,
    existingBookingId: response.existingBookingId ? text(response.existingBookingId) : null,
  };
}

export async function createBooking({ tripId, seatNumber, pickupStopId, dropoffStopId, idempotencyKey }) {
  const response = ensureSuccess(await apiRequest("/passenger/bookings", {
    method: "POST",
    authenticated: true,
    body: { tripId, seatNumber, pickupStopId, dropoffStopId, idempotencyKey },
  }));
  return { booking: parseBooking(response.booking), created: response.created === true };
}

export async function listBookings(scope = "upcoming") {
  const response = ensureSuccess(await apiRequest(`/passenger/bookings?scope=${scope}`, { authenticated: true }));
  return (Array.isArray(response.bookings) ? response.bookings : []).map(parseBooking).filter((booking) => booking.id);
}

export async function getBooking(bookingId) {
  const response = ensureSuccess(await apiRequest(`/passenger/bookings/${encodeURIComponent(bookingId)}`, { authenticated: true }));
  return parseBooking(response.booking);
}

export async function cancelBooking(bookingId) {
  const response = ensureSuccess(await apiRequest(`/passenger/bookings/${encodeURIComponent(bookingId)}/cancel`, { method: "POST", authenticated: true, body: {} }));
  return parseBooking(response.booking);
}

export const BOOKING_STATUS = {
  confirmed: { label: "Confirmed", tone: "success" },
  "checked-in": { label: "Checked in", tone: "info" },
  completed: { label: "Completed", tone: "muted" },
  cancelled: { label: "Cancelled", tone: "error" },
  "no-show": { label: "Missed", tone: "warning" },
};
