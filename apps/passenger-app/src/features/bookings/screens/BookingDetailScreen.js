import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import ScreenContainer from "../../../components/ScreenContainer";
import SaheliLoader from "../../../components/SaheliLoader";
import SaheliIcon from "../../../components/icons/SaheliIcon";
import { colors } from "../../../theme/colors";
import { backOrReplace } from "../../../navigation/passenger-navigation";
import useTransportQuery from "../../explore/hooks/useTransportQuery";
import { DetailHeader, StatePanel, StatusPill, ui } from "../../explore/components/TransportUI";
import { formatClock, formatRupees, formatTripDate } from "../../explore/services/transport.api";
import { BOOKING_STATUS, cancelBooking, getBooking } from "../services/booking.api";
import { DetailRow, PrimaryButton, SecondaryButton } from "../components/BookingUI";
import QrTicket from "../components/QrTicket";

// While boarding is open, refresh so a scanned ticket turns into "Checked in".
const BOARDING_REFRESH_MS = 15000;

const cancelledBy = (booking) => {
  if (booking.cancelledByRole === "passenger") return "You cancelled this booking.";
  if (booking.cancelledByRole === "system") return "This booking was cancelled because the trip was cancelled.";
  if (booking.cancelledByRole === "admin") return "Saheli Safar cancelled this booking.";
  return "This booking was cancelled.";
};

