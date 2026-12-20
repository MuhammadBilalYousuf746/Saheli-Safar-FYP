import { z } from "zod";

import { VEHICLE_CAPACITY } from "../../../utils/constants.js";
import { TRIP_STATUSES } from "../models/trip.model.js";
import { isCalendarDate, WEEKDAYS } from "../transport-time.js";

// Input validation for admin transport management (SRS 4.24, REQ-166).

export const MAX_GENERATION_DAYS = 31;
export const PLANNED_SEAT_OPTIONS = Object.freeze([...new Set(Object.values(VEHICLE_CAPACITY))].sort((a, b) => a - b));

const objectId = (label) => z.string().regex(/^[a-f0-9]{24}$/i, `Invalid ${label} identifier.`);
const noControlChars = /^[^\u0000-\u001f\u007f]*$/;

const name = (label, max) =>
  z.string({ error: `${label} is required.` })
    .trim()
    .min(2, `${label} must be at least 2 characters.`)
    .max(max, `${label} must be at most ${max} characters.`)
    .regex(noControlChars, `${label} must not contain control characters.`);

const latitude = z.coerce.number({ error: "Latitude must be a number." })
  .min(-90, "Latitude must be between -90 and 90.")
  .max(90, "Latitude must be between -90 and 90.");
const longitude = z.coerce.number({ error: "Longitude must be a number." })
  .min(-180, "Longitude must be between -180 and 180.")
  .max(180, "Longitude must be between -180 and 180.");

const durationMinutes = z.coerce.number({ error: "Duration must be a number." })
  .int("Duration must be a whole number of minutes.")
  .min(5, "Duration must be at least 5 minutes.")
  .max(600, "Duration must be at most 600 minutes.");

const fareAmount = z.coerce.number({ error: "Fare must be a number." })
  .int("Fare must be a whole number of rupees.")
  .min(0, "Fare cannot be negative.")
  .max(100000, "Fare is too large.");

const clockTime = z.string({ error: "Departure time is required." })
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Departure time must be HH:mm (24-hour).");

const calendarDate = (label) =>
  z.string({ error: `${label} is required.` }).refine(isCalendarDate, `${label} must be a valid YYYY-MM-DD date.`);

const operatingDays = z.array(z.enum(WEEKDAYS, { error: "Unknown operating day." }), { error: "Choose operating days." })
  .min(1, "Choose at least one operating day.")
  .refine((days) => new Set(days).size === days.length, "Operating days must not repeat.");

// Route line as [longitude, latitude] pairs (GeoJSON order).
const pathPoints = z.array(z.tuple([longitude, latitude]), { error: "Route path must be a list of points." })
  .min(2, "Route path needs at least 2 points.")
  .max(500, "Route path can have at most 500 points.");

const stopInput = z.object({
  stopName: name("Stop name", 80),
  latitude,
  longitude,
}).strict();

const search = z.string().trim().max(100).regex(noControlChars, "Search must not contain control characters.").optional();
const page = z.coerce.number().int().min(1).max(10000).default(1);
const limit = z.coerce.number().int().min(1).max(100).default(20);

// ---------- Routes ----------

export const routeListQuerySchema = z.object({
  status: z.enum(["active", "inactive"]).optional(),
  search,
  page,
  limit,
}).strict();

export const createRouteSchema = z.object({
  routeName: name("Route name", 80),
  description: z.string().trim().max(300, "Description must be at most 300 characters.").regex(noControlChars).optional().default(""),
  estimatedDurationMinutes: durationMinutes,
  stops: z.array(stopInput, { error: "Add the route's stops." })
    .min(2, "A route needs at least 2 stops.")
    .max(60, "A route can have at most 60 stops."),
  // Optional drawn road path; defaults to the stops in order.
  path: pathPoints.optional(),
}).strict();

export const updateRouteSchema = z.object({
  routeName: name("Route name", 80).optional(),
  description: z.string().trim().max(300, "Description must be at most 300 characters.").regex(noControlChars).optional(),
  estimatedDurationMinutes: durationMinutes.optional(),
  path: pathPoints.optional(),
}).strict().refine((data) => Object.keys(data).length > 0, "Provide at least one route field.");

export const statusSchema = z.object({
  status: z.enum(["active", "inactive"], { error: "Status must be active or inactive." }),
}).strict();

// ---------- Stops ----------

export const createStopSchema = stopInput.extend({
  // 1-based position among active stops; defaults to the end.
  position: z.coerce.number().int().min(1, "Position must be at least 1.").optional(),
}).strict();

