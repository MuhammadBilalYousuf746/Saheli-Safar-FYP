import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../auth/auth.middleware.js";
import { recordDriverLocations } from "./tracking.service.js";

// Real-device GPS proof of concept (FYP-I, SRS 4.19): the driver app sends
// locations over HTTP, which keeps working from a phone's background
// location task.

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

const handle = (fn) => async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json({ success: true, ...(await fn(req)) });
  } catch (error) {
    next(error);
  }
};

// /api/driver/trips/:tripId/location
export function createDriverTrackingRoutes() {
  const router = Router();
  router.use(requireAuth("driver"));
  router.post("/:tripId/location", handle((req) => recordDriverLocations(req.user.id, req.params.tripId, locationBodySchema.parse(req.body || {}).locations)));
  return router;
}
