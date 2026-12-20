import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import CancelBookingDialog from "../components/CancelBookingDialog";
import { BOOKING_STATUS_OPTIONS, formatClock, formatRupees, formatTripDate, useTransportApi } from "../services/transport.service";
import Pagination from "../../../shared/components/Pagination";
import StatusBadge from "../../../shared/components/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "../../../shared/components/States";
import { capitalize, formatPhone } from "../../../shared/utils/format";
import { withQueryUpdates } from "../../../shared/utils/search-params";

// All bookings with passenger, trip, pickup/drop-off and status (SRS 4.25,
// REQ-169 – REQ-175). Filter by status or passenger; open a trip to see its
// passengers.
export default function BookingsPage() {
  const api = useTransportApi();
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cancelling, setCancelling] = useState(null);
  const [searchDraft, setSearchDraft] = useState(searchParams.get("search") || "");
  const sequence = useRef(0);

  const status = searchParams.get("status") || "";
  const search = searchParams.get("search") || "";
  const tripId = searchParams.get("tripId") || "";
  const page = Number(searchParams.get("page")) || 1;

  const load = useCallback(async () => {
    const current = ++sequence.current;
    setError("");
    setData(null);
    try {
      const result = await api.listBookings({ status, search, tripId, page, limit: 25 });
      if (current === sequence.current) setData(result);
    } catch (err) {
      if (current === sequence.current) setError(err.message);
    }
  }, [api, status, search, tripId, page]);

  useEffect(() => { load(); return () => { sequence.current++; }; }, [load]);
  const updateParams = (updates) => setSearchParams(withQueryUpdates(searchParams, { ...updates, page: updates.page ?? "" }));

  return (
    <div className="page transport-page">
      <header className="page-header">
        <div>
          <h1>Bookings</h1>
          <p className="muted">Seat reservations by passengers. Cancel a booking before boarding starts; its seat is released.</p>
        </div>
        {Number.isInteger(data?.pagination?.total) && <div className="users-count"><strong>{data.pagination.total}</strong><span>Bookings</span></div>}
      </header>

      <form className="filters users-filters" role="search" onSubmit={(event) => { event.preventDefault(); updateParams({ search: searchDraft.trim() }); }}>
        <label className="field field-inline"><span>Passenger</span>
          <input type="search" value={searchDraft} maxLength={80} placeholder="Name, email or phone" onChange={(event) => setSearchDraft(event.target.value)} />
        </label>
        <label className="field field-inline"><span>Status</span><select value={status} onChange={(event) => updateParams({ status: event.target.value })}>
          <option value="">All statuses</option>
          {BOOKING_STATUS_OPTIONS.map((value) => <option key={value} value={value}>{capitalize(value)}</option>)}
        </select></label>
        <div className="users-filter-actions">
          <button type="submit" className="btn btn-primary">Search</button>
          <button type="button" className="btn btn-secondary" onClick={() => { setSearchDraft(""); setSearchParams(new URLSearchParams()); }}>Clear</button>
        </div>
      </form>
      {tripId && <p className="muted small">Showing one trip. <Link className="link" to={`/trips/${tripId}`}>Open the trip</Link></p>}
      {notice && <p className="notice" role="status">{notice}</p>}

      <section aria-label="Booking list">
        {error ? <ErrorState message={error} onRetry={load} />
          : !data ? <LoadingState label="Loading bookings…" />
          : data.bookings.length === 0 ? <EmptyState title="No bookings found" message={search || status ? "Try other filters." : "Bookings appear here when passengers reserve seats."} />
          : (
            <>
              <div className="table-wrap"><table className="table transport-table"><thead><tr>
                <th>Trip</th><th>Passenger</th><th>Seat</th><th>Pickup → Drop-off</th><th>Fare</th><th>Status</th><th>Actions</th>
              </tr></thead><tbody>
                {data.bookings.map((booking) => (
                  <tr key={booking.id}>
                    <td>
                      <Link className="link" to={`/trips/${booking.trip.id}`}><strong>{formatTripDate(booking.tripDate)}</strong></Link>
                      <span className="cell-sub">{formatClock(booking.departureTime)} · {booking.route.routeName || "—"}</span>
                    </td>
                    <td>{booking.passenger.fullName || "—"}<span className="cell-sub">{booking.passenger.phone ? formatPhone(booking.passenger.phone) : booking.passenger.email || ""}</span></td>
                    <td><strong>{booking.seatNumber}</strong></td>
                    <td>{booking.pickupStop.stopName} → {booking.dropoffStop.stopName}</td>
                    <td>{formatRupees(booking.fareAmount)}</td>
                    <td>
                      <StatusBadge value={booking.status} />
                      {booking.status === "cancelled" && booking.cancellationReason && <span className="cell-sub">{booking.cancellationReason}</span>}
                    </td>
                    <td>{booking.canCancel
                      ? <button type="button" className="btn btn-secondary" onClick={() => { setCancelling(booking); setNotice(""); }}>Cancel</button>
                      : <span className="muted small">—</span>}</td>
                  </tr>
                ))}
              </tbody></table></div>
              <Pagination pagination={data.pagination} onPageChange={(next) => updateParams({ page: String(next) })} />
            </>
          )}
      </section>

      {cancelling && <CancelBookingDialog booking={cancelling} api={api} onClose={() => setCancelling(null)}
        onCancelled={(result) => { setCancelling(null); setNotice(result.message); load(); }} />}
    </div>
  );
}
