import { apiRequest } from "../../../config/api";

// Passenger discovery of published routes, schedules, fares and seats
// (SRS 4.5). Read-only; every call sends the signed-in passenger's token.

const text = (value, fallback = "") => (typeof value === "string" ? value : fallback);
const num = (value, fallback = 0) => (Number.isFinite(value) ? value : fallback);

const parseStop = (stop) => ({
  id: text(stop?.id),
  stopName: text(stop?.stopName, "Stop"),
  latitude: num(stop?.latitude),
  longitude: num(stop?.longitude),
  stopOrder: num(stop?.stopOrder),
});

const parseStops = (stops) => (Array.isArray(stops) ? stops.map(parseStop).filter((stop) => stop.id) : []);

const parseFare = (fare) => (fare && Number.isFinite(fare.min) && Number.isFinite(fare.max) ? { min: fare.min, max: fare.max } : null);

export const parseTripSummary = (trip) => ({
  id: text(trip?.id),
  tripDate: text(trip?.tripDate),
  departureTime: text(trip?.departureTime),
  expectedArrivalTime: trip?.expectedArrivalTime ? text(trip.expectedArrivalTime) : null,
  fareAmount: num(trip?.fareAmount),
  totalSeats: num(trip?.totalSeats),
  availableSeats: num(trip?.availableSeats),
  tripStatus: text(trip?.tripStatus, "scheduled"),
  isBookable: trip?.isBookable === true,
});

const ensureSuccess = (response) => {
  if (response?.success !== true) throw new Error("The route information could not be read. Please retry.");
  return response;
};

export async function listRoutes({ search } = {}) {
  const query = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
  const response = ensureSuccess(await apiRequest(`/passenger/transport/routes${query}`, { authenticated: true }));
  return (Array.isArray(response.routes) ? response.routes : []).map((route) => ({
    id: text(route.id),
    routeName: text(route.routeName, "Route"),
    description: text(route.description),
    estimatedDurationMinutes: num(route.estimatedDurationMinutes, null),
    stops: parseStops(route.stops),
    fare: parseFare(route.fare),
    departureTimes: Array.isArray(route.departureTimes) ? route.departureTimes.filter((time) => typeof time === "string") : [],
    nextTrip: route.nextTrip ? parseTripSummary(route.nextTrip) : null,
    upcomingTripCount: num(route.upcomingTripCount),
  })).filter((route) => route.id);
}

export async function getRoute(routeId, { date } = {}) {
  const query = date ? `?date=${encodeURIComponent(date)}` : "";
  const response = ensureSuccess(await apiRequest(`/passenger/transport/routes/${encodeURIComponent(routeId)}${query}`, { authenticated: true }));
  const route = response.route || {};
  return {
    route: {
      id: text(route.id),
      routeName: text(route.routeName, "Route"),
      description: text(route.description),
      estimatedDurationMinutes: num(route.estimatedDurationMinutes, null),
      path: Array.isArray(route.path) ? route.path.filter((point) => Array.isArray(point) && point.length === 2) : [],
      stops: parseStops(route.stops),
      fare: parseFare(route.fare),
    },
    schedules: (Array.isArray(response.schedules) ? response.schedules : []).map((schedule) => ({
      id: text(schedule.id),
      departureTime: text(schedule.departureTime),
      operatingDays: Array.isArray(schedule.operatingDays) ? schedule.operatingDays : [],
      fareAmount: num(schedule.fareAmount),
    })),
    today: text(response.today),
    dates: Array.isArray(response.dates) ? response.dates.filter((value) => typeof value === "string") : [],
    trips: (Array.isArray(response.trips) ? response.trips : []).map(parseTripSummary).filter((trip) => trip.id),
    discoveryDays: num(response.discoveryDays, 14),
  };
}

