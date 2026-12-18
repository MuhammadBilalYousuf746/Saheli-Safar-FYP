import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useVehicleApi } from "../services/vehicle.service";
import Pagination from "../../../shared/components/Pagination";
import StatusBadge from "../../../shared/components/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "../../../shared/components/States";
import { capitalize, formatDate } from "../../../shared/utils/format";
import { withQueryUpdates } from "../../../shared/utils/search-params";
import Modal from "../../../shared/components/Modal";
import { useAuth } from "../../auth/context/AuthContext";

const VEHICLE_CAPACITY = Object.freeze({ suzuki: 6, hiace: 10, coaster: 22 });

const verificationOptions = [
  { value: "", label: "All verification" },
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];

export default function VehiclesPage() {
  const api = useVehicleApi();
  const { request } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const [creating, setCreating] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState("");
  const [createForm, setCreateForm] = useState({
    driverProfileId: "",
    type: "suzuki",
    make: "",
    model: "",
    year: "",
    color: "",
    plateNumber: "",
  });
  const search = searchParams.get("search") || "";
  const verificationStatus = searchParams.get("verificationStatus") || "";
  const activeFilter = searchParams.get("isActive") || "";
  const vehicleType = searchParams.get("type") || "";
  const page = Number(searchParams.get("page")) || 1;

  const load = useCallback(async () => {
    const current = ++sequence.current;
    setError("");
    setData(null);
    try {
      const result = await api.list({ search, verificationStatus, isActive: activeFilter, type: vehicleType, page, limit: 20 });
      if (current === sequence.current) setData(result);
    } catch (err) {
      if (current === sequence.current) setError(err.message);
    }
  }, [api, search, verificationStatus, activeFilter, vehicleType, page]);

  useEffect(() => { load(); return () => { sequence.current++; }; }, [load]);
  const updateParams = updates => setSearchParams(withQueryUpdates(searchParams, updates));

  const createVehicle = async () => {
    setCreateBusy(true);
    setCreateError("");
    try {
      const body = {
        ...createForm,
        year: Number(createForm.year),
        seatingCapacity: VEHICLE_CAPACITY[createForm.type],
      };
      await request("/admin/vehicles", { method: "POST", body });
      setCreating(false);
      setCreateForm({
        driverProfileId: "",
        type: "suzuki",
        make: "",
        model: "",
        year: "",
        color: "",
        plateNumber: "",
      });
      load();
    } catch (err) {
      setCreateError(err.message);
    } finally {
      setCreateBusy(false);
    }
  };

  return (
    <div className="page drivers-page">
      <header className="page-header">
        <div><h1>Vehicles</h1><p className="muted">Manage registered vehicles and verification status.</p></div>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>Create Vehicle</button>
        {Number.isInteger(data?.pagination?.total) && <div className="users-count"><strong>{data.pagination.total}</strong><span>Total vehicles</span></div>}
      </header>

      <form className="filters users-filters" role="search" onSubmit={event => {
        event.preventDefault();
        updateParams({ search: new FormData(event.currentTarget).get("search").trim(), page: "" });
      }}>
        <label className="field field-inline users-search-field"><span>Search vehicles</span><input key={search} type="search" name="search" defaultValue={search} maxLength={100} placeholder="Plate, make, model or color" /></label>
        <label className="field field-inline"><span>Verification status</span><select value={verificationStatus} onChange={event => updateParams({ verificationStatus: event.target.value, page: "" })}>
          {verificationOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select></label>
        <label className="field field-inline"><span>Vehicle type</span><select value={vehicleType} onChange={event => updateParams({ type: event.target.value, page: "" })}>
          <option value="">All types</option><option value="suzuki">Suzuki</option><option value="hiace">Hiace</option><option value="coaster">Coaster</option>
        </select></label>
        <label className="field field-inline"><span>Active status</span><select value={activeFilter} onChange={event => updateParams({ isActive: event.target.value, page: "" })}>
          <option value="">All statuses</option><option value="true">Active</option><option value="false">Inactive</option>
        </select></label>
        <div className="users-filter-actions"><button type="submit" className="btn btn-primary">Search</button><button type="button" className="btn btn-secondary" onClick={() => updateParams({ search: "", verificationStatus: "", isActive: "", type: "", page: "" })}>Clear</button></div>
      </form>

      <section className="drivers-list-card" aria-label="Vehicle directory">
        {error ? <ErrorState message={error} onRetry={load} /> : !data ? <LoadingState label="Loading vehicles…" /> : data.vehicles.length === 0 ? <EmptyState title="No vehicles found" message="Vehicles appear after an authorized vehicle is created or a driver completes registration." /> : (
          <>
            <div className="table-wrap"><table className="table"><thead><tr><th>Plate</th><th>Vehicle</th><th>Capacity</th><th>Assigned driver</th><th>Verification</th><th>Status</th><th>Added</th><th>Actions</th></tr></thead><tbody>
              {data.vehicles.map(vehicle => <tr key={vehicle.id}>
                <td className="mono"><strong>{vehicle.plateNumber}</strong></td>
                <td>{vehicle.make} {vehicle.model}<span className="cell-sub">{capitalize(vehicle.type)} · {vehicle.year}</span></td>
                <td>{vehicle.seatingCapacity} seats</td>
                <td>{vehicle.driverProfile?.fullName || "Not assigned"}<span className="cell-sub">{vehicle.driverProfile?.email || ""}</span></td>
                <td><StatusBadge value={vehicle.verificationStatus} /></td>
                <td><StatusBadge value={vehicle.isActive ? "active" : "suspended"} /></td>
                <td>{formatDate(vehicle.createdAt)}</td>
                <td><Link className="link" to={`/vehicles/${vehicle.id}`}>View details</Link></td>
              </tr>)}
            </tbody></table></div>
            <Pagination pagination={data.pagination} onPageChange={next => updateParams({ page: String(next) })} />
          </>
        )}
      </section>
      {creating && (
        <Modal open={creating} title="Create Vehicle" onClose={() => !createBusy && setCreating(false)}>
          {createError && <p role="alert">{createError}</p>}
          <div className="details" style={{ display: "grid", gap: 12 }}>
            <label className="field"><span>Driver profile ID</span><input value={createForm.driverProfileId} maxLength={24} onChange={event => setCreateForm({ ...createForm, driverProfileId: event.target.value.trim() })} /></label>
            <label className="field"><span>Vehicle type</span><select value={createForm.type} onChange={event => setCreateForm({ ...createForm, type: event.target.value })}><option value="suzuki">Suzuki — 6 Seater</option><option value="hiace">Hiace — 10 Seater</option><option value="coaster">Coaster — 22 Seater</option></select></label>
            <label className="field"><span>Passenger seating capacity</span><input type="number" value={VEHICLE_CAPACITY[createForm.type]} readOnly /></label>
            <label className="field"><span>Plate number</span><input value={createForm.plateNumber} maxLength={15} onChange={event => setCreateForm({ ...createForm, plateNumber: event.target.value })} /></label>
            <label className="field"><span>Make</span><input value={createForm.make} maxLength={40} onChange={event => setCreateForm({ ...createForm, make: event.target.value })} /></label>
            <label className="field"><span>Model</span><input value={createForm.model} maxLength={40} onChange={event => setCreateForm({ ...createForm, model: event.target.value })} /></label>
            <label className="field"><span>Manufacturing year</span><input type="number" value={createForm.year} onChange={event => setCreateForm({ ...createForm, year: event.target.value })} /></label>
            <label className="field"><span>Color</span><input value={createForm.color} maxLength={30} onChange={event => setCreateForm({ ...createForm, color: event.target.value })} /></label>
          </div>
          <div className="action-row"><button className="btn btn-secondary" disabled={createBusy} onClick={() => setCreating(false)}>Cancel</button><button className="btn btn-primary" disabled={createBusy} onClick={createVehicle}>{createBusy ? "Creating…" : "Create"}</button></div>
        </Modal>
      )}
    </div>
  );
}
