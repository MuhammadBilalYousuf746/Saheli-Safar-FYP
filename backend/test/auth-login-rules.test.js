// SRS 4.1 Alternate Flow B, 4.2 Alternate Flow B (REQ-013, REQ-014)
// and Full Access verification permission (REQ-154).
// The User model is stubbed, so no database is needed.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";

import User from "../src/modules/auth/models/user.model.js";
import { loginAppUser, startRegistration } from "../src/modules/auth/services/auth.service.js";
import { errorHandler } from "../src/middlewares/errorHandler.js";
import { createError } from "../src/utils/app-error.js";
import {
  FULL_ACCESS_PERMISSIONS,
  getPermissionsForAccessLevel,
} from "../src/modules/admin/services/admin.service.js";

// User.findOne(...).select(...) resolves to `user`.
const stubFindOne = (resolveFor) =>
  mock.method(User, "findOne", (filter) => ({
    select: async () => resolveFor(filter),
  }));

const rejection = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail("expected the call to throw");
};

test.afterEach(() => mock.restoreAll());

test("unknown account gets the generic invalid-credentials message (REQ-014)", async () => {
  stubFindOne(() => null);
  const error = await rejection(loginAppUser({ email: "a@b.com", password: "x", role: "passenger" }));
  assert.equal(error.statusCode, 401);
  assert.equal(error.message, "Invalid email or password.");
  assert.equal(error.code, undefined);
});

test("pending account without a password is told to finish registration (REQ-013)", async () => {
  stubFindOne(() => ({ role: "passenger", status: "pending", isEmailVerified: true, passwordHash: undefined }));
  const error = await rejection(loginAppUser({ email: "a@b.com", password: "x", role: "passenger" }));
  assert.equal(error.statusCode, 403);
  assert.equal(error.code, "REGISTRATION_INCOMPLETE");
  assert.match(error.message, /registration is not complete/i);
});

test("an active account with an unverified email cannot log in (REQ-013)", async () => {
  const passwordHash = await bcrypt.hash("Secret123", 4);
  stubFindOne(() => ({ role: "passenger", status: "active", isEmailVerified: false, passwordHash }));
  const error = await rejection(loginAppUser({ email: "a@b.com", password: "Secret123", role: "passenger" }));
  assert.equal(error.statusCode, 403);
  assert.equal(error.code, "REGISTRATION_INCOMPLETE");
});

test("wrong password still gets the generic message, not the account state", async () => {
  const passwordHash = await bcrypt.hash("Secret123", 4);
  stubFindOne(() => ({ role: "passenger", status: "active", isEmailVerified: false, passwordHash }));
  const error = await rejection(loginAppUser({ email: "a@b.com", password: "Wrong999", role: "passenger" }));
  assert.equal(error.statusCode, 401);
  assert.equal(error.code, undefined);
});

test("registering an existing email returns EMAIL_ALREADY_REGISTERED (4.1 Alt B)", async () => {
  stubFindOne((filter) => (filter.email ? { role: "passenger", status: "active" } : null));
  const error = await rejection(startRegistration({
    fullName: "Ayesha Khan", email: "a@b.com", phone: "+923001234567",
    role: "passenger", sendEmail: async () => {},
  }));
  assert.equal(error.statusCode, 409);
  assert.equal(error.code, "EMAIL_ALREADY_REGISTERED");
});

test("error handler forwards only public error codes", () => {
  const send = (err) => {
    let body;
    const res = { headersSent: false, status() { return this; }, json(payload) { body = payload; return this; } };
    errorHandler(err, {}, res, () => {});
    return body;
  };
  assert.equal(send(createError("x", 403, "REGISTRATION_INCOMPLETE")).code, "REGISTRATION_INCOMPLETE");
  assert.equal(send(createError("x", 400, "SOME_INTERNAL_CODE")).code, undefined);
});

test("Full Access includes passenger verification; Standard does not (REQ-154)", () => {
  assert.deepEqual([...FULL_ACCESS_PERMISSIONS].sort(), ["manageAdmins", "verifyPassengers"]);
  assert.deepEqual(getPermissionsForAccessLevel([], "full").sort(), ["manageAdmins", "verifyPassengers"]);
  assert.deepEqual(getPermissionsForAccessLevel(["manageAdmins", "verifyPassengers"], "standard"), []);
});
