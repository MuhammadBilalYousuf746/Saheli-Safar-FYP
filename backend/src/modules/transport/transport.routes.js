import { Router } from "express";

import { requireAuth } from "../auth/auth.middleware.js";
import {
  assignTripSchema,
  cancelTripSchema,
  createRouteSchema,
  createScheduleSchema,
  createStopSchema,
  generateTripsSchema,
  reorderStopsSchema,
  routeListQuerySchema,
  statusSchema,
  tripBookingSchema,
  tripListQuerySchema,
  updateRouteSchema,
  updateScheduleSchema,
  updateStopSchema,
  updateTripSchema,
} from "./validators/transport.validation.js";
import {
  addStop,
  createRoute,
  getRouteDetail,
  listRoutes,
  reorderStops,
  setRouteStatus,
  setStopStatus,
  updateRoute,
  updateStop,
} from "./services/route.service.js";
import {
  createSchedule,
  getSchedule,
  setScheduleStatus,
  updateSchedule,
} from "./services/schedule.service.js";
import {
  assignTrip,
  cancelTrip,
  generateTrips,
  getAssignmentOptions,
  getTrip,
  listTrips,
  setTripBooking,
  updateTrip,
} from "./services/trip.service.js";

// Admin transport management: routes, stops, schedules, trips and fares
// (SRS 4.24). Every active administrator manages operations; verification
// decisions stay restricted to Full Access (4.23).
// Mounted at /api/admin/transport.

const handle = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ success: true, ...(await fn(req)) });
  } catch (error) {
    next(error);
  }
};

export function createAdminTransportRoutes() {
  const router = Router();
  router.use(requireAuth("admin"));

  // Routes and stops
  router.get("/routes", handle(async (req) => listRoutes(routeListQuerySchema.parse(req.query))));
  router.post("/routes", handle(async (req) => ({
    message: "Route created.",
    route: await createRoute(createRouteSchema.parse(req.body)),
  }), 201));
  router.get("/routes/:routeId", handle(async (req) => ({ route: await getRouteDetail(req.params.routeId) })));
  router.patch("/routes/:routeId", handle(async (req) => ({
    message: "Route updated.",
    route: await updateRoute(req.params.routeId, updateRouteSchema.parse(req.body)),
  })));
  router.patch("/routes/:routeId/status", handle(async (req) => {
    const { status } = statusSchema.parse(req.body);
    return { message: status === "active" ? "Route activated." : "Route deactivated.", route: await setRouteStatus(req.params.routeId, status) };
  }));
  router.post("/routes/:routeId/stops", handle(async (req) => ({
    message: "Stop added.",
    route: await addStop(req.params.routeId, createStopSchema.parse(req.body)),
  }), 201));
  router.put("/routes/:routeId/stops/order", handle(async (req) => ({
    message: "Stop order saved.",
    route: await reorderStops(req.params.routeId, reorderStopsSchema.parse(req.body).stopIds),
  })));
  router.patch("/routes/:routeId/stops/:stopId", handle(async (req) => ({
    message: "Stop updated.",
    route: await updateStop(req.params.routeId, req.params.stopId, updateStopSchema.parse(req.body)),
  })));
  router.patch("/routes/:routeId/stops/:stopId/status", handle(async (req) => {
    const { status } = statusSchema.parse(req.body);
    return {
      message: status === "active" ? "Stop restored." : "Stop removed from the route.",
      route: await setStopStatus(req.params.routeId, req.params.stopId, status),
    };
  }));

  // Schedules and fares
  router.post("/routes/:routeId/schedules", handle(async (req) => ({
    message: "Schedule created.",
    schedule: await createSchedule(req.params.routeId, createScheduleSchema.parse(req.body)),
  }), 201));
  router.get("/schedules/:scheduleId", handle(async (req) => ({ schedule: await getSchedule(req.params.scheduleId) })));
  router.patch("/schedules/:scheduleId", handle(async (req) => ({
    message: "Schedule updated. Existing trips keep their time and fare.",
    schedule: await updateSchedule(req.params.scheduleId, updateScheduleSchema.parse(req.body)),
  })));
  router.patch("/schedules/:scheduleId/status", handle(async (req) => {
    const { status } = statusSchema.parse(req.body);
    return {
      message: status === "active" ? "Schedule activated." : "Schedule deactivated. Existing trips are not changed.",
      schedule: await setScheduleStatus(req.params.scheduleId, status),
    };
  }));
  router.post("/schedules/:scheduleId/trips", handle(async (req) => {
    const result = await generateTrips(req.params.scheduleId, generateTripsSchema.parse(req.body));
    return {
      message: `${result.created.length} trip(s) created, ${result.skipped.length} skipped.`,
      ...result,
    };
  }, 201));

  // Trips
  router.get("/assignment-options", handle(async () => getAssignmentOptions()));
  router.get("/trips", handle(async (req) => listTrips(tripListQuerySchema.parse(req.query))));
  router.get("/trips/:tripId", handle(async (req) => ({ trip: await getTrip(req.params.tripId) })));
  router.get("/trips/:tripId/assignment-options", handle(async (req) => getAssignmentOptions(req.params.tripId)));
  router.patch("/trips/:tripId", handle(async (req) => ({
    message: "Trip updated.",
    trip: await updateTrip(req.params.tripId, updateTripSchema.parse(req.body)),
  })));
  router.put("/trips/:tripId/assignment", handle(async (req) => ({
    message: "Assignment saved.",
    trip: await assignTrip(req.params.tripId, assignTripSchema.parse(req.body)),
  })));
  router.patch("/trips/:tripId/booking", handle(async (req) => {
    const { isOpenForBooking } = tripBookingSchema.parse(req.body);
    return {
      message: isOpenForBooking ? "Trip opened for booking." : "Trip closed for booking.",
      trip: await setTripBooking(req.params.tripId, isOpenForBooking),
    };
  }));
  router.post("/trips/:tripId/cancel", handle(async (req) => {
    const { trip, cancelledBookings } = await cancelTrip(req.params.tripId, req.user.id, cancelTripSchema.parse(req.body).reason);
    return {
      message: cancelledBookings
        ? `Trip cancelled. ${cancelledBookings} booking(s) on it were cancelled.`
        : "Trip cancelled.",
      trip,
      cancelledBookings,
    };
  }));

  return router;
}
