import mongoose from "mongoose";

// Timestamped location history of a trip (SRS 4.19 REQ-131, 4.33 REQ-227).
// Kept for 24 hours (4.33 scope note), then removed by MongoDB's TTL monitor.
export const LOCATION_RETENTION_SECONDS = 24 * 60 * 60;

const tripLocationSchema = new mongoose.Schema(
  {
    trip: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", required: true },
    driver: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    accuracy: { type: Number, min: 0, default: null },
    speed: { type: Number, min: 0, default: null },
    heading: { type: Number, min: 0, max: 360, default: null },
    // Device time of the fix, and server time it arrived.
    recordedAt: { type: Date, required: true },
    receivedAt: { type: Date, required: true },
  },
  { versionKey: false }
);

tripLocationSchema.index({ trip: 1, recordedAt: 1 });
tripLocationSchema.index({ receivedAt: 1 }, { expireAfterSeconds: LOCATION_RETENTION_SECONDS });

const TripLocation = mongoose.model("TripLocation", tripLocationSchema);

export default TripLocation;
