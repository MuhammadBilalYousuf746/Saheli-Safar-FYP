import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowDown, ArrowLeft, ArrowUp, Trash2 } from "lucide-react";

import RouteMap from "../components/RouteMap";
import { fieldErrors, useTransportApi } from "../services/transport.service";

// Create a route with its ordered stops (SRS 4.24 Step 1, REQ-160, REQ-161).
// Click the map to place stops; the route line follows the stops and can be
// redrawn along the roads afterwards on the route page.
export default function RouteCreatePage() {
  const api = useTransportApi();
  const navigate = useNavigate();
  const [form, setForm] = useState({ routeName: "", description: "", estimatedDurationMinutes: "60" });
  const [stops, setStops] = useState([]);
  const [selected, setSelected] = useState(null);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const setField = (key) => (event) => {
    setForm({ ...form, [key]: event.target.value });
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const addStop = (latitude, longitude) => {
    setStops((current) => [...current, { stopName: "", latitude, longitude }]);
    setSelected(stops.length);
    setErrors((current) => ({ ...current, stops: undefined }));
  };

  const updateStop = (index, changes) => {
    setStops((current) => current.map((stop, i) => (i === index ? { ...stop, ...changes } : stop)));
    setErrors((current) => ({ ...current, [`stops.${index}.stopName`]: undefined }));
  };

  const moveStop = (index, offset) => {
    const target = index + offset;
    if (target < 0 || target >= stops.length) return;
    const next = [...stops];
    [next[index], next[target]] = [next[target], next[index]];
    setStops(next);
    setSelected(target);
  };

  const removeStop = (index) => {
    setStops((current) => current.filter((_, i) => i !== index));
    setSelected(null);
  };

  // Client checks mirror the API rules so problems show under each field.
  const validate = () => {
    const found = {};
    const name = form.routeName.trim();
    if (!name) found.routeName = "Route name is required.";
    else if (name.length < 2) found.routeName = "Route name must be at least 2 characters.";
    const duration = Number(form.estimatedDurationMinutes);
    if (!form.estimatedDurationMinutes) found.estimatedDurationMinutes = "Enter the travel time in minutes.";
    else if (!Number.isInteger(duration) || duration < 5 || duration > 600) found.estimatedDurationMinutes = "Duration must be a whole number from 5 to 600 minutes.";
    if (stops.length < 2) found.stops = "Place at least 2 stops on the map.";
    stops.forEach((stop, index) => {
      if (stop.stopName.trim().length < 2) found[`stops.${index}.stopName`] = "Stop name must be at least 2 characters.";
    });
    return found;
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError("");
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      const data = await api.createRoute({
        routeName: form.routeName.trim(),
        description: form.description.trim(),
        estimatedDurationMinutes: Number(form.estimatedDurationMinutes),
        stops: stops.map((stop) => ({ stopName: stop.stopName.trim(), latitude: stop.latitude, longitude: stop.longitude })),
      });
      navigate(`/routes/${data.route.id}`, { replace: true });
    } catch (err) {
      const fromApi = fieldErrors(err);
      setErrors(fromApi);
      if (!Object.keys(fromApi).length) setError(err.message);
      setBusy(false);
    }
  };

  const invalid = (key) => (errors[key] ? "true" : undefined);

  return (
    <div className="page transport-page">
      <Link className="drivers-back-link" to="/routes"><ArrowLeft size={18} /> Back to routes</Link>
      <header className="page-header">
        <div>
          <h1>New route</h1>
          <p className="muted">Name the route, then click the map in travel order to place each stop.</p>
        </div>
      </header>

      <form className="transport-grid" onSubmit={submit} noValidate>
        <section className="transport-section" aria-label="Stops on the map">
          <p className="transport-hint">Click the map to add a stop at that point. Drag a stop to adjust it.</p>
          <RouteMap
            stops={stops}
            selectedIndex={selected}
            onMapClick={addStop}
            onStopMove={(index, latitude, longitude) => updateStop(index, { latitude, longitude })}
            onStopClick={setSelected}
            height={520}
            label="Map for placing route stops"
          />
        </section>

        <section className="transport-section">
          <div className="transport-card transport-form">
            <label className="field"><span>Route name</span>
              <input value={form.routeName} maxLength={80} onChange={setField("routeName")} aria-invalid={invalid("routeName")} placeholder="e.g. Gulshan-e-Iqbal to Saddar" />
              {errors.routeName && <span className="field-error" role="alert">{errors.routeName}</span>}
            </label>
            <label className="field"><span>Description (optional)</span>
              <textarea value={form.description} maxLength={300} onChange={setField("description")} rows={2} placeholder="Main roads or landmarks on the way" />
              {errors.description && <span className="field-error" role="alert">{errors.description}</span>}
            </label>
            <label className="field"><span>Travel time, first to last stop (minutes)</span>
              <input type="number" min={5} max={600} value={form.estimatedDurationMinutes} onChange={setField("estimatedDurationMinutes")} aria-invalid={invalid("estimatedDurationMinutes")} />
              {errors.estimatedDurationMinutes && <span className="field-error" role="alert">{errors.estimatedDurationMinutes}</span>}
            </label>
          </div>

          <div className="transport-section-header"><h2>Stops ({stops.length})</h2></div>
          {errors.stops && <p className="field-error" role="alert">{errors.stops}</p>}
          {stops.length === 0 ? <p className="muted small">No stops yet. Click the map to add the first stop.</p> : (
            <ol className="stop-list">
              {stops.map((stop, index) => (
                <li key={`${index}-${stop.latitude}`} className={`stop-item${selected === index ? " is-selected" : ""}`}>
                  <span className="stop-number">{index + 1}</span>
                  <div className="stop-main">
                    <input
                      value={stop.stopName}
                      maxLength={80}
                      placeholder="Stop name"
                      aria-label={`Name of stop ${index + 1}`}
                      aria-invalid={invalid(`stops.${index}.stopName`)}
                      autoFocus={selected === index && !stop.stopName}
                      onFocus={() => setSelected(index)}
                      onChange={(event) => updateStop(index, { stopName: event.target.value })}
                    />
                    {errors[`stops.${index}.stopName`] && <span className="field-error" role="alert">{errors[`stops.${index}.stopName`]}</span>}
                    <span className="stop-coords">{stop.latitude.toFixed(5)}, {stop.longitude.toFixed(5)}</span>
                  </div>
                  <div className="stop-actions">
                    <button type="button" className="btn btn-secondary" onClick={() => moveStop(index, -1)} disabled={index === 0} aria-label={`Move stop ${index + 1} up`}><ArrowUp size={14} /></button>
                    <button type="button" className="btn btn-secondary" onClick={() => moveStop(index, 1)} disabled={index === stops.length - 1} aria-label={`Move stop ${index + 1} down`}><ArrowDown size={14} /></button>
                    <button type="button" className="btn btn-secondary" onClick={() => removeStop(index)} aria-label={`Remove stop ${index + 1}`}><Trash2 size={14} /></button>
                  </div>
                </li>
              ))}
            </ol>
          )}

          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="action-row">
            <Link className="btn btn-secondary" to="/routes">Cancel</Link>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Creating…" : "Create route"}</button>
          </div>
        </section>
      </form>
    </div>
  );
}
