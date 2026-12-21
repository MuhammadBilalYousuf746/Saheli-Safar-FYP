import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../auth/auth.middleware.js";
import {
  acknowledgeDeviationAlert,
  getTrackingSnapshot,
  listActiveTrips,
  listDeviationAlerts,
  recordDriverLocations,
} from "./tracking.service.js";

// Live tracking REST endpoints (SRS 4.10, 4.19, 4.27, 4.33). Live updates
// themselves are pushed over Socket.io (socket.js); these give the current
// snapshot and accept driver locations (HTTP keeps working from a phone's
// background location task).

const fix = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100000).nullable().optional(),
  speed: z.number().min(-1).max(100).nullable().optional(),
  heading: z.number().min(-1).max(360).nullable().optional(),
  recordedAt: z.union([z.number().int().positive(), z.iso.datetime({ offset: true })]).optional(),
}).strict();

const locationBodySchema = z.object({
  locations: z.array(fix).min(1, "Send at least one location.").max(30, "Send at most 30 locations at once."),
}).strict();

const alertListSchema = z.object({
  tripId: z.string().trim().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

const handle = (fn) => async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json({ success: true, ...(await fn(req)) });
  } catch (error) {
    next(error);
  }
};

const viewer = (req) => ({ id: req.user.id, role: req.user.role });

// /api/driver/trips/:tripId/location (driver) and /:tripId/tracking.
export function createDriverTrackingRoutes() {
  const router = Router();
  router.use(requireAuth("driver"));
  router.post("/:tripId/location", handle((req) => recordDriverLocations(req.user.id, req.params.tripId, locationBodySchema.parse(req.body || {}).locations)));
  router.get("/:tripId/tracking", handle((req) => getTrackingSnapshot(req.params.tripId, viewer(req))));
  return router;
}

// /api/passenger/tracking/:tripId
export function createPassengerTrackingRoutes() {
  const router = Router();
  router.use(requireAuth("passenger"));
  router.get("/:tripId", handle((req) => getTrackingSnapshot(req.params.tripId, viewer(req))));
  return router;
}

// /api/admin/tracking (REQ-182 – REQ-188)
export function createAdminTrackingRoutes() {
  const router = Router();
  router.use(requireAuth("admin"));
  router.get("/active", handle(() => listActiveTrips()));
  router.get("/trips/:tripId", handle((req) => getTrackingSnapshot(req.params.tripId, viewer(req))));
  router.get("/alerts", handle((req) => listDeviationAlerts(alertListSchema.parse(req.query))));
  router.post("/alerts/:alertId/acknowledge", handle((req) => acknowledgeDeviationAlert(req.params.alertId, req.user.id)));
  return router;
}
