import mongoose from "mongoose";

import Trip from "../transport/models/trip.model.js";
import Route from "../transport/models/route.model.js";
import Stop from "../transport/models/stop.model.js";
import DriverProfile from "../driver/models/driver.model.js";
import Booking from "../booking/models/booking.model.js";
import AdminNotification from "../admin/models/admin-notification.model.js";
import TripLocation from "./models/trip-location.model.js";
import DeviationAlert from "./models/deviation-alert.model.js";
import { computeEta } from "./geo.js";
import { closeTripChannel, publishAdminEvent, publishTripEvent } from "./realtime.js";
import { createError } from "../../utils/app-error.js";
import { toKarachiTime } from "../transport/transport-time.js";

// Real-time mobility engine (SRS 4.10, 4.19, 4.27, 4.33, 4.34).
//
// - Only the assigned driver of an in-progress trip may send locations
//   (REQ-130, REQ-222). Each one is stored with a timestamp (REQ-227).
// - Locations go only to authorized viewers: passengers with a confirmed or
//   checked-in booking on the trip, administrators and the assigned driver
//   (REQ-069, REQ-073, REQ-223).
// - A location older than STALE_AFTER_SECONDS is flagged stale (REQ-226).
// - Basic ETA = remaining route distance / planned average speed (REQ-225).
// - Deviation (TBD-02, chosen here): farther than DEVIATION_DISTANCE_METERS
//   from the route for DEVIATION_DURATION_SECONDS raises one alert
//   (REQ-230, REQ-231). Fixes less accurate than DEVIATION_MAX_ACCURACY_METERS
//   are not evaluated, so a poor GPS fix does not raise a false alert.

export const UPDATE_INTERVAL_SECONDS = 10;
export const STALE_AFTER_SECONDS = 30;
export const DEVIATION_DISTANCE_METERS = 300;
export const DEVIATION_DURATION_SECONDS = 60;
export const DEVIATION_MAX_ACCURACY_METERS = 100;
// Fixes older than this are history only; they never move the live marker.
const MAX_FIX_AGE_MS = 10 * 60 * 1000;

const ACTIVE_STATUSES = ["boarding", "in-progress"];
const VIEWABLE_BOOKING_STATUSES = ["confirmed", "checked-in"];

const idOf = (value) => (value?._id || value)?.toString?.() || null;

const assertId = (id, label) => {
  if (!mongoose.isObjectIdOrHexString(id)) throw createError(`${label} not found.`, 404);
};

// ---------- Route geometry ----------

const loadGeometry = async (routeId) => {
  const [route, stops] = await Promise.all([
    Route.findById(routeId).select("routeName routeGeometry estimatedDurationMinutes").lean(),
    Stop.find({ route: routeId, status: "active" }).sort({ stopOrder: 1 }).select("stopName stopOrder latitude longitude").lean(),
  ]);
  const path = route?.routeGeometry?.coordinates?.length >= 2
    ? route.routeGeometry.coordinates
    : stops.map((stop) => [stop.longitude, stop.latitude]);
  return { route, stops, path };
};

// ---------- Tracking state (pure, unit tested) ----------

export const buildTrackingState = ({ trip, geometry, now = new Date() }) => {
  const isActive = trip.tripStatus === "in-progress";
  const base = { tripStatus: trip.tripStatus, isActive, staleAfterSeconds: STALE_AFTER_SECONDS, updateIntervalSeconds: UPDATE_INTERVAL_SECONDS };
  // REQ-074: no live location unless the trip is in progress.
  const location = isActive ? trip.lastLocation : null;
  if (!location) return { ...base, location: null, isStale: false, lastUpdateAt: null, eta: null, offRoute: false };

  const receivedAt = new Date(location.receivedAt);
  const eta = computeEta({
    path: geometry.path,
    stops: geometry.stops,
    estimatedDurationMinutes: geometry.route?.estimatedDurationMinutes,
    point: [location.longitude, location.latitude],
    now,
  });
  return {
    ...base,
    location: {
      latitude: location.latitude,
      longitude: location.longitude,
      accuracy: location.accuracy ?? null,
      speed: location.speed ?? null,
      heading: location.heading ?? null,
      recordedAt: location.recordedAt,
    },
    lastUpdateAt: receivedAt,
    isStale: now.getTime() - receivedAt.getTime() > STALE_AFTER_SECONDS * 1000,
    offRoute: Boolean(trip.activeDeviationAlert),
    eta: eta && {
      remainingMeters: eta.remainingMeters,
      distanceFromRouteMeters: eta.distanceFromRouteMeters,
      finalEtaAt: eta.finalEtaAt,
      finalEtaTime: toKarachiTime(eta.finalEtaAt),
      stops: eta.stops.map((stop) => ({
        stopId: stop.stopId,
        passed: stop.passed,
        etaMinutes: stop.etaSeconds === null ? null : Math.ceil(stop.etaSeconds / 60),
        etaTime: stop.etaAt ? toKarachiTime(stop.etaAt) : null,
      })),
    },
  };
};

