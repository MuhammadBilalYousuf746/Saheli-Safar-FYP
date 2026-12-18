import mongoose from "mongoose";

import Route from "../models/route.model.js";
import Stop from "../models/stop.model.js";
import Schedule from "../models/schedule.model.js";
import Trip from "../models/trip.model.js";
import { createError } from "../../../utils/app-error.js";
import { toScheduleDto } from "./schedule.service.js";

// Routes and their ordered stops (SRS 4.24 Step 1, REQ-160, REQ-161).

// Stop orders are moved through this offset while reordering so the
// partial unique index { route, stopOrder } (active stops) never conflicts.
const TEMP_ORDER_OFFSET = 100000;
const MIN_ACTIVE_STOPS = 2;

const assertId = (id, label) => {
  if (!mongoose.isObjectIdOrHexString(id)) throw createError(`Invalid ${label} identifier.`, 400);
};

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const pagination = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });

export const toStopDto = (stop) => ({
  id: stop._id.toString(),
  stopName: stop.stopName,
  latitude: stop.latitude,
  longitude: stop.longitude,
  stopOrder: stop.stopOrder,
  status: stop.status,
});

export const toRouteDto = (route, extra = {}) => ({
  id: route._id.toString(),
  routeName: route.routeName,
  description: route.description || "",
  estimatedDurationMinutes: route.estimatedDurationMinutes,
  status: route.status,
  path: route.routeGeometry?.coordinates || [],
  createdAt: route.createdAt,
  updatedAt: route.updatedAt,
  ...extra,
});

const findRoute = async (routeId) => {
  assertId(routeId, "route");
  const route = await Route.findById(routeId);
  if (!route) throw createError("Route not found.", 404);
  return route;
};

const activeStopsOf = (routeId) =>
  Stop.find({ route: routeId, status: "active" }).sort({ stopOrder: 1 });

const ensureUniqueName = async (routeName, exceptId = null) => {
  const filter = { routeName: { $regex: `^${escapeRegex(routeName)}$`, $options: "i" } };
  if (exceptId) filter._id = { $ne: exceptId };
  if (await Route.exists(filter)) throw createError("A route with this name already exists.", 409);
};

// Writes final 1..n orders for the given active stop ids in two passes.
const writeStopOrder = async (stopIds) => {
  if (stopIds.length === 0) return;
  await Stop.bulkWrite(stopIds.map((id, index) => ({
    updateOne: { filter: { _id: id }, update: { $set: { stopOrder: TEMP_ORDER_OFFSET + index + 1 } } },
  })), { ordered: true });
  await Stop.bulkWrite(stopIds.map((id, index) => ({
    updateOne: { filter: { _id: id }, update: { $set: { stopOrder: index + 1 } } },
  })), { ordered: true });
};

export const listRoutes = async ({ status, search, page, limit }) => {
  const filter = {};
  if (status) filter.status = status;
  if (search) filter.routeName = { $regex: escapeRegex(search), $options: "i" };

  const [routes, total] = await Promise.all([
    Route.find(filter).sort({ status: 1, routeName: 1 }).skip((page - 1) * limit).limit(limit),
    Route.countDocuments(filter),
  ]);

  const ids = routes.map((route) => route._id);
  const [stopCounts, scheduleCounts, upcomingCounts] = await Promise.all([
    Stop.aggregate([{ $match: { route: { $in: ids }, status: "active" } }, { $group: { _id: "$route", count: { $sum: 1 } } }]),
    Schedule.aggregate([{ $match: { route: { $in: ids }, status: "active" } }, { $group: { _id: "$route", count: { $sum: 1 } } }]),
    Trip.aggregate([
      { $match: { route: { $in: ids }, tripStatus: "scheduled", departureAt: { $gte: new Date() } } },
      { $group: { _id: "$route", count: { $sum: 1 } } },
    ]),
  ]);
  const countMap = (rows) => new Map(rows.map((row) => [row._id.toString(), row.count]));
  const stops = countMap(stopCounts);
  const schedules = countMap(scheduleCounts);
  const upcoming = countMap(upcomingCounts);

  return {
    routes: routes.map((route) => toRouteDto(route, {
      stopCount: stops.get(route._id.toString()) || 0,
      scheduleCount: schedules.get(route._id.toString()) || 0,
      upcomingTripCount: upcoming.get(route._id.toString()) || 0,
    })),
    pagination: pagination(page, limit, total),
  };
};

export const getRouteDetail = async (routeId) => {
  const route = await findRoute(routeId);
  const [stops, schedules, upcomingTripCount] = await Promise.all([
    Stop.find({ route: route._id }).sort({ status: 1, stopOrder: 1, stopName: 1 }),
    Schedule.find({ route: route._id }).sort({ status: 1, departureTime: 1 }),
    Trip.countDocuments({ route: route._id, tripStatus: "scheduled", departureAt: { $gte: new Date() } }),
  ]);
  return toRouteDto(route, {
    stops: stops.filter((stop) => stop.status === "active").map(toStopDto),
    inactiveStops: stops.filter((stop) => stop.status !== "active").map(toStopDto),
    schedules: schedules.map((schedule) => toScheduleDto(schedule)),
    upcomingTripCount,
  });
};

