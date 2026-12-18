import mongoose from "mongoose";

import Vehicle from "./models/vehicle.model.js";
import DriverProfile from "../driver/models/driver.model.js";
import User from "../auth/models/user.model.js";
import { createError } from "../../utils/app-error.js";
import { normalizePlateNumber } from "./validators/vehicle.validation.js";
import { getVehicleCapacity } from "../../utils/constants.js";
import VehicleVerificationReview from "./models/vehicle-verification-review.model.js";

const pagination = (page, limit, total) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
});

export const toVehicleDto = (vehicle, driverProfile = null) => {
  const driverUser = driverProfile?.user;
  const driverId = driverProfile?._id?.toString?.()
    || vehicle.driver?._id?.toString?.()
    || (typeof vehicle.driver?.toString === "function" ? vehicle.driver.toString() : null);
  return {
    id: vehicle._id.toString(),
    plateNumber: vehicle.plateNumber,
    make: vehicle.make,
    model: vehicle.model,
    year: vehicle.year,
    color: vehicle.color,
    type: vehicle.type,
    seatingCapacity: vehicle.seatingCapacity,
    verificationStatus: vehicle.verificationStatus,
    rejectionReason: vehicle.rejectionReason,
    verifiedBy: vehicle.verifiedBy?.toString?.() || null,
    verifiedAt: vehicle.verifiedAt,
    isActive: vehicle.isActive,
    driver: driverId,
    driverProfile: driverProfile ? {
      id: driverProfile._id.toString(),
      fullName: driverUser?.fullName || null,
      email: driverUser?.email || null,
      phone: driverUser?.phone || null,
      verificationStatus: driverProfile.verificationStatus,
    } : null,
    createdAt: vehicle.createdAt,
    updatedAt: vehicle.updatedAt,
  };
};

export const getDriverVehicle = async userId => {
  const user = await User.findOne({ _id: userId, role: "driver", status: "active" }).select("_id");
  if (!user) throw createError("Driver not found.", 404);
  const profile = await DriverProfile.findOne({ user: userId });
  if (!profile) throw createError("Driver profile not found.", 404);
  const vehicle = await Vehicle.findOne({ driver: profile._id }).populate("driver");
  if (!vehicle) {
    return { vehicle: null, embeddedVehicle: profile.vehicle };
  }
  return { vehicle: toVehicleDto(vehicle, profile), embeddedVehicle: profile.vehicle };
};

export const createAdminVehicle = async ({ driverProfileId, input }) => {
  if (!mongoose.isObjectIdOrHexString(driverProfileId)) throw createError("Invalid driver identifier.", 400);
  const profile = await DriverProfile.findById(driverProfileId).populate("user", "fullName email phone status");
  if (!profile) throw createError("Driver not found.", 404);
  if (profile.user?.status !== "active") throw createError("The assigned driver must have an active account.", 409);
  const existing = await Vehicle.findOne({ driver: profile._id });
  if (existing) throw createError("This driver already has an assigned vehicle.", 409);
  const seatingCapacity = getVehicleCapacity(input.type);
  if (!seatingCapacity) throw createError("Unsupported vehicle type.", 400);
  if (input.seatingCapacity !== undefined &&
      input.seatingCapacity !== seatingCapacity) {
    throw createError("Seating capacity conflicts with the selected vehicle type.", 400);
  }
  try {
    const plateNumber = normalizePlateNumber(input.plateNumber);
    const [vehicle] = await Vehicle.create([{
      driver: profile._id,
      ...input,
      seatingCapacity,
      plateNumber,
    }]);
    await DriverProfile.updateOne(
      { _id: profile._id },
      { $set: { vehicle: { type: input.type, make: input.make, model: input.model, year: input.year, color: input.color, plateNumber, seatingCapacity } } }
    );
    return toVehicleDto(vehicle, profile);
  } catch (error) {
    if (error?.code === 11000) throw createError("This vehicle registration number is already in use.", 409);
    throw error;
  }
};

export const listVehicles = async ({ verificationStatus, isActive, type, search, page, limit }) => {
  const filter = {};
  if (type) filter.type = type;
  if (verificationStatus) filter.verificationStatus = verificationStatus;
  if (isActive !== undefined) filter.isActive = isActive;
  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { plateNumber: { $regex: escaped, $options: "i" } },
      { make: { $regex: escaped, $options: "i" } },
      { model: { $regex: escaped, $options: "i" } },
      { color: { $regex: escaped, $options: "i" } },
    ];
  }
  const [vehicles, total] = await Promise.all([
    Vehicle.find(filter).populate({
      path: "driver",
      populate: { path: "user", select: "fullName email phone status" },
    }).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
    Vehicle.countDocuments(filter),
  ]);
  return {
    vehicles: vehicles.map(vehicle => toVehicleDto(vehicle, vehicle.driver)),
    pagination: pagination(page, limit, total),
  };
};

