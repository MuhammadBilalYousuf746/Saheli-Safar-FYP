import mongoose from "mongoose";

import Route from "../models/route.model.js";
import Stop from "../models/stop.model.js";
import Schedule from "../models/schedule.model.js";
import Trip from "../models/trip.model.js";
import Booking, { ACTIVE_BOOKING_STATUSES } from "../../booking/models/booking.model.js";
import { createError } from "../../../utils/app-error.js";
import { addMinutes, toKarachiDate, toKarachiTime, WEEKDAYS } from "../transport-time.js";

// Passenger discovery of published routes, stops, schedules, fares and seat
// availability (SRS 4.5, REQ-033 – REQ-039). Read-only: nothing is changed.
//
// What a passenger sees ("published", SRS 4.24 Step 5 / REQ-168):
//   - routes that are active and have at least 2 active stops;
//   - trips on those routes that an administrator opened for booking and that
//     have not departed yet, within the next DISCOVERY_DAYS days;
//   - trips already boarding or in progress, so their status stays visible.
// Cancelled, completed and unpublished (booking closed) trips are hidden.
//
// Passenger DTOs are separate from the admin ones on purpose: they leave out
// the driver's phone, review data and internal identifiers (privacy, NFR).

export const DISCOVERY_DAYS = 14;
const ACTIVE_TRIP_STATUSES = ["boarding", "in-progress"];
const NOT_AVAILABLE = "This route is not available right now.";
const TRIP_NOT_AVAILABLE = "This trip is not available. It may have been cancelled or closed for booking.";

const VEHICLE_LABELS = { suzuki: "Suzuki", hiace: "Hiace", coaster: "Coaster" };

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isId = (id) => mongoose.isObjectIdOrHexString(id);

// Mongo filter for trips a passenger may see, on the given routes.
export const visibleTripFilter = (routeIds, now = new Date()) => ({
  route: { $in: routeIds },
  $or: [
    {
      tripStatus: "scheduled",
      isOpenForBooking: true,
      departureAt: { $gt: now, $lte: addMinutes(now, DISCOVERY_DAYS * 24 * 60) },
    },
    { tripStatus: { $in: ACTIVE_TRIP_STATUSES } },
  ],
});

// A trip a passenger can go on to book (booking itself is SRS 4.6, Phase 3).
export const isBookable = (trip, now = new Date()) =>
  trip.tripStatus === "scheduled" &&
  trip.isOpenForBooking === true &&
  trip.availableSeats > 0 &&
  new Date(trip.departureAt) > now;

const sortDays = (days) => [...days].sort((a, b) => {
  // Monday first, as passengers read a week.
  const order = (day) => (WEEKDAYS.indexOf(day) + 6) % 7;
  return order(a) - order(b);
});

const toPassengerStop = (stop) => ({
  id: stop._id.toString(),
  stopName: stop.stopName,
  latitude: stop.latitude,
  longitude: stop.longitude,
  stopOrder: stop.stopOrder,
});

const toPassengerSchedule = (schedule) => ({
  id: schedule._id.toString(),
  departureTime: schedule.departureTime,
  operatingDays: sortDays(schedule.operatingDays),
  fareAmount: schedule.fareAmount,
});

const fareRange = (schedules) => {
  if (schedules.length === 0) return null;
  const fares = schedules.map((schedule) => schedule.fareAmount);
  return { min: Math.min(...fares), max: Math.max(...fares) };
};

export const toPassengerTripSummary = (trip, now = new Date()) => ({
  id: trip._id.toString(),
  tripDate: trip.tripDate,
  departureAt: trip.departureAt,
  departureTime: toKarachiTime(trip.departureAt),
  expectedArrivalAt: trip.expectedArrivalAt || null,
  expectedArrivalTime: trip.expectedArrivalAt ? toKarachiTime(trip.expectedArrivalAt) : null,
  fareAmount: trip.fareAmount,
  totalSeats: trip.totalSeats,
  availableSeats: trip.availableSeats,
  tripStatus: trip.tripStatus,
  isBookable: isBookable(trip, now),
});

const toPassengerDriver = (driver) => {
  if (!driver || driver.verificationStatus !== "approved" || !driver.user) return null;
  return { fullName: driver.user.fullName || "Saheli Safar driver", isVerified: true };
};

const toPassengerVehicle = (vehicle) => {
  if (!vehicle || vehicle.verificationStatus !== "approved") return null;
  return {
    type: vehicle.type,
    typeLabel: VEHICLE_LABELS[vehicle.type] || vehicle.type,
    make: vehicle.make,
    model: vehicle.model,
    color: vehicle.color,
    plateNumber: vehicle.plateNumber,
    seatingCapacity: vehicle.seatingCapacity,
    isVerified: true,
  };
};

const loadStops = async (routeIds) => {
  const stops = await Stop.find({ route: { $in: routeIds }, status: "active" }).sort({ stopOrder: 1 }).lean();
  const byRoute = new Map();
  for (const stop of stops) {
    const key = stop.route.toString();
    if (!byRoute.has(key)) byRoute.set(key, []);
    byRoute.get(key).push(toPassengerStop(stop));
  }
  return byRoute;
};

const loadSchedules = async (routeIds) => {
  const schedules = await Schedule.find({ route: { $in: routeIds }, status: "active" }).sort({ departureTime: 1 }).lean();
  const byRoute = new Map();
  for (const schedule of schedules) {
    const key = schedule.route.toString();
    if (!byRoute.has(key)) byRoute.set(key, []);
    byRoute.get(key).push(schedule);
  }
  return byRoute;
};