const tripSummary = (trip, geometry) => ({
  id: trip._id.toString(),
  tripDate: trip.tripDate,
  departureTime: toKarachiTime(trip.departureAt),
  expectedArrivalTime: trip.expectedArrivalAt ? toKarachiTime(trip.expectedArrivalAt) : null,
  tripStatus: trip.tripStatus,
  route: { id: idOf(trip.route), routeName: geometry.route?.routeName || "Route" },
  vehicle: trip.vehicle?.plateNumber
    ? { plateNumber: trip.vehicle.plateNumber, type: trip.vehicle.type, make: trip.vehicle.make, model: trip.vehicle.model, color: trip.vehicle.color }
    : null,
  driver: trip.driver?.user?.fullName ? { fullName: trip.driver.user.fullName } : null,
});

const populateTrip = (query) => query
  .populate("vehicle", "plateNumber type make model color")
  .populate({ path: "driver", select: "user", populate: { path: "user", select: "fullName" } });

// ---------- Authorization (REQ-069, REQ-073, REQ-223) ----------

// viewer: { id, role }. Returns the viewer's booking for passengers.
export const authorizeViewer = async (trip, viewer) => {
  if (viewer.role === "admin") return { allowed: true };
  if (viewer.role === "driver") {
    const profile = await DriverProfile.findOne({ user: viewer.id }).select("_id").lean();
    return { allowed: Boolean(profile && idOf(trip.driver) === profile._id.toString()) };
  }
  if (viewer.role === "passenger") {
    const booking = await Booking.findOne({ trip: trip._id, passenger: viewer.id, status: { $in: VIEWABLE_BOOKING_STATUSES } })
      .select("status seatNumber pickupStop dropoffStop").lean();
    return { allowed: Boolean(booking), booking };
  }
  return { allowed: false };
};

const forbidden = () => createError("You can only track a trip you have a booking on.", 403, "TRACKING_FORBIDDEN");

// Everything a viewer needs to show the live map (REQ-070 – REQ-072).
export const getTrackingSnapshot = async (tripId, viewer, now = new Date()) => {
  assertId(tripId, "Trip");
  const trip = await populateTrip(Trip.findById(tripId)).lean();
  if (!trip) throw createError("Trip not found.", 404);
  const access = await authorizeViewer(trip, viewer);
  if (!access.allowed) throw forbidden();

  const geometry = await loadGeometry(trip.route);
  return {
    trip: tripSummary(trip, geometry),
    stops: geometry.stops.map((stop) => ({ id: stop._id.toString(), stopName: stop.stopName, stopOrder: stop.stopOrder, latitude: stop.latitude, longitude: stop.longitude })),
    path: geometry.path,
    tracking: buildTrackingState({ trip, geometry, now }),
    booking: access.booking ? {
      status: access.booking.status,
      seatNumber: access.booking.seatNumber,
      pickupStopId: idOf(access.booking.pickupStop.stop),
      dropoffStopId: idOf(access.booking.dropoffStop.stop),
    } : null,
  };
};

// ---------- Driver location updates (4.19) ----------

const toFix = (input, now) => {
  const recordedAt = input.recordedAt ? new Date(input.recordedAt) : now;
  return {
    latitude: input.latitude,
    longitude: input.longitude,
    accuracy: Number.isFinite(input.accuracy) && input.accuracy >= 0 ? input.accuracy : null,
    speed: Number.isFinite(input.speed) && input.speed >= 0 ? input.speed : null,
    heading: Number.isFinite(input.heading) && input.heading >= 0 && input.heading <= 360 ? input.heading : null,
    // A phone clock ahead of the server is clamped to "now".
    recordedAt: Number.isFinite(recordedAt.getTime()) && recordedAt <= now ? recordedAt : now,
    receivedAt: now,
  };
};

