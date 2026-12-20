import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import ScreenContainer from "../../../components/ScreenContainer";
import SaheliLoader from "../../../components/SaheliLoader";
import SaheliIcon from "../../../components/icons/SaheliIcon";
import { colors } from "../../../theme/colors";
import { backOrReplace } from "../../../navigation/passenger-navigation";
import useTransportQuery from "../hooks/useTransportQuery";
import { DetailHeader, SeatMeter, StatePanel, StatusPill, StopTimeline, ui } from "../components/TransportUI";
import { formatClock, formatRupees, formatTripDate, getTrip } from "../services/transport.api";
import { PrimaryButton, SecondaryButton } from "../../bookings/components/BookingUI";

// SRS 4.5 Step 3–4 / REQ-035, REQ-036: one trip's timing, stops, fare,
// current seat availability, status and its approved driver and vehicle.
// Refresh reloads seats from the server (Step 4).
export default function TripDetailScreen() {
  const router = useRouter();
  const { tripId } = useLocalSearchParams();
  const id = Array.isArray(tripId) ? tripId[0] : tripId;
  const { data: trip, loading, error, status, reload } = useTransportQuery(() => getTrip(id), [id]);
  const back = () => backOrReplace(router, "/(passenger)/explore");

  if (!trip) {
    return <ScreenContainer scrollable edges={["top"]} contentStyle={styles.content}>
      <DetailHeader title="Trip" backLabel="Back" onBack={back} />
      {loading && <SaheliLoader label="Loading trip" />}
      {!!error && (status === 404
        ? <StatePanel icon="calendar-blank" title="Trip not available" message={error} actionLabel="Go back" onAction={back} />
        : <StatePanel tone="error" title="The trip could not be loaded" message={error} actionLabel="Retry" onAction={reload} />)}
    </ScreenContainer>;
  }

  const live = trip.tripStatus === "boarding" || trip.tripStatus === "in-progress";

  return <ScreenContainer scrollable edges={["top"]} contentStyle={styles.content}>
    <DetailHeader title="Trip details" backLabel="Back" onBack={back} onRefresh={reload} refreshing={loading} />
    {!!error && <StatePanel tone="error" title="Could not refresh" message={`${error} Seats shown may not be current.`} actionLabel="Retry" onAction={reload} />}

    <View style={{ gap: 8 }}>
      <StatusPill status={trip.tripStatus} />
      <Text accessibilityRole="header" style={ui.title}>{trip.route.routeName}</Text>
      <Text style={ui.body}>{formatTripDate(trip.tripDate)}</Text>
    </View>

    <View style={[ui.card, styles.timing]}>
      <Time label="Departs" value={formatClock(trip.departureTime)} />
      <SaheliIcon name="arrow-right" size={20} color={colors.textMuted} />
      <Time label="Expected arrival" value={trip.expectedArrivalTime ? formatClock(trip.expectedArrivalTime) : "—"} />
      <View style={styles.fare}>
        <Text style={ui.meta}>Fare</Text>
        <Text style={styles.fareValue}>{formatRupees(trip.fareAmount)}</Text>
      </View>
    </View>

    <View style={ui.card}>
      <View style={ui.row}><SaheliIcon name="seat" size={20} /><Text style={ui.sectionLabel}>SEATS</Text></View>
      <SeatMeter available={trip.availableSeats} total={trip.totalSeats} />
      {trip.isFull && <Text style={ui.body}>This trip is full. Check another departure on this route, or refresh in case a seat is released.</Text>}
      {live && <Text style={ui.body}>{trip.tripStatus === "boarding" ? "Passengers are boarding now." : "This trip is on the way."} Booking is closed.</Text>}
    </View>

    <View style={ui.card}>
      <Text style={ui.sectionLabel}>DRIVER AND VEHICLE</Text>
      {trip.driver
        ? <Person icon="steering-wheel" title={trip.driver.fullName} subtitle="Driver" verified={trip.driver.isVerified} />
        : <Text style={ui.body}>The driver will be shown once assigned.</Text>}
      {trip.vehicle
        ? <Person icon="bus"
          title={`${trip.vehicle.typeLabel}${trip.vehicle.make || trip.vehicle.model ? ` · ${[trip.vehicle.make, trip.vehicle.model].filter(Boolean).join(" ")}` : ""}`}
          subtitle={`${[trip.vehicle.color, trip.vehicle.plateNumber].filter(Boolean).join(" · ")} · ${trip.vehicle.seatingCapacity} seats`}
          verified={trip.vehicle.isVerified} />
        : <Text style={ui.body}>The vehicle will be shown once assigned.</Text>}
      <Text style={ui.meta}>Check the plate number before you board.</Text>
    </View>

    <View style={ui.card}>
      <Text style={ui.sectionLabel}>STOPS</Text>
      <StopTimeline stops={trip.stops} />
    </View>

    {/* SRS 4.6 Step 1: book from the trip details. */}
    {trip.myBooking
      ? <View style={{ gap: 8 }}>
        <Text style={[ui.body, { textAlign: "center" }]}>You have seat {trip.myBooking.seatNumber} on this trip.</Text>
        <SecondaryButton label="View my booking" icon="ticket" onPress={() => router.push({ pathname: "/(passenger)/booking/[bookingId]", params: { bookingId: trip.myBooking.id } })} />
      </View>
      : trip.isBookable
        ? <PrimaryButton label={`Book a seat · ${formatRupees(trip.fareAmount)}`} icon="seat" onPress={() => router.push({ pathname: "/(passenger)/book/[tripId]", params: { tripId: trip.id } })} />
        : !live && <PrimaryButton label={trip.isFull ? "No seats available" : "Booking closed"} disabled onPress={() => {}} />}

    <View style={styles.note}>
      <SaheliIcon name="info" size={20} color={colors.textMuted} />
      <Text style={[ui.meta, { flex: 1 }]}>Fares are set by Saheli Safar; payment is not taken in the app. You can cancel free of charge until boarding starts.</Text>
    </View>
  </ScreenContainer>;
}

function Time({ label, value }) {
  return <View style={{ gap: 2 }}><Text style={ui.meta}>{label}</Text><Text style={styles.time}>{value}</Text></View>;
}

function Person({ icon, title, subtitle, verified }) {
  return <View style={styles.person}>
    <View style={styles.personIcon}><SaheliIcon name={icon} size={22} /></View>
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={ui.strong}>{title}</Text>
      <Text style={ui.meta}>{subtitle}</Text>
    </View>
    {verified && <View style={styles.verified}><SaheliIcon name="shield-check" size={16} color={colors.success} /><Text style={styles.verifiedText}>Verified</Text></View>}
  </View>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, paddingBottom: 24, gap: 16 },
  timing: { flexDirection: "row", alignItems: "center", gap: 14, flexWrap: "wrap" },
  time: { color: colors.textPrimary, fontFamily: "Inter_700Bold", fontSize: 18, lineHeight: 24 },
  fare: { marginLeft: "auto", alignItems: "flex-end", gap: 2 },
  fareValue: { color: colors.signature, fontFamily: "Inter_700Bold", fontSize: 18, lineHeight: 24 },
  person: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  personIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.accentLight, alignItems: "center", justifyContent: "center" },
  verified: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.successSurface },
  verifiedText: { color: colors.success, fontFamily: "Inter_600SemiBold", fontSize: 11 },
  note: { flexDirection: "row", gap: 10, paddingTop: 4 },
});
