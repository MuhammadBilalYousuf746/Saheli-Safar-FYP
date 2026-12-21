import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { apiRequest } from "../../../shared/api/api";

const TOKEN_KEY = "saheli_admin_token";

const AuthContext = createContext(null);

const readToken = () => {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
};

const writeToken = (token) => {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // Storage unavailable: the session lasts until page reload.
  }
};

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(readToken);
  const [admin, setAdmin] = useState(null);
  const [isRestoring, setIsRestoring] = useState(Boolean(readToken()));
  const [restoreError, setRestoreError] = useState("");
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const sessionGeneration = useRef(0);
  const retryRestore = useCallback(() => {
    setRestoreError("");
    setIsRestoring(true);
    setRestoreAttempt((attempt) => attempt + 1);
  }, []);
  const [isExplicitLogout, setIsExplicitLogout] = useState(false);
  const [loginWelcome, setLoginWelcome] = useState(null);
  const consumeLoginWelcome = useCallback(() => setLoginWelcome(null), []);

  const logout = useCallback(({ explicit = false } = {}) => {
    sessionGeneration.current += 1;
    setRestoreError("");
    setIsExplicitLogout(explicit);
    setLoginWelcome(null);
    writeToken(null);
    setToken(null);
    setAdmin(null);
  }, []);

  const completeLogout = useCallback(() => setIsExplicitLogout(false), []);

  // Authenticated request. Expired or revoked sessions log out.
  const request = useCallback(
    async (endpoint, options = {}) => {
      const generation = sessionGeneration.current;
      try {
        return await apiRequest(endpoint, { ...options, token });
      } catch (error) {
        const invalidSession =
          (error.status === 401 && error.code !== "PASSWORD_CONFIRMATION_FAILED") ||
          error.code === "SESSION_INVALID";
        if (generation === sessionGeneration.current && invalidSession) {
          logout();
        }

        throw error;
      }
    },
    [token, logout]
  );

  const login = useCallback(async ({ email, password }) => {
    const data = await apiRequest("/admin/auth/login", {
      method: "POST",
      body: { email, password },
    });

    sessionGeneration.current += 1;
    setRestoreError("");
    writeToken(data.accessToken);
    setToken(data.accessToken);
    setAdmin(data.user);
    setLoginWelcome({ createdAt: Date.now() });
  }, []);

  // Restore the admin session after a page reload.
  useEffect(() => {
    if (!token || admin) {
      setIsRestoring(false);
      return;
    }

    let cancelled = false;
    const generation = sessionGeneration.current;
    setIsRestoring(true);
    setRestoreError("");

    apiRequest("/admin/profile/me", { token })
      .then((data) => {
        if (!cancelled && generation === sessionGeneration.current) setAdmin(data.user);
      })
      .catch((error) => {
        if (cancelled || generation !== sessionGeneration.current) return;
        if (error.status === 401 || error.status === 403) {
          logout();
        } else {
          setRestoreError("Unable to restore your session. Check your connection and try again.");
        }
      })
      .finally(() => {
        if (!cancelled && generation === sessionGeneration.current) setIsRestoring(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, admin, logout, restoreAttempt]);

  const value = useMemo(
    () => ({
      admin,
      isAuthenticated: Boolean(token && admin),
      isRestoring,
      restoreError,
      retryRestore,
      isExplicitLogout,
      completeLogout,
      loginWelcome,
      consumeLoginWelcome,
      login,
      logout,
      request,
      // For the live-tracking socket (Socket.io authenticates on connect).
      accessToken: token,
    }),
    [admin, token, isRestoring, restoreError, retryRestore, isExplicitLogout, completeLogout, loginWelcome, consumeLoginWelcome, login, logout, request]
  );

  return (
    <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }

  return context;
};