const notifyDeviation = async (alert, trip, routeName) => {
  await AdminNotification.updateOne(
    { _id: `deviation:${alert._id}` },
    { $setOnInsert: { type: "route_deviation", entity: trip._id, readBy: [] } },
    { upsert: true }
  ).catch(() => { /* the alert stays in the deviation log (4.34 Exception) */ });
  publishAdminEvent("deviation:alert", {
    alertId: alert._id.toString(),
    tripId: trip._id.toString(),
    routeName,
    distanceMeters: alert.distanceMeters,
    raisedAt: alert.raisedAt,
  });
};

// Route deviation for the newest fix (4.34). Returns the trip fields to set.
const evaluateDeviation = async ({ trip, geometry, fix, distance, now }) => {
  const reliable = fix.accuracy === null || fix.accuracy <= DEVIATION_MAX_ACCURACY_METERS;
  if (!reliable || !Number.isFinite(distance)) return {};

  if (distance <= DEVIATION_DISTANCE_METERS) {
    // Back on route: reset the timer (Alternate Flow A) and end any alert.
    if (trip.activeDeviationAlert) {
      await DeviationAlert.updateOne({ _id: trip.activeDeviationAlert, endedAt: null }, { $set: { endedAt: now, endReason: "back_on_route" } });
      publishAdminEvent("deviation:ended", { alertId: idOf(trip.activeDeviationAlert), tripId: trip._id.toString() });
    }
    return { offRouteSince: null, activeDeviationAlert: null };
  }

  const offRouteSince = trip.offRouteSince ? new Date(trip.offRouteSince) : fix.recordedAt;
  if (trip.activeDeviationAlert) {
    await DeviationAlert.updateOne({ _id: trip.activeDeviationAlert }, { $max: { maxDistanceMeters: Math.round(distance) } });
    return { offRouteSince };
  }
  if (now.getTime() - offRouteSince.getTime() < DEVIATION_DURATION_SECONDS * 1000) return { offRouteSince };

  // One alert for this continuing deviation (REQ-231).
  const alert = await DeviationAlert.create({
    trip: trip._id,
    route: trip.route,
    driver: trip.driver,
    startedAt: offRouteSince,
    raisedAt: now,
    distanceMeters: Math.round(distance),
    maxDistanceMeters: Math.round(distance),
    latitude: fix.latitude,
    longitude: fix.longitude,
  });
  await notifyDeviation(alert, trip, geometry.route?.routeName || "Route");
  return { offRouteSince, activeDeviationAlert: alert._id };
};

// locations: [{ latitude, longitude, accuracy?, speed?, heading?, recordedAt? }]
// (a background task may deliver several at once). Returns the new state.
export const recordDriverLocations = async (userId, tripId, locations, now = new Date()) => {
  assertId(tripId, "Trip");
  const profile = await DriverProfile.findOne({ user: userId }).select("_id verificationStatus").lean();
  if (!profile || profile.verificationStatus !== "approved") {
    throw createError("Only approved drivers can share trip location.", 403, "DRIVER_NOT_APPROVED");
  }
  const trip = await Trip.findOne({ _id: tripId, driver: profile._id }).lean();
  if (!trip) throw createError("Trip not found.", 404);
  if (trip.tripStatus !== "in-progress") {
    throw createError(
      trip.tripStatus === "completed" || trip.tripStatus === "cancelled"
        ? "This trip has ended. Location sharing has stopped."
        : "Location is shared only while the trip is in progress.",
      409,
      "TRIP_NOT_ACTIVE",
      { tripStatus: trip.tripStatus }
    );
  }

  const fixes = locations.map((input) => toFix(input, now)).sort((a, b) => a.recordedAt - b.recordedAt);
  await TripLocation.insertMany(fixes.map((fix) => ({ ...fix, trip: trip._id, driver: userId })));

  const newest = fixes[fixes.length - 1];
  const isNewer = !trip.lastLocation || newest.recordedAt >= new Date(trip.lastLocation.recordedAt);
  const isRecent = now.getTime() - newest.recordedAt.getTime() <= MAX_FIX_AGE_MS;
  const geometry = await loadGeometry(trip.route);
  if (!isNewer || !isRecent) {
    return { accepted: fixes.length, tracking: buildTrackingState({ trip, geometry, now }) };
  }

  const eta = computeEta({ path: geometry.path, stops: geometry.stops, estimatedDurationMinutes: geometry.route?.estimatedDurationMinutes, point: [newest.longitude, newest.latitude], now });
  const deviation = await evaluateDeviation({ trip, geometry, fix: newest, distance: eta?.distanceFromRouteMeters ?? Infinity, now });

  const updated = await Trip.findOneAndUpdate(
    { _id: trip._id, tripStatus: "in-progress" },
    { $set: { lastLocation: newest, staleNotified: false, ...deviation } },
    { returnDocument: "after" }
  ).lean();
  if (!updated) throw createError("This trip has ended. Location sharing has stopped.", 409, "TRIP_NOT_ACTIVE");

  const tracking = buildTrackingState({ trip: updated, geometry, now });
  publishTripEvent(trip._id, "trip:location", { tracking });
  return { accepted: fixes.length, tracking };
};

