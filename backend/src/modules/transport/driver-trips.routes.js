import { Router } from "express";
import { z } from "zod";

import { requireAuth } from "../auth/auth.middleware.js";
import {
  checkInPassenger,
  completeTrip,
  getDriverTrip,
  listDriverTrips,
  startBoarding,
  startTrip,
} from "./services/trip-lifecycle.service.js";

// Driver trip operations (SRS 4.16 – 4.18, 4.31, 4.32).
// Mounted at /api/driver/trips. A driver sees and operates only her own trips.

const driverTripListSchema = z.object({
  scope: z.enum(["upcoming", "past"]).default("upcoming"),
}).strict();

const checkInSchema = z.object({
  ticket: z.string().trim().min(1, "Scan a ticket.").max(200, "This QR code is not a Saheli Safar ticket.").optional(),
  bookingId: z.string().trim().max(40).optional(),
}).strict().refine((data) => (data.ticket === undefined) !== (data.bookingId === undefined), {
  message: "Send either a scanned ticket or a booking.",
  path: ["ticket"],
});

const handle = (fn) => async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json({ success: true, ...(await fn(req)) });
  } catch (error) {
    next(error);
  }
};

export function createDriverTripRoutes() {
  const router = Router();
  router.use(requireAuth("driver"));

  router.get("/", handle((req) => listDriverTrips(req.user.id, driverTripListSchema.parse(req.query))));
  router.get("/:tripId", handle((req) => getDriverTrip(req.user.id, req.params.tripId)));

  router.post("/:tripId/boarding", handle(async (req) => ({
    message: "Boarding started. Booking is now closed.",
    ...(await startBoarding(req.user.id, req.params.tripId)),
  })));
  router.post("/:tripId/check-in", handle(async (req) => {
    const result = await checkInPassenger(req.user.id, req.params.tripId, checkInSchema.parse(req.body || {}));
    return { message: `${result.booking.passengerName} checked in, seat ${result.booking.seatNumber}.`, ...result };
  }));
  router.post("/:tripId/start", handle(async (req) => {
    const result = await startTrip(req.user.id, req.params.tripId);
    return { message: `Trip started. ${result.noShows} passenger(s) marked as no-show.`, ...result };
  }));
  router.post("/:tripId/complete", handle(async (req) => ({
    message: "Trip completed.",
    ...(await completeTrip(req.user.id, req.params.tripId)),
  })));

  return router;
}
