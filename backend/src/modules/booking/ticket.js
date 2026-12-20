import { createHmac, timingSafeEqual } from "node:crypto";

// Signed QR boarding tickets (SRS 4.32, REQ-214 – REQ-221).
//
// Token:  SAHELI-TICKET:1:<bookingId>:<tripId>:<ticketCode>:<signature>
//   - bound to its booking and trip (REQ-215);
//   - ticketCode is the booking's stored random reference, so a ticket can
//     be replaced by changing it;
//   - signature = HMAC-SHA256 over everything before it, base64url, checked
//     on the server before anything else (REQ-216). The client never decides.
//
// The signing key is QR_TICKET_SECRET if set, otherwise a key derived from
// JWT_ACCESS_SECRET (so no new setting is needed to run the project).

const VERSION_PREFIX = "SAHELI-TICKET:1:";
const PATTERN = /^SAHELI-TICKET:1:([a-f0-9]{24}):([a-f0-9]{24}):([a-f0-9]{32}):([A-Za-z0-9_-]{43})$/;

// Ticket validity window around the scheduled departure (4.32 scope note).
export const TICKET_VALID_BEFORE_MINUTES = 30;
export const TICKET_VALID_AFTER_MINUTES = 15;

const signingKey = () => {
  const own = process.env.QR_TICKET_SECRET;
  if (own && Buffer.byteLength(own) >= 32) return own;
  const base = process.env.JWT_ACCESS_SECRET;
  if (!base || Buffer.byteLength(base) < 32) {
    throw new Error("QR_TICKET_SECRET or JWT_ACCESS_SECRET must be configured (32+ characters).");
  }
  // Domain-separated: a QR signature can never be used as a JWT signature.
  return createHmac("sha256", base).update("saheli-safar/qr-ticket/v1").digest();
};

const sign = (body) => createHmac("sha256", signingKey()).update(body).digest("base64url");

export const signTicket = ({ bookingId, tripId, ticketCode }) => {
  const body = `${VERSION_PREFIX}${bookingId}:${tripId}:${ticketCode}`;
  return `${body}:${sign(body)}`;
};

const safeEqual = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
};

// { bookingId, tripId, ticketCode } when the text is a ticket with a valid
// signature; null when it is not a ticket or was tampered with.
export const verifyTicket = (text) => {
  const match = PATTERN.exec(String(text || "").trim());
  if (!match) return null;
  const [, bookingId, tripId, ticketCode, signature] = match;
  const body = `${VERSION_PREFIX}${bookingId}:${tripId}:${ticketCode}`;
  if (!safeEqual(sign(body), signature)) return null;
  return { bookingId, tripId, ticketCode };
};

export const ticketCodeMatches = safeEqual;

export const ticketWindow = (departureAt) => {
  const departure = new Date(departureAt).getTime();
  return {
    validFrom: new Date(departure - TICKET_VALID_BEFORE_MINUTES * 60000),
    validUntil: new Date(departure + TICKET_VALID_AFTER_MINUTES * 60000),
  };
};
