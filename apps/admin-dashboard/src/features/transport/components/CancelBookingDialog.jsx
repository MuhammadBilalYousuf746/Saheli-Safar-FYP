import { useState } from "react";

import Modal from "../../../shared/components/Modal";
import { fieldErrors } from "../services/transport.service";

// Admin cancellation of one booking with a recorded reason (REQ-172).
// The seat is released by the server in the same step.
export default function CancelBookingDialog({ booking, api, onClose, onCancelled }) {
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (reason.trim().length < 5) {
      setFieldError("Give a reason of at least 5 characters. The passenger will see it.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      onCancelled(await api.cancelBooking(booking.id, reason.trim()));
    } catch (err) {
      const fromApi = fieldErrors(err);
      if (fromApi.reason) setFieldError(fromApi.reason);
      else setError(err.message); // REQ-175: the booking stays unchanged
      setBusy(false);
    }
  };

  return (
    <Modal title="Cancel this booking?" onClose={() => !busy && onClose()}>
      <p>
        Seat {booking.seatNumber} for <strong>{booking.passenger?.fullName || "this passenger"}</strong>
        {" "}({booking.pickupStop.stopName} → {booking.dropoffStop.stopName}). The seat is released for other passengers.
      </p>
      <label className="field"><span>Reason</span>
        <textarea value={reason} rows={3} maxLength={300} aria-invalid={fieldError ? "true" : undefined}
          onChange={(event) => { setReason(event.target.value); setFieldError(""); }}
          placeholder="e.g. Passenger asked to cancel by phone" />
        {fieldError && <span className="field-error" role="alert">{fieldError}</span>}
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="action-row">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Keep booking</button>
        <button type="button" className="btn btn-danger" disabled={busy} onClick={submit}>{busy ? "Cancelling…" : "Cancel booking"}</button>
      </div>
    </Modal>
  );
}
