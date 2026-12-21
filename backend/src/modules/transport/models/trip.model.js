import mongoose from "mongoose";

import { VEHICLE_CAPACITY } from "../../../utils/constants.js";

// Largest fixed vehicle capacity (Coaster). The service must set totalSeats
// from the assigned vehicle's seatingCapacity; this is only an upper bound.
export const MAX_TRIP_SEATS = Math.max(...Object.values(VEHICLE_CAPACITY));

export const TRIP_STATUSES = Object.freeze([
  "scheduled",
  "boarding",
  "in-progress",
  "completed",
  "cancelled",
]);

// Trips that still occupy their schedule/date slot (everything but cancelled).
const SLOT_HOLDING_STATUSES = TRIP_STATUSES.filter((status) => status !== "cancelled");

// Statuses that require an assigned driver and vehicle (REQ-112, REQ-164).
const OPERATING_STATUSES = ["boarding", "in-progress", "completed"];

const karachiDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Karachi",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// "YYYY-MM-DD" calendar date of an instant in Asia/Karachi.
export const toKarachiDate = (date) => karachiDateFormatter.format(date);

const positiveInteger = (field) => ({
  validator: Number.isSafeInteger,
  message: `${field} must be a whole number.`,
});

const tripSchema = new mongoose.Schema(
  {
    schedule: { type: mongoose.Schema.Types.ObjectId, ref: "Schedule", required: true },

    // Snapshot of Schedule.route taken when the trip is created, so editing
    // a schedule never silently moves trips that already have bookings
    // (SRS 4.24 Alternate Flow C).
    route: { type: mongoose.Schema.Types.ObjectId, ref: "Route", required: true },

    // Exact scheduled departure instant (snapshot of tripDate + Schedule.departureTime
    // in Asia/Karachi). Used for QR validity (4.32), ETA and ordering.
    departureAt: { type: Date, required: true },

    // departureAt + the route's estimated duration, taken at creation.
    // Defines the time window used for driver/vehicle availability.
    expectedArrivalAt: { type: Date, default: null },

    // Local calendar date in Asia/Karachi; must match departureAt.
    tripDate: {
      type: String,
      required: true,
      validate: {
        validator: (value) => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
          const date = new Date(`${value}T00:00:00.000Z`);
          return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
        },
        message: "Trip date must be a valid YYYY-MM-DD calendar date in Asia/Karachi.",
      },
    },

    // Assignment (REQ-164 / REQ-165). Approval of both must be checked by the
    // service at assignment time; a model cannot read other collections.
    driver: { type: mongoose.Schema.Types.ObjectId, ref: "DriverProfile", default: null },
    vehicle: { type: mongoose.Schema.Types.ObjectId, ref: "Vehicle", default: null },

    // Copied from Schedule.fareAmount at creation; editable per trip (REQ-163).
    // Whole Pakistani rupees; payment is out of scope (BR-11).
    fareAmount: {
      type: Number,
      required: true,
      min: 0,
      validate: positiveInteger("Fare"),
    },

    totalSeats: {
      type: Number,
      required: true,
      min: 1,
      max: MAX_TRIP_SEATS,
      validate: positiveInteger("Total seats"),
    },

    // Fast availability count for discovery (REQ-035). Seat-level uniqueness
    // belongs to the Booking model ({ trip, seatNumber } unique for active
    // bookings). The booking engine must decrement atomically with
    // { availableSeats: { $gt: 0 }, isOpenForBooking: true, tripStatus: "scheduled" }
    // in the filter, because $inc does not run validators.
    availableSeats: {
      type: Number,
      required: true,
      min: 0,
      max: MAX_TRIP_SEATS,
      default: function () { return this.totalSeats; },
      validate: positiveInteger("Available seats"),
    },

    isOpenForBooking: { type: Boolean, required: true, default: false },

    // REQ-208 literals. Transitions are enforced by the trip lifecycle
    // service (REQ-209 / REQ-210); this model enforces consistent fields.
    tripStatus: {
      type: String,
      required: true,
      enum: TRIP_STATUSES,
      default: "scheduled",
    },

    boardingStartedAt: { type: Date, default: null },
    // Boarding closure turns unchecked Confirmed bookings into No-show (4.30)
    // and invalidates remaining QR tickets (4.32).
    boardingClosedAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },

    // Latest driver location while the trip is active (SRS 4.33); the full
    // history is in TripLocation. Written only by the tracking service.
    lastLocation: {
      type: new mongoose.Schema({
        latitude: { type: Number, required: true, min: -90, max: 90 },
        longitude: { type: Number, required: true, min: -180, max: 180 },
        accuracy: { type: Number, default: null },
        speed: { type: Number, default: null },
        heading: { type: Number, default: null },
        recordedAt: { type: Date, required: true },
        receivedAt: { type: Date, required: true },
      }, { _id: false }),
      default: null,
    },
    // Route-deviation state (4.34) and whether viewers were told the
    // location went stale (4.33 REQ-226).
    offRouteSince: { type: Date, default: null },
    activeDeviationAlert: { type: mongoose.Schema.Types.ObjectId, ref: "DeviationAlert", default: null },
    staleNotified: { type: Boolean, default: false },

    // Cancellation record (REQ-167, 4.25 "recorded reason").
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, trim: true, maxlength: 300, default: null },
  },
  { timestamps: true, versionKey: false }
);

