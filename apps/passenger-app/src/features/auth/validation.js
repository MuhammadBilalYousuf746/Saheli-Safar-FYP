// Field validation shared by the passenger auth screens.
// Each function returns an error message, or "" when the value is valid.

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
const NAME_PATTERN = /^[A-Za-z][A-Za-z .'-]*$/;

export const normalizeEmail = (value) => value.trim().toLowerCase();

// Pakistani mobile number without the leading 0 / +92, e.g. 3001234567.
export const toPhoneDigits = (value) =>
  value.trim().replace(/\D/g, "").replace(/^(92|0)/, "");

export const validateFullName = (value) => {
  const name = value.trim();
  if (!name) return "Please enter your full name.";
  if (name.length < 2) return "Name must be at least 2 characters.";
  if (!NAME_PATTERN.test(name)) return "Name can only contain letters and spaces.";
  return "";
};

export const validateEmail = (value) => {
  const email = normalizeEmail(value);
  if (!email) return "Please enter your email address.";
  if (!email.includes("@")) return "Email must include @ (for example you@gmail.com).";
  if (!EMAIL_PATTERN.test(email)) return "Please enter a valid email address, like you@gmail.com.";
  return "";
};

export const validatePhone = (digits) => {
  if (!digits) return "Please enter your mobile number.";
  if (!digits.startsWith("3")) return "Mobile number must start with 3, like 300 1234567.";
  if (digits.length !== 10) return "Mobile number must be 10 digits after +92.";
  return "";
};

// Login accepts an email address or a Pakistani mobile number.
export const validateLoginIdentifier = (value) => {
  const identifier = value.trim();
  if (!identifier) return "Please enter your email or mobile number.";
  if (identifier.includes("@")) return validateEmail(identifier);
  return /^3\d{9}$/.test(toPhoneDigits(identifier))
    ? ""
    : "Enter a valid mobile number, like 0300 1234567.";
};

export const validateNewPassword = (password) => {
  if (!password) return "Please create a password.";
  const missing = [];
  if (password.length < 8) missing.push("8+ characters");
  if (!/[A-Z]/.test(password)) missing.push("an uppercase letter");
  if (!/[a-z]/.test(password)) missing.push("a lowercase letter");
  if (!/\d/.test(password)) missing.push("a number");
  return missing.length ? `Password needs ${missing.join(", ")}.` : "";
};

export const validatePasswordConfirmation = (password, confirmation) => {
  if (!confirmation) return "Please confirm your password.";
  if (confirmation !== password) return "Passwords do not match.";
  return "";
};
