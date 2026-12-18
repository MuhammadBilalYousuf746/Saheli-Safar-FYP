// One-time migration: Full Access admins (manageAdmins) also receive
// verifyPassengers, matching FULL_ACCESS_PERMISSIONS in admin.service.js
// (SRS REQ-152 – REQ-154). Standard Access admins are not changed.
// Safe to run more than once.
//
// Usage:
//   npm run migrate:full-access:dry-run   (report only)
//   npm run migrate:full-access

import "dotenv/config";

import { parseArgs } from "node:util";
import mongoose from "mongoose";

import { connectDB } from "../src/config/db.js";
import User from "../src/modules/auth/models/user.model.js";

const run = async () => {
  const { values } = parseArgs({
    options: { "dry-run": { type: "boolean", default: false } },
  });
  const dryRun = values["dry-run"];

  await connectDB();

  const filter = {
    role: "admin",
    permissions: "manageAdmins",
    $nor: [{ permissions: "verifyPassengers" }],
  };

  const admins = await User.find(filter).select("email").lean();
  console.log(
    `${admins.length} Full Access admin(s) without verifyPassengers:` +
      (admins.length ? `\n  ${admins.map((admin) => admin.email).join("\n  ")}` : "")
  );

  if (dryRun || admins.length === 0) {
    console.log(dryRun ? "Dry run: no changes made." : "Nothing to change.");
    return;
  }

  const result = await User.updateMany(filter, {
    $addToSet: { permissions: "verifyPassengers" },
  });

  console.log(`✅ verifyPassengers granted to ${result.modifiedCount} admin(s).`);
};

run()
  .catch((error) => {
    console.error("❌", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
