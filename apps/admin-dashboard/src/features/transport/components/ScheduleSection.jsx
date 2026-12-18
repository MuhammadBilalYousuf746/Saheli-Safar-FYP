import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarPlus, Pencil, Plus } from "lucide-react";

import {
  addDays,
  fieldErrors,
  formatClock,
  formatDays,
  formatRupees,
  formatTripDate,
  karachiToday,
  SEAT_OPTIONS,
  useTransportApi,
  WEEKDAYS,
} from "../services/transport.service";
import Modal from "../../../shared/components/Modal";
import StatusBadge from "../../../shared/components/StatusBadge";
import { EmptyState } from "../../../shared/components/States";

// Schedules and fares of a route, and trip generation (SRS 4.24 Step 2,
// REQ-162, REQ-163).
export default function ScheduleSection({ route, onChanged }) {
  const api = useTransportApi();
  const [dialog, setDialog] = useState(null); // { type: "schedule" | "generate" | "status", schedule }
  const [notice, setNotice] = useState("");

  const done = (message) => {
    setNotice(message);
    setDialog(null);
    onChanged();
  };

  return (
    <section className="transport-section" aria-label="Schedules and fares">
      <div className="transport-section-header">
        <h2>Schedules and fares</h2>
        <button type="button" className="btn btn-primary" disabled={route.status !== "active"} onClick={() => setDialog({ type: "schedule" })} title={route.status !== "active" ? "Activate the route first" : undefined}>
          <Plus size={15} />Add schedule
        </button>
      </div>
      <p className="muted small">A schedule sets the departure time, operating days and default fare. Trips copy the time and fare when they are created, so later schedule changes do not affect existing trips.</p>
      {notice && <p className="notice" role="status">{notice}</p>}

      {route.schedules.length === 0 ? <EmptyState title="No schedules yet" message="Add a departure time and fare, then create trips from it." /> : (
        <div className="table-wrap"><table className="table transport-table"><thead><tr>
          <th>Departure</th><th>Days</th><th>Fare</th><th>Status</th><th>Actions</th>
        </tr></thead><tbody>
          {route.schedules.map((schedule) => (
            <tr key={schedule.id}>
              <td><strong>{formatClock(schedule.departureTime)}</strong></td>
              <td>{formatDays(schedule.operatingDays)}</td>
              <td>{formatRupees(schedule.fareAmount)}</td>
              <td><StatusBadge value={schedule.status} /></td>
              <td>
                <div className="transport-toolbar">
                  <button type="button" className="btn btn-primary btn-sm" disabled={schedule.status !== "active" || route.status !== "active"} onClick={() => setDialog({ type: "generate", schedule })}><CalendarPlus size={14} />Create trips</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialog({ type: "schedule", schedule })}><Pencil size={14} />Edit</button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialog({ type: "status", schedule })}>{schedule.status === "active" ? "Deactivate" : "Activate"}</button>
                </div>
              </td>
            </tr>
          ))}
        </tbody></table></div>
      )}

      {dialog?.type === "schedule" && <ScheduleDialog routeId={route.id} schedule={dialog.schedule} api={api} onClose={() => setDialog(null)} onSaved={(data) => done(data.message)} />}
      {dialog?.type === "generate" && <GenerateTripsDialog schedule={dialog.schedule} api={api} onClose={() => { setDialog(null); onChanged(); }} />}
      {dialog?.type === "status" && <ScheduleStatusDialog schedule={dialog.schedule} api={api} onClose={() => setDialog(null)} onSaved={(data) => done(data.message)} />}
    </section>
  );
}

