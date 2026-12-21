import mongoose from "mongoose";

import Route from "../models/route.model.js";
import Schedule from "../models/schedule.model.js";
import Trip from "../models/trip.model.js";
import DriverProfile from "../../driver/models/driver.model.js";
import Vehicle from "../../vehicle/models/vehicle.model.js";
import { createError } from "../../../utils/app-error.js";
import {
  addMinutes,
  karachiDateTime,
  operatingDatesBetween,
  toKarachiDate,
  toKarachiTime,
} from "../transport-time.js";
import { cancelTripBookings, highestBookedSeat } from "../../booking/services/booking.service.js";
import { endTripTracking } from "../../tracking/tracking.service.js";

// Scheduled trips, driver/vehicle assignment and cancellation
// (SRS 4.24 Steps 2-4, REQ-162 – REQ-167, 4.31).

// States in which a trip still uses its driver and vehicle.
export const LIVE_TRIP_STATUSES = Object.freeze(["scheduled", "boarding", "in-progress"]);
// Non-final states an administrator may cancel (4.31, REQ-209, REQ-212).
export const CANCELLABLE_STATUSES = LIVE_TRIP_STATUSES;
// Gap kept between two trips of the same driver or vehicle.
export const TURNAROUND_MINUTES = 15;

const assertId = (id, label) => {
  if (!mongoose.isObjectIdOrHexString(id)) throw createError(`Invalid ${label} identifier.`, 400);
};

const pagination = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) });

const idOf = (value) => (value?._id || value)?.toString?.() || null;

// ---------- Pure rules (unit tested) ----------

// REQ-164 / REQ-165 / REQ-156: only approved, active drivers and vehicles.
export const driverAssignmentProblem = (profile) => {
  if (!profile) return "Driver not found.";
  if (profile.verificationStatus !== "approved") return "This driver is not approved. Only approved drivers can be assigned.";
  if (profile.user && profile.user.status !== "active") return "This driver's account is not active.";
  return null;
};

export const vehicleAssignmentProblem = (vehicle) => {
  if (!vehicle) return "Vehicle not found.";
  if (vehicle.verificationStatus !== "approved") return "This vehicle is not approved. Only approved vehicles can be assigned.";
  if (vehicle.isActive !== true) return "This vehicle is deactivated.";
  return null;
};

// Seats after a capacity change; booked seats must still fit.
export const planSeats = ({ totalSeats, availableSeats }, newTotal) => {
  const booked = totalSeats - availableSeats;
  if (booked > newTotal) {
    return { error: `${booked} seat(s) are already booked, more than the new capacity of ${newTotal}.` };
  }
  return { totalSeats: newTotal, availableSeats: newTotal - booked };
};

// Trip time window including turnaround, for overlap queries.
// Every booked seat number must still exist after a capacity change.
const assertBookedSeatsFit = async (tripId, newTotal) => {
  const highest = await highestBookedSeat(tripId);
  if (highest > newTotal) {
    throw createError(`Seat ${highest} is booked, but the new capacity is only ${newTotal} seats.`, 409, "TRIP_HAS_BOOKINGS");
  }
};

export const busyWindow = (departureAt, expectedArrivalAt) => ({
  start: addMinutes(departureAt, -TURNAROUND_MINUTES),
  end: addMinutes(expectedArrivalAt, TURNAROUND_MINUTES),
});

// ---------- DTO ----------

