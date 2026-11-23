import mongoose from "mongoose";

const tripSchema = new mongoose.Schema(
  {
    // Route is reached through Schedule.route, matching the ERD.
    schedule: { type: mongoose.Schema.Types.ObjectId, ref: "Schedule", required: true },
    // Nullable until assignment. Driver approval must be checked by a future service.
    driver: { type: mongoose.Schema.Types.ObjectId, ref: "DriverProfile", default: null },
    // Vehicle reference deferred: the backend has only DriverProfile.vehicle,
    // without an independent Vehicle model or vehicle approval status.
    // Local calendar date in Asia/Karachi; departure time comes from Schedule.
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
    fareAmount: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isFinite, message: "Fare must be finite." },
    },
    totalSeats: {
      type: Number,
      required: true,
      min: 1,
      validate: { validator: Number.isSafeInteger, message: "Total seats must be a positive safe integer." },
    },
    availableSeats: {
      type: Number,
      required: true,
      min: 0,
      default: function () { return this.totalSeats; },
      validate: {
        validator: function (value) {
          return Number.isSafeInteger(value) && value <= this.totalSeats;
        },
        message: "Available seats must be an integer between zero and total seats.",
      },
    },
    isOpenForBooking: { type: Boolean, required: true, default: false },
    // SRS REQ-208 literals; transitions and their side effects are not implemented.
    tripStatus: {
      type: String,
      required: true,
      enum: ["scheduled", "boarding", "in-progress", "completed", "cancelled"],
      default: "scheduled",
    },
    startedAt: { type: Date, default: null },
    completedAt: {
      type: Date,
      default: null,
      validate: {
        validator: function (value) {
          return !value || !this.startedAt || value >= this.startedAt;
        },
        message: "Completion time must not precede start time.",
      },
    },
  },
  { timestamps: true, versionKey: false }
);

tripSchema.index({ schedule: 1, tripDate: 1 });
tripSchema.index({ driver: 1, tripDate: 1 });
tripSchema.index({ tripStatus: 1, isOpenForBooking: 1, tripDate: 1 });

const Trip = mongoose.model("Trip", tripSchema);

export default Trip;
