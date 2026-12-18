// One-time repair: active passenger accounts created before registration
// made a PassengerProfile (FYP-I builds) can sign in, but /profile/me and
// /verification/me return 404 because the profile is missing. This creates an
// empty profile (no emergency contact, verification "not_submitted") for each
// such account, exactly what completePassengerProfile creates today.
// Safe to run more than once: existing profiles are never changed.
//
// Usage:
//   npm run migrate:passenger-profiles:dry-run   (report only)
//   npm run migrate:passenger-profiles

import "dotenv/config";

import { parseArgs } from "node:util";
import mongoose from "mongoose";

import { connectDB } from "../src/config/db.js";
import User from "../src/modules/auth/models/user.model.js";
import PassengerProfile from "../src/modules/passenger/models/passenger.model.js";

const run = async () => {
  const { values } = parseArgs({
    options: { "dry-run": { type: "boolean", default: false } },
  });
  const dryRun = values["dry-run"];

  await connectDB();

  const passengers = await User.find({ role: "passenger", status: "active" }).select("_id").lean();
  const withProfile = new Set(
    (await PassengerProfile.find({ user: { $in: passengers.map((user) => user._id) } }).select("user").lean())
      .map((profile) => String(profile.user))
  );
  const missing = passengers.filter((user) => !withProfile.has(String(user._id)));

  console.log(
    `${missing.length} active passenger account(s) without a profile:` +
      (missing.length ? `\n  ${missing.map((user) => String(user._id)).join("\n  ")}` : "")
  );

  if (dryRun || missing.length === 0) {
    console.log(dryRun ? "Dry run: no changes made." : "Nothing to change.");
    return;
  }

  // Upsert so a profile created meanwhile is left as it is.
  const result = await PassengerProfile.bulkWrite(
    missing.map((user) => ({
      updateOne: {
        filter: { user: user._id },
        update: { $setOnInsert: { user: user._id } },
        upsert: true,
      },
    }))
  );

  console.log(`✅ Created ${result.upsertedCount} passenger profile(s).`);
};

run()
  .catch((error) => {
    console.error("❌", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
