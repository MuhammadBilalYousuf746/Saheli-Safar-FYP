import dns from "node:dns";

// Checks that the domain after "@" can receive email (has MX records)
// before a verification code is sent. Catches typos such as gmial.com
// and made-up domains. It cannot tell whether a mailbox exists on a real
// domain: the emailed OTP remains the proof that the address is real.

const LOOKUP_TIMEOUT_MS = 5000;

// DNS answers that prove the domain does not receive mail.
const NO_MAIL_CODES = new Set([
  dns.NOTFOUND, // domain does not exist
  dns.NODATA, // domain exists but has no MX records
  dns.BADNAME,
  "ENOTFOUND",
  "ENODATA",
]);

const defaultResolveMx = (domain) =>
  new Promise((resolve, reject) => {
    dns.resolveMx(domain, (error, records) =>
      error ? reject(error) : resolve(records)
    );
  });

const withTimeout = (promise, ms) =>
  Promise.race([
    promise,
    new Promise((_, reject) => {
      const timer = setTimeout(() => {
        const error = new Error("MX lookup timed out.");
        error.code = "ETIMEOUT";
        reject(error);
      }, ms);
      timer.unref?.();
    }),
  ]);

// Returns "ok", "no_mail" or "unknown" (DNS unavailable).
export const checkEmailDomain = async (
  email,
  { resolveMx = defaultResolveMx, timeoutMs = LOOKUP_TIMEOUT_MS } = {}
) => {
  const domain = String(email).split("@").pop()?.trim().toLowerCase();
  if (!domain || !domain.includes(".")) return "no_mail";

  try {
    const records = await withTimeout(resolveMx(domain), timeoutMs);
    // A "null MX" (RFC 7505) has an empty exchange: the domain refuses mail.
    const usable = (records || []).filter(
      (record) => record && typeof record.exchange === "string" && record.exchange !== "" && record.exchange !== "."
    );
    return usable.length > 0 ? "ok" : "no_mail";
  } catch (error) {
    if (NO_MAIL_CODES.has(error?.code)) return "no_mail";
    // Network or resolver failure: do not block registration. The OTP
    // still has to be received before an account is created.
    console.warn("Email domain check unavailable.", {
      code: typeof error?.code === "string" ? error.code : "unknown",
    });
    return "unknown";
  }
};