export const toTripDto = (trip) => {
  const route = trip.route && trip.route.routeName ? trip.route : null;
  const schedule = trip.schedule && trip.schedule.departureTime ? trip.schedule : null;
  const driver = trip.driver && trip.driver.verificationStatus ? trip.driver : null;
  const vehicle = trip.vehicle && trip.vehicle.plateNumber ? trip.vehicle : null;
  return {
    id: trip._id.toString(),
    tripDate: trip.tripDate,
    departureAt: trip.departureAt,
    departureTime: toKarachiTime(trip.departureAt),
    expectedArrivalAt: trip.expectedArrivalAt,
    routeId: idOf(trip.route),
    route: route ? { id: idOf(route), routeName: route.routeName, status: route.status } : null,
    scheduleId: idOf(trip.schedule),
    schedule: schedule ? { id: idOf(schedule), departureTime: schedule.departureTime, fareAmount: schedule.fareAmount } : null,
    fareAmount: trip.fareAmount,
    totalSeats: trip.totalSeats,
    availableSeats: trip.availableSeats,
    bookedSeats: trip.totalSeats - trip.availableSeats,
    isOpenForBooking: trip.isOpenForBooking,
    tripStatus: trip.tripStatus,
    driverProfileId: idOf(trip.driver),
    driver: driver ? {
      id: idOf(driver),
      fullName: driver.user?.fullName || null,
      phone: driver.user?.phone || null,
      verificationStatus: driver.verificationStatus,
    } : null,
    vehicleId: idOf(trip.vehicle),
    vehicle: vehicle ? {
      id: idOf(vehicle),
      plateNumber: vehicle.plateNumber,
      type: vehicle.type,
      seatingCapacity: vehicle.seatingCapacity,
      verificationStatus: vehicle.verificationStatus,
    } : null,
    cancelledAt: trip.cancelledAt,
    cancellationReason: trip.cancellationReason,
    boardingStartedAt: trip.boardingStartedAt,
    startedAt: trip.startedAt,
    completedAt: trip.completedAt,
    createdAt: trip.createdAt,
    updatedAt: trip.updatedAt,
  };
};

const populateTrip = (query) => query
  .populate("route", "routeName status estimatedDurationMinutes")
  .populate("schedule", "departureTime fareAmount status")
  .populate({ path: "driver", select: "user verificationStatus", populate: { path: "user", select: "fullName phone status" } })
  .populate("vehicle", "plateNumber type seatingCapacity verificationStatus isActive");

const findTrip = async (tripId) => {
  assertId(tripId, "trip");
  const trip = await Trip.findById(tripId);
  if (!trip) throw createError("Trip not found.", 404);
  return trip;
};

export const getTrip = async (tripId) => {
  assertId(tripId, "trip");
  const trip = await populateTrip(Trip.findById(tripId));
  if (!trip) throw createError("Trip not found.", 404);
  return toTripDto(trip);
};

// ---------- Assignment helpers ----------

const loadDriver = async (driverProfileId) => {
  assertId(driverProfileId, "driver");
  const profile = await DriverProfile.findById(driverProfileId)
    .select("user verificationStatus")
    .populate("user", "fullName phone status");
  const problem = driverAssignmentProblem(profile);
  if (problem) throw createError(problem, profile ? 409 : 404);
  return profile;
};

const loadVehicle = async (vehicleId) => {
  assertId(vehicleId, "vehicle");
  const vehicle = await Vehicle.findById(vehicleId).select("plateNumber type seatingCapacity verificationStatus isActive driver");
  const problem = vehicleAssignmentProblem(vehicle);
  if (problem) throw createError(problem, vehicle ? 409 : 404);
  return vehicle;
};

// A live trip of this driver/vehicle whose window overlaps [start, end).
const findOverlappingTrip = (field, id, { start, end }, excludeTripId = null) => {
  const filter = {
    [field]: id,
    tripStatus: { $in: LIVE_TRIP_STATUSES },
    departureAt: { $lt: end },
    expectedArrivalAt: { $gt: start },
  };
  if (excludeTripId) filter._id = { $ne: excludeTripId };
  return Trip.findOne(filter).select("tripDate departureAt");
};

const describeTrip = (trip) => `${trip.tripDate} ${toKarachiTime(trip.departureAt)}`;

const ensureAvailable = async ({ driver, vehicle, departureAt, expectedArrivalAt, excludeTripId }) => {
  const window = busyWindow(departureAt, expectedArrivalAt);
  const [driverClash, vehicleClash] = await Promise.all([
    driver ? findOverlappingTrip("driver", driver._id, window, excludeTripId) : null,
    vehicle ? findOverlappingTrip("vehicle", vehicle._id, window, excludeTripId) : null,
  ]);
  if (driverClash) throw createError(`This driver already has a trip at ${describeTrip(driverClash)} that overlaps this trip.`, 409);
  if (vehicleClash) throw createError(`This vehicle already has a trip at ${describeTrip(vehicleClash)} that overlaps this trip.`, 409);
};

const tripWindow = async (trip) => {
  if (trip.expectedArrivalAt) return { departureAt: trip.departureAt, expectedArrivalAt: trip.expectedArrivalAt };
  const route = await Route.findById(trip.route).select("estimatedDurationMinutes");
  return {
    departureAt: trip.departureAt,
    expectedArrivalAt: addMinutes(trip.departureAt, route?.estimatedDurationMinutes || 60),
  };
};

