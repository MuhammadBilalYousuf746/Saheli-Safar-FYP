import { useCallback, useEffect, useRef, useState } from "react";

import CancelBookingDialog from "./CancelBookingDialog";
import StatusBadge from "../../../shared/components/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "../../../shared/components/States";
import { formatPhone } from "../../../shared/utils/format";

// Passengers booked on one trip (SRS 4.25, REQ-169, REQ-170, REQ-172).
// refreshKey changes when the trip changes (e.g. after trip cancellation).
export default function TripBookings({ tripId, api, refreshKey, onChanged }) {
  const [bookings, setBookings] = useState(null);
  const [error, setError] = useState("");
  const [cancelling, setCancelling] = useState(null);
  const [notice, setNotice] = useState("");
  const sequence = useRef(0);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    setError("");
    try {
      const data = await api.listBookings({ tripId, limit: 100 });
      if (current === sequence.current) setBookings(data.bookings);
    } catch (err) {
      if (current === sequence.current) setError(err.message);
    }
  }, [api, tripId]);

  useEffect(() => { load(); return () => { sequence.current++; }; }, [load, refreshKey]);

  const active = bookings?.filter((booking) => ["confirmed", "checked-in"].includes(booking.status)) || [];

  return (
    <section className="transport-section" aria-labelledby="trip-bookings-title">
      <div className="transport-section-header">
        <h2 id="trip-bookings-title" className="card-title">Passengers</h2>
        {bookings && <span className="muted small">{active.length} active booking(s){bookings.length > active.length ? `, ${bookings.length - active.length} cancelled or ended` : ""}</span>}
      </div>
      {notice && <p className="notice" role="status">{notice}</p>}
      {error ? <ErrorState message={error} onRetry={load} />
        : !bookings ? <LoadingState label="Loading bookings…" />
        : bookings.length === 0 ? <EmptyState title="No bookings yet" message="Passengers who book this trip appear here." />
        : (
          <div className="table-wrap"><table className="table transport-table"><thead><tr>
            <th>Seat</th><th>Passenger</th><th>Pickup → Drop-off</th><th>Status</th><th>Actions</th>
          </tr></thead><tbody>
            {bookings.map((booking) => (
              <tr key={booking.id}>
                <td><strong>{booking.seatNumber}</strong></td>
                <td>{booking.passenger?.fullName || "—"}<span className="cell-sub">{booking.passenger?.phone ? formatPhone(booking.passenger.phone) : ""}</span></td>
                <td>{booking.pickupStop.stopName} → {booking.dropoffStop.stopName}</td>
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
        )}
      {cancelling && <CancelBookingDialog booking={cancelling} api={api} onClose={() => setCancelling(null)}
        onCancelled={(data) => { setCancelling(null); setNotice(data.message); load(); onChanged?.(); }} />}
    </section>
  );
}
