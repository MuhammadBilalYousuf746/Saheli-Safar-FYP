import { Router } from "express";

import { requireAuth } from "../auth/auth.middleware.js";
import {
  adminBookingListSchema,
  adminCancelBookingSchema,
  cancelBookingSchema,
  createBookingSchema,
  passengerBookingListSchema,
} from "./validators/booking.validation.js";
import {
  cancelBooking,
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

// Passenger bookings (SRS 4.6, 4.7). Mounted at /api/passenger/bookings.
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
  router.post("/:bookingId/cancel", handle(async (req) => {
    const { reason } = cancelBookingSchema.parse(req.body || {});
    return { message: "Booking cancelled. Your seat has been released.", booking: await cancelBooking(req.params.bookingId, { userId: req.user.id, role: "passenger" }, reason || null) };
  }));

  return router;
}

// Admin booking management (SRS 4.25). Mounted at /api/admin/bookings.
export function createAdminBookingRoutes() {
  const router = Router();
  router.use(requireAuth("admin"));

  router.get("/", handle(async (req) => listAdminBookings(adminBookingListSchema.parse(req.query))));
  router.get("/:bookingId", handle(async (req) => ({ booking: await getAdminBooking(req.params.bookingId) })));
  router.post("/:bookingId/cancel", handle(async (req) => {
    const { reason } = adminCancelBookingSchema.parse(req.body);
    return { message: "Booking cancelled and the seat released.", booking: await cancelBooking(req.params.bookingId, { userId: req.user.id, role: "admin" }, reason) };
  }));

  return router;
}