export const createRoute = async ({ routeName, description, estimatedDurationMinutes, stops, path }) => {
  await ensureUniqueName(routeName);
  const coordinates = path || stops.map((stop) => [stop.longitude, stop.latitude]);

  const route = await Route.create({
    routeName,
    description,
    estimatedDurationMinutes,
    routeGeometry: { type: "LineString", coordinates },
  });

  try {
    await Stop.insertMany(stops.map((stop, index) => ({
      route: route._id,
      stopName: stop.stopName,
      latitude: stop.latitude,
      longitude: stop.longitude,
      stopOrder: index + 1,
    })), { ordered: true });
  } catch (error) {
    // Do not leave a route without its stops.
    await Promise.all([Stop.deleteMany({ route: route._id }), Route.deleteOne({ _id: route._id })]);
    throw error;
  }

  return getRouteDetail(route._id.toString());
};

export const updateRoute = async (routeId, input) => {
  const route = await findRoute(routeId);
  if (input.routeName !== undefined) {
    await ensureUniqueName(input.routeName, route._id);
    route.routeName = input.routeName;
  }
  if (input.description !== undefined) route.description = input.description;
  if (input.estimatedDurationMinutes !== undefined) route.estimatedDurationMinutes = input.estimatedDurationMinutes;
  if (input.path !== undefined) route.routeGeometry = { type: "LineString", coordinates: input.path };
  await route.save();
  return getRouteDetail(routeId);
};

// Deactivation keeps existing trips; it stops new schedules and trips and
// will hide the route from passenger discovery (REQ-160, REQ-168).
export const setRouteStatus = async (routeId, status) => {
  const route = await findRoute(routeId);
  if (status === "active" && (await Stop.countDocuments({ route: route._id, status: "active" })) < MIN_ACTIVE_STOPS) {
    throw createError(`A route needs at least ${MIN_ACTIVE_STOPS} active stops before it can be activated.`, 409);
  }
  route.status = status;
  await route.save();
  return getRouteDetail(routeId);
};

// ---------- Stops ----------

export const addStop = async (routeId, { stopName, latitude, longitude, position }) => {
  const route = await findRoute(routeId);
  const active = await activeStopsOf(route._id);
  if (position !== undefined && position > active.length + 1) {
    throw createError(`Position must be between 1 and ${active.length + 1}.`, 400);
  }
  const stop = await Stop.create({
    route: route._id,
    stopName,
    latitude,
    longitude,
    stopOrder: TEMP_ORDER_OFFSET * 2,
  });
  const ids = active.map((item) => item._id);
  ids.splice((position ?? active.length + 1) - 1, 0, stop._id);
  await writeStopOrder(ids);
  return getRouteDetail(routeId);
};

const findStop = async (routeId, stopId) => {
  assertId(stopId, "stop");
  const route = await findRoute(routeId);
  const stop = await Stop.findOne({ _id: stopId, route: route._id });
  if (!stop) throw createError("Stop not found on this route.", 404);
  return { route, stop };
};

export const updateStop = async (routeId, stopId, input) => {
  const { stop } = await findStop(routeId, stopId);
  if (input.stopName !== undefined) stop.stopName = input.stopName;
  if (input.latitude !== undefined) {
    stop.latitude = input.latitude;
    stop.longitude = input.longitude;
  }
  await stop.save();
  return getRouteDetail(routeId);
};

export const setStopStatus = async (routeId, stopId, status) => {
  const { route, stop } = await findStop(routeId, stopId);
  if (stop.status === status) return getRouteDetail(routeId);

  const active = await activeStopsOf(route._id);
  if (status === "inactive") {
    if (active.length <= MIN_ACTIVE_STOPS) {
      throw createError(`A route needs at least ${MIN_ACTIVE_STOPS} active stops.`, 409);
    }
    // Move it out of the active order first, then close the gap.
    stop.status = "inactive";
    stop.stopOrder = TEMP_ORDER_OFFSET * 3;
    await stop.save();
    await writeStopOrder(active.filter((item) => !item._id.equals(stop._id)).map((item) => item._id));
  } else {
    // Reactivated stops go to the end of the route.
    stop.status = "active";
    stop.stopOrder = TEMP_ORDER_OFFSET * 2;
    await stop.save();
    await writeStopOrder([...active.map((item) => item._id), stop._id]);
  }
  return getRouteDetail(routeId);
};

export const reorderStops = async (routeId, stopIds) => {
  const route = await findRoute(routeId);
  const active = await activeStopsOf(route._id);
  const activeIds = new Set(active.map((stop) => stop._id.toString()));
  if (stopIds.length !== activeIds.size || !stopIds.every((id) => activeIds.has(id.toLowerCase()))) {
    throw createError("The new order must list every active stop of this route exactly once.", 400);
  }
  await writeStopOrder(stopIds.map((id) => new mongoose.Types.ObjectId(id)));
  return getRouteDetail(routeId);
};
