import React, { useEffect } from "react";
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
import { BOOKING_STATUS, getBooking } from "../services/booking.api";
import { DetailRow, SecondaryButton } from "../components/BookingUI";
import QrTicket from "../components/QrTicket";

// While boarding is open, refresh so a scanned ticket turns into "Checked in".
const BOARDING_REFRESH_MS = 15000;

const cancelledBy = (booking) => {
  if (booking.cancelledByRole === "passenger") return "You cancelled this booking.";
  if (booking.cancelledByRole === "system") return "This booking was cancelled because the trip was cancelled.";
  if (booking.cancelledByRole === "admin") return "Saheli Safar cancelled this booking.";
  return "This booking was cancelled.";
};

// SRS 4.6 booking confirmation (REQ-046) and the QR boarding ticket
// (4.8, 4.32). Passenger cancellation (4.7) is FYP-II scope.
export default function BookingDetailScreen() {
  const router = useRouter();
  const { bookingId, created } = useLocalSearchParams();
  const id = Array.isArray(bookingId) ? bookingId[0] : bookingId;
  const justBooked = created === "1";
  const { data: booking, loading, error, status, reload } = useTransportQuery(() => getBooking(id), [id]);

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

  const cancelled = booking.status === "cancelled";
  const vehicleText = booking.vehicle
    ? `${[booking.vehicle.color, booking.vehicle.make, booking.vehicle.model].filter(Boolean).join(" ")} · ${booking.vehicle.plateNumber}`
    : "To be assigned";

  return <ScreenContainer scrollable edges={["top"]} contentStyle={styles.content}>
    <DetailHeader title="Booking" backLabel="Back to bookings" onBack={back} onRefresh={reload} refreshing={loading} />

    {justBooked && booking.status === "confirmed" && <View accessibilityLiveRegion="polite" style={styles.success}>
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
});
