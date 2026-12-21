
// Create an expected application error with an HTTP status code.
// The centralized error handler sends its message to the client.
const applicationErrors = new WeakSet();
export const isApplicationError = error => applicationErrors.has(error);

// Codes clients may branch on. Only these are forwarded in API responses.
export const PUBLIC_ERROR_CODES = new Set([
  "PASSWORD_CONFIRMATION_FAILED",
  "REGISTRATION_INCOMPLETE",
  "EMAIL_ALREADY_REGISTERED",
  "PHONE_ALREADY_REGISTERED",
  "EMAIL_DOMAIN_INVALID",
  "TRIP_HAS_BOOKINGS",
  "TRIP_CHANGED",
  // Booking engine (SRS 4.6, 4.7, 4.29, 4.30)
  "VERIFICATION_REQUIRED",
  "TRIP_NOT_BOOKABLE",
  "TRIP_FULL",
  "SEAT_TAKEN",
  "ALREADY_BOOKED",
  "IDEMPOTENCY_KEY_REUSED",
  "BOOKING_NOT_CANCELLABLE",
  // Trip lifecycle and QR boarding (SRS 4.31, 4.32)
  "DRIVER_NOT_APPROVED",
  "BOARDING_NOT_OPEN",
  "TICKET_INVALID",
  "TICKET_WRONG_TRIP",
  "TICKET_EXPIRED",
  "ALREADY_CHECKED_IN",
  // Live tracking (SRS 4.10, 4.19)
  "TRACKING_FORBIDDEN",
  "TRIP_NOT_ACTIVE",
]);

// `data` is a small object of non-sensitive values the client may use, such
// as the id of an existing booking; it is sent with public codes only.
export const createError = (message, statusCode, code, data) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) error.code = code;
  if (data) error.data = data;
  applicationErrors.add(error);
  return error;
};
