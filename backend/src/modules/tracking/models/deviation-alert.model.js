import mongoose from "mongoose";

// Route-deviation log (SRS 4.34 REQ-233, 4.27 REQ-185). One alert per
// continuing deviation (REQ-231); it ends when the vehicle is back on route
// or the trip ends.
const deviationAlertSchema = new mongoose.Schema(
  {
    trip: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", required: true },
    route: { type: mongoose.Schema.Types.ObjectId, ref: "Route", required: true },
    driver: { type: mongoose.Schema.Types.ObjectId, ref: "DriverProfile", default: null },
    startedAt: { type: Date, required: true }, // first off-route location
    raisedAt: { type: Date, required: true }, // when the duration threshold passed
    distanceMeters: { type: Number, required: true, min: 0 },
    maxDistanceMeters: { type: Number, required: true, min: 0 },
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    endedAt: { type: Date, default: null },
    endReason: { type: String, enum: ["back_on_route", "trip_ended", null], default: null },
    acknowledgedAt: { type: Date, default: null },
    acknowledgedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, versionKey: false }
);

deviationAlertSchema.index({ raisedAt: -1 });
deviationAlertSchema.index({ trip: 1, endedAt: 1 });

const DeviationAlert = mongoose.model("DeviationAlert", deviationAlertSchema);

export default DeviationAlert;