export const updateStopSchema = z.object({
  stopName: name("Stop name", 80).optional(),
  latitude: latitude.optional(),
  longitude: longitude.optional(),
}).strict()
  .refine((data) => Object.keys(data).length > 0, "Provide at least one stop field.")
  .refine((data) => (data.latitude === undefined) === (data.longitude === undefined), {
    message: "Latitude and longitude must be changed together.",
    path: ["latitude"],
  });

export const reorderStopsSchema = z.object({
  stopIds: z.array(objectId("stop"), { error: "Provide the stop order." })
    .min(2, "A route needs at least 2 stops.")
    .refine((ids) => new Set(ids).size === ids.length, "A stop cannot appear twice."),
}).strict();

// ---------- Schedules ----------

export const createScheduleSchema = z.object({
  departureTime: clockTime,
  operatingDays,
  fareAmount,
}).strict();

export const updateScheduleSchema = z.object({
  departureTime: clockTime.optional(),
  operatingDays: operatingDays.optional(),
  fareAmount: fareAmount.optional(),
}).strict().refine((data) => Object.keys(data).length > 0, "Provide at least one schedule field.");

const plannedSeats = z.coerce.number({ error: "Choose the planned seat capacity." })
  .int()
  .refine((value) => PLANNED_SEAT_OPTIONS.includes(value), `Planned seats must be one of ${PLANNED_SEAT_OPTIONS.join(", ")} (vehicle capacities).`);

export const generateTripsSchema = z.object({
  fromDate: calendarDate("Start date"),
  toDate: calendarDate("End date"),
  plannedSeats,
  // Optional: assign the same approved driver and vehicle to every new trip.
  driverProfileId: objectId("driver").optional(),
  vehicleId: objectId("vehicle").optional(),
}).strict()
  .refine((data) => data.fromDate <= data.toDate, { message: "End date must not be before the start date.", path: ["toDate"] })
  .refine((data) => {
    const days = (new Date(`${data.toDate}T00:00:00Z`) - new Date(`${data.fromDate}T00:00:00Z`)) / 86400000;
    return days < MAX_GENERATION_DAYS;
  }, { message: `Generate at most ${MAX_GENERATION_DAYS} days at a time.`, path: ["toDate"] })
  .refine((data) => Boolean(data.driverProfileId) === Boolean(data.vehicleId), {
    message: "Choose both a driver and a vehicle, or neither.",
    path: ["vehicleId"],
  });

// ---------- Trips ----------

export const tripListQuerySchema = z.object({
  routeId: objectId("route").optional(),
  scheduleId: objectId("schedule").optional(),
  status: z.enum(TRIP_STATUSES).optional(),
  fromDate: calendarDate("Start date").optional(),
  toDate: calendarDate("End date").optional(),
  assignment: z.enum(["assigned", "unassigned"]).optional(),
  page,
  limit,
}).strict();

export const updateTripSchema = z.object({
  departureTime: clockTime.optional(),
  fareAmount: fareAmount.optional(),
  totalSeats: plannedSeats.optional(),
  // Required when the trip already has bookings (SRS 4.24 Alternate Flow C).
  confirmAffectedBookings: z.boolean().optional(),
}).strict().refine(
  (data) => data.departureTime !== undefined || data.fareAmount !== undefined || data.totalSeats !== undefined,
  "Provide at least one trip field."
);

export const assignTripSchema = z.object({
  driverProfileId: objectId("driver").nullable(),
  vehicleId: objectId("vehicle").nullable(),
}).strict();

export const tripBookingSchema = z.object({
  isOpenForBooking: z.boolean({ error: "isOpenForBooking must be true or false." }),
}).strict();

export const cancelTripSchema = z.object({
  reason: z.string({ error: "A cancellation reason is required." })
    .trim()
    .min(5, "Cancellation reason must be at least 5 characters.")
    .max(300, "Cancellation reason must be at most 300 characters.")
    .regex(noControlChars, "Reason must not contain control characters."),
}).strict();

// ---------- Passenger discovery (SRS 4.5) ----------

export const passengerRouteListQuerySchema = z.object({
  search: z.string().trim().max(60, "Search must be 60 characters or fewer.").optional(),
}).strict();

export const passengerRouteQuerySchema = z.object({
  date: z.string().refine(isCalendarDate, "Date must be a valid YYYY-MM-DD date.").optional(),
}).strict();
