// Demo transport data for Karachi: 3 routes with ordered stops, morning and
// evening schedules with fares, and trips for the coming days. Uses the same
// services as the Admin Dashboard, so all SRS 4.24 validation applies.
//
// Safe to run more than once: routes that already exist (by name) are left
// alone, and trips are never duplicated for a schedule and date.
//
// Usage:
//   npm run seed:transport:dry-run              report only
//   npm run seed:transport                      routes, schedules, 7 days of trips
//   npm run seed:transport -- --days 14         trips for 14 days
//   npm run seed:transport -- --demo-drivers    also add 3 approved demo drivers
//                                               and vans, and assign them
//
// Demo drivers use @demo.sahelisafar.test addresses and have no password, so
// they cannot sign in. They exist only so trips have an approved driver and
// vehicle in demos.
//
// Stop coordinates are close to the real places but approximate. Check them
// on the route map in the Admin Dashboard and drag a stop to correct it.

import "dotenv/config";

import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import mongoose from "mongoose";

import { connectDB } from "../src/config/db.js";
import User from "../src/modules/auth/models/user.model.js";
import DriverProfile from "../src/modules/driver/models/driver.model.js";
import Vehicle from "../src/modules/vehicle/models/vehicle.model.js";
import Route from "../src/modules/transport/models/route.model.js";
import Schedule from "../src/modules/transport/models/schedule.model.js";
import { createRoute } from "../src/modules/transport/services/route.service.js";
import { createSchedule } from "../src/modules/transport/services/schedule.service.js";
import { generateTrips } from "../src/modules/transport/services/trip.service.js";
import { addDays, toKarachiDate } from "../src/modules/transport/transport-time.js";

const MON_SAT = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export const ROUTES = [
  {
    routeName: "Gulshan-e-Iqbal to Saddar",
    description: "University Road and M.A. Jinnah Road via Hassan Square and Gurumandir.",
    estimatedDurationMinutes: 55,
    stops: [
      ["NIPA Chowrangi", 24.9177, 67.0973],
      ["Hassan Square", 24.9040, 67.0770],
      ["Civic Centre", 24.9010, 67.0735],
      ["Jail Chowrangi", 24.8919, 67.0606],
      ["Gurumandir", 24.8824, 67.0393],
      ["Numaish Chowrangi", 24.8778, 67.0346],
      ["Saddar (Empress Market)", 24.8601, 67.0300],
    ],
    schedules: [
      { departureTime: "07:30", operatingDays: MON_SAT, fareAmount: 150 },
      { departureTime: "17:30", operatingDays: MON_SAT, fareAmount: 150 },
    ],
  },
  {
    routeName: "Gulistan-e-Jauhar to Clifton",
    description: "Rashid Minhas Road and Shahrah-e-Faisal via Karsaz, Nursery and FTC.",
    estimatedDurationMinutes: 60,
    stops: [
      ["Jauhar Chowrangi", 24.9150, 67.1330],
      ["Millennium Mall", 24.9007, 67.1158],
      ["Drigh Road", 24.8870, 67.1170],
      ["Karsaz", 24.8781, 67.0924],
      ["Nursery", 24.8620, 67.0640],
      ["FTC", 24.8566, 67.0456],
      ["Teen Talwar", 24.8335, 67.0333],
    ],
    schedules: [
      { departureTime: "08:00", operatingDays: MON_SAT, fareAmount: 180 },
      { departureTime: "17:00", operatingDays: MON_SAT, fareAmount: 180 },
    ],
  },
  {
    routeName: "North Nazimabad to Saddar",
    description: "Shahrah-e-Sher Shah Suri and Nazimabad via Teen Hatti and Gurumandir.",
    estimatedDurationMinutes: 50,
    stops: [
      ["Hyderi Market", 24.9353, 67.0418],
      ["Nazimabad No. 7", 24.9185, 67.0340],
      ["Teen Hatti", 24.8889, 67.0456],
      ["Gurumandir", 24.8824, 67.0393],
      ["Numaish Chowrangi", 24.8778, 67.0346],
      ["Saddar (Empress Market)", 24.8601, 67.0300],
    ],
    schedules: [
      { departureTime: "07:45", operatingDays: MON_SAT, fareAmount: 130 },
      { departureTime: "18:00", operatingDays: MON_SAT, fareAmount: 130 },
    ],
  },
];

const DEMO_DRIVERS = [
  { name: "Demo Driver Ayesha", type: "hiace", plate: "DEMO-101", make: "Toyota", model: "Hiace" },
  { name: "Demo Driver Sana", type: "coaster", plate: "DEMO-102", make: "Toyota", model: "Coaster" },
  { name: "Demo Driver Hina", type: "suzuki", plate: "DEMO-103", make: "Suzuki", model: "Bolan" },
];