// Apply a change only if the trip is still in the state we read (no booking,
// assignment or cancellation happened in between).
const guardedUpdate = async (trip, update) => {
  const updated = await Trip.findOneAndUpdate(
    {
      _id: trip._id,
      tripStatus: trip.tripStatus,
      totalSeats: trip.totalSeats,
      availableSeats: trip.availableSeats,
    },
    update,
    { returnDocument: "after" }
  );
  if (!updated) throw createError("This trip was changed by someone else. Reload and try again.", 409, "TRIP_CHANGED");
  return getTrip(updated._id.toString());
};

// ---------- Queries ----------

export const listTrips = async ({ routeId, scheduleId, status, fromDate, toDate, assignment, page, limit }) => {
  const filter = {};
  if (routeId) filter.route = routeId;
  if (scheduleId) filter.schedule = scheduleId;
  if (status) filter.tripStatus = status;
  if (fromDate || toDate) {
    filter.tripDate = {};
    if (fromDate) filter.tripDate.$gte = fromDate;
    if (toDate) filter.tripDate.$lte = toDate;
  }
  if (assignment === "assigned") Object.assign(filter, { driver: { $ne: null }, vehicle: { $ne: null } });
  if (assignment === "unassigned") filter.$or = [{ driver: null }, { vehicle: null }];

  const [trips, total] = await Promise.all([
    populateTrip(Trip.find(filter).sort({ departureAt: 1 }).skip((page - 1) * limit).limit(limit)),
    Trip.countDocuments(filter),
  ]);
  return { trips: trips.map(toTripDto), pagination: pagination(page, limit, total) };
};

// Approved drivers and vehicles; with a trip, those already busy are marked.
export const getAssignmentOptions = async (tripId = null) => {
  const [profiles, vehicles] = await Promise.all([
    DriverProfile.find({ verificationStatus: "approved" })
      .select("user verificationStatus")
      .populate("user", "fullName phone status"),
    Vehicle.find({ verificationStatus: "approved", isActive: true })
      .select("plateNumber type seatingCapacity driver")
      .sort({ plateNumber: 1 }),
  ]);
  const drivers = profiles.filter((profile) => profile.user?.status === "active");

  const busyDrivers = new Set();
  const busyVehicles = new Set();
  if (tripId) {
    const trip = await findTrip(tripId);
    const { departureAt, expectedArrivalAt } = await tripWindow(trip);
    const { start, end } = busyWindow(departureAt, expectedArrivalAt);
    const clashes = await Trip.find({
      _id: { $ne: trip._id },
      tripStatus: { $in: LIVE_TRIP_STATUSES },
      departureAt: { $lt: end },
      expectedArrivalAt: { $gt: start },
    }).select("driver vehicle");
    clashes.forEach((clash) => {
      if (clash.driver) busyDrivers.add(clash.driver.toString());
      if (clash.vehicle) busyVehicles.add(clash.vehicle.toString());
    });
  }

  const vehicleByDriver = new Map(vehicles.map((vehicle) => [vehicle.driver?.toString(), vehicle._id.toString()]));
  const driverNames = new Map(drivers.map((profile) => [profile._id.toString(), profile.user.fullName]));

  return {
    drivers: drivers
      .map((profile) => ({
        id: profile._id.toString(),
        fullName: profile.user.fullName,
        phone: profile.user.phone,
        vehicleId: vehicleByDriver.get(profile._id.toString()) || null,
        busy: busyDrivers.has(profile._id.toString()),
      }))
      .sort((a, b) => (a.fullName || "").localeCompare(b.fullName || "")),
    vehicles: vehicles.map((vehicle) => ({
      id: vehicle._id.toString(),
      plateNumber: vehicle.plateNumber,
      type: vehicle.type,
      seatingCapacity: vehicle.seatingCapacity,
      driverProfileId: vehicle.driver?.toString() || null,
      ownerName: driverNames.get(vehicle.driver?.toString()) || null,
      busy: busyVehicles.has(vehicle._id.toString()),
    })),
  };
};

// ---------- Commands ----------

