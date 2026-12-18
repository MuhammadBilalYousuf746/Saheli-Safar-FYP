import { useMemo } from "react";
import { useAuth } from "../../auth/context/AuthContext";

export const useVehicleApi = () => {
  const { request } = useAuth();
  return useMemo(() => ({
    list: query => request("/admin/vehicles", { query }),
    get: vehicleId => request(`/admin/vehicles/${vehicleId}`),
    update: (vehicleId, body) => request(`/admin/vehicles/${vehicleId}`, { method: "PATCH", body }),
    decide: (vehicleId, body) => request(`/admin/vehicles/${vehicleId}/verification`, { method: "PATCH", body }),
    setActive: (vehicleId, isActive) => request(`/admin/vehicles/${vehicleId}/status`, { method: "PATCH", body: { isActive } }),
  }), [request]);
};