const ensureDemoDrivers = async () => {
  const pairs = [];
  for (const [index, demo] of DEMO_DRIVERS.entries()) {
    const n = index + 1;
    const email = `driver${n}@demo.sahelisafar.test`;
    let user = await User.findOne({ email });
    if (!user) {
      user = await User.create({
        fullName: demo.name,
        email,
        phone: `+92300990000${n}`,
        role: "driver",
        status: "active",
        isEmailVerified: true,
      });
    }
    let profile = await DriverProfile.findOne({ user: user._id });
    if (!profile) {
      profile = await DriverProfile.create({
        user: user._id,
        cnic: `42000-990000${n}-${n}`,
        licenseNumber: `DEMO-LIC-${n}`,
        vehicle: { type: demo.type, make: demo.make, model: demo.model, year: 2021, color: "White", plateNumber: demo.plate, seatingCapacity: 0 },
        verificationStatus: "approved",
        verifiedAt: new Date(),
      });
    }
    let vehicle = await Vehicle.findOne({ driver: profile._id });
    if (!vehicle) {
      vehicle = await Vehicle.create({
        driver: profile._id,
        plateNumber: demo.plate,
        make: demo.make,
        model: demo.model,
        year: 2021,
        color: "White",
        type: demo.type,
        seatingCapacity: 0,
        verificationStatus: "approved",
        verifiedAt: new Date(),
      });
    }
    pairs.push({ profile, vehicle, name: demo.name });
  }
  return pairs;
};

const run = async () => {
  const { values } = parseArgs({
    options: {
      "dry-run": { type: "boolean", default: false },
      "demo-drivers": { type: "boolean", default: false },
      days: { type: "string", default: "7" },
    },
  });
  const days = Number(values.days);
  if (!Number.isInteger(days) || days < 1 || days > 31) throw new Error("--days must be a whole number from 1 to 31.");

  await connectDB();
  await Promise.all([Route.init(), Schedule.init()]);

  const fromDate = addDays(toKarachiDate(new Date()), 1);
  const toDate = addDays(fromDate, days - 1);
  console.log(`Trips window: ${fromDate} to ${toDate} (Asia/Karachi).`);

  if (values["dry-run"]) {
    for (const route of ROUTES) {
      const exists = await Route.exists({ routeName: route.routeName });
      console.log(`${exists ? "exists " : "create "} ${route.routeName} (${route.stops.length} stops, ${route.schedules.length} schedules)`);
    }
    console.log(values["demo-drivers"] ? "Would ensure 3 approved demo drivers and vans." : "No demo drivers (add --demo-drivers).");
    console.log("Dry run: no changes made.");
    return;
  }

  const drivers = values["demo-drivers"] ? await ensureDemoDrivers() : [];
  if (drivers.length) console.log(`Demo drivers ready: ${drivers.map((driver) => driver.name).join(", ")}.`);

  let created = 0;
  let skipped = 0;
  let assignmentIndex = 0;

  for (const spec of ROUTES) {
    let route = await Route.findOne({ routeName: spec.routeName });
    if (route) {
      console.log(`Route exists: ${spec.routeName}`);
    } else {
      const detail = await createRoute({
        routeName: spec.routeName,
        description: spec.description,
        estimatedDurationMinutes: spec.estimatedDurationMinutes,
        stops: spec.stops.map(([stopName, latitude, longitude]) => ({ stopName, latitude, longitude })),
      });
      route = await Route.findById(detail.id);
      console.log(`Route created: ${spec.routeName}`);
    }

    for (const scheduleSpec of spec.schedules) {
      let schedule = await Schedule.findOne({ route: route._id, departureTime: scheduleSpec.departureTime });
      if (!schedule) {
        const dto = await createSchedule(route._id.toString(), scheduleSpec);
        schedule = await Schedule.findById(dto.id);
        console.log(`  Schedule created: ${scheduleSpec.departureTime}, Rs ${scheduleSpec.fareAmount}`);
      }
      if (schedule.status !== "active") continue;

      const pair = drivers.length ? drivers[assignmentIndex % drivers.length] : null;
      assignmentIndex += 1;
      const result = await generateTrips(schedule._id.toString(), {
        fromDate,
        toDate,
        plannedSeats: 10,
        ...(pair ? { driverProfileId: pair.profile._id.toString(), vehicleId: pair.vehicle._id.toString() } : {}),
      });
      created += result.created.length;
      skipped += result.skipped.length;
      const unassigned = result.created.filter((trip) => !trip.assigned).length;
      console.log(`  ${scheduleSpec.departureTime}: ${result.created.length} trip(s) created, ${result.skipped.length} skipped${pair ? `, driver ${pair.name}` : ""}${unassigned && pair ? `, ${unassigned} left unassigned (driver busy)` : ""}`);
    }
  }

  console.log(`Done. ${created} trip(s) created, ${skipped} skipped.`);
};

// Run only when executed as a script (npm run seed:transport). Importing this
// file, e.g. for ROUTES, must never connect to the database from .env.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
    .catch((error) => {
      console.error("Seeding failed:", error.message);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}
