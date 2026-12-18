import mongoose from "mongoose";

import Route from "../models/route.model.js";
import Schedule from "../models/schedule.model.js";
import Trip from "../models/trip.model.js";
import { createError } from "../../../utils/app-error.js";
import { WEEKDAYS } from "../transport-time.js";

// Schedules (timetable + default fare) of a route (SRS 4.24 Step 2,
// REQ-162, REQ-163). Trips copy the time and fare when they are created, so
// editing a schedule never changes trips that already exist.

const assertId = (id, label) => {
  if (!mongoose.isObjectIdOrHexString(id)) throw createError(`Invalid ${label} identifier.`, 400);
};

const sortDays = (days) => [...days].sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b));

export const toScheduleDto = (schedule, extra = {}) => ({
  id: schedule._id.toString(),
  routeId: (schedule.route?._id || schedule.route).toString(),
  departureTime: schedule.departureTime,
  operatingDays: sortDays(schedule.operatingDays),
  fareAmount: schedule.fareAmount,
  status: schedule.status,
  createdAt: schedule.createdAt,
  updatedAt: schedule.updatedAt,
  ...extra,
});

export const findSchedule = async (scheduleId) => {
  assertId(scheduleId, "schedule");
  const schedule = await Schedule.findById(scheduleId);
  if (!schedule) throw createError("Schedule not found.", 404);
  return schedule;
};

const ensureNoDuplicateTime = async (routeId, departureTime, exceptId = null) => {
  const filter = { route: routeId, departureTime, status: "active" };
  if (exceptId) filter._id = { $ne: exceptId };
  if (await Schedule.exists(filter)) {
    throw createError(`This route already has an active schedule at ${departureTime}.`, 409);
  }
};

export const getSchedule = async (scheduleId) => {
  const schedule = await findSchedule(scheduleId);
  const [route, upcomingTripCount] = await Promise.all([
    Route.findById(schedule.route).select("routeName status estimatedDurationMinutes"),
    Trip.countDocuments({ schedule: schedule._id, tripStatus: "scheduled", departureAt: { $gte: new Date() } }),
  ]);
  return toScheduleDto(schedule, {
    route: route ? { id: route._id.toString(), routeName: route.routeName, status: route.status } : null,
    upcomingTripCount,
  });
};

export const createSchedule = async (routeId, input) => {
  assertId(routeId, "route");
  const route = await Route.findById(routeId).select("status");
  if (!route) throw createError("Route not found.", 404);
  if (route.status !== "active") throw createError("Activate the route before adding schedules.", 409);
  await ensureNoDuplicateTime(route._id, input.departureTime);

  const schedule = await Schedule.create({ route: route._id, ...input });
  return getSchedule(schedule._id.toString());
};

export const updateSchedule = async (scheduleId, input) => {
  const schedule = await findSchedule(scheduleId);
  if (input.departureTime !== undefined && schedule.status === "active") {
    await ensureNoDuplicateTime(schedule.route, input.departureTime, schedule._id);
  }
  Object.assign(schedule, input);
  await schedule.save();
  return getSchedule(scheduleId);
};

// Deactivating stops new trips from being generated; existing trips stay.
export const setScheduleStatus = async (scheduleId, status) => {
  const schedule = await findSchedule(scheduleId);
  if (status === "active") {
    const route = await Route.findById(schedule.route).select("status");
    if (route?.status !== "active") throw createError("Activate the route before activating its schedules.", 409);
    await ensureNoDuplicateTime(schedule.route, schedule.departureTime, schedule._id);
  }
  schedule.status = status;
  await schedule.save();
  return getSchedule(scheduleId);
};
