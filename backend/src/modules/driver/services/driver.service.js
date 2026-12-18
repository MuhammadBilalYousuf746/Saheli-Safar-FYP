import AdminNotification from "../../admin/models/admin-notification.model.js";

import User from "../../auth/models/user.model.js";
import DriverProfile from "../models/driver.model.js";
import { createError } from "../../../utils/app-error.js";
import { completeDriverProfileSchema } from "../validators/driver.validation.js";
import { createOrUpdateVehicleForDriver } from "../../vehicle/vehicle.service.js";
import Vehicle from "../../vehicle/models/vehicle.model.js";

import { completeOnboarding, toAuthUser } from "../../auth/services/auth.service.js";

// Driver profile fields that are safe to return to clients.
export const toDriverProfile = (profile) => ({
  cnic: profile.cnic,
  licenseNumber: profile.licenseNumber,
  vehicle: profile.vehicle,
  verificationStatus: profile.verificationStatus,
  rejectionReason: profile.rejectionReason,
  verifiedAt: profile.verifiedAt,
});

// STEP 3: Complete driver profile after email OTP verification.
// The driver account becomes active, but the driver must be
// approved by an admin (verificationStatus) before offering rides.
export const completeDriverProfile = async ({
  userId,
  ...input
}) => {
  // Validate and normalize profile information.
  const data = completeDriverProfileSchema.parse(input);

  await AdminNotification.init();
  const result = await completeOnboarding({
    userId,
    role: "driver",
    password: data.password,
    duplicateMessages: {
      cnic: "This CNIC is already registered.",
      licenseNumber: "This driving license is already registered.",
      "vehicle.plateNumber": "This vehicle is already registered.",
    },
    createProfile: async (user, session) => {
      const [profile] = await DriverProfile.create(
        [
          {
            user: user._id,
            cnic: data.cnic,
            licenseNumber: data.licenseNumber,
            vehicle: data.vehicle,
          },
        ],
        { session }
      );

      await createOrUpdateVehicleForDriver({
        driverProfileId: profile._id,
        input: {
          ...data.vehicle,
          seatingCapacity: data.vehicle.seatingCapacity,
        },
        session,
      });

      await AdminNotification.updateOne({ _id: 'driver:' + profile._id }, { $setOnInsert: { type: "driver_verification", entity: user._id, readBy: [] } }, { session, upsert: true });
      return profile;
    },
  });

  return {
    message:
      "Driver profile submitted successfully. Your account is awaiting admin verification.",
    accessToken: result.accessToken,
    expiresInSeconds: result.expiresInSeconds,
    user: {
      ...toAuthUser(result.user),
      ...toDriverProfile(result.profile),
    },
  };
};

// GET current driver account and profile.
export const getDriverProfile = async (userId) => {
  const [user, profile] = await Promise.all([
    User.findById(userId),
    DriverProfile.findOne({ user: userId }),
  ]);

  if (!user || !profile) {
    throw createError("Driver profile not found.", 404);
  }

  const vehicleRecord = await Vehicle.findOne({ driver: profile._id });
  return {
    ...toAuthUser(user),
    ...toDriverProfile(profile),
    vehicleRecord: vehicleRecord ? {
      id: vehicleRecord._id.toString(),
      plateNumber: vehicleRecord.plateNumber,
      make: vehicleRecord.make,
      model: vehicleRecord.model,
      year: vehicleRecord.year,
      color: vehicleRecord.color,
      type: vehicleRecord.type,
      seatingCapacity: vehicleRecord.seatingCapacity,
      verificationStatus: vehicleRecord.verificationStatus,
      rejectionReason: vehicleRecord.rejectionReason,
      verifiedAt: vehicleRecord.verifiedAt,
      isActive: vehicleRecord.isActive,
    } : null,
    createdAt: user.createdAt,
  };
};
