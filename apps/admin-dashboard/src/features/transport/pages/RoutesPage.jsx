import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";

import { useTransportApi } from "../services/transport.service";
import Pagination from "../../../shared/components/Pagination";
import StatusBadge from "../../../shared/components/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "../../../shared/components/States";
import { formatDate } from "../../../shared/utils/format";
import { withQueryUpdates } from "../../../shared/utils/search-params";

// Route list (SRS 4.24, REQ-160).
export default function RoutesPage() {
  const api = useTransportApi();
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const search = searchParams.get("search") || "";
  const status = searchParams.get("status") || "";
  const page = Number(searchParams.get("page")) || 1;

  const load = useCallback(async () => {
    const current = ++sequence.current;
    setError("");
    setData(null);
    try {
      const result = await api.listRoutes({ search, status, page, limit: 20 });
      if (current === sequence.current) setData(result);
    } catch (err) {
      if (current === sequence.current) setError(err.message);
    }
  }, [api, search, status, page]);

  useEffect(() => { load(); return () => { sequence.current++; }; }, [load]);
  const updateParams = (updates) => setSearchParams(withQueryUpdates(searchParams, updates));

  return (
    <div className="page transport-page">
      <header className="page-header">
        <div>
          <h1>Routes</h1>
          <p className="muted">Fixed routes with their ordered stops, schedules and fares. Passengers see active routes only.</p>
        </div>
        <Link className="btn btn-primary" to="/routes/new"><Plus size={16} aria-hidden="true" />New route</Link>
      </header>

      <form className="filters users-filters" role="search" onSubmit={(event) => {
        event.preventDefault();
        updateParams({ search: new FormData(event.currentTarget).get("search").trim(), page: "" });
      }}>
        <label className="field field-inline users-search-field"><span>Search routes</span><input key={search} type="search" name="search" defaultValue={search} maxLength={100} placeholder="Route name" /></label>
        <label className="field field-inline"><span>Status</span><select value={status} onChange={(event) => updateParams({ status: event.target.value, page: "" })}>
          <option value="">All routes</option><option value="active">Active</option><option value="inactive">Inactive</option>
        </select></label>
        <div className="users-filter-actions"><button type="submit" className="btn btn-primary">Search</button><button type="button" className="btn btn-secondary" onClick={() => updateParams({ search: "", status: "", page: "" })}>Clear</button></div>
      </form>

      <section aria-label="Route directory">
        {error ? <ErrorState message={error} onRetry={load} />
          : !data ? <LoadingState label="Loading routes…" />
          : data.routes.length === 0 ? <EmptyState title="No routes yet" message="Create a route and place its stops on the map." />
          : (
            <>
              <div className="table-wrap"><table className="table transport-table"><thead><tr>
                <th>Route</th><th>Stops</th><th>Schedules</th><th>Upcoming trips</th><th>Duration</th><th>Status</th><th>Updated</th><th>Actions</th>
              </tr></thead><tbody>
                {data.routes.map((route) => <tr key={route.id}>
                  <td><strong>{route.routeName}</strong>{route.description && <span className="cell-sub">{route.description}</span>}</td>
                  <td>{route.stopCount}</td>
                  <td>{route.scheduleCount}</td>
                  <td>{route.upcomingTripCount}</td>
                  <td>{route.estimatedDurationMinutes} min</td>
                  <td><StatusBadge value={route.status} /></td>
                  <td>{formatDate(route.updatedAt)}</td>
                  <td><Link className="link" to={`/routes/${route.id}`}>Manage</Link></td>
                </tr>)}
              </tbody></table></div>
              <Pagination pagination={data.pagination} onPageChange={(next) => updateParams({ page: String(next) })} />
            </>
          )}
      </section>
    </div>
  );
}