// Creates one trip per operating day in [fromDate, toDate] (REQ-162).
// Dates that already have a live trip, or whose departure has passed, are skipped.
export const generateTrips = async (scheduleId, { fromDate, toDate, plannedSeats, driverProfileId, vehicleId }) => {
  assertId(scheduleId, "schedule");
  const schedule = await Schedule.findById(scheduleId);
  if (!schedule) throw createError("Schedule not found.", 404);
  if (schedule.status !== "active") throw createError("Activate this schedule before creating trips.", 409);
  const route = await Route.findById(schedule.route).select("status estimatedDurationMinutes");
  if (!route) throw createError("Route not found.", 404);
  if (route.status !== "active") throw createError("Activate the route before creating trips.", 409);

  const today = toKarachiDate(new Date());
  if (fromDate < today) throw createError("Start date cannot be in the past.", 400);

  const driver = driverProfileId ? await loadDriver(driverProfileId) : null;
  const vehicle = vehicleId ? await loadVehicle(vehicleId) : null;
  const totalSeats = vehicle ? vehicle.seatingCapacity : plannedSeats;

  const dates = operatingDatesBetween(fromDate, toDate, schedule.operatingDays);
  const existing = new Set((await Trip.find({
    schedule: schedule._id,
    tripDate: { $in: dates },
    tripStatus: { $ne: "cancelled" },
  }).select("tripDate")).map((trip) => trip.tripDate));

  const created = [];
  const skipped = [];
  const now = new Date();

  for (const tripDate of dates) {
    if (existing.has(tripDate)) {
      skipped.push({ tripDate, reason: "A trip already exists for this date." });
      continue;
    }
    const departureAt = karachiDateTime(tripDate, schedule.departureTime);
    if (departureAt <= now) {
      skipped.push({ tripDate, reason: "Departure time has already passed." });
      continue;
    }
    const expectedArrivalAt = addMinutes(departureAt, route.estimatedDurationMinutes);

    let assign = Boolean(driver && vehicle);
    let note = null;
    if (assign) {
      try {
        await ensureAvailable({ driver, vehicle, departureAt, expectedArrivalAt });
      } catch (error) {
        assign = false;
        note = `Created without driver and vehicle: ${error.message}`;
      }
    }

    try {
      const trip = await Trip.create({
        schedule: schedule._id,
        route: schedule.route,
        tripDate,
        departureAt,
        expectedArrivalAt,
        fareAmount: schedule.fareAmount,
        totalSeats: assign ? totalSeats : plannedSeats,
        driver: assign ? driver._id : null,
        vehicle: assign ? vehicle._id : null,
        isOpenForBooking: assign,
      });
      created.push({ id: trip._id.toString(), tripDate, assigned: assign, note });
    } catch (error) {
      if (error?.code === 11000) {
        skipped.push({ tripDate, reason: "A trip already exists for this date." });
        continue;
      }
      throw error;
    }
  }

  return { created, skipped };
};

// Assign or clear the driver and vehicle of a scheduled trip (REQ-164, REQ-165).
export const assignTrip = async (tripId, { driverProfileId, vehicleId }) => {
  const trip = await findTrip(tripId);
  if (trip.tripStatus !== "scheduled") throw createError("Only a scheduled trip can be assigned or reassigned.", 409);
  if (trip.departureAt <= new Date()) throw createError("This trip's departure time has passed.", 409);

  const driver = driverProfileId ? await loadDriver(driverProfileId) : null;
  const vehicle = vehicleId ? await loadVehicle(vehicleId) : null;

  await ensureAvailable({ driver, vehicle, ...(await tripWindow(trip)), excludeTripId: trip._id });

  const seats = planSeats(trip, vehicle ? vehicle.seatingCapacity : trip.totalSeats);
  if (seats.error) throw createError(`This vehicle is too small: ${seats.error}`, 409, "TRIP_HAS_BOOKINGS");
  await assertBookedSeatsFit(trip._id, seats.totalSeats);

  const wasComplete = Boolean(trip.driver && trip.vehicle);
  const isComplete = Boolean(driver && vehicle);
  const route = await Route.findById(trip.route).select("status");
  // A fully assigned trip is published to passengers (4.24 Step 3); an
  // admin's earlier choice to close booking is kept on reassignment.
  const isOpenForBooking = isComplete && route?.status === "active" && (wasComplete ? trip.isOpenForBooking : true);

  return guardedUpdate(trip, {
    $set: {
      driver: driver?._id || null,
      vehicle: vehicle?._id || null,
      totalSeats: seats.totalSeats,
      availableSeats: seats.availableSeats,
      isOpenForBooking,
    },
  });
};