// Cross-field rules. These run on create() and save(); query updates
// (updateOne / findOneAndUpdate) skip them, so lifecycle changes must go
// through the trip service using save() or equivalent conditional filters.
tripSchema.pre("validate", function () {
  const fail = (path, message) => this.invalidate(path, message);

  if (Number.isSafeInteger(this.availableSeats) && Number.isSafeInteger(this.totalSeats) &&
      this.availableSeats > this.totalSeats) {
    fail("availableSeats", "Available seats must not exceed total seats.");
  }

  if (this.departureAt instanceof Date && Number.isFinite(this.departureAt.getTime()) &&
      typeof this.tripDate === "string" && toKarachiDate(this.departureAt) !== this.tripDate) {
    fail("departureAt", "Departure time must fall on the trip date in Asia/Karachi.");
  }

  if (this.expectedArrivalAt instanceof Date && this.departureAt instanceof Date &&
      this.expectedArrivalAt <= this.departureAt) {
    fail("expectedArrivalAt", "Expected arrival must be after departure.");
  }

  // REQ-041: only a scheduled trip can be open for booking.
  if (this.isOpenForBooking && this.tripStatus !== "scheduled") {
    fail("isOpenForBooking", "Only a scheduled trip can be open for booking.");
  }

  if (OPERATING_STATUSES.includes(this.tripStatus)) {
    if (!this.driver) fail("driver", "An operating trip requires an assigned driver.");
    if (!this.vehicle) fail("vehicle", "An operating trip requires an assigned vehicle.");
    if (!this.boardingStartedAt) fail("boardingStartedAt", "Boarding start time is required once boarding begins.");
  }

  if (["in-progress", "completed"].includes(this.tripStatus)) {
    if (!this.startedAt) fail("startedAt", "Start time is required once the trip is in progress.");
    if (!this.boardingClosedAt) fail("boardingClosedAt", "Boarding must be closed before the trip starts.");
  }

  if (this.tripStatus === "completed" && !this.completedAt) {
    fail("completedAt", "Completion time is required for a completed trip.");
  }

  if (this.tripStatus === "cancelled") {
    if (!this.cancelledAt) fail("cancelledAt", "Cancellation time is required for a cancelled trip.");
    if (!this.cancellationReason) fail("cancellationReason", "A cancellation reason is required.");
  } else if (this.cancelledAt || this.cancelledBy || this.cancellationReason) {
    fail("cancelledAt", "Only a cancelled trip may carry cancellation details.");
  }

  // Timestamps must follow the lifecycle order.
  const ordered = [
    ["boardingStartedAt", this.boardingStartedAt],
    ["boardingClosedAt", this.boardingClosedAt],
    ["startedAt", this.startedAt],
    ["completedAt", this.completedAt],
  ].filter(([, value]) => value instanceof Date);
  for (let i = 1; i < ordered.length; i += 1) {
    if (ordered[i][1] < ordered[i - 1][1]) {
      fail(ordered[i][0], `${ordered[i][0]} must not precede ${ordered[i - 1][0]}.`);
    }
  }
});

// One live trip per schedule and date; a cancelled trip frees the slot.
// Partial indexes with $in require MongoDB 6.0+ (Atlas default).
tripSchema.index(
  { schedule: 1, tripDate: 1 },
  { unique: true, partialFilterExpression: { tripStatus: { $in: SLOT_HOLDING_STATUSES } } }
);
tripSchema.index({ driver: 1, departureAt: 1 });
tripSchema.index({ vehicle: 1, departureAt: 1 });
tripSchema.index({ route: 1, departureAt: 1 });
tripSchema.index({ tripStatus: 1, isOpenForBooking: 1, departureAt: 1 });

const Trip = mongoose.model("Trip", tripSchema);

export default Trip;
