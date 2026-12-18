import { z } from "zod";

import { VEHICLE_TYPES, VEHICLE_CAPACITY } from "../../../utils/constants.js";

const platePattern = /^[A-Z0-9 -]{2,15}$/;

export const normalizePlateNumber = value =>
  String(value || "").trim().replace(/\s+/g, " ").toUpperCase();

export const vehicleInputSchema = z
  .object({
    plateNumber: z.string().trim().transform(normalizePlateNumber).pipe(z.string().regex(platePattern, "Enter a valid vehicle registration number.")),
    make: z.string().trim().min(2).max(40),
    model: z.string().trim().min(1).max(40),
    year: z.coerce.number().int().min(1980).max(new Date().getFullYear() + 1),
    color: z.string().trim().min(2).max(30),
    type: z.enum(VEHICLE_TYPES),
    seatingCapacity: z.union([z.number(), z.string().regex(/^[0-9]+$/).transform(Number)]).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.seatingCapacity !== undefined && data.seatingCapacity !== VEHICLE_CAPACITY[data.type]) {
      ctx.addIssue({ code: "custom", path: ["seatingCapacity"], message: `Seating capacity must be ${VEHICLE_CAPACITY[data.type]} for ${data.type}.` });
    }
  })
  .transform(data => ({ ...data, seatingCapacity: VEHICLE_CAPACITY[data.type] }));

export const updateVehicleSchema = z
  .object({
    plateNumber: z.string().trim().transform(normalizePlateNumber).pipe(z.string().regex(platePattern, "Enter a valid vehicle registration number.")).optional(),
    make: z.string().trim().min(2).max(40).optional(),
    model: z.string().trim().min(1).max(40).optional(),
    year: z.coerce.number().int().min(1980).max(new Date().getFullYear() + 1).optional(),
    color: z.string().trim().min(2).max(30).optional(),
    type: z.enum(VEHICLE_TYPES).optional(),
    seatingCapacity: z.union([z.number(), z.string().regex(/^[0-9]+$/).transform(Number)]).optional(),
  })
  .strict()
  .refine(data => Object.keys(data).length > 0, {
    message: "Provide at least one vehicle field.",
  })
  .superRefine((data, ctx) => {
    if (data.seatingCapacity !== undefined &&
        data.type !== undefined &&
        data.seatingCapacity !== VEHICLE_CAPACITY[data.type]) {
      ctx.addIssue({
        code: "custom",
        path: ["seatingCapacity"],
        message: `Seating capacity must be ${VEHICLE_CAPACITY[data.type]} for ${data.type}.`,
      });
    }
  });

export const adminCreateVehicleSchema = z
  .object({
    driverProfileId: z.string().regex(/^[a-f0-9]{24}$/i, "Invalid driver identifier."),
    plateNumber: z.string().trim().transform(normalizePlateNumber).pipe(z.string().regex(platePattern, "Enter a valid vehicle registration number.")),
    make: z.string().trim().min(2).max(40),
    model: z.string().trim().min(1).max(40),
    year: z.coerce.number().int().min(1980).max(new Date().getFullYear() + 1),
    color: z.string().trim().min(2).max(30),
    type: z.enum(VEHICLE_TYPES),
    seatingCapacity: z.union([z.number(), z.string().regex(/^[0-9]+$/).transform(Number)]).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.seatingCapacity !== undefined && data.seatingCapacity !== VEHICLE_CAPACITY[data.type]) {
      ctx.addIssue({ code: "custom", path: ["seatingCapacity"], message: `Seating capacity must be ${VEHICLE_CAPACITY[data.type]} for ${data.type}.` });
    }
  })
  .transform(data => ({ ...data, seatingCapacity: VEHICLE_CAPACITY[data.type] }));

export const vehicleActiveSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export const vehicleDecisionSchema = z
  .object({
    status: z.enum(["approved", "rejected"]),
    reason: z.string().trim().min(2).max(300).optional(),
  })
  .strict()
  .refine(data => data.status !== "rejected" || Boolean(data.reason), {
    message: "A rejection reason is required.",
    path: ["reason"],
  });

export const vehicleListQuerySchema = z
  .object({
    type: z.enum(VEHICLE_TYPES).optional(),
    verificationStatus: z.enum(["pending", "approved", "rejected"]).optional(),
    isActive: z.enum(["true", "false"]).transform(value => value === "true").optional(),
    search: z.string().trim().max(100).regex(/^[^\u0000-\u001f\u007f]*$/, "Search must not contain control characters").optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