export const getVehicle = async vehicleId => {
  if (!mongoose.isObjectIdOrHexString(vehicleId)) throw createError("Invalid vehicle identifier.", 400);
  const vehicle = await Vehicle.findById(vehicleId).populate({
    path: "driver",
    populate: { path: "user", select: "fullName email phone status" },
  });
  if (!vehicle) throw createError("Vehicle not found.", 404);
  return toVehicleDto(vehicle, vehicle.driver);
};

export const createOrUpdateVehicleForDriver = async ({ driverProfileId, input, session }) => {
  const plateNumber = normalizePlateNumber(input.plateNumber);
  const seatingCapacity = getVehicleCapacity(input.type);
  if (!seatingCapacity) throw createError("Unsupported vehicle type.", 400);
  if (input.seatingCapacity !== undefined &&
      input.seatingCapacity !== seatingCapacity) {
    throw createError("Seating capacity conflicts with the selected vehicle type.", 400);
  }
  const existing = await Vehicle.findOneAndUpdate(
    { driver: driverProfileId },
    {
      $set: {
        ...input,
        seatingCapacity,
        plateNumber,
        verificationStatus: "pending",
        rejectionReason: null,
        verifiedBy: null,
        verifiedAt: null,
      },
    },
    { session, upsert: false, returnDocument: "after", runValidators: true }
  );
  if (existing) return existing;
  const [created] = await Vehicle.create([{
    driver: driverProfileId,
    ...input,
    seatingCapacity,
    plateNumber,
  }], { session });
  return created;
};

export const updateVehicle = async (vehicleId, input) => {
  if (!mongoose.isObjectIdOrHexString(vehicleId)) throw createError("Invalid vehicle identifier.", 400);
  const current = await Vehicle.findById(vehicleId).select("type seatingCapacity");
  if (!current) throw createError("Vehicle not found.", 404);
  const updates = { ...input };
  if (updates.plateNumber !== undefined) updates.plateNumber = normalizePlateNumber(updates.plateNumber);
  const targetType = updates.type || current.type;
  const capacity = getVehicleCapacity(targetType);
  if (!capacity) throw createError("Unsupported vehicle type.", 400);
  if (updates.seatingCapacity !== undefined &&
      updates.seatingCapacity !== capacity) {
    throw createError("Seating capacity conflicts with the selected vehicle type.", 400);
  }
  if (updates.type !== undefined) {
    if (!capacity) throw createError("Unsupported vehicle type.", 400);
  }
  updates.seatingCapacity = capacity;
  const vehicle = await Vehicle.findByIdAndUpdate(
    vehicleId,
    {
      $set: {
        ...updates,
        verificationStatus: "pending",
        rejectionReason: null,
        verifiedBy: null,
        verifiedAt: null,
      },
    },
    { returnDocument: "after", runValidators: true }
  ).populate({ path: "driver", populate: { path: "user", select: "fullName email phone status" } });
  if (!vehicle) throw createError("Vehicle not found.", 404);
  if (vehicle.driver) {
    await DriverProfile.updateOne(
      { _id: vehicle.driver._id || vehicle.driver },
      { $set: { vehicle: {
        type: vehicle.type,
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        color: vehicle.color,
        plateNumber: vehicle.plateNumber,
        seatingCapacity: vehicle.seatingCapacity,
      } } }
    );
  }
  return toVehicleDto(vehicle, vehicle.driver);
};

export const decideVehicle = async (vehicleId, adminId, input) => {
  if (!mongoose.isObjectIdOrHexString(vehicleId)) throw createError("Invalid vehicle identifier.", 400);
  const now = new Date();
  const vehicle = await Vehicle.findOneAndUpdate(
    { _id: vehicleId, verificationStatus: "pending" },
    {
      $set: {
        verificationStatus: input.status,
        rejectionReason: input.status === "rejected" ? input.reason : null,
        verifiedBy: adminId,
        verifiedAt: now,
      },
    },
    { returnDocument: "after", runValidators: true }
  ).populate({ path: "driver", populate: { path: "user", select: "fullName email phone status" } });
  if (!vehicle) {
    if (await Vehicle.exists({ _id: vehicleId })) throw createError("Vehicle verification has already been decided.", 409);
    throw createError("Vehicle not found.", 404);
  }
  await VehicleVerificationReview.create({
    vehicle: vehicle._id,
    admin: adminId,
    decision: input.status,
    reason: input.status === "rejected" ? input.reason : null,
  });
  return toVehicleDto(vehicle, vehicle.driver);
};

export const setVehicleActive = async (vehicleId, isActive) => {
  if (!mongoose.isObjectIdOrHexString(vehicleId)) throw createError("Invalid vehicle identifier.", 400);
  const vehicle = await Vehicle.findByIdAndUpdate(
    vehicleId,
    { $set: { isActive } },
    { returnDocument: "after", runValidators: true }
  ).populate({ path: "driver", populate: { path: "user", select: "fullName email phone status" } });
  if (!vehicle) throw createError("Vehicle not found.", 404);
  return toVehicleDto(vehicle, vehicle.driver);
};