// Edit time, fare or planned seats of a scheduled trip (REQ-162, REQ-163,
// 4.24 Alternate Flow C).
export const updateTrip = async (tripId, { departureTime, fareAmount, totalSeats, confirmAffectedBookings }) => {
  const trip = await findTrip(tripId);
  if (trip.tripStatus !== "scheduled") throw createError("Only a scheduled trip can be edited.", 409);

  const bookedSeats = trip.totalSeats - trip.availableSeats;
  const changesPassengers = (departureTime !== undefined && departureTime !== toKarachiTime(trip.departureAt)) ||
    (fareAmount !== undefined && fareAmount !== trip.fareAmount);
  if (bookedSeats > 0 && changesPassengers && confirmAffectedBookings !== true) {
    throw createError(
      `This trip has ${bookedSeats} booked seat(s). Confirm the change; those passengers will be affected.`,
      409,
      "TRIP_HAS_BOOKINGS"
    );
  }

  const $set = {};
  if (fareAmount !== undefined) $set.fareAmount = fareAmount;

  if (departureTime !== undefined) {
    const current = await tripWindow(trip);
    const duration = current.expectedArrivalAt - current.departureAt;
    const departureAt = karachiDateTime(trip.tripDate, departureTime);
    if (departureAt <= new Date()) throw createError("The new departure time has already passed.", 400);
    const expectedArrivalAt = new Date(departureAt.getTime() + duration);
    await ensureAvailable({
      driver: trip.driver ? { _id: trip.driver } : null,
      vehicle: trip.vehicle ? { _id: trip.vehicle } : null,
      departureAt,
      expectedArrivalAt,
      excludeTripId: trip._id,
    });
    Object.assign($set, { departureAt, expectedArrivalAt });
  }

  if (totalSeats !== undefined && totalSeats !== trip.totalSeats) {
    if (trip.vehicle) throw createError("Seats follow the assigned vehicle's capacity. Change the vehicle instead.", 409);
    const seats = planSeats(trip, totalSeats);
    if (seats.error) throw createError(seats.error, 409, "TRIP_HAS_BOOKINGS");
    await assertBookedSeatsFit(trip._id, totalSeats);
    Object.assign($set, seats);
  }

  if (Object.keys($set).length === 0) return getTrip(tripId);
  return guardedUpdate(trip, { $set });
};

// Open or close a trip for passenger booking.
export const setTripBooking = async (tripId, isOpenForBooking) => {
  const trip = await findTrip(tripId);
  if (isOpenForBooking) {
    if (trip.tripStatus !== "scheduled") throw createError("Only a scheduled trip can be opened for booking.", 409);
    if (!trip.driver || !trip.vehicle) throw createError("Assign an approved driver and vehicle before opening booking.", 409);
    if (trip.departureAt <= new Date()) throw createError("This trip's departure time has passed.", 409);
    const route = await Route.findById(trip.route).select("status");
    if (route?.status !== "active") throw createError("This trip's route is inactive.", 409);
  }
  return guardedUpdate(trip, { $set: { isOpenForBooking } });
};

// Cancel a non-final trip with a recorded reason (REQ-167, 4.31). Its active
// bookings are cancelled in the same transaction (REQ-206). Returns the trip
// and how many bookings were cancelled.
export const cancelTrip = async (tripId, adminId, reason) => {
  assertId(tripId, "trip");
  const now = new Date();
  const cancelledBookings = await mongoose.connection.transaction(async (session) => {
    const trip = await Trip.findOneAndUpdate(
      { _id: tripId, tripStatus: { $in: CANCELLABLE_STATUSES } },
      {
        $set: {
          tripStatus: "cancelled",
          isOpenForBooking: false,
          cancelledAt: now,
          cancelledBy: adminId,
          cancellationReason: reason,
        },
      },
      { returnDocument: "after", session }
    );
    if (!trip) {
      const existing = await Trip.findById(tripId).select("tripStatus").session(session);
      if (!existing) throw createError("Trip not found.", 404);
      throw createError(`This trip is already ${existing.tripStatus} and cannot be cancelled.`, 409);
    }
    return cancelTripBookings(trip._id, { adminId, reason, now }, session);
  });
  // Live tracking stops and the trip's channel closes (REQ-228).
  await endTripTracking(tripId, "cancelled", now);
  // Passenger notification of the cancellation (REQ-213) comes with notifications.
  return { trip: await getTrip(tripId), cancelledBookings };
};
