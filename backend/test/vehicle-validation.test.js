import test from "node:test";
import assert from "node:assert/strict";

import { VEHICLE_TYPES, VEHICLE_CAPACITY, getVehicleCapacity } from "../src/utils/constants.js";
import {
  normalizePlateNumber,
  vehicleInputSchema,
  updateVehicleSchema,
  vehicleDecisionSchema,
  vehicleListQuerySchema,
} from "../src/modules/vehicle/validators/vehicle.validation.js";
import { completeDriverProfileSchema } from "../src/modules/driver/validators/driver.validation.js";

test("supports exactly Suzuki, Hiace and Coaster", () => {
  assert.deepEqual(VEHICLE_TYPES, ["suzuki", "hiace", "coaster"]);
});

test("normalizes vehicle plate number", () => {
  assert.equal(normalizePlateNumber(" lea  1234 "), "LEA 1234");
});

test("automatically assigns Suzuki capacity 6", () => {
  const vehicle = vehicleInputSchema.parse({
    plateNumber: "LEA-1234", make: "Suzuki", model: "Every",
    year: 2024, color: "White", type: "suzuki",
  });
  assert.equal(vehicle.seatingCapacity, 6);
});

test("automatically assigns Hiace capacity 10", () => {
  const vehicle = vehicleInputSchema.parse({
    plateNumber: "LEA-1235", make: "Toyota", model: "Hiace",
    year: 2024, color: "White", type: "hiace",
  });
  assert.equal(vehicle.seatingCapacity, 10);
});

test("automatically assigns Coaster capacity 22", () => {
  const vehicle = vehicleInputSchema.parse({
    plateNumber: "LEA-1236", make: "Toyota", model: "Coaster",
    year: 2024, color: "White", type: "coaster",
  });
  assert.equal(vehicle.seatingCapacity, 22);
});

test("rejects capacity conflicts for all fixed vehicle types", () => {
  for (const [type, capacity] of [["suzuki", 10], ["hiace", 22], ["coaster", 40]]) {
    assert.throws(() => vehicleInputSchema.parse({
      plateNumber: "LEA-1237", make: "Toyota", model: "Test",
      year: 2024, color: "White", type, seatingCapacity: capacity,
    }));
  }
});

test("rejects zero, negative and unsupported capacities", () => {
  assert.throws(() => vehicleInputSchema.parse({
    plateNumber: "LEA-1238", make: "Toyota", model: "Test",
    year: 2024, color: "White", type: "suzuki", seatingCapacity: 0,
  }));
  assert.throws(() => vehicleInputSchema.parse({
    plateNumber: "LEA-1239", make: "Toyota", model: "Test",
    year: 2024, color: "White", type: "hiace", seatingCapacity: -1,
  }));
});

test("rejects legacy and unsupported categories", () => {
  for (const type of ["car", "bike", "rickshaw", "bus", "minibus", "mini_van", "passenger_van"]) {
    assert.throws(() => vehicleInputSchema.parse({
      plateNumber: "LEGACY-1", make: "Legacy", model: "Legacy",
      year: 2024, color: "White", type,
    }));
  }
});

test("type change derives a new capacity", () => {
  assert.equal(getVehicleCapacity("suzuki"), 6);
  assert.equal(getVehicleCapacity("hiace"), 10);
  assert.equal(getVehicleCapacity("coaster"), 22);
});

test("updates reject capacity conflicts for the selected type", () => {
  assert.throws(() => updateVehicleSchema.parse({ type: "suzuki", seatingCapacity: 10 }));
  assert.doesNotThrow(() => updateVehicleSchema.parse({ type: "suzuki", seatingCapacity: 6 }));
});

test("requires a rejection reason", () => {
  assert.throws(() => vehicleDecisionSchema.parse({ status: "rejected" }));
  assert.doesNotThrow(() => vehicleDecisionSchema.parse({ status: "rejected", reason: "Document missing" }));
});

test("parses vehicle list filters", () => {
  const query = vehicleListQuerySchema.parse({
    type: "coaster",
    verificationStatus: "pending",
    isActive: "true",
    page: "2",
    limit: "10",
  });
  assert.equal(query.type, "coaster");
  assert.equal(query.isActive, true);
});

test("driver onboarding derives and validates fixed capacity", () => {
  const input = {
    password: "StrongPass1",
    confirmPassword: "StrongPass1",
    cnic: "35202-1234567-1",
    licenseNumber: "LHR-12345",
    vehicle: {
      type: "hiace",
      make: "Toyota",
      model: "Hiace",
      color: "White",
      year: "2024",
      plateNumber: "LEA-9876",
    },
  };
  const result = completeDriverProfileSchema.parse(input);
  assert.equal(result.vehicle.seatingCapacity, VEHICLE_CAPACITY.hiace);
});

test("rejects conflicting capacity in driver onboarding", () => {
  assert.throws(() => completeDriverProfileSchema.parse({
    password: "StrongPass1",
    confirmPassword: "StrongPass1",
    cnic: "35202-1234567-1",
    licenseNumber: "LHR-12345",
    vehicle: {
      type: "coaster",
      make: "Toyota",
      model: "Coaster",
      color: "White",
      year: "2024",
      plateNumber: "LEA-9876",
      seatingCapacity: 10,
    },
  }));
});
