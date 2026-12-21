import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { io } from "socket.io-client";

import { API_BASE_URL } from "../../../shared/api/api";
import { useAuth } from "../../auth/context/AuthContext";
import RouteMap from "../../transport/components/RouteMap";
import { formatClock, formatTripDate, useTransportApi } from "../../transport/services/transport.service";
import StatusBadge from "../../../shared/components/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "../../../shared/components/States";
import "../../transport/transport.css";
import "../tracking.css";

// SRS 4.27 (live trip monitoring) and 4.34 (route deviation alerts).
// The REST lists give the starting state; the Socket.io "admins" room then
// pushes every position, stale flag, status change and deviation alert.
// After a reconnect the page reloads both lists (REQ-188).

const SOCKET_URL = API_BASE_URL.replace(/\/api\/?$/, "");
const REFRESH_MS = 60000;

const ago = (iso, now) => {
  if (!iso) return "No update yet";
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
};
const km = (meters) => (Number.isFinite(meters) ? `${(meters / 1000).toFixed(1)} km` : "—");
const isStale = (tracking, now) => Boolean(tracking?.lastUpdateAt) &&
  (tracking.isStale || now - new Date(tracking.lastUpdateAt).getTime() > (tracking.staleAfterSeconds || 30) * 1000);

export default function LiveTripsPage() {
  const api = useTransportApi();
  const { accessToken } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get("trip") || "";
  const [trips, setTrips] = useState(null);
  const [alerts, setAlerts] = useState(null);
  const [error, setError] = useState("");
  const [connection, setConnection] = useState("connecting");
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState("");
  const [acknowledging, setAcknowledging] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const apiRef = useRef(api);
  apiRef.current = api;

  const load = useCallback(async () => {
    try {
      setError("");
      const [active, alertList] = await Promise.all([apiRef.current.listActiveTrips(), apiRef.current.listDeviationAlerts({ limit: 30 })]);
      setTrips(active.trips);
      setAlerts(alertList.alerts);
    } catch (err) {
      setError(err.message || "Live trips could not be loaded.");
    }
  }, []);

  useEffect(() => {
    load();
    const refresh = setInterval(load, REFRESH_MS);
    const clock = setInterval(() => setNow(Date.now()), 5000);
    return () => { clearInterval(refresh); clearInterval(clock); };
  }, [load]);

  // Selected trip: map geometry and passenger-facing ETA.
  useEffect(() => {
    if (!selectedId) { setDetail(null); return undefined; }
    let cancelled = false;
    setDetailError("");
    apiRef.current.getTracking(selectedId)
      .then((data) => { if (!cancelled) setDetail(data); })
      .catch((err) => { if (!cancelled) { setDetail(null); setDetailError(err.message); } });
    return () => { cancelled = true; };
  }, [selectedId]);

  // Realtime updates.
  useEffect(() => {
    if (!accessToken) return undefined;
    const socket = io(SOCKET_URL, { transports: ["websocket"], auth: { token: accessToken }, reconnectionDelayMax: 10000 });
    let first = true;
    socket.on("connect", () => {
      socket.emit("admin:monitor", {}, (reply) => {
        setConnection(reply?.ok ? "live" : "lost");
        if (!first) load(); // catch up on anything missed while offline
        first = false;
      });
    });
    socket.on("disconnect", () => setConnection("lost"));
    socket.on("connect_error", () => setConnection("lost"));

    const patchTrip = (tripId, patch) => setTrips((current) => current?.map((trip) => (trip.id === tripId ? patch(trip) : trip)) ?? current);
    socket.on("trip:location", ({ tripId, tracking }) => {
      patchTrip(tripId, (trip) => ({ ...trip, tracking }));
      setDetail((current) => (current?.trip?.id === tripId ? { ...current, tracking } : current));
    });
    socket.on("trip:stale", ({ tripId }) => patchTrip(tripId, (trip) => ({ ...trip, tracking: { ...trip.tracking, isStale: true } })));
    socket.on("trip:status", ({ tripId, tripStatus }) => {
      setTrips((current) => {
        if (!current) return current;
        if (!current.some((trip) => trip.id === tripId)) { load(); return current; }
        return current.map((trip) => (trip.id === tripId ? { ...trip, tripStatus, tracking: { ...trip.tracking, tripStatus } } : trip));
      });
    });
    socket.on("trip:ended", ({ tripId }) => setTrips((current) => current?.filter((trip) => trip.id !== tripId) ?? current));
    socket.on("deviation:alert", ({ tripId, alertId }) => {
      patchTrip(tripId, (trip) => ({ ...trip, activeAlertId: alertId, tracking: { ...trip.tracking, offRoute: true } }));
      apiRef.current.listDeviationAlerts({ limit: 30 }).then((data) => setAlerts(data.alerts)).catch(() => {});
    });
    socket.on("deviation:ended", ({ tripId, alertId }) => {
      patchTrip(tripId, (trip) => ({ ...trip, activeAlertId: null, tracking: { ...trip.tracking, offRoute: false } }));
      setAlerts((current) => current?.map((alert) => (alert.id === alertId ? { ...alert, endedAt: new Date().toISOString(), endReason: "back_on_route" } : alert)) ?? current);
    });
    return () => { socket.disconnect(); };
  }, [accessToken, load]);

  const select = (tripId) => {
    const next = new URLSearchParams(searchParams);
    if (tripId && tripId !== selectedId) next.set("trip", tripId); else next.delete("trip");
    setSearchParams(next, { replace: true });
  };

  const acknowledge = async (alertId) => {
    setAcknowledging(alertId);
    try {
      const { alert } = await api.acknowledgeAlert(alertId);
      setAlerts((current) => current?.map((item) => (item.id === alertId ? alert : item)) ?? current);
    } catch (err) {
      setError(err.message);
    } finally {
      setAcknowledging("");
    }
  };

  const vehicles = useMemo(() => (trips || [])
    .filter((trip) => trip.tracking?.location)
    .map((trip) => ({
      id: trip.id,
      latitude: trip.tracking.location.latitude,
      longitude: trip.tracking.location.longitude,
      label: `${trip.route.routeName} · ${trip.vehicle?.plateNumber || "Vehicle"}`,
      stale: isStale(trip.tracking, now),
      offRoute: Boolean(trip.tracking.offRoute),
      selected: trip.id === selectedId,
    })), [trips, selectedId, now]);

  const selected = trips?.find((trip) => trip.id === selectedId);
  const openAlerts = (alerts || []).filter((alert) => !alert.acknowledgedAt);
  const inProgress = (trips || []).filter((trip) => trip.tripStatus === "in-progress").length;

  return (
    <div className="page transport-page">
      <header className="page-header">
        <div>
          <h1>Live trips</h1>
          <p className="muted">Vehicles on the road right now, with stale GPS and route deviation alerts.</p>
        </div>
        <div className="live-connection" role="status" aria-live="polite">
          <span className={`live-dot is-${connection}`} aria-hidden="true" />
          {connection === "live" ? "Live" : connection === "connecting" ? "Connecting…" : "Reconnecting…"}
        </div>
      </header>

      {error && trips && <div className="transport-hint" role="alert">{error}</div>}

      {error && !trips ? <ErrorState message={error} onRetry={load} />
        : !trips ? <LoadingState label="Loading live trips…" />
        : (
          <div className="transport-grid">
            <section className="transport-section" aria-label="Map">
              <RouteMap
                stops={detail?.trip?.id === selectedId ? detail.stops : []}
                path={detail?.trip?.id === selectedId ? detail.path : []}
                vehicles={vehicles}
                onVehicleClick={select}
                fitKey={`${selectedId}-${detail?.trip?.id || ""}-${selectedId ? "" : vehicles.length}`}
                height={480}
                label="Live vehicles map"
              />
              <p className="muted live-legend">
                <span className="route-map-vehicle live-legend-dot" /> Live
                <span className="route-map-vehicle is-stale live-legend-dot" /> No update for 30 s+
                <span className="route-map-vehicle is-off-route live-legend-dot" /> Off route
              </p>

              {selectedId && (
                <div className="transport-card live-detail">
                  {detailError ? <p className="field-error">{detailError}</p> : !selected ? <p className="muted">This trip is no longer active.</p> : (
                    <>
                      <div className="transport-section-header">
                        <h2>{selected.route.routeName}</h2>
                        <button type="button" className="btn btn-secondary" onClick={() => select("")}>Close</button>
                      </div>
                      <dl className="live-facts">
                        <div><dt>Departure</dt><dd>{formatTripDate(selected.tripDate)} · {formatClock(selected.departureTime)}</dd></div>
                        <div><dt>Driver</dt><dd>{selected.driver?.fullName || "Not assigned"}</dd></div>
                        <div><dt>Vehicle</dt><dd>{selected.vehicle?.plateNumber || "Not assigned"}</dd></div>
                        <div><dt>Last update</dt><dd>{ago(selected.tracking?.lastUpdateAt, now)}</dd></div>
                        <div><dt>Remaining</dt><dd>{km(selected.tracking?.eta?.remainingMeters)}</dd></div>
                        <div><dt>Expected arrival</dt><dd>{selected.tracking?.eta?.finalEtaTime ? formatClock(selected.tracking.eta.finalEtaTime) : "—"}</dd></div>
                      </dl>
                      {selected.tracking?.offRoute && <p className="field-error">This vehicle is off its route.</p>}
                      <Link className="link" to={`/trips/${selected.id}`}>Open trip and bookings</Link>
                    </>
                  )}
                </div>
              )}
            </section>

            <section className="transport-section" aria-label="Active trips and alerts">
              <div className="transport-section-header">
                <h2>Active trips</h2>
                <span className="muted">{inProgress} on the road · {trips.length - inProgress} boarding</span>
              </div>
              {trips.length === 0 ? <EmptyState title="No active trips" message="Trips appear here when boarding opens or the trip starts." /> : (
                <ul className="live-list">
                  {trips.map((trip) => {
                    const stale = isStale(trip.tracking, now);
                    return (
                      <li key={trip.id}>
                        <button type="button" className={`live-item${trip.id === selectedId ? " is-selected" : ""}`} onClick={() => select(trip.id)} aria-pressed={trip.id === selectedId}>
                          <span className="live-item-main">
                            <strong>{trip.route.routeName}</strong>
                            <span className="cell-sub">{formatClock(trip.departureTime)} · {trip.vehicle?.plateNumber || "No vehicle"} · {trip.driver?.fullName || "No driver"}</span>
                          </span>
                          <span className="live-item-side">
                            <StatusBadge value={trip.tripStatus} />
                            {trip.tripStatus === "in-progress" && (
                              trip.tracking?.offRoute ? <span className="live-flag is-error">Off route</span>
                                : !trip.tracking?.location ? <span className="live-flag is-warning">No GPS yet</span>
                                : stale ? <span className="live-flag is-warning">Stale · {ago(trip.tracking.lastUpdateAt, now)}</span>
                                : <span className="live-flag is-ok">{ago(trip.tracking.lastUpdateAt, now)}</span>
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="transport-section-header">
                <h2>Route deviation alerts</h2>
                {openAlerts.length > 0 && <span className="live-flag is-error">{openAlerts.length} to review</span>}
              </div>
              {(alerts || []).length === 0 ? <p className="muted">No deviation alerts. A vehicle more than 300 m off its route for a minute raises one.</p> : (
                <ul className="live-list">
                  {alerts.map((alert) => (
                    <li key={alert.id} className={`live-alert${alert.acknowledgedAt ? "" : " is-open"}`}>
                      <div className="live-item-main">
                        <strong>{alert.routeName || "Route"} · {alert.departureTime ? formatClock(alert.departureTime) : ""}</strong>
                        <span className="cell-sub">
                          {new Date(alert.raisedAt).toLocaleString("en-PK", { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short" })}
                          {" · "}{Math.round(alert.maxDistanceMeters || alert.distanceMeters)} m off route
                          {" · "}{alert.endedAt ? (alert.endReason === "back_on_route" ? "back on route" : "trip ended") : "still off route"}
                        </span>
                      </div>
                      <div className="live-item-side">
                        {alert.tripId && <button type="button" className="link" onClick={() => select(alert.tripId)}>Show</button>}
                        {alert.acknowledgedAt ? <span className="muted">Reviewed</span>
                          : <button type="button" className="btn btn-secondary" disabled={acknowledging === alert.id} onClick={() => acknowledge(alert.id)}>
                            {acknowledging === alert.id ? "Saving…" : "Mark reviewed"}
                          </button>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
    </div>
  );
}
