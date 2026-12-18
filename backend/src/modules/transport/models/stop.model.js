import mongoose from "mongoose";

const stopSchema = new mongoose.Schema(
  {
    route: { type: mongoose.Schema.Types.ObjectId, ref: "Route", required: true },
    stopName: { type: String, required: true, trim: true },
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    // Stop positions are one-based within each route.
    stopOrder: {
      type: Number,
      required: true,
      min: 1,
      validate: { validator: Number.isSafeInteger, message: "Stop order must be a positive safe integer." },
    },
    // Stops are deactivated, never deleted, because bookings reference them
    // as pickup/drop-off points (REQ-042).
    status: { type: String, enum: ["active", "inactive"], required: true, default: "active" },
  },
  { timestamps: true, versionKey: false }
);

// Order is unique among a route's active stops only. Reordering must run in
// a transaction (or move stops through temporary orders) to avoid conflicts.
stopSchema.index(
  { route: 1, stopOrder: 1 },
  { unique: true, partialFilterExpression: { status: "active" } }
);

const Stop = mongoose.model("Stop", stopSchema);

export default Stop;