function ScheduleDialog({ routeId, schedule, api, onClose, onSaved }) {
  const [form, setForm] = useState({
    departureTime: schedule?.departureTime || "07:30",
    operatingDays: schedule?.operatingDays || ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"],
    fareAmount: schedule ? String(schedule.fareAmount) : "",
  });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const toggleDay = (day) => {
    setForm((current) => ({
      ...current,
      operatingDays: current.operatingDays.includes(day)
        ? current.operatingDays.filter((item) => item !== day)
        : [...current.operatingDays, day],
    }));
    setErrors((current) => ({ ...current, operatingDays: undefined }));
  };

  const save = async () => {
    const found = {};
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(form.departureTime)) found.departureTime = "Choose a departure time.";
    if (form.operatingDays.length === 0) found.operatingDays = "Choose at least one operating day.";
    const fare = Number(form.fareAmount);
    if (form.fareAmount === "") found.fareAmount = "Enter the fare in rupees.";
    else if (!Number.isInteger(fare) || fare < 0) found.fareAmount = "Fare must be a whole number of rupees (0 or more).";
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    setError("");
    try {
      const body = { departureTime: form.departureTime, operatingDays: form.operatingDays, fareAmount: fare };
      onSaved(schedule ? await api.updateSchedule(schedule.id, body) : await api.createSchedule(routeId, body));
    } catch (err) {
      const fromApi = fieldErrors(err);
      setErrors(fromApi);
      if (!Object.keys(fromApi).length) setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title={schedule ? "Edit schedule" : "Add schedule"} onClose={() => !busy && onClose()}>
      <div className="transport-form">
        <div className="transport-form-row">
          <label className="field"><span>Departure time</span>
            <input type="time" value={form.departureTime} aria-invalid={errors.departureTime ? "true" : undefined} onChange={(event) => setForm({ ...form, departureTime: event.target.value })} />
            {errors.departureTime && <span className="field-error" role="alert">{errors.departureTime}</span>}
          </label>
          <label className="field"><span>Fare (Rs)</span>
            <input type="number" min={0} step={1} value={form.fareAmount} aria-invalid={errors.fareAmount ? "true" : undefined} onChange={(event) => setForm({ ...form, fareAmount: event.target.value })} placeholder="e.g. 150" />
            {errors.fareAmount && <span className="field-error" role="alert">{errors.fareAmount}</span>}
          </label>
        </div>
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <span>Operating days</span>
          <div className="day-picker">
            {WEEKDAYS.map(([day, label]) => (
              <label key={day} className={form.operatingDays.includes(day) ? "is-on" : ""}>
                <input type="checkbox" checked={form.operatingDays.includes(day)} onChange={() => toggleDay(day)} />{label}
              </label>
            ))}
          </div>
          {errors.operatingDays && <span className="field-error" role="alert">{errors.operatingDays}</span>}
        </fieldset>
        {schedule && <p className="muted small">Existing trips keep their time and fare. Edit a single trip from the Trips page if it must change.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="action-row">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save schedule"}</button>
      </div>
    </Modal>
  );
}

function ScheduleStatusDialog({ schedule, api, onClose, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const deactivate = schedule.status === "active";
  return (
    <Modal title={deactivate ? "Deactivate schedule?" : "Activate schedule?"} onClose={() => !busy && onClose()}>
      <p>{deactivate
        ? `No new trips can be created from the ${formatClock(schedule.departureTime)} schedule. Trips already created are not changed or cancelled.`
        : `Trips can be created from the ${formatClock(schedule.departureTime)} schedule again.`}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="action-row">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className={deactivate ? "btn btn-danger" : "btn btn-success"} disabled={busy} onClick={async () => {
          setBusy(true);
          setError("");
          try { onSaved(await api.setScheduleStatus(schedule.id, deactivate ? "inactive" : "active")); } catch (err) { setError(err.message); setBusy(false); }
        }}>{deactivate ? "Deactivate" : "Activate"}</button>
      </div>
    </Modal>
  );
}

function GenerateTripsDialog({ schedule, api, onClose }) {
  const start = addDays(karachiToday(), 1);
  const [form, setForm] = useState({ fromDate: start, toDate: addDays(start, 6), plannedSeats: "10", assign: false, driverProfileId: "", vehicleId: "" });
  const [options, setOptions] = useState(null);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!form.assign || options) return;
    api.assignmentOptions().then(setOptions).catch((err) => setError(err.message));
  }, [api, form.assign, options]);

  const chooseDriver = (driverProfileId) => {
    const driver = options?.drivers.find((item) => item.id === driverProfileId);
    setForm((current) => ({ ...current, driverProfileId, vehicleId: driver?.vehicleId || current.vehicleId }));
  };

  const save = async () => {
    const found = {};
    if (!form.fromDate) found.fromDate = "Choose a start date.";
    if (!form.toDate) found.toDate = "Choose an end date.";
    else if (form.fromDate && form.toDate < form.fromDate) found.toDate = "End date must not be before the start date.";
    if (form.assign && !form.driverProfileId) found.driverProfileId = "Choose a driver.";
    if (form.assign && !form.vehicleId) found.vehicleId = "Choose a vehicle.";
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    setError("");
    try {
      const body = { fromDate: form.fromDate, toDate: form.toDate, plannedSeats: Number(form.plannedSeats) };
      if (form.assign) Object.assign(body, { driverProfileId: form.driverProfileId, vehicleId: form.vehicleId });
      setResult(await api.generateTrips(schedule.id, body));
    } catch (err) {
      const fromApi = fieldErrors(err);
      setErrors(fromApi);
      if (!Object.keys(fromApi).length) setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    return (
      <Modal title="Trips created" onClose={onClose}>
        <div className="generation-result">
          <p className="notice" role="status">{result.message}</p>
          {result.created.some((trip) => trip.note) && (
            <><strong>Created without driver and vehicle</strong><ul>{result.created.filter((trip) => trip.note).map((trip) => <li key={trip.id}>{formatTripDate(trip.tripDate)}: {trip.note.replace("Created without driver and vehicle: ", "")}</li>)}</ul></>
          )}
          {result.skipped.length > 0 && (
            <><strong>Skipped</strong><ul>{result.skipped.map((item) => <li key={item.tripDate}>{formatTripDate(item.tripDate)}: {item.reason}</li>)}</ul></>
          )}
        </div>
        <div className="action-row">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
          <Link className="btn btn-primary" to={`/trips?routeId=${schedule.routeId}&fromDate=${form.fromDate}&toDate=${form.toDate}`}>View trips</Link>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={`Create trips — ${formatClock(schedule.departureTime)}`} onClose={() => !busy && onClose()}>
      <div className="transport-form">
        <p className="muted small">One trip is created for each {formatDays(schedule.operatingDays)} date in the range (at most 31 days). Dates that already have a trip are skipped. Fare: {formatRupees(schedule.fareAmount)}.</p>
        <div className="transport-form-row">
          <label className="field"><span>From</span>
            <input type="date" min={karachiToday()} value={form.fromDate} aria-invalid={errors.fromDate ? "true" : undefined} onChange={(event) => setForm({ ...form, fromDate: event.target.value })} />
            {errors.fromDate && <span className="field-error" role="alert">{errors.fromDate}</span>}
          </label>
          <label className="field"><span>To</span>
            <input type="date" min={form.fromDate} value={form.toDate} aria-invalid={errors.toDate ? "true" : undefined} onChange={(event) => setForm({ ...form, toDate: event.target.value })} />
            {errors.toDate && <span className="field-error" role="alert">{errors.toDate}</span>}
          </label>
        </div>
        <label className="field"><span>Planned seats (until a vehicle is assigned)</span>
          <select value={form.plannedSeats} onChange={(event) => setForm({ ...form, plannedSeats: event.target.value })}>
            {SEAT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          {errors.plannedSeats && <span className="field-error" role="alert">{errors.plannedSeats}</span>}
        </label>
        <label className="transport-check">
          <input type="checkbox" checked={form.assign} onChange={(event) => setForm({ ...form, assign: event.target.checked })} />
          Assign the same approved driver and vehicle to every trip
        </label>
        {form.assign && (!options ? <p className="muted small">Loading approved drivers and vehicles…</p> : (
          <div className="transport-form-row">
            <label className="field"><span>Approved driver</span>
              <select value={form.driverProfileId} aria-invalid={errors.driverProfileId ? "true" : undefined} onChange={(event) => chooseDriver(event.target.value)}>
                <option value="">Choose a driver</option>
                {options.drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.fullName}</option>)}
              </select>
              {errors.driverProfileId && <span className="field-error" role="alert">{errors.driverProfileId}</span>}
            </label>
            <label className="field"><span>Approved vehicle</span>
              <select value={form.vehicleId} aria-invalid={errors.vehicleId ? "true" : undefined} onChange={(event) => setForm({ ...form, vehicleId: event.target.value })}>
                <option value="">Choose a vehicle</option>
                {options.vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.plateNumber} · {vehicle.seatingCapacity} seats</option>)}
              </select>
              {errors.vehicleId && <span className="field-error" role="alert">{errors.vehicleId}</span>}
            </label>
            {options.drivers.length === 0 && <p className="muted small">No approved drivers yet. Approve drivers and vehicles first.</p>}
          </div>
        ))}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="action-row">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{busy ? "Creating…" : "Create trips"}</button>
      </div>
    </Modal>
  );
}
