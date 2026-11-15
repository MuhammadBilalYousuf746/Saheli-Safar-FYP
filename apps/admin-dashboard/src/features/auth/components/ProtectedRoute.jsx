import { Navigate, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "../context/AuthContext";
import { ErrorState, LoadingState } from "../../../shared/components/States";

// Only signed-in admins can open dashboard pages.
const ProtectedRoute = () => {
  const { isAuthenticated, isRestoring, restoreError, retryRestore, isExplicitLogout } = useAuth();
  const location = useLocation();

  if (isRestoring) {
    return <LoadingState fullPage label="Restoring your session…" />;
  }

  if (restoreError) {
    return <div className="state state-full"><ErrorState message={restoreError} onRetry={retryRestore} /></div>;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={isExplicitLogout ? null : { from: location }} />;
  }

  return <Outlet />;
};

export default ProtectedRoute;
