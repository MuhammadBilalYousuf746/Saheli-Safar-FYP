import { useMemo } from "react";
import { useAuth } from "../../auth/context/AuthContext";

const BASE = "/admin/transport";

// Admin transport management API (SRS 4.24).
export const useTransportApi = () => {
  const { request } = useAuth();
  return useMemo(() => ({
    listRoutes: (query) => request(`${BASE}/routes`, { query }),
    getRoute: (routeId) => request(`${BASE}/routes/${routeId}`),
    createRoute: (body) => request(`${BASE}/routes`, { method: "POST", body }),
    updateRoute: (routeId, body) => request(`${BASE}/routes/${routeId}`, { method: "PATCH", body }),
    setRouteStatus: (routeId, status) => request(`${BASE}/routes/${routeId}/status`, { method: "PATCH", body: { status } }),

    addStop: (routeId, body) => request(`${BASE}/routes/${routeId}/stops`, { method: "POST", body }),
    updateStop: (routeId, stopId, body) => request(`${BASE}/routes/${routeId}/stops/${stopId}`, { method: "PATCH", body }),
    setStopStatus: (routeId, stopId, status) => request(`${BASE}/routes/${routeId}/stops/${stopId}/status`, { method: "PATCH", body: { status } }),
    reorderStops: (routeId, stopIds) => request(`${BASE}/routes/${routeId}/stops/order`, { method: "PUT", body: { stopIds } }),

    createSchedule: (routeId, body) => request(`${BASE}/routes/${routeId}/schedules`, { method: "POST", body }),
    updateSchedule: (scheduleId, body) => request(`${BASE}/schedules/${scheduleId}`, { method: "PATCH", body }),
    setScheduleStatus: (scheduleId, status) => request(`${BASE}/schedules/${scheduleId}/status`, { method: "PATCH", body: { status } }),
    generateTrips: (scheduleId, body) => request(`${BASE}/schedules/${scheduleId}/trips`, { method: "POST", body }),

    assignmentOptions: (tripId) => request(tripId ? `${BASE}/trips/${tripId}/assignment-options` : `${BASE}/assignment-options`),
    listTrips: (query) => request(`${BASE}/trips`, { query }),
    getTrip: (tripId) => request(`${BASE}/trips/${tripId}`),
    updateTrip: (tripId, body) => request(`${BASE}/trips/${tripId}`, { method: "PATCH", body }),
    assignTrip: (tripId, body) => request(`${BASE}/trips/${tripId}/assignment`, { method: "PUT", body }),
    setTripBooking: (tripId, isOpenForBooking) => request(`${BASE}/trips/${tripId}/booking`, { method: "PATCH", body: { isOpenForBooking } }),
    cancelTrip: (tripId, reason) => request(`${BASE}/trips/${tripId}/cancel`, { method: "POST", body: { reason } }),

    // Bookings (SRS 4.25)
    listBookings: (query) => request("/admin/bookings", { query }),
    cancelBooking: (bookingId, reason) => request(`/admin/bookings/${bookingId}/cancel`, { method: "POST", body: { reason } }),

    // Live tracking (SRS 4.27, 4.34)
    listActiveTrips: () => request("/admin/tracking/active"),
    getTracking: (tripId) => request(`/admin/tracking/trips/${tripId}`),
    listDeviationAlerts: (query) => request("/admin/tracking/alerts", { query }),
    acknowledgeAlert: (alertId) => request(`/admin/tracking/alerts/${alertId}/acknowledge`, { method: "POST" }),
  }), [request]);
};

export const BOOKING_STATUS_OPTIONS = ["confirmed", "checked-in", "completed", "cancelled", "no-show"];

export const WEEKDAYS = [
  ["monday", "Mon"], ["tuesday", "Tue"], ["wednesday", "Wed"], ["thursday", "Thu"],
  ["friday", "Fri"], ["saturday", "Sat"], ["sunday", "Sun"],
];

export const SEAT_OPTIONS = [
  { value: 6, label: "Suzuki — 6 seats" },
  { value: 10, label: "Hiace — 10 seats" },
  { value: 22, label: "Coaster — 22 seats" },
];

export const formatDays = (days) => {
  if (days.length === 7) return "Every day";
  const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday"];
  if (days.length === 5 && weekdays.every((day) => days.includes(day))) return "Mon – Fri";
  if (days.length === 6 && !days.includes("sunday")) return "Mon – Sat";
  return WEEKDAYS.filter(([day]) => days.includes(day)).map(([, label]) => label).join(", ");
};

export const formatRupees = (amount) => `Rs ${Number(amount).toLocaleString("en-PK")}`;

// "07:30" -> "7:30 AM"
export const formatClock = (time) => {
  if (!time) return "—";
  const [hours, minutes] = time.split(":").map(Number);
  const suffix = hours >= 12 ? "PM" : "AM";
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${suffix}`;
};

// Today's date in Karachi as YYYY-MM-DD.
export const karachiToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export const addDays = (date, days) => {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
};

// "2026-12-21" -> "Mon, 21 Dec 2026"
export const formatTripDate = (date) =>
  new Intl.DateTimeFormat("en-PK", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${date}T00:00:00Z`));

// Maps API field errors to { field: message } for field-level display (REQ-166).
export const fieldErrors = (error) =>
  Object.fromEntries((error?.details || []).map((detail) => [detail.field, detail.message]));
