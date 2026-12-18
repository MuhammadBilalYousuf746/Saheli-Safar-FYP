import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { formatRupees, formatTripDate, formatClock, useTransportApi } from "../services/transport.service";
import Pagination from "../../../shared/components/Pagination";
import StatusBadge from "../../../shared/components/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "../../../shared/components/States";
import { capitalize } from "../../../shared/utils/format";
import { withQueryUpdates } from "../../../shared/utils/search-params";

const STATUS_OPTIONS = ["scheduled", "boarding", "in-progress", "completed", "cancelled"];

export const SeatMeter = ({ trip }) => {
  const percent = trip.totalSeats ? Math.round((trip.bookedSeats / trip.totalSeats) * 100) : 0;
  return (
    <span className="seat-meter" title={`${trip.bookedSeats} of ${trip.totalSeats} seats booked`}>
      <span className="seat-meter-bar" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
      {trip.bookedSeats}/{trip.totalSeats}
    </span>
  );
};

// Scheduled trips across routes (SRS 4.24 Steps 2-4).
export default function TripsPage() {
  const api = useTransportApi();
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [routes, setRoutes] = useState([]);
  const [error, setError] = useState("");
  const sequence = useRef(0);

  const routeId = searchParams.get("routeId") || "";
  const status = searchParams.get("status") || "";
  const fromDate = searchParams.get("fromDate") || "";
  const toDate = searchParams.get("toDate") || "";
  const assignment = searchParams.get("assignment") || "";
  const page = Number(searchParams.get("page")) || 1;

  useEffect(() => {
    api.listRoutes({ limit: 100 }).then((result) => setRoutes(result.routes)).catch(() => setRoutes([]));
  }, [api]);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    setError("");
    setData(null);
    try {
      const result = await api.listTrips({ routeId, status, fromDate, toDate, assignment, page, limit: 25 });
      if (current === sequence.current) setData(result);
    } catch (err) {
      if (current === sequence.current) setError(err.message);
    }
  }, [api, routeId, status, fromDate, toDate, assignment, page]);

  useEffect(() => { load(); return () => { sequence.current++; }; }, [load]);
  const updateParams = (updates) => setSearchParams(withQueryUpdates(searchParams, { ...updates, page: updates.page ?? "" }));

  return (
    <div className="page transport-page">
      <header className="page-header">
        <div>
          <h1>Trips</h1>
          <p className="muted">Scheduled trips with their driver, vehicle, fare and seats. Create trips from a route's schedule.</p>
        </div>
        {Number.isInteger(data?.pagination?.total) && <div className="users-count"><strong>{data.pagination.total}</strong><span>Trips</span></div>}
      </header>

      <div className="filters users-filters" role="search">
        <label className="field field-inline"><span>Route</span><select value={routeId} onChange={(event) => updateParams({ routeId: event.target.value })}>
          <option value="">All routes</option>
          {routes.map((route) => <option key={route.id} value={route.id}>{route.routeName}</option>)}
        </select></label>
        <label className="field field-inline"><span>Status</span><select value={status} onChange={(event) => updateParams({ status: event.target.value })}>
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map((value) => <option key={value} value={value}>{capitalize(value)}</option>)}
        </select></label>
        <label className="field field-inline"><span>Assignment</span><select value={assignment} onChange={(event) => updateParams({ assignment: event.target.value })}>
          <option value="">All trips</option><option value="unassigned">Needs driver or vehicle</option><option value="assigned">Fully assigned</option>
        </select></label>
        <label className="field field-inline"><span>From</span><input type="date" value={fromDate} onChange={(event) => updateParams({ fromDate: event.target.value })} /></label>
        <label className="field field-inline"><span>To</span><input type="date" value={toDate} min={fromDate || undefined} onChange={(event) => updateParams({ toDate: event.target.value })} /></label>
        <div className="users-filter-actions"><button type="button" className="btn btn-secondary" onClick={() => setSearchParams(new URLSearchParams())}>Clear</button></div>
      </div>

      <section aria-label="Trip list">
        {error ? <ErrorState message={error} onRetry={load} />
          : !data ? <LoadingState label="Loading trips…" />
          : data.trips.length === 0 ? <EmptyState title="No trips found" message="Open a route, add a schedule and use “Create trips”." />
          : (
            <>
              <div className="table-wrap"><table className="table transport-table"><thead><tr>
                <th>Date</th><th>Route</th><th>Driver</th><th>Vehicle</th><th>Seats booked</th><th>Fare</th><th>Booking</th><th>Status</th><th>Actions</th>
              </tr></thead><tbody>
                {data.trips.map((trip) => (
                  <tr key={trip.id}>
                    <td><strong>{formatTripDate(trip.tripDate)}</strong><span className="cell-sub">{formatClock(trip.departureTime)}</span></td>
                    <td>{trip.route?.routeName || "—"}</td>
                    <td>{trip.driver?.fullName || <span className="muted">Not assigned</span>}</td>
                    <td>{trip.vehicle ? <>{trip.vehicle.plateNumber}<span className="cell-sub">{capitalize(trip.vehicle.type)}</span></> : <span className="muted">Not assigned</span>}</td>
                    <td><SeatMeter trip={trip} /></td>
                    <td>{formatRupees(trip.fareAmount)}</td>
                    <td>{trip.isOpenForBooking ? <StatusBadge value="active" label="Open" /> : <StatusBadge value="inactive" label="Closed" />}</td>
                    <td><StatusBadge value={trip.tripStatus} /></td>
                    <td><Link className="link" to={`/trips/${trip.id}`}>Manage</Link></td>
                  </tr>
                ))}
              </tbody></table></div>
              <Pagination pagination={data.pagination} onPageChange={(next) => updateParams({ page: String(next) })} />
            </>
          )}
      </section>
    </div>
  );
}
