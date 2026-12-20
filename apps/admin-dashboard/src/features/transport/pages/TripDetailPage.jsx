import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Ban, CirclePause, CirclePlay, Pencil, UserRoundCheck } from "lucide-react";

import { SeatMeter } from "./TripsPage";
import TripBookings from "../components/TripBookings";
import {
  fieldErrors,
  formatClock,
  formatRupees,
  formatTripDate,
  SEAT_OPTIONS,
  useTransportApi,
} from "../services/transport.service";
import Modal from "../../../shared/components/Modal";
import StatusBadge from "../../../shared/components/StatusBadge";
import { ErrorState, LoadingState } from "../../../shared/components/States";
import { capitalize, formatDateTime, formatPhone } from "../../../shared/utils/format";

const Detail = ({ label, children }) => <div className="detail"><dt>{label}</dt><dd>{children ?? "—"}</dd></div>;

const arrivalTime = (trip) => (trip.expectedArrivalAt
  ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(trip.expectedArrivalAt))
  : null);

// One trip: details, driver/vehicle assignment, edits, booking and
// cancellation (SRS 4.24 Steps 2-4, REQ-162 – REQ-167, 4.31).
export default function TripDetailPage() {
  const { tripId } = useParams();
  const api = useTransportApi();
  const [trip, setTrip] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState(null); // edit | cancel | booking
  const sequence = useRef(0);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    setError("");
    try {
      const data = await api.getTrip(tripId);
      if (current === sequence.current) setTrip(data.trip);
    } catch (err) {
      if (current === sequence.current) setError(err.message);
    }
  }, [api, tripId]);

  useEffect(() => { load(); return () => { sequence.current++; }; }, [load]);

  const saved = (data) => {
    setTrip(data.trip);
    setNotice(data.message);
    setError("");
    setDialog(null);
  };

  if (error && !trip) {
    return <div className="page"><Link className="drivers-back-link" to="/trips"><ArrowLeft size={18} /> Back to trips</Link><ErrorState message={error} onRetry={load} /></div>;
  }
  if (!trip) return <div className="page"><LoadingState label="Loading trip…" /></div>;

  const isScheduled = trip.tripStatus === "scheduled";
  const departed = new Date(trip.departureAt) <= new Date();
  const cancellable = ["scheduled", "boarding", "in-progress"].includes(trip.tripStatus);

  return (
    <div className="page transport-page">
      <Link className="drivers-back-link" to={trip.routeId ? `/trips?routeId=${trip.routeId}` : "/trips"}><ArrowLeft size={18} /> Back to trips</Link>
      <header className="page-header">
        <div>
          <h1>{formatTripDate(trip.tripDate)} · {formatClock(trip.departureTime)}</h1>
          <div className="badge-row">
            <StatusBadge value={trip.tripStatus} />
            {trip.isOpenForBooking ? <StatusBadge value="active" label="Open for booking" /> : <StatusBadge value="inactive" label="Booking closed" />}
            {trip.route && <Link className="link small" to={`/routes/${trip.route.id}`}>{trip.route.routeName}</Link>}
          </div>
        </div>
        <div className="action-row">
          {isScheduled && <button type="button" className="btn btn-secondary" onClick={() => setDialog("edit")}><Pencil size={15} />Edit trip</button>}
          {isScheduled && (trip.isOpenForBooking
            ? <button type="button" className="btn btn-secondary" onClick={() => setDialog("booking")}><CirclePause size={15} />Close booking</button>
            : <button type="button" className="btn btn-secondary" disabled={!trip.driver || !trip.vehicle || departed} title={!trip.driver || !trip.vehicle ? "Assign a driver and vehicle first" : undefined} onClick={() => setDialog("booking")}><CirclePlay size={15} />Open booking</button>)}
          {cancellable && <button type="button" className="btn btn-danger" onClick={() => setDialog("cancel")}><Ban size={15} />Cancel trip</button>}
        </div>
      </header>

      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {trip.tripStatus === "cancelled" && (
        <p className="inline-note destructive-note" role="status">Cancelled {formatDateTime(trip.cancelledAt)} — {trip.cancellationReason}</p>
      )}

      <div className="transport-grid">
        <section className="transport-card">
          <h2 className="card-title">Trip</h2>
          <dl className="details">
            <Detail label="Route">{trip.route?.routeName}</Detail>
            <Detail label="Date">{formatTripDate(trip.tripDate)}</Detail>
            <Detail label="Departure">{formatClock(trip.departureTime)}</Detail>
            <Detail label="Expected arrival">{arrivalTime(trip) ? formatClock(arrivalTime(trip)) : null}</Detail>
            <Detail label="Fare">{formatRupees(trip.fareAmount)}</Detail>
            <Detail label="Seats booked"><SeatMeter trip={trip} /></Detail>
            <Detail label="Seats available">{trip.availableSeats}</Detail>
            <Detail label="Schedule">{trip.schedule ? `${formatClock(trip.schedule.departureTime)} · default ${formatRupees(trip.schedule.fareAmount)}` : null}</Detail>
          </dl>
        </section>

        <AssignmentCard trip={trip} api={api} editable={isScheduled && !departed} onSaved={saved} />
      </div>

      {/* Bookings on this trip (SRS 4.25); reloads when the trip changes. */}
      <TripBookings tripId={trip.id} api={api} refreshKey={trip.updatedAt} onChanged={load} />

      {dialog === "edit" && <EditTripDialog trip={trip} api={api} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog === "booking" && <BookingDialog trip={trip} api={api} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog === "cancel" && <CancelTripDialog trip={trip} api={api} onClose={() => setDialog(null)} onSaved={saved} />}
    </div>
  );
}

