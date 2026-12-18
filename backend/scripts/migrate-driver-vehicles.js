import "dotenv/config";
import mongoose from "mongoose";

import { connectDB } from "../src/config/db.js";
import DriverProfile from "../src/modules/driver/models/driver.model.js";
import Vehicle from "../src/modules/vehicle/models/vehicle.model.js";
import { VEHICLE_TYPES, VEHICLE_CAPACITY } from "../src/utils/constants.js";

const dryRun = process.argv.includes("--dry-run");

await connectDB();

const cursor = DriverProfile.find({}).cursor();
let created = 0;
let skipped = 0;
let alreadyMigrated = 0;
let invalid = 0;
const unsupportedLegacyCategories = [];
const capacityMismatches = [];
const supportedReady = [];
const independentMismatch = [];

const independentCursor = Vehicle.find({}).cursor();
for (let vehicle = await independentCursor.next(); vehicle; vehicle = await independentCursor.next()) {
  if (!VEHICLE_TYPES.includes(vehicle.type)) {
    unsupportedLegacyCategories.push({
      independentVehicleId: String(vehicle._id),
      legacyType: vehicle.type,
    });
  } else if (vehicle.seatingCapacity !== VEHICLE_CAPACITY[vehicle.type]) {
    independentMismatch.push({
      independentVehicleId: String(vehicle._id),
      vehicleType: vehicle.type,
      existingCapacity: vehicle.seatingCapacity,
      fixedCapacity: VEHICLE_CAPACITY[vehicle.type],
    });
  }
}

for (let profile = await cursor.next(); profile; profile = await cursor.next()) {
  const existing = await Vehicle.exists({ driver: profile._id });
  if (existing) {
    alreadyMigrated++;
    continue;
  }

  const vehicle = profile.vehicle;
  if (vehicle?.type && !VEHICLE_TYPES.includes(vehicle.type)) {
    unsupportedLegacyCategories.push({
      driverProfileId: String(profile._id),
      legacyType: vehicle.type,
    });
    skipped++;
    continue;
  }
  if (vehicle?.type && Number.isSafeInteger(vehicle.seatingCapacity) &&
      vehicle.seatingCapacity !== VEHICLE_CAPACITY[vehicle.type]) {
    capacityMismatches.push({
      driverProfileId: String(profile._id),
      vehicleType: vehicle.type,
      existingCapacity: vehicle.seatingCapacity,
      fixedCapacity: VEHICLE_CAPACITY[vehicle.type],
    });
    skipped++;
    continue;
  }
  if (!vehicle || !vehicle.plateNumber || !vehicle.make || !vehicle.model ||
      !vehicle.type || !vehicle.color || !vehicle.year) {
    skipped++;
    continue;
  }
  supportedReady.push({
    driverProfileId: String(profile._id),
    vehicleType: vehicle.type,
    capacity: VEHICLE_CAPACITY[vehicle.type],
  });

  if (dryRun) {
    created++;
    continue;
  }

  try {
    await Vehicle.create({
      driver: profile._id,
      plateNumber: String(vehicle.plateNumber).trim().toUpperCase(),
      make: vehicle.make,
      model: vehicle.model,
      year: vehicle.year,
      color: vehicle.color,
      type: vehicle.type,
      seatingCapacity: VEHICLE_CAPACITY[vehicle.type],
      verificationStatus: profile.verificationStatus === "approved" ? "approved"
        : profile.verificationStatus === "rejected" ? "rejected" : "pending",
      rejectionReason: profile.rejectionReason || null,
      verifiedBy: profile.verifiedBy || null,
      verifiedAt: profile.verifiedAt || null,
      isActive: true,
    });
    created++;
  } catch (error) {
    invalid++;
  }
}

console.log(JSON.stringify({
  dryRun,
  created,
  skipped,
  alreadyMigrated,
  invalid,
  supportedReady,
  unsupportedLegacyCategories,
  capacityMismatches,
  independentMismatch,
}, null, 2));
await mongoose.disconnect();
