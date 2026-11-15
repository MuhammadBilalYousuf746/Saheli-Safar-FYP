import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { AlertCircle, Eye, EyeOff, Lock, Mail } from "lucide-react";

import logo from "../../../assets/logo.png";
import { useAuth } from "../context/AuthContext";
import { getAdminLoginRedirect } from "../admin-access";
import { isValidEmail } from "../../../shared/utils/validation";

const validateEmail = (value) => {
  const email = value.trim();
  if (!email) return "Email address is required.";
  if (!isValidEmail(email)) {
    return "Please enter a valid email address.";
  }
  return "";
};

const LoginPage = () => {
  const { admin, login, isAuthenticated, isExplicitLogout, completeLogout } = useAuth();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [hasValidated, setHasValidated] = useState(false);
  const [credentialsRejected, setCredentialsRejected] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const inputVersionRef = useRef(0);
  const emailError = hasValidated ? validateEmail(email) : "";
  const passwordError = hasValidated && !password ? "Password is required." : "";

  const clearRequestError = () => {
    inputVersionRef.current += 1;
    setError("");
    setCredentialsRejected(false);
  };

  // Complete explicit logout only once Login has a clean router location.
  // Auth can clear before BrowserRouter finishes its navigation transition.
  useEffect(() => {
    if (isExplicitLogout && !location.state?.from) completeLogout();
  }, [isExplicitLogout, location.state, completeLogout]);

  if (isExplicitLogout && location.state?.from) {
    return <Navigate to="/login" replace state={null} />;
  }

  const redirectTo = getAdminLoginRedirect(
    admin,
    location.state?.from
      ? `${location.state.from.pathname}${location.state.from.search || ""}${location.state.from.hash || ""}`
      : undefined
  );

  if (isAuthenticated) {
    return <Navigate to={redirectTo} replace />;
  }

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submittingRef.current) return;
    setHasValidated(true);
    setError("");
    setCredentialsRejected(false);
    if (validateEmail(email) || !password) return;

    submittingRef.current = true;
    const inputVersion = inputVersionRef.current;
    setIsSubmitting(true);

    try {
      await login({ email: email.trim(), password });
    } catch (err) {
      if (inputVersion === inputVersionRef.current) {
        const invalidCredentials = err.status === 401;
        setCredentialsRejected(invalidCredentials);
        setError(invalidCredentials
          ? "Incorrect email or password. Please try again."
          : err.message || "Unable to sign in. Please try again.");
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="login-page login-page--login">
      <div className="login-card">
        <div className="login-card-toolbar">
        </div>
        <img src={logo} alt="Saheli Safar" className="login-logo" />
        <span className="login-eyebrow">ADMINISTRATION PORTAL</span>
        <h1>Welcome back</h1>
        <p className="muted">Sign in to manage drivers and users.</p>

        <form onSubmit={handleSubmit} className="form" noValidate>
          <label className="field">
            <span>Email</span>
            <div className="input-icon">
              <Mail size={16} aria-hidden="true" />
              <input
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  clearRequestError();
                }}
                aria-invalid={Boolean(emailError || credentialsRejected)}
                aria-describedby={emailError ? "login-email-error" : credentialsRejected ? "login-request-error" : undefined}
                placeholder="admin@sahelisafar.com"
                required
              />
            </div>
            {emailError && (
              <span id="login-email-error" className="login-field-error" role="alert">
                <AlertCircle size={14} aria-hidden="true" />
                <span>{emailError}</span>
              </span>
            )}
          </label>

          <label className="field">
            <span>Password</span>
            <div className="input-icon password-control">
              <Lock size={16} aria-hidden="true" />
              <input
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  clearRequestError();
                }}
                aria-invalid={Boolean(passwordError || credentialsRejected)}
                aria-describedby={passwordError ? "login-password-error" : credentialsRejected ? "login-request-error" : undefined}
                placeholder="••••••••"
                required
              />
              <button
                type="button"
                className="password-toggle"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((visible) => !visible)}
              >
                {showPassword ? (
                  <EyeOff size={18} aria-hidden="true" />
                ) : (
                  <Eye size={18} aria-hidden="true" />
                )}
              </button>
            </div>
            {passwordError && (
              <span id="login-password-error" className="login-field-error" role="alert">
                <AlertCircle size={14} aria-hidden="true" />
                <span>{passwordError}</span>
              </span>
            )}
          </label>

          <div className="forgot-password-row">
            <Link to="/forgot-password">Forgot Password?</Link>
          </div>

          {error && (
            <p id="login-request-error" className="form-error login-request-error" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}

          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
          >
            {isSubmitting && <span className="spinner login-button-spinner" aria-hidden="true" />}
            {isSubmitting ? "Signing in..." : "Sign in"}
          </button>
        </form>

        {location.state?.passwordChanged && (
          <p className="notice success-note login-success" role="status">
            Your password has been changed successfully. Please sign in again.
          </p>
        )}
      </div>
    </div>
  );
};

export default LoginPage;
