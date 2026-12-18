import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, X } from "lucide-react";

import { useVehicleApi } from "../services/vehicle.service";
import Modal from "../../../shared/components/Modal";
import StatusBadge from "../../../shared/components/StatusBadge";
import { ErrorState, LoadingState } from "../../../shared/components/States";
import { capitalize, formatDateTime } from "../../../shared/utils/format";

const VEHICLE_CAPACITY = Object.freeze({ suzuki: 6, hiace: 10, coaster: 22 });

const Detail = ({ label, children }) => <div className="detail"><dt>{label}</dt><dd>{children || "—"}</dd></div>;

export default function VehicleDetailPage() {
  const { vehicleId } = useParams();
  const api = useVehicleApi();
  const [vehicle, setVehicle] = useState(null);
  const [error, setError] = useState("");
  const [decision, setDecision] = useState(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState(null);
  const sequence = useRef(0);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    setError("");
    setVehicle(null);
    try {
      const data = await api.get(vehicleId);
      if (current === sequence.current) setVehicle(data.vehicle);
    } catch (err) {
      if (current === sequence.current) setError(err.message);
    }
  }, [api, vehicleId]);

  useEffect(() => { load(); return () => { sequence.current++; }; }, [load]);

  const beginEdit = () => {
    setEditForm({
      plateNumber: vehicle.plateNumber || "",
      make: vehicle.make || "",
      model: vehicle.model || "",
      year: String(vehicle.year || ""),
      color: vehicle.color || "",
      type: vehicle.type || "suzuki",
      seatingCapacity: String(VEHICLE_CAPACITY[vehicle.type] || vehicle.seatingCapacity || ""),
    });
    setEditing(true);
  };

  const saveEdit = async () => {
    if (!editForm || busy) return;
    const current = sequence.current;
    setBusy(true); setError("");
    try {
      const data = await api.update(vehicleId, {
        ...editForm,
        year: Number(editForm.year),
        seatingCapacity: VEHICLE_CAPACITY[editForm.type],
      });
      if (current === sequence.current) {
        setVehicle(data.vehicle);
        setEditing(false);
        setNotice(data.message);
      }
    } catch (err) {
      if (current === sequence.current) setError(err.message);
    } finally {
      if (current === sequence.current) setBusy(false);
    }
  };

  const submitDecision = async () => {
    if (decision === "rejected" && reason.trim().length < 2) {
      setError("A rejection reason is required.");
      return;
    }
    const current = sequence.current;
    setBusy(true); setError(""); setNotice("");
    try {
      const data = await api.decide(vehicleId, { status: decision, ...(decision === "rejected" ? { reason: reason.trim() } : {}) });
      if (current === sequence.current) {
        setVehicle(data.vehicle); setNotice(data.message); setDecision(null); setReason("");
      }
    } catch (err) {
      if (current === sequence.current) setError(err.message);
    } finally {
      if (current === sequence.current) setBusy(false);
    }
  };

  const toggleActive = async () => {
    if (!vehicle || busy) return;
    const current = sequence.current;
    setBusy(true); setError("");
    try {
      const data = await api.setActive(vehicleId, !vehicle.isActive);
      if (current === sequence.current) { setVehicle(data.vehicle); setNotice(data.message); }
    } catch (err) {
      if (current === sequence.current) setError(err.message);
    } finally {
      if (current === sequence.current) setBusy(false);
    }
  };

  if (error && !vehicle) return <div className="page"><Link className="link" to="/vehicles"><ArrowLeft size={18} /> Back to vehicles</Link><ErrorState message={error} onRetry={load} /></div>;
  if (!vehicle) return <div className="page"><LoadingState label="Loading vehicle…" /></div>;

  return (
    <div className="page drivers-page drivers-detail-page">
      <Link className="link" to="/vehicles"><ArrowLeft size={18} /> Back to vehicles</Link>
      <header className="page-header"><div><h1>{vehicle.plateNumber}</h1><div className="badge-row"><StatusBadge value={vehicle.verificationStatus} /><StatusBadge value={vehicle.isActive ? "active" : "suspended"} /></div></div>
        <div className="action-row">
          <button className="btn btn-secondary" disabled={busy} onClick={beginEdit}>Edit</button>
          {vehicle.verificationStatus === "pending" && <button className="btn btn-success" disabled={busy} onClick={() => setDecision("approved")}><Check size={16} />Approve</button>}
          {vehicle.verificationStatus === "pending" && <button className="btn btn-danger" disabled={busy} onClick={() => setDecision("rejected")}><X size={16} />Reject</button>}
          <button className="btn btn-secondary" disabled={busy} onClick={toggleActive}>{vehicle.isActive ? "Deactivate" : "Activate"}</button>
        </div>
      </header>
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="drivers-detail-grid">
        <section className="drivers-detail-card"><h2 className="card-title">Vehicle information</h2><dl className="details">
          <Detail label="Plate number">{vehicle.plateNumber}</Detail><Detail label="Make">{vehicle.make}</Detail><Detail label="Model">{vehicle.model}</Detail><Detail label="Type">{capitalize(vehicle.type)}</Detail><Detail label="Year">{vehicle.year}</Detail><Detail label="Color">{vehicle.color}</Detail><Detail label="Passenger seating capacity">{vehicle.seatingCapacity}</Detail>
        </dl></section>
        <section className="drivers-detail-card"><h2 className="card-title">Assigned driver</h2><dl className="details">
          <Detail label="Driver">{vehicle.driverProfile?.fullName}</Detail><Detail label="Email">{vehicle.driverProfile?.email}</Detail><Detail label="Phone">{vehicle.driverProfile?.phone}</Detail><Detail label="Driver verification"><StatusBadge value={vehicle.driverProfile?.verificationStatus} /></Detail>
        </dl></section>
        <section className="drivers-detail-card"><h2 className="card-title">Verification</h2><dl className="details">
          <Detail label="Status"><StatusBadge value={vehicle.verificationStatus} /></Detail><Detail label="Reviewed">{formatDateTime(vehicle.verifiedAt)}</Detail><Detail label="Rejection reason">{vehicle.rejectionReason}</Detail>
        </dl></section>
      </div>
      {decision && <Modal open={Boolean(decision)} title={decision === "approved" ? "Approve vehicle?" : "Reject vehicle"} onClose={() => !busy && setDecision(null)}>
        {decision === "rejected" && <label className="field"><span>Rejection reason</span><textarea value={reason} maxLength={300} onChange={event => setReason(event.target.value)} /></label>}
        <div className="action-row"><button className="btn btn-secondary" disabled={busy} onClick={() => setDecision(null)}>Cancel</button><button className={decision === "approved" ? "btn btn-success" : "btn btn-danger"} disabled={busy} onClick={submitDecision}>{busy ? "Saving…" : decision === "approved" ? "Approve" : "Reject"}</button></div>
      </Modal>}
      {editing && editForm && <Modal open={editing} title="Edit vehicle" onClose={() => !busy && setEditing(false)}>
        <div className="details" style={{ display: "grid", gap: 12 }}>
          <label className="field"><span>Plate number</span><input value={editForm.plateNumber} maxLength={15} onChange={event => setEditForm({ ...editForm, plateNumber: event.target.value })} /></label>
          <label className="field"><span>Make</span><input value={editForm.make} maxLength={40} onChange={event => setEditForm({ ...editForm, make: event.target.value })} /></label>
          <label className="field"><span>Model</span><input value={editForm.model} maxLength={40} onChange={event => setEditForm({ ...editForm, model: event.target.value })} /></label>
          <label className="field"><span>Type</span><select value={editForm.type} onChange={event => setEditForm({ ...editForm, type: event.target.value, seatingCapacity: String(VEHICLE_CAPACITY[event.target.value]) })}><option value="suzuki">Suzuki — 6 Seater</option><option value="hiace">Hiace — 10 Seater</option><option value="coaster">Coaster — 22 Seater</option></select></label>
          <label className="field"><span>Year</span><input type="number" value={editForm.year} onChange={event => setEditForm({ ...editForm, year: event.target.value })} /></label>
          <label className="field"><span>Color</span><input value={editForm.color} maxLength={30} onChange={event => setEditForm({ ...editForm, color: event.target.value })} /></label>
          <label className="field"><span>Passenger seating capacity</span><input type="number" value={editForm.seatingCapacity} readOnly /></label>
        </div>
        <div className="action-row"><button className="btn btn-secondary" disabled={busy} onClick={() => setEditing(false)}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={saveEdit}>{busy ? "Saving…" : "Save changes"}</button></div>
      </Modal>}
    </div>
  );
}
