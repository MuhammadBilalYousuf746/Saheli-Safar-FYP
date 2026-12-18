import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowDown, ArrowLeft, ArrowUp, MapPinPlus, Pencil, Spline, Trash2, Undo2 } from "lucide-react";

import RouteMap from "../components/RouteMap";
import ScheduleSection from "../components/ScheduleSection";
import { fieldErrors, useTransportApi } from "../services/transport.service";
import Modal from "../../../shared/components/Modal";
import StatusBadge from "../../../shared/components/StatusBadge";
import { ErrorState, LoadingState } from "../../../shared/components/States";

// Manage one route: details, ordered stops on the map, the road line and
// schedules (SRS 4.24 Steps 1-2, REQ-160 – REQ-163).
export default function RouteDetailPage() {
  const { routeId } = useParams();
  const api = useTransportApi();
  const [route, setRoute] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("view"); // view | addStop | drawPath
  const [draftPath, setDraftPath] = useState([]);
  const [pendingMove, setPendingMove] = useState(null); // { index, latitude, longitude }
  const [selected, setSelected] = useState(null);
  const [fitKey, setFitKey] = useState(0);
  const [dialog, setDialog] = useState(null); // { type, ... }
  const sequence = useRef(0);

  const load = useCallback(async ({ refit = true } = {}) => {
    const current = ++sequence.current;
    setError("");
    try {
      const data = await api.getRoute(routeId);
      if (current === sequence.current) {
        setRoute(data.route);
        if (refit) setFitKey((key) => key + 1);
      }
    } catch (err) {
      if (current === sequence.current) setError(err.message);
    }
  }, [api, routeId]);

  useEffect(() => { load(); return () => { sequence.current++; }; }, [load]);

  // Runs an API change and shows its outcome; returns true on success.
  const run = async (action, { refit = false } = {}) => {
    if (busy) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await action();
      if (data?.route) setRoute(data.route);
      if (refit) setFitKey((key) => key + 1);
      setNotice(data?.message || "Saved.");
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const shownStops = useMemo(() => {
    if (!route) return [];
    if (!pendingMove) return route.stops;
    return route.stops.map((stop, index) => (index === pendingMove.index
      ? { ...stop, latitude: pendingMove.latitude, longitude: pendingMove.longitude }
      : stop));
  }, [route, pendingMove]);

  if (error && !route) {
    return <div className="page"><Link className="drivers-back-link" to="/routes"><ArrowLeft size={18} /> Back to routes</Link><ErrorState message={error} onRetry={load} /></div>;
  }
  if (!route) return <div className="page"><LoadingState label="Loading route…" /></div>;

  const stops = route.stops;

  const moveStop = (index, offset) => {
    const target = index + offset;
    if (target < 0 || target >= stops.length) return;
    const ids = stops.map((stop) => stop.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    setSelected(target);
    run(() => api.reorderStops(route.id, ids));
  };

  const startDraw = () => {
    setPendingMove(null);
    setDraftPath([]);
    setMode("drawPath");
  };

  const onMapClick = mode === "addStop"
    ? (latitude, longitude) => setDialog({ type: "addStop", latitude, longitude })
    : mode === "drawPath"
      ? (latitude, longitude) => setDraftPath((points) => [...points, [longitude, latitude]])
      : undefined;

  const toggleRouteStatus = () => setDialog({ type: "routeStatus" });

  return (
    <div className="page transport-page">
      <Link className="drivers-back-link" to="/routes"><ArrowLeft size={18} /> Back to routes</Link>
      <header className="page-header">
        <div>
          <h1>{route.routeName}</h1>
          <div className="badge-row">
            <StatusBadge value={route.status} />
            <span className="muted small">{stops.length} stops · about {route.estimatedDurationMinutes} min · {route.upcomingTripCount} upcoming trip(s)</span>
          </div>
          {route.description && <p className="muted">{route.description}</p>}
        </div>
        <div className="action-row">
          <Link className="btn btn-secondary" to={`/trips?routeId=${route.id}`}>View trips</Link>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setDialog({ type: "editRoute" })}><Pencil size={15} />Edit details</button>
          <button type="button" className={route.status === "active" ? "btn btn-danger" : "btn btn-success"} disabled={busy} onClick={toggleRouteStatus}>
            {route.status === "active" ? "Deactivate route" : "Activate route"}
          </button>
        </div>
      </header>

      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}

      <div className="transport-grid">
        <section className="transport-section" aria-label="Route map">
          <div className="transport-section-header">
            <h2>Map</h2>
            <div className="transport-toolbar">
              {mode === "view" && <>
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setPendingMove(null); setMode("addStop"); }}><MapPinPlus size={15} />Add stop</button>
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={startDraw}><Spline size={15} />Draw route line</button>
              </>}
              {mode === "addStop" && <button type="button" className="btn btn-secondary" onClick={() => setMode("view")}>Done adding</button>}
              {mode === "drawPath" && <>
                <button type="button" className="btn btn-secondary" disabled={!draftPath.length} onClick={() => setDraftPath((points) => points.slice(0, -1))}><Undo2 size={15} />Undo point</button>
                <button type="button" className="btn btn-secondary" onClick={() => setDraftPath(stops.map((stop) => [stop.longitude, stop.latitude]))}>Straight through stops</button>
                <button type="button" className="btn btn-secondary" onClick={() => { setMode("view"); setDraftPath([]); }}>Cancel</button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || draftPath.length < 2}
                  onClick={async () => {
                    if (await run(() => api.updateRoute(route.id, { path: draftPath }))) { setMode("view"); setDraftPath([]); }
                  }}
                >Save line ({draftPath.length} points)</button>
              </>}
            </div>
          </div>
          {mode === "addStop" && <p className="transport-hint">Click the map where the new stop is.</p>}
          {mode === "drawPath" && <p className="transport-hint">Click along the roads from the first stop to the last. The purple line is the current one; the dashed line is your new line. Route deviation checks use this line.</p>}
          {mode === "view" && <p className="muted small">Drag a stop to move it, then save its new position.</p>}
          {pendingMove && (
            <div className="inline-note" role="status">
              Stop {pendingMove.index + 1} ({stops[pendingMove.index]?.stopName}) moved.
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={async () => {
                const stop = stops[pendingMove.index];
                if (await run(() => api.updateStop(route.id, stop.id, { latitude: pendingMove.latitude, longitude: pendingMove.longitude }))) setPendingMove(null);
              }}>Save position</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPendingMove(null)}>Undo</button>
            </div>
          )}
          <RouteMap
            stops={shownStops}
            path={route.path}
            draftPath={mode === "drawPath" ? draftPath : null}
            selectedIndex={selected}
            onMapClick={onMapClick}
            onStopMove={mode === "view" ? (index, latitude, longitude) => setPendingMove({ index, latitude, longitude }) : undefined}
            onStopClick={setSelected}
            fitKey={fitKey}
            height={520}
          />
        </section>

        <section className="transport-section" aria-label="Stops">
          <div className="transport-section-header"><h2>Stops in travel order</h2></div>
          <ol className="stop-list">
            {stops.map((stop, index) => (
              <li key={stop.id} className={`stop-item${selected === index ? " is-selected" : ""}`} onMouseEnter={() => setSelected(index)}>
                <span className="stop-number">{index + 1}</span>
                <div className="stop-main">
                  <strong>{stop.stopName}</strong>
                  <span className="stop-coords">{stop.latitude.toFixed(5)}, {stop.longitude.toFixed(5)}</span>
                </div>
                <div className="stop-actions">
                  <button type="button" className="btn btn-secondary" disabled={busy || index === 0} onClick={() => moveStop(index, -1)} aria-label={`Move ${stop.stopName} up`}><ArrowUp size={14} /></button>
                  <button type="button" className="btn btn-secondary" disabled={busy || index === stops.length - 1} onClick={() => moveStop(index, 1)} aria-label={`Move ${stop.stopName} down`}><ArrowDown size={14} /></button>
                  <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setDialog({ type: "renameStop", stop })} aria-label={`Rename ${stop.stopName}`}><Pencil size={14} /></button>
                  <button type="button" className="btn btn-secondary" disabled={busy || stops.length <= 2} onClick={() => setDialog({ type: "removeStop", stop })} aria-label={`Remove ${stop.stopName}`} title={stops.length <= 2 ? "A route needs at least 2 stops" : undefined}><Trash2 size={14} /></button>
                </div>
              </li>
            ))}
          </ol>
          {route.inactiveStops.length > 0 && (
            <details>
              <summary className="muted small">Removed stops ({route.inactiveStops.length})</summary>
              <ul className="stop-list" style={{ marginTop: 8 }}>
                {route.inactiveStops.map((stop) => (
                  <li key={stop.id} className="stop-item is-inactive">
                    <span className="stop-number">–</span>
                    <div className="stop-main"><strong>{stop.stopName}</strong><span className="stop-coords">{stop.latitude.toFixed(5)}, {stop.longitude.toFixed(5)}</span></div>
                    <div className="stop-actions"><button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(() => api.setStopStatus(route.id, stop.id, "active"), { refit: true })}>Restore</button></div>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      </div>

      <ScheduleSection route={route} onChanged={() => load({ refit: false })} />

      {dialog?.type === "editRoute" && <EditRouteDialog route={route} api={api} onClose={() => setDialog(null)} onSaved={(data) => { setRoute(data.route); setNotice(data.message); setDialog(null); }} />}
      {dialog?.type === "addStop" && <StopDialog
        title="Add stop"
        initial={{ stopName: "", latitude: dialog.latitude, longitude: dialog.longitude, position: stops.length + 1 }}
        positions={stops.length + 1}
        onClose={() => setDialog(null)}
        onSave={(body) => api.addStop(route.id, body)}
        onSaved={(data) => { setRoute(data.route); setNotice(data.message); setDialog(null); }}
      />}
      {dialog?.type === "renameStop" && <StopDialog
        title="Edit stop"
        initial={{ stopName: dialog.stop.stopName, latitude: dialog.stop.latitude, longitude: dialog.stop.longitude }}
        onClose={() => setDialog(null)}
        onSave={(body) => api.updateStop(route.id, dialog.stop.id, body)}
        onSaved={(data) => { setRoute(data.route); setNotice(data.message); setDialog(null); }}
      />}
      {dialog?.type === "removeStop" && (
        <Modal title="Remove stop?" onClose={() => !busy && setDialog(null)}>
          <p>Remove <strong>{dialog.stop.stopName}</strong> from this route? It is kept on record and can be restored. The stops after it move up one place.</p>
          <div className="action-row">
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setDialog(null)}>Cancel</button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={async () => { if (await run(() => api.setStopStatus(route.id, dialog.stop.id, "inactive"))) setDialog(null); }}>Remove stop</button>
          </div>
        </Modal>
      )}
      {dialog?.type === "routeStatus" && (
        <Modal title={route.status === "active" ? "Deactivate route?" : "Activate route?"} onClose={() => !busy && setDialog(null)}>
          {route.status === "active" ? (
            <p>Passengers will no longer see this route and no new schedules or trips can be added.
              {route.upcomingTripCount > 0 && <> It still has <strong>{route.upcomingTripCount} upcoming trip(s)</strong>; they are not cancelled automatically. Cancel them from the Trips page if they should not run.</>}
            </p>
          ) : <p>Passengers will be able to see this route and its open trips again.</p>}
          <div className="action-row">
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setDialog(null)}>Cancel</button>
            <button type="button" className={route.status === "active" ? "btn btn-danger" : "btn btn-success"} disabled={busy} onClick={async () => {
              if (await run(() => api.setRouteStatus(route.id, route.status === "active" ? "inactive" : "active"))) setDialog(null);
            }}>{route.status === "active" ? "Deactivate" : "Activate"}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function EditRouteDialog({ route, api, onClose, onSaved }) {
  const [form, setForm] = useState({
    routeName: route.routeName,
    description: route.description,
    estimatedDurationMinutes: String(route.estimatedDurationMinutes),
  });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const found = {};
    if (form.routeName.trim().length < 2) found.routeName = "Route name must be at least 2 characters.";
    const duration = Number(form.estimatedDurationMinutes);
    if (!Number.isInteger(duration) || duration < 5 || duration > 600) found.estimatedDurationMinutes = "Duration must be a whole number from 5 to 600 minutes.";
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    setError("");
    try {
      onSaved(await api.updateRoute(route.id, {
        routeName: form.routeName.trim(),
        description: form.description.trim(),
        estimatedDurationMinutes: duration,
      }));
    } catch (err) {
      const fromApi = fieldErrors(err);
      setErrors(fromApi);
      if (!Object.keys(fromApi).length) setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Edit route details" onClose={() => !busy && onClose()}>
      <div className="transport-form">
        <label className="field"><span>Route name</span>
          <input value={form.routeName} maxLength={80} aria-invalid={errors.routeName ? "true" : undefined} onChange={(event) => setForm({ ...form, routeName: event.target.value })} />
          {errors.routeName && <span className="field-error" role="alert">{errors.routeName}</span>}
        </label>
        <label className="field"><span>Description</span>
          <textarea value={form.description} maxLength={300} rows={2} onChange={(event) => setForm({ ...form, description: event.target.value })} />
          {errors.description && <span className="field-error" role="alert">{errors.description}</span>}
        </label>
        <label className="field"><span>Travel time, first to last stop (minutes)</span>
          <input type="number" min={5} max={600} value={form.estimatedDurationMinutes} aria-invalid={errors.estimatedDurationMinutes ? "true" : undefined} onChange={(event) => setForm({ ...form, estimatedDurationMinutes: event.target.value })} />
          {errors.estimatedDurationMinutes && <span className="field-error" role="alert">{errors.estimatedDurationMinutes}</span>}
          <span className="muted small">Existing trips keep their arrival time. New trips use this duration.</span>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="action-row">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save changes"}</button>
      </div>
    </Modal>
  );
}

function StopDialog({ title, initial, positions, onClose, onSave, onSaved }) {
  const [form, setForm] = useState({
    stopName: initial.stopName,
    latitude: String(initial.latitude),
    longitude: String(initial.longitude),
    position: initial.position ? String(initial.position) : "",
  });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const found = {};
    if (form.stopName.trim().length < 2) found.stopName = "Stop name must be at least 2 characters.";
    const latitude = Number(form.latitude);
    const longitude = Number(form.longitude);
    if (form.latitude === "" || !Number.isFinite(latitude) || Math.abs(latitude) > 90) found.latitude = "Latitude must be between -90 and 90.";
    if (form.longitude === "" || !Number.isFinite(longitude) || Math.abs(longitude) > 180) found.longitude = "Longitude must be between -180 and 180.";
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    setError("");
    try {
      const body = { stopName: form.stopName.trim(), latitude, longitude };
      if (positions) body.position = Number(form.position);
      onSaved(await onSave(body));
    } catch (err) {
      const fromApi = fieldErrors(err);
      setErrors(fromApi);
      if (!Object.keys(fromApi).length) setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <div className="transport-form">
        <label className="field"><span>Stop name</span>
          <input autoFocus value={form.stopName} maxLength={80} aria-invalid={errors.stopName ? "true" : undefined} onChange={(event) => setForm({ ...form, stopName: event.target.value })} placeholder="e.g. Nipa Chowrangi" />
          {errors.stopName && <span className="field-error" role="alert">{errors.stopName}</span>}
        </label>
        <div className="transport-form-row">
          <label className="field"><span>Latitude</span>
            <input inputMode="decimal" value={form.latitude} aria-invalid={errors.latitude ? "true" : undefined} onChange={(event) => setForm({ ...form, latitude: event.target.value })} />
            {errors.latitude && <span className="field-error" role="alert">{errors.latitude}</span>}
          </label>
          <label className="field"><span>Longitude</span>
            <input inputMode="decimal" value={form.longitude} aria-invalid={errors.longitude ? "true" : undefined} onChange={(event) => setForm({ ...form, longitude: event.target.value })} />
            {errors.longitude && <span className="field-error" role="alert">{errors.longitude}</span>}
          </label>
        </div>
        {positions && (
          <label className="field"><span>Position in the route</span>
            <select value={form.position} onChange={(event) => setForm({ ...form, position: event.target.value })}>
              {Array.from({ length: positions }, (_, index) => index + 1).map((position) => (
                <option key={position} value={position}>{position === positions ? `${position} (last stop)` : `${position}`}</option>
              ))}
            </select>
          </label>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="action-row">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save stop"}</button>
      </div>
    </Modal>
  );
}
