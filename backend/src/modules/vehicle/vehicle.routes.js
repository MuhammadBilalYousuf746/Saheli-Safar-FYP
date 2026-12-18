import { Router } from "express";

import { requireAuth, requireAdminPermission } from "../auth/auth.middleware.js";
import {
  adminCreateVehicleSchema,
  updateVehicleSchema,
  vehicleDecisionSchema,
  vehicleListQuerySchema,
  vehicleActiveSchema,
} from "./validators/vehicle.validation.js";
import {
  createAdminVehicle,
  decideVehicle,
  getDriverVehicle,
  getVehicle,
  listVehicles,
  setVehicleActive,
  updateVehicle,
} from "./vehicle.service.js";

export function createVehicleRoutes() {
  const router = Router();

  router.get("/me", requireAuth("driver"), async (req, res, next) => {
    try {
      res.json({ success: true, ...await getDriverVehicle(req.user.id) });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

export function createAdminVehicleRoutes() {
  const router = Router();
  router.use(requireAuth("admin"), requireAdminPermission("manageAdmins"));

  router.get("/", async (req, res, next) => {
    try {
      const query = vehicleListQuerySchema.parse(req.query);
      res.json({ success: true, ...await listVehicles(query) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const payload = adminCreateVehicleSchema.parse(req.body);
      const { driverProfileId, ...input } = payload;
      res.status(201).json({
        success: true,
        message: "Vehicle created successfully.",
        vehicle: await createAdminVehicle({ driverProfileId, input }),
      });
    } catch (error) {
      next(error);
    }
  });

  router.get("/:vehicleId", async (req, res, next) => {
    try {
      res.json({ success: true, vehicle: await getVehicle(req.params.vehicleId) });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:vehicleId", async (req, res, next) => {
    try {
      const payload = updateVehicleSchema.parse(req.body);
      res.json({
        success: true,
        message: "Vehicle updated successfully.",
        vehicle: await updateVehicle(req.params.vehicleId, payload),
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:vehicleId/verification", async (req, res, next) => {
    try {
      const payload = vehicleDecisionSchema.parse(req.body);
      res.json({
        success: true,
        message: `Vehicle ${payload.status} successfully.`,
        vehicle: await decideVehicle(req.params.vehicleId, req.user.id, payload),
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/:vehicleId/status", async (req, res, next) => {
    try {
      const payload = vehicleActiveSchema.parse(req.body);
      res.json({
        success: true,
        message: payload.isActive ? "Vehicle activated successfully." : "Vehicle deactivated successfully.",
        vehicle: await setVehicleActive(req.params.vehicleId, payload.isActive),
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