// ---------- Stale detection (REQ-226) ----------

// Called every few seconds by the Socket.io server: tells viewers once
// when a trip's latest location becomes stale.
export const flagStaleTrips = async (now = new Date()) => {
  const cutoff = new Date(now.getTime() - STALE_AFTER_SECONDS * 1000);
  const trips = await Trip.find({ tripStatus: "in-progress", staleNotified: false, "lastLocation.receivedAt": { $lt: cutoff } })
    .select("_id lastLocation").limit(200).lean();
  for (const trip of trips) {
    const flagged = await Trip.updateOne({ _id: trip._id, staleNotified: false }, { $set: { staleNotified: true } });
    if (flagged.modifiedCount === 1) publishTripEvent(trip._id, "trip:stale", { lastUpdateAt: trip.lastLocation.receivedAt });
  }
  return trips.length;
};

// ---------- Trip status changes ----------

export const publishTripStatus = (tripId, tripStatus) => publishTripEvent(tripId, "trip:status", { tripStatus });

// Completed or cancelled: end any deviation, clear live state and close the
// trip's channel (REQ-132, REQ-228).
export const endTripTracking = async (tripId, tripStatus, now = new Date()) => {
  const trip = await Trip.findById(tripId).select("activeDeviationAlert").lean();
  if (trip?.activeDeviationAlert) {
    await DeviationAlert.updateOne({ _id: trip.activeDeviationAlert, endedAt: null }, { $set: { endedAt: now, endReason: "trip_ended" } });
  }
  await Trip.updateOne({ _id: tripId }, { $set: { offRouteSince: null, activeDeviationAlert: null } });
  closeTripChannel(tripId, tripStatus);
};

// ---------- Administrator monitoring (4.27) ----------

export const listActiveTrips = async (now = new Date()) => {
  const trips = await populateTrip(Trip.find({ tripStatus: { $in: ACTIVE_STATUSES } }).sort({ departureAt: 1 }).limit(100)).lean();
  const geometries = new Map();
  const result = [];
  for (const trip of trips) {
    const key = idOf(trip.route);
    if (!geometries.has(key)) geometries.set(key, await loadGeometry(trip.route));
    const geometry = geometries.get(key);
    result.push({ ...tripSummary(trip, geometry), tracking: buildTrackingState({ trip, geometry, now }), activeAlertId: idOf(trip.activeDeviationAlert) });
  }
  return { trips: result };
};

const toAlertDto = (alert) => ({
  id: alert._id.toString(),
  tripId: idOf(alert.trip),
  routeName: alert.route?.routeName || null,
  tripDate: alert.trip?.tripDate || null,
  departureTime: alert.trip?.departureAt ? toKarachiTime(alert.trip.departureAt) : null,
  startedAt: alert.startedAt,
  raisedAt: alert.raisedAt,
  distanceMeters: alert.distanceMeters,
  maxDistanceMeters: alert.maxDistanceMeters,
  latitude: alert.latitude,
  longitude: alert.longitude,
  endedAt: alert.endedAt,
  endReason: alert.endReason,
  acknowledgedAt: alert.acknowledgedAt,
});

export const listDeviationAlerts = async ({ tripId, limit = 50 } = {}) => {
  const filter = {};
  if (tripId) { assertId(tripId, "Trip"); filter.trip = tripId; }
  const alerts = await DeviationAlert.find(filter).sort({ raisedAt: -1 }).limit(limit)
    .populate("route", "routeName").populate("trip", "tripDate departureAt").lean();
  return { alerts: alerts.map(toAlertDto) };
};

export const acknowledgeDeviationAlert = async (alertId, adminId, now = new Date()) => {
  assertId(alertId, "Alert");
  const alert = await DeviationAlert.findOneAndUpdate(
    { _id: alertId },
    { $set: { acknowledgedAt: now, acknowledgedBy: adminId } },
    { returnDocument: "after" }
  ).populate("route", "routeName").populate("trip", "tripDate departureAt").lean();
  if (!alert) throw createError("Alert not found.", 404);
  return { alert: toAlertDto(alert) };
};
