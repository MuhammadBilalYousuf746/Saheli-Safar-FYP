import mongoose from "mongoose";

import { VEHICLE_TYPES, VEHICLE_CAPACITY, getVehicleCapacity } from "../../../utils/constants.js";

const vehicleSchema = new mongoose.Schema(
  {
    driver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DriverProfile",
      required: true,
      index: true,
    },
    plateNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      minlength: 2,
      maxlength: 15,
      match: /^[A-Z0-9 -]+$/,
    },
    make: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 40,
    },
    model: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 40,
    },
    year: {
      type: Number,
      required: true,
      min: 1980,
      max: new Date().getFullYear() + 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "Manufacturing year must be a safe integer.",
      },
    },
    color: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 30,
    },
    type: {
      type: String,
      required: true,
      enum: VEHICLE_TYPES,
    },
    seatingCapacity: {
      type: Number,
      required: true,
      validate: {
        validator: function (value) {
          // In update validators (findOneAndUpdate with runValidators) "this"
          // is the Query, not the document: read the type being set instead.
          const type = this instanceof mongoose.Query
            ? (this.getUpdate()?.$set?.type ?? this.getUpdate()?.type)
            : this.type;
          // An update that does not change the type cannot be checked here;
          // the vehicle service derives the capacity from the stored type.
          if (type === undefined && this instanceof mongoose.Query) return Number.isSafeInteger(value);
          return Number.isSafeInteger(value) && value === getVehicleCapacity(type);
        },
        message: "Seating capacity must match the fixed capacity of the selected vehicle type.",
      },
    },
    verificationStatus: {
      type: String,
      required: true,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: null,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true,
      index: true,
    },
  },
  { timestamps: true, versionKey: false }
);

vehicleSchema.index({ plateNumber: 1 }, { unique: true });
vehicleSchema.index({ driver: 1, isActive: 1 });
vehicleSchema.index({ verificationStatus: 1, isActive: 1, createdAt: -1 });

vehicleSchema.pre("validate", function () {
  if (VEHICLE_TYPES.includes(this.type)) {
    this.seatingCapacity = VEHICLE_CAPACITY[this.type];
  }
});

const Vehicle = mongoose.model("Vehicle", vehicleSchema);

export default Vehicle;