// SRS 4.6 confirmation (REQ-046) and 4.7 cancellation with confirmation
// (REQ-052), and the QR boarding ticket (4.8, 4.32).
export default function BookingDetailScreen() {
  const router = useRouter();
  const { bookingId, created } = useLocalSearchParams();
  const id = Array.isArray(bookingId) ? bookingId[0] : bookingId;
  const justBooked = created === "1";
  const { data: loaded, loading, error, status, reload } = useTransportQuery(() => getBooking(id), [id]);
  const [updated, setUpdated] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelError, setCancelError] = useState("");

  const booking = updated && updated.id === loaded?.id ? updated : loaded;
  const boarding = booking?.status === "confirmed" && booking?.trip?.tripStatus === "boarding";
  useEffect(() => {
    if (!boarding) return undefined;
    const timer = setInterval(reload, BOARDING_REFRESH_MS);
    return () => clearInterval(timer);
  }, [boarding, reload]);
  const back = () => backOrReplace(router, "/(passenger)/bookings");

  if (!booking) {
    return <ScreenContainer scrollable edges={["top"]} contentStyle={styles.content}>
      <DetailHeader title="Booking" backLabel="Back to bookings" onBack={back} />
      {loading && <SaheliLoader label="Loading booking" />}
      {!!error && <StatePanel tone="error" title={status === 404 ? "Booking not found" : "The booking could not be loaded"} message={error}
        actionLabel={status === 404 ? "Back to bookings" : "Retry"} onAction={status === 404 ? back : reload} />}
    </ScreenContainer>;
  }

  const cancel = async () => {
    setBusy(true);
    setCancelError("");
    try {
      setUpdated(await cancelBooking(booking.id));
      setConfirming(false);
    } catch (err) {
      // REQ-056: on failure the booking stays active and the passenger is told.
      setCancelError(`${err.message} Your booking is still active.`);
      if (err.code === "BOOKING_NOT_CANCELLABLE") { setConfirming(false); reload(); }
    } finally {
      setBusy(false);
    }
  };

  const cancelled = booking.status === "cancelled";
  const vehicleText = booking.vehicle
    ? `${[booking.vehicle.color, booking.vehicle.make, booking.vehicle.model].filter(Boolean).join(" ")} · ${booking.vehicle.plateNumber}`
    : "To be assigned";

  return <ScreenContainer scrollable edges={["top"]} contentStyle={styles.content}>
    <DetailHeader title="Booking" backLabel="Back to bookings" onBack={back} onRefresh={reload} refreshing={loading} />

    {justBooked && booking.status === "confirmed" && !updated && <View accessibilityLiveRegion="polite" style={styles.success}>
      <SaheliIcon name="check-circle" size={28} color={colors.success} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={ui.strong}>Seat {booking.seatNumber} is booked</Text>
        <Text style={ui.body}>Your booking is confirmed. Be at {booking.pickupStop.stopName} before {formatClock(booking.departureTime)}.</Text>
      </View>
    </View>}

    {!!error && <StatePanel tone="error" title="Could not refresh" message={`${error} Showing the last loaded booking.`} actionLabel="Retry" onAction={reload} />}

    <View style={{ gap: 8 }}>
      <StatusPill status={booking.status} statuses={BOOKING_STATUS} />
      <Text accessibilityRole="header" style={ui.title}>{booking.route.routeName}</Text>
      <Text style={ui.body}>{formatTripDate(booking.tripDate)} · departs {formatClock(booking.departureTime)}{booking.expectedArrivalTime ? ` · arrives about ${formatClock(booking.expectedArrivalTime)}` : ""}</Text>
    </View>

    {cancelled && <View style={styles.cancelled}>
      <SaheliIcon name="warning-circle" size={22} color={colors.error} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={ui.strong}>{cancelledBy(booking)}</Text>
        {!!booking.cancellationReason && booking.cancelledByRole !== "passenger" && <Text style={ui.body}>{booking.cancellationReason}</Text>}
      </View>
    </View>}

    <View style={styles.seatCard}>
      <View style={{ alignItems: "center" }}>
        <Text style={ui.meta}>Seat</Text>
        <Text style={styles.seatNumber}>{booking.seatNumber}</Text>
      </View>
      <View style={styles.journey}>
        <Text style={ui.meta}>Pickup</Text>
        <Text style={ui.strong}>{booking.pickupStop.stopName}</Text>
        <SaheliIcon name="arrow-right" size={16} color={colors.textMuted} />
        <Text style={ui.meta}>Drop-off</Text>
        <Text style={ui.strong}>{booking.dropoffStop.stopName}</Text>
      </View>
    </View>

    <View style={[ui.card, { paddingVertical: 4 }]}>
      <DetailRow icon="ticket" label="Fare" value={formatRupees(booking.fareAmount)} />
      <DetailRow icon="bus" label="Vehicle" value={vehicleText} />
      <DetailRow icon="steering-wheel" label="Driver" value={booking.driver?.fullName || "To be assigned"} last />
    </View>

    {["confirmed", "checked-in"].includes(booking.status) && ["boarding", "in-progress"].includes(booking.trip.tripStatus) && booking.trip.id &&
      <PrimaryButton label={booking.trip.tripStatus === "in-progress" ? "Track trip live" : "Track trip"} icon="map-pin"
        onPress={() => router.push({ pathname: "/(passenger)/track/[tripId]", params: { tripId: booking.trip.id, bookingId: booking.id } })} />}

    {booking.ticket && <QrTicket value={booking.ticket} seatNumber={booking.seatNumber}
      validText={booking.ticketValidFrom && booking.ticketValidUntil ? `Valid ${formatClock(booking.ticketValidFrom)} – ${formatClock(booking.ticketValidUntil)}` : ""} />}

    {boarding && <View accessibilityLiveRegion="polite" style={styles.boarding}>
      <SaheliIcon name="bus" size={22} color={colors.warning} />
      <Text style={[ui.body, { flex: 1 }]}>Boarding has started. Go to {booking.pickupStop.stopName} and show your ticket to the driver.</Text>
    </View>}

    {booking.status === "checked-in" && <View accessibilityLiveRegion="polite" style={styles.success}>
      <SaheliIcon name="check-circle" size={24} color={colors.success} />
      <Text style={[ui.body, { flex: 1 }]}>You are checked in. Have a safe journey to {booking.dropoffStop.stopName}.</Text>
    </View>}

    {booking.status === "no-show" && <View style={styles.cancelled}>
      <SaheliIcon name="warning-circle" size={22} color={colors.warning} />
      <Text style={[ui.body, { flex: 1 }]}>The trip left without a check-in for this booking, so it was marked as missed.</Text>
    </View>}

    {booking.status === "confirmed" && <View style={styles.note}>
      <SaheliIcon name="info" size={20} color={colors.textMuted} />
      <Text style={[ui.meta, { flex: 1 }]}>Check the plate number before boarding. The driver scans your ticket to check you in; it works only for this trip.</Text>
    </View>}

    {booking.canCancel && !confirming && <SecondaryButton label="Cancel booking" icon="x" onPress={() => { setConfirming(true); setCancelError(""); }} />}

    {confirming && <View accessibilityRole="alert" style={styles.confirm}>
      <Text style={ui.strong}>Cancel this booking?</Text>
      <Text style={ui.body}>Seat {booking.seatNumber} will be released for other passengers. This cannot be undone, but you can book again if seats are free.</Text>
      <PrimaryButton label={busy ? "Cancelling" : "Yes, cancel booking"} tone="danger" busy={busy} onPress={cancel} />
      <SecondaryButton label="No, keep my booking" disabled={busy} onPress={() => setConfirming(false)} />
    </View>}

    {!!cancelError && <Text accessibilityRole="alert" style={styles.error}>{cancelError}</Text>}

    {updated?.status === "cancelled" && <View accessibilityLiveRegion="polite" style={styles.success}>
      <SaheliIcon name="check-circle" size={24} color={colors.success} />
      <Text style={[ui.body, { flex: 1 }]}>Booking cancelled. Your seat has been released.</Text>
    </View>}

    {booking.status === "confirmed" && !booking.canCancel && booking.trip.tripStatus && booking.trip.tripStatus !== "scheduled" &&
      <Text style={ui.meta}>Boarding has started, so this booking can no longer be cancelled.</Text>}

    {(cancelled || justBooked) && <SecondaryButton label="My bookings" icon="ticket" onPress={() => router.dismissTo("/(passenger)/bookings")} />}
  </ScreenContainer>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, paddingBottom: 28, gap: 16 },
  success: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 18, backgroundColor: colors.successSurface },
  cancelled: { flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 14, borderRadius: 18, backgroundColor: colors.errorSurface },
  seatCard: { flexDirection: "row", alignItems: "center", gap: 18, padding: 16, borderRadius: 20, backgroundColor: colors.surface, borderLeftWidth: 3, borderLeftColor: colors.signature },
  seatNumber: { color: colors.signature, fontFamily: "Inter_700Bold", fontSize: 40, lineHeight: 46 },
  journey: { flex: 1, gap: 2 },
  note: { flexDirection: "row", gap: 10 },
  boarding: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 18, backgroundColor: colors.warningSurface },
  confirm: { gap: 10, padding: 16, borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.error },
  error: { color: colors.error, fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 20 },
});