function AssignmentCard({ trip, api, editable, onSaved }) {
  const [options, setOptions] = useState(null);
  const [form, setForm] = useState({ driverProfileId: trip.driverProfileId || "", vehicleId: trip.vehicleId || "" });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setForm({ driverProfileId: trip.driverProfileId || "", vehicleId: trip.vehicleId || "" });
  }, [trip.driverProfileId, trip.vehicleId]);

  useEffect(() => {
    if (!editable) return;
    let active = true;
    api.assignmentOptions(trip.id).then((data) => active && setOptions(data)).catch((err) => active && setError(err.message));
    return () => { active = false; };
  }, [api, trip.id, editable, trip.updatedAt]);

  const chooseDriver = (driverProfileId) => {
    const driver = options?.drivers.find((item) => item.id === driverProfileId);
    setForm((current) => ({ ...current, driverProfileId, vehicleId: driver?.vehicleId && !current.vehicleId ? driver.vehicleId : current.vehicleId }));
    setErrors({});
  };

  const save = async (body) => {
    setBusy(true);
    setError("");
    setErrors({});
    try {
      onSaved(await api.assignTrip(trip.id, body));
    } catch (err) {
      const fromApi = fieldErrors(err);
      setErrors(fromApi);
      if (!Object.keys(fromApi).length) setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    const found = {};
    if (!form.driverProfileId) found.driverProfileId = "Choose an approved driver.";
    if (!form.vehicleId) found.vehicleId = "Choose an approved vehicle.";
    setErrors(found);
    if (Object.keys(found).length) return;
    save({ driverProfileId: form.driverProfileId, vehicleId: form.vehicleId });
  };

  const changed = form.driverProfileId !== (trip.driverProfileId || "") || form.vehicleId !== (trip.vehicleId || "");
  const selectedVehicle = options?.vehicles.find((vehicle) => vehicle.id === form.vehicleId);

  return (
    <section className="transport-card">
      <h2 className="card-title">Driver and vehicle</h2>
      <dl className="details">
        <Detail label="Driver">{trip.driver ? <>{trip.driver.fullName}<span className="cell-sub">{formatPhone(trip.driver.phone)}</span></> : "Not assigned"}</Detail>
        <Detail label="Vehicle">{trip.vehicle ? `${trip.vehicle.plateNumber} · ${capitalize(trip.vehicle.type)} · ${trip.vehicle.seatingCapacity} seats` : "Not assigned"}</Detail>
      </dl>

      {!editable ? <p className="muted small">Assignment can be changed only for a scheduled trip that has not departed.</p> : !options ? <p className="muted small">{error || "Loading approved drivers and vehicles…"}</p> : (
        <div className="transport-form" style={{ marginTop: 12 }}>
          <p className="muted small">Only approved drivers and approved, active vehicles are listed. “Busy” means already on an overlapping trip.</p>
          <label className="field"><span>Driver</span>
            <select value={form.driverProfileId} aria-invalid={errors.driverProfileId ? "true" : undefined} onChange={(event) => chooseDriver(event.target.value)}>
              <option value="">Choose a driver</option>
              {options.drivers.map((driver) => (
                <option key={driver.id} value={driver.id} disabled={driver.busy && driver.id !== trip.driverProfileId}>
                  {driver.fullName}{driver.busy && driver.id !== trip.driverProfileId ? " — busy" : ""}
                </option>
              ))}
            </select>
            {errors.driverProfileId && <span className="field-error" role="alert">{errors.driverProfileId}</span>}
          </label>
          <label className="field"><span>Vehicle</span>
            <select value={form.vehicleId} aria-invalid={errors.vehicleId ? "true" : undefined} onChange={(event) => { setForm({ ...form, vehicleId: event.target.value }); setErrors({}); }}>
              <option value="">Choose a vehicle</option>
              {options.vehicles.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id} disabled={(vehicle.busy && vehicle.id !== trip.vehicleId) || vehicle.seatingCapacity < trip.bookedSeats}>
                  {vehicle.plateNumber} · {capitalize(vehicle.type)} · {vehicle.seatingCapacity} seats{vehicle.ownerName ? ` (${vehicle.ownerName})` : ""}
                  {vehicle.busy && vehicle.id !== trip.vehicleId ? " — busy" : vehicle.seatingCapacity < trip.bookedSeats ? " — too small" : ""}
                </option>
              ))}
            </select>
            {errors.vehicleId && <span className="field-error" role="alert">{errors.vehicleId}</span>}
          </label>
          {selectedVehicle && selectedVehicle.seatingCapacity !== trip.totalSeats && (
            <p className="muted small">Seats will change from {trip.totalSeats} to {selectedVehicle.seatingCapacity} to match this vehicle.</p>
          )}
          {options.drivers.length === 0 && <p className="muted small">No approved drivers yet. <Link className="link" to="/drivers">Review drivers</Link>.</p>}
          {options.vehicles.length === 0 && <p className="muted small">No approved vehicles yet. <Link className="link" to="/vehicles">Review vehicles</Link>.</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="action-row">
            {(trip.driverProfileId || trip.vehicleId) && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => save({ driverProfileId: null, vehicleId: null })}>Remove assignment</button>}
            <button type="button" className="btn btn-primary" disabled={busy || !changed} onClick={submit}><UserRoundCheck size={15} />{busy ? "Saving…" : "Save assignment"}</button>
          </div>
        </div>
      )}
    </section>
  );
}