// REQ-033: active routes with their stops, fares and the next trip.
export const listPassengerRoutes = async ({ search } = {}, now = new Date()) => {
  const term = search?.trim();
  const filter = { status: "active" };

  if (term) {
    const pattern = { $regex: escapeRegex(term), $options: "i" };
    const stopRouteIds = await Stop.distinct("route", { status: "active", stopName: pattern });
    filter.$or = [{ routeName: pattern }, { description: pattern }, { _id: { $in: stopRouteIds } }];
  }

  const routes = await Route.find(filter).sort({ routeName: 1 }).lean();
  const routeIds = routes.map((route) => route._id);
  const [stopsByRoute, schedulesByRoute, nextTrips] = await Promise.all([
    loadStops(routeIds),
    loadSchedules(routeIds),
    Trip.aggregate([
      { $match: visibleTripFilter(routeIds, now) },
      { $sort: { departureAt: 1 } },
      { $group: { _id: "$route", next: { $first: "$$ROOT" }, upcomingTripCount: { $sum: 1 } } },
    ]),
  ]);
  const nextByRoute = new Map(nextTrips.map((entry) => [entry._id.toString(), entry]));

  return {
    routes: routes
      .map((route) => {
        const key = route._id.toString();
        const stops = stopsByRoute.get(key) || [];
        const schedules = schedulesByRoute.get(key) || [];
        const next = nextByRoute.get(key);
        return {
          id: key,
          routeName: route.routeName,
          description: route.description || "",
          estimatedDurationMinutes: route.estimatedDurationMinutes,
          stops,
          fare: fareRange(schedules),
          departureTimes: schedules.map((schedule) => schedule.departureTime),
          nextTrip: next ? toPassengerTripSummary(next.next, now) : null,
          upcomingTripCount: next?.upcomingTripCount || 0,
        };
      })
      // A route needs at least two stops to be travelled.
      .filter((route) => route.stops.length >= 2),
  };
};

const findActiveRoute = async (routeId) => {
  if (!isId(routeId)) throw createError(NOT_AVAILABLE, 404);
  const route = await Route.findOne({ _id: routeId, status: "active" }).lean();
  if (!route) throw createError(NOT_AVAILABLE, 404);
  return route;
};

// REQ-034, REQ-037, REQ-038: a route's stops on the map, its schedules,
// fares and upcoming trips (optionally on one date).
export const getPassengerRoute = async (routeId, { date } = {}, now = new Date()) => {
  const route = await findActiveRoute(routeId);
  const [stopsByRoute, schedulesByRoute, trips] = await Promise.all([
    loadStops([route._id]),
    loadSchedules([route._id]),
    Trip.find(visibleTripFilter([route._id], now)).sort({ departureAt: 1 }).lean(),
  ]);
  const stops = stopsByRoute.get(route._id.toString()) || [];
  if (stops.length < 2) throw createError(NOT_AVAILABLE, 404);
  const schedules = schedulesByRoute.get(route._id.toString()) || [];

  const summaries = trips.map((trip) => toPassengerTripSummary(trip, now));
  const dates = [...new Set(summaries.map((trip) => trip.tripDate))];

  return {
    route: {
      id: route._id.toString(),
      routeName: route.routeName,
      description: route.description || "",
      estimatedDurationMinutes: route.estimatedDurationMinutes,
      path: route.routeGeometry?.coordinates?.length >= 2
        ? route.routeGeometry.coordinates
        : stops.map((stop) => [stop.longitude, stop.latitude]),
      stops,
      fare: fareRange(schedules),
    },
    schedules: schedules.map(toPassengerSchedule),
    today: toKarachiDate(now),
    dates,
    trips: date ? summaries.filter((trip) => trip.tripDate === date) : summaries,
    discoveryDays: DISCOVERY_DAYS,
  };
};

// REQ-035, REQ-036: one trip's timing, stops, fare, seats, status and the
// approved driver and vehicle. Reloaded on refresh, so seats stay current.
// passengerId (optional) adds that passenger's active booking on the trip.
export const getPassengerTrip = async (tripId, { passengerId } = {}, now = new Date()) => {
  if (!isId(tripId)) throw createError(TRIP_NOT_AVAILABLE, 404);
  const route = await Trip.findById(tripId).select("route").lean();
  if (!route) throw createError(TRIP_NOT_AVAILABLE, 404);

  const trip = await Trip.findOne({ _id: tripId, ...visibleTripFilter([route.route], now) })
    .populate("route", "routeName status estimatedDurationMinutes")
    .populate({ path: "driver", select: "user verificationStatus", populate: { path: "user", select: "fullName" } })
    .populate("vehicle", "plateNumber make model color type seatingCapacity verificationStatus")
    .lean();
  if (!trip || trip.route?.status !== "active") throw createError(TRIP_NOT_AVAILABLE, 404);

  const [stopsByRoute, mine] = await Promise.all([
    loadStops([trip.route._id]),
    passengerId
      ? Booking.findOne({ trip: trip._id, passenger: passengerId, status: { $in: ACTIVE_BOOKING_STATUSES } }).select("_id seatNumber status").lean()
      : null,
  ]);
  const stops = stopsByRoute.get(trip.route._id.toString()) || [];

  return {
    ...toPassengerTripSummary(trip, now),
    route: { id: trip.route._id.toString(), routeName: trip.route.routeName },
    stops,
    driver: toPassengerDriver(trip.driver),
    vehicle: toPassengerVehicle(trip.vehicle),
    isFull: trip.availableSeats === 0,
    myBooking: mine ? { id: mine._id.toString(), seatNumber: mine.seatNumber, status: mine.status } : null,
  };
};
