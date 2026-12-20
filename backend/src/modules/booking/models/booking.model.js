import { randomBytes } from "node:crypto";
import mongoose from "mongoose";

import { MAX_TRIP_SEATS } from "../../transport/models/trip.model.js";

// Secret part of a QR boarding ticket (SRS 4.32): 128 random bits, so a
// ticket cannot be guessed from the booking id. Never sent to admins or drivers.
export const newTicketCode = () => randomBytes(16).toString("hex");

// A passenger's seat reservation on a trip (SRS 4.6, 4.29, 4.30).
//
// Lifecycle (4.30): confirmed -> checked-in -> completed
//                   confirmed -> cancelled | no-show
// Only the booking engine changes status, through allowed transitions.

export const BOOKING_STATUSES = Object.freeze(["confirmed", "checked-in", "completed", "cancelled", "no-show"]);

// Bookings that hold a seat on the trip.
export const ACTIVE_BOOKING_STATUSES = Object.freeze(["confirmed", "checked-in"]);

export const BOOKING_TRANSITIONS = Object.freeze({
  confirmed: ["checked-in", "cancelled", "no-show"],
  "checked-in": ["completed", "cancelled"], // cancelled only through trip cancellation (REQ-206)
  completed: [],
  cancelled: [],
  "no-show": [],
});

export const canTransition = (from, to) => (BOOKING_TRANSITIONS[from] || []).includes(to);

const stopSnapshotSchema = new mongoose.Schema({
  stop: { type: mongoose.Schema.Types.ObjectId, ref: "Stop", required: true },
  stopName: { type: String, required: true, trim: true },
  stopOrder: { type: Number, required: true, min: 1 },
}, { _id: false });

const bookingSchema = new mongoose.Schema(
  {
    passenger: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    trip: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", required: true, immutable: true },
    route: { type: mongoose.Schema.Types.ObjectId, ref: "Route", required: true, immutable: true },

    // Snapshot of the trip at booking time, for history and sorting.
    tripDate: { type: String, required: true },
    departureAt: { type: Date, required: true },
    fareAmount: { type: Number, required: true, min: 0 },

    seatNumber: {
      type: Number,
      required: true,
      min: 1,
      max: MAX_TRIP_SEATS,
      validate: { validator: Number.isSafeInteger, message: "Seat number must be a whole number." },
    },
    pickupStop: { type: stopSnapshotSchema, required: true },
    dropoffStop: { type: stopSnapshotSchema, required: true },

    status: { type: String, enum: BOOKING_STATUSES, required: true, default: "confirmed" },

    // REQ-196: the client's key for this booking request; a retry with the
    // same key returns this booking instead of creating another.
    idempotencyKey: { type: String, required: true, trim: true, minlength: 8, maxlength: 100, immutable: true },

    // QR ticket secret (4.32). Bookings made before Phase 4 get one on first read.
    ticketCode: { type: String, default: newTicketCode },

    checkedInAt: { type: Date, default: null },
    // Driver (User) who checked the passenger in.
    checkedInBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    completedAt: { type: Date, default: null },
    // Set when boarding closed without a check-in (4.30).
    noShowAt: { type: Date, default: null },

    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    cancelledByRole: { type: String, enum: ["passenger", "admin", "system", null], default: null },
    cancellationReason: { type: String, trim: true, maxlength: 300, default: null },
    // REQ-204: true once this booking's seat was given back to the trip.
    seatReleased: { type: Boolean, default: false },
  },
  { timestamps: true, versionKey: false }
);

bookingSchema.pre("validate", function () {
  if (this.pickupStop && this.dropoffStop && this.pickupStop.stopOrder >= this.dropoffStop.stopOrder) {
    this.invalidate("dropoffStop", "Drop-off must come after pickup on the route.");
  }
  if (this.status === "cancelled" && !this.cancelledAt) {
    this.invalidate("cancelledAt", "Cancellation time is required for a cancelled booking.");
  }
});

const ACTIVE = { status: { $in: [...ACTIVE_BOOKING_STATUSES] } };

// REQ-195 / no double-booking: one active booking per seat on a trip.
bookingSchema.index({ trip: 1, seatNumber: 1 }, { unique: true, partialFilterExpression: ACTIVE, name: "one_active_booking_per_seat" });
// REQ-197 / REQ-048: one active booking per passenger on a trip.
bookingSchema.index({ trip: 1, passenger: 1 }, { unique: true, partialFilterExpression: ACTIVE, name: "one_active_booking_per_passenger" });
// REQ-196: idempotency key unique per passenger.
bookingSchema.index({ passenger: 1, idempotencyKey: 1 }, { unique: true, name: "one_booking_per_request_key" });

bookingSchema.index({ passenger: 1, departureAt: -1 });
bookingSchema.index({ trip: 1, status: 1 });

const Booking = mongoose.model("Booking", bookingSchema);

export default Booking;
