import test, { mock } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import User from "../src/modules/auth/models/user.model.js";
import { checkEmailDomain } from "../src/utils/email-domain.js";
import { startRegistration } from "../src/modules/auth/services/auth.service.js";

mongoose.set("bufferCommands", false);

const dnsError = (code) => Object.assign(new Error(code), { code });

test("domain with MX records is accepted", async () => {
  const result = await checkEmailDomain("a@gmail.com", {
    resolveMx: async () => [{ exchange: "gmail-smtp-in.l.google.com", priority: 5 }],
  });
  assert.equal(result, "ok");
});

test("non-existent domain and domain without MX are rejected", async () => {
  for (const code of ["ENOTFOUND", "ENODATA"]) {
    const result = await checkEmailDomain("a@gmial.con", {
      resolveMx: async () => { throw dnsError(code); },
    });
    assert.equal(result, "no_mail", code);
  }
});

test("null MX (domain refuses mail) is rejected", async () => {
  const result = await checkEmailDomain("a@example.com", {
    resolveMx: async () => [{ exchange: "", priority: 0 }],
  });
  assert.equal(result, "no_mail");
});

test("DNS outage or timeout does not block registration", async () => {
  const failing = await checkEmailDomain("a@gmail.com", {
    resolveMx: async () => { throw dnsError("ECONNREFUSED"); },
  });
  assert.equal(failing, "unknown");

  const slow = await checkEmailDomain("a@gmail.com", {
    resolveMx: () => new Promise(() => {}),
    timeoutMs: 20,
  });
  assert.equal(slow, "unknown");
});

test("registration with a fake domain sends no code (EMAIL_DOMAIN_INVALID)", async (t) => {
  t.after(() => mock.restoreAll());
  mock.method(User, "findOne", () => ({ select: async () => null }));
  const sendEmail = mock.fn(async () => {});

  const error = await startRegistration({
    fullName: "Ayesha Khan",
    email: "ayesha@asdfqwer-not-real.com",
    phone: "+923001234567",
    role: "passenger",
    sendEmail,
    resolveMx: async () => { throw dnsError("ENOTFOUND"); },
  }).then(() => null, (e) => e);

  assert.equal(error?.statusCode, 400);
  assert.equal(error.code, "EMAIL_DOMAIN_INVALID");
  assert.equal(sendEmail.mock.callCount(), 0);
});
