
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
]);

export const createError = (message, statusCode, code) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) error.code = code;
  applicationErrors.add(error);
  return error;
};