function EditTripDialog({ trip, api, onClose, onSaved }) {
  const [form, setForm] = useState({ departureTime: trip.departureTime, fareAmount: String(trip.fareAmount), totalSeats: String(trip.totalSeats) });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [confirmMessage, setConfirmMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (confirmAffectedBookings = false) => {
    const found = {};
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(form.departureTime)) found.departureTime = "Choose a departure time.";
    const fare = Number(form.fareAmount);
    if (form.fareAmount === "" || !Number.isInteger(fare) || fare < 0) found.fareAmount = "Fare must be a whole number of rupees (0 or more).";
    setErrors(found);
    if (Object.keys(found).length) return;

    const body = {};
    if (form.departureTime !== trip.departureTime) body.departureTime = form.departureTime;
    if (fare !== trip.fareAmount) body.fareAmount = fare;
    if (!trip.vehicle && Number(form.totalSeats) !== trip.totalSeats) body.totalSeats = Number(form.totalSeats);
    if (Object.keys(body).length === 0) { onClose(); return; }
    if (confirmAffectedBookings) body.confirmAffectedBookings = true;

    setBusy(true);
    setError("");
    try {
      onSaved(await api.updateTrip(trip.id, body));
    } catch (err) {
      if (err.code === "TRIP_HAS_BOOKINGS" && !confirmAffectedBookings && (body.departureTime || body.fareAmount !== undefined)) {
        setConfirmMessage(err.message);
      } else {
        const fromApi = fieldErrors(err);
        setErrors(fromApi);
        if (!Object.keys(fromApi).length) setError(err.message);
      }
      setBusy(false);
    }
  };

  return (
    <Modal title="Edit trip" onClose={() => !busy && onClose()}>
      <div className="transport-form">
        <div className="transport-form-row">
          <label className="field"><span>Departure time</span>
            <input type="time" value={form.departureTime} aria-invalid={errors.departureTime ? "true" : undefined} onChange={(event) => { setForm({ ...form, departureTime: event.target.value }); setConfirmMessage(""); }} />
            {errors.departureTime && <span className="field-error" role="alert">{errors.departureTime}</span>}
          </label>
          <label className="field"><span>Fare (Rs)</span>
            <input type="number" min={0} step={1} value={form.fareAmount} aria-invalid={errors.fareAmount ? "true" : undefined} onChange={(event) => { setForm({ ...form, fareAmount: event.target.value }); setConfirmMessage(""); }} />
            {errors.fareAmount && <span className="field-error" role="alert">{errors.fareAmount}</span>}
          </label>
        </div>
        <label className="field"><span>Seats</span>
          {trip.vehicle
            ? <input value={`${trip.totalSeats} (set by vehicle ${trip.vehicle.plateNumber})`} readOnly />
            : <select value={form.totalSeats} onChange={(event) => setForm({ ...form, totalSeats: event.target.value })}>
              {SEAT_OPTIONS.map((option) => <option key={option.value} value={option.value} disabled={option.value < trip.bookedSeats}>{option.label}</option>)}
            </select>}
          {errors.totalSeats && <span className="field-error" role="alert">{errors.totalSeats}</span>}
        </label>
        {trip.bookedSeats > 0 && <p className="muted small">{trip.bookedSeats} seat(s) are booked on this trip.</p>}
        {confirmMessage && <p className="inline-note destructive-note" role="alert">{confirmMessage}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="action-row">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        {confirmMessage
          ? <button type="button" className="btn btn-danger" disabled={busy} onClick={() => save(true)}>{busy ? "Saving…" : "Apply change anyway"}</button>
          : <button type="button" className="btn btn-primary" disabled={busy} onClick={() => save(false)}>{busy ? "Saving…" : "Save trip"}</button>}
      </div>
    </Modal>
  );
}

function BookingDialog({ trip, api, onClose, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const opening = !trip.isOpenForBooking;
  return (
    <Modal title={opening ? "Open booking?" : "Close booking?"} onClose={() => !busy && onClose()}>
      <p>{opening
        ? "Passengers will be able to see and book this trip."
        : `Passengers will no longer be able to book this trip.${trip.bookedSeats ? ` The ${trip.bookedSeats} existing booking(s) stay valid.` : ""}`}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="action-row">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={async () => {
          setBusy(true);
          setError("");
          try { onSaved(await api.setTripBooking(trip.id, opening)); } catch (err) { setError(err.message); setBusy(false); }
        }}>{opening ? "Open booking" : "Close booking"}</button>
      </div>
    </Modal>
  );
}

function CancelTripDialog({ trip, api, onClose, onSaved }) {
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (reason.trim().length < 5) {
      setFieldError("Give a reason of at least 5 characters. Passengers will see it.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      onSaved(await api.cancelTrip(trip.id, reason.trim()));
    } catch (err) {
      const fromApi = fieldErrors(err);
      if (fromApi.reason) setFieldError(fromApi.reason);
      else setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Cancel this trip?" onClose={() => !busy && onClose()}>
      <p>{formatTripDate(trip.tripDate)} at {formatClock(trip.departureTime)} on {trip.route?.routeName}. A cancelled trip cannot be restarted.
        {trip.bookedSeats > 0 && <> <strong>Its {trip.bookedSeats} active booking(s) will also be cancelled</strong>, and those passengers will see your reason.</>}
      </p>
      <label className="field"><span>Reason</span>
        <textarea value={reason} maxLength={300} rows={3} aria-invalid={fieldError ? "true" : undefined} onChange={(event) => { setReason(event.target.value); setFieldError(""); }} placeholder="e.g. Road closed due to rally on Shahrah-e-Faisal" />
        {fieldError && <span className="field-error" role="alert">{fieldError}</span>}
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="action-row">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Keep trip</button>
        <button type="button" className="btn btn-danger" disabled={busy} onClick={submit}>{busy ? "Cancelling…" : "Cancel trip"}</button>
      </div>
    </Modal>
  );
}
