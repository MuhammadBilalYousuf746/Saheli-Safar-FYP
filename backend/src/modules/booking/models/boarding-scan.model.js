import mongoose from "mongoose";

// Every QR / roster check-in attempt, accepted or rejected (SRS 4.18, 4.32
// Alternate Flow B: "rejects the scan and records the rejection"). The
// boarding record itself is the booking's checkedInAt / checkedInBy.
const boardingScanSchema = new mongoose.Schema(
  {
    trip: { type: mongoose.Schema.Types.ObjectId, ref: "Trip", required: true },
    driver: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
    method: { type: String, enum: ["qr", "roster"], required: true },
    result: { type: String, enum: ["accepted", "rejected"], required: true },
    code: { type: String, default: null },
    scannedAt: { type: Date, required: true },
  },
  { versionKey: false }
);

boardingScanSchema.index({ trip: 1, scannedAt: -1 });

const BoardingScan = mongoose.model("BoardingScan", boardingScanSchema);

export default BoardingScan;
