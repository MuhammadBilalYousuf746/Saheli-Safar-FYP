import { Router } from "express";

import { requireAuth } from "../auth/auth.middleware.js";
import {
  adminBookingListSchema,
  createBookingSchema,
  passengerBookingListSchema,
} from "./validators/booking.validation.js";
import {
  createBooking,
  getAdminBooking,
  getBookingOptions,
  getPassengerBooking,
  listAdminBookings,
  listPassengerBookings,
} from "./services/booking.service.js";

const handle = (fn) => async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    const { status = 200, ...body } = await fn(req);
    res.status(status).json({ success: true, ...body });
  } catch (error) {
    next(error);
  }
};

// Passenger bookings (SRS 4.6). Mounted at /api/passenger/bookings.
// Cancellation (4.7) is FYP-II scope and is not exposed.
export function createPassengerBookingRoutes() {
  const router = Router();
  router.use(requireAuth("passenger"));

  router.get("/", handle(async (req) => listPassengerBookings(req.user.id, passengerBookingListSchema.parse(req.query))));
  router.get("/options/:tripId", handle(async (req) => getBookingOptions(req.user.id, req.params.tripId)));
  router.post("/", handle(async (req) => {
    const { booking, created } = await createBooking(req.user.id, createBookingSchema.parse(req.body));
    // 201 for a new booking; 200 with the same booking for a repeated request.
    return { status: created ? 201 : 200, message: created ? "Seat booked." : "This booking was already made.", booking, created };
  }));
  router.get("/:bookingId", handle(async (req) => ({ booking: await getPassengerBooking(req.user.id, req.params.bookingId) })));

  return router;
}

// Admin booking view (SRS 4.25). Mounted at /api/admin/bookings.
// Admin cancellation is FYP-II scope and is not exposed.
export function createAdminBookingRoutes() {
  const router = Router();
  router.use(requireAuth("admin"));

  router.get("/", handle(async (req) => listAdminBookings(adminBookingListSchema.parse(req.query))));
  router.get("/:bookingId", handle(async (req) => ({ booking: await getAdminBooking(req.params.bookingId) })));

  return router;
}
