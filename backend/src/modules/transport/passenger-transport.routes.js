import { Router } from "express";

import { requireAuth } from "../auth/auth.middleware.js";
import { passengerRouteListQuerySchema, passengerRouteQuerySchema } from "./validators/transport.validation.js";
import { getPassengerRoute, getPassengerTrip, listPassengerRoutes } from "./services/passenger-transport.service.js";

// Passenger discovery of published routes, schedules, fares and seats
// (SRS 4.5). Any logged-in passenger, verified or not: verification gates
// booking (REQ-040), not browsing. Read-only.
// Mounted at /api/passenger/transport.

const handle = (fn) => async (req, res, next) => {
  try {
    // Seat availability must be current on every refresh (4.5 Step 4).
    res.set("Cache-Control", "no-store");
    res.json({ success: true, ...(await fn(req)) });
  } catch (error) {
    next(error);
  }
};

export function createPassengerTransportRoutes() {
  const router = Router();
  router.use(requireAuth("passenger"));

  router.get("/routes", handle(async (req) => listPassengerRoutes(passengerRouteListQuerySchema.parse(req.query))));
  router.get("/routes/:routeId", handle(async (req) => getPassengerRoute(req.params.routeId, passengerRouteQuerySchema.parse(req.query))));
  router.get("/trips/:tripId", handle(async (req) => ({ trip: await getPassengerTrip(req.params.tripId, { passengerId: req.user.id }) })));

  return router;
}