export async function getTrip(tripId) {
  const response = ensureSuccess(await apiRequest(`/passenger/transport/trips/${encodeURIComponent(tripId)}`, { authenticated: true }));
  const trip = response.trip || {};
  const driver = trip.driver && typeof trip.driver.fullName === "string" ? { fullName: trip.driver.fullName, isVerified: trip.driver.isVerified === true } : null;
  const vehicle = trip.vehicle && typeof trip.vehicle.plateNumber === "string" ? {
    typeLabel: text(trip.vehicle.typeLabel, "Vehicle"),
    make: text(trip.vehicle.make),
    model: text(trip.vehicle.model),
    color: text(trip.vehicle.color),
    plateNumber: trip.vehicle.plateNumber,
    seatingCapacity: num(trip.vehicle.seatingCapacity),
    isVerified: trip.vehicle.isVerified === true,
  } : null;
  return {
    ...parseTripSummary(trip),
    route: { id: text(trip.route?.id), routeName: text(trip.route?.routeName, "Route") },
    stops: parseStops(trip.stops),
    driver,
    vehicle,
    isFull: trip.isFull === true,
    myBooking: trip.myBooking && typeof trip.myBooking.id === "string"
      ? { id: trip.myBooking.id, seatNumber: num(trip.myBooking.seatNumber), status: text(trip.myBooking.status) }
      : null,
  };
}

// REQ-039: a readable message for the error state, with Retry beside it.
export function transportErrorMessage(error) {
  if (error?.status === 404) return error.message || "This route or trip is no longer available.";
  if (error?.status === 401) return "Your session has expired. Please sign in again.";
  if (error?.status >= 500) return "Route information is temporarily unavailable. Please retry.";
  return error?.message || "Unable to load route information. Check your connection and retry.";
}

// ---------- Formatting ----------

const DAY_SHORT = { monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun" };
const WEEK = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

export const formatRupees = (amount) => `Rs ${Number(amount || 0).toLocaleString("en-PK")}`;

export const formatFareRange = (fare) => {
  if (!fare) return null;
  return fare.min === fare.max ? formatRupees(fare.min) : `${formatRupees(fare.min)} – ${formatRupees(fare.max)}`;
};

// "07:30" -> "7:30 AM"
export const formatClock = (time) => {
  const match = /^(\d{2}):(\d{2})$/.exec(time || "");
  if (!match) return time || "";
  const hours = Number(match[1]);
  return `${hours % 12 || 12}:${match[2]} ${hours < 12 ? "AM" : "PM"}`;
};

export const formatDays = (days) => {
  const set = new Set(days);
  if (set.size === 7) return "Every day";
  if (set.size === 6 && !set.has("sunday")) return "Mon – Sat";
  if (set.size === 5 && !set.has("saturday") && !set.has("sunday")) return "Mon – Fri";
  return WEEK.filter((day) => set.has(day)).map((day) => DAY_SHORT[day]).join(", ");
};

const dateAt = (date) => new Date(`${date}T00:00:00Z`);
const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Karachi is UTC+05:00 all year (no daylight saving), so no Intl time zone
// support is needed on the device.
export const karachiToday = (now = new Date()) => new Date(now.getTime() + 5 * 3600000).toISOString().slice(0, 10);

// "2026-12-21" -> "Mon, 21 Dec"; Today / Tomorrow relative to Karachi today.
export const formatTripDate = (date, today = karachiToday()) => {
  if (!date) return "";
  if (date === today) return "Today";
  const next = new Date(dateAt(today).getTime() + 86400000).toISOString().slice(0, 10);
  if (date === next) return "Tomorrow";
  const day = dateAt(date);
  if (Number.isNaN(day.getTime())) return date;
  return `${WEEKDAY_SHORT[day.getUTCDay()]}, ${day.getUTCDate()} ${MONTH_SHORT[day.getUTCMonth()]}`;
};

export const formatDuration = (minutes) => {
  if (!Number.isFinite(minutes)) return null;
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${minutes / 60} h`;
};

export const TRIP_STATUS = {
  scheduled: { label: "Scheduled", tone: "info" },
  boarding: { label: "Boarding now", tone: "warning" },
  "in-progress": { label: "On the way", tone: "success" },
  completed: { label: "Completed", tone: "muted" },
  cancelled: { label: "Cancelled", tone: "error" },
};

export const seatsLabel = (trip) => {
  if (trip.availableSeats === 0) return "No seats available";
  return `${trip.availableSeats} of ${trip.totalSeats} seats free`;
};
