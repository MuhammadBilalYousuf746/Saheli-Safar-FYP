import mongoose from "mongoose";

const vehicleVerificationReviewSchema = new mongoose.Schema(
  {
    vehicle: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Vehicle",
      required: true,
      index: true,
    },
    admin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    decision: {
      type: String,
      enum: ["approved", "rejected"],
      required: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: null,
    },
  },
  { timestamps: true, versionKey: false }
);

vehicleVerificationReviewSchema.index({ vehicle: 1, createdAt: -1 });

export default mongoose.model(
  "VehicleVerificationReview",
  vehicleVerificationReviewSchema
);
