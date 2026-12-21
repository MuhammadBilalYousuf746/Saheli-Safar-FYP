import mongoose from "mongoose";

import Trip from "../transport/models/trip.model.js";
import DriverProfile from "../driver/models/driver.model.js";
import TripLocation from "./models/trip-location.model.js";
import { createError } from "../../utils/app-error.js";

// Real-device GPS proof of concept (FYP-I, SRS 4.19).
//
// - Only the assigned, approved driver of an in-progress trip may send
//   locations (REQ-130, REQ-222). Each fix is stored with a timestamp
//   (REQ-131) and kept for 24 hours (trip-location.model.js).
// - The trip keeps its newest fix as lastLocation.
//
// Passenger live tracking and ETA (4.10), administrator monitoring (4.27),
// real-time channels (4.33) and route-deviation alerts (4.34) are FYP-II.

export const UPDATE_INTERVAL_SECONDS = 10;
// Fixes older than this are history only; they never replace lastLocation.
const MAX_FIX_AGE_MS = 10 * 60 * 1000;

const assertId = (id, label) => {
  if (!mongoose.isObjectIdOrHexString(id)) throw createError(`${label} not found.`, 404);
};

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

const notActive = (tripStatus) => createError(
  tripStatus === "completed" || tripStatus === "cancelled"
    ? "This trip has ended. Location sharing has stopped."
    : "Location is shared only while the trip is in progress.",
  409,
  "TRIP_NOT_ACTIVE",
  { tripStatus }
);

// locations: [{ latitude, longitude, accuracy?, speed?, heading?, recordedAt? }]
// (a background task may deliver several at once).
export const recordDriverLocations = async (userId, tripId, locations, now = new Date()) => {
  assertId(tripId, "Trip");
  const profile = await DriverProfile.findOne({ user: userId }).select("_id verificationStatus").lean();
  if (!profile || profile.verificationStatus !== "approved") {
    throw createError("Only approved drivers can share trip location.", 403, "DRIVER_NOT_APPROVED");
  }
  const trip = await Trip.findOne({ _id: tripId, driver: profile._id }).select("tripStatus lastLocation").lean();
  if (!trip) throw createError("Trip not found.", 404);
  if (trip.tripStatus !== "in-progress") throw notActive(trip.tripStatus);

  const fixes = locations.map((input) => toFix(input, now)).sort((a, b) => a.recordedAt - b.recordedAt);
  await TripLocation.insertMany(fixes.map((fix) => ({ ...fix, trip: trip._id, driver: userId })));

  const newest = fixes[fixes.length - 1];
  const isNewer = !trip.lastLocation || newest.recordedAt >= new Date(trip.lastLocation.recordedAt);
  const isRecent = now.getTime() - newest.recordedAt.getTime() <= MAX_FIX_AGE_MS;
  if (isNewer && isRecent) {
    const updated = await Trip.updateOne({ _id: trip._id, tripStatus: "in-progress" }, { $set: { lastLocation: newest } });
    if (updated.matchedCount !== 1) throw notActive("completed");
  }

  return { accepted: fixes.length, updateIntervalSeconds: UPDATE_INTERVAL_SECONDS };
};
