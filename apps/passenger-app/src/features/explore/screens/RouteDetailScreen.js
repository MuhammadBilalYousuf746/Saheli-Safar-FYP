import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import ScreenContainer from "../../../components/ScreenContainer";
import SaheliLoader from "../../../components/SaheliLoader";
import SaheliIcon from "../../../components/icons/SaheliIcon";
import { colors } from "../../../theme/colors";
import { backOrReplace } from "../../../navigation/passenger-navigation";
import useTransportQuery from "../hooks/useTransportQuery";
import RouteMap from "../components/RouteMap";
import { DetailHeader, SeatMeter, StatePanel, StatusPill, StopTimeline, ui } from "../components/TransportUI";
import { formatClock, formatDays, formatDuration, formatFareRange, formatRupees, formatTripDate, getRoute } from "../services/transport.api";

// SRS 4.5 Step 2 / REQ-034, REQ-037, REQ-038: a route's stops on the map,
// its schedules and fares, and the upcoming trips by date.
export default function RouteDetailScreen() {
  const router = useRouter();
  const { routeId } = useLocalSearchParams();
  const id = Array.isArray(routeId) ? routeId[0] : routeId;
  const [date, setDate] = useState(null); // null = all upcoming dates
  const { data, loading, error, status, reload } = useTransportQuery(() => getRoute(id), [id]);

  const back = () => backOrReplace(router, "/(passenger)/explore");
  const openTrip = (trip) => router.push({ pathname: "/(passenger)/trip/[tripId]", params: { tripId: trip.id } });

  if (!data) {
    return <ScreenContainer scrollable edges={["top"]} contentStyle={styles.content}>
      <DetailHeader title="Route" backLabel="Back to routes" onBack={back} />
      {loading && <SaheliLoader label="Loading route" />}
      {!!error && (status === 404
        ? <StatePanel icon="bus" title="Route not available" message={error} actionLabel="Back to routes" onAction={back} />
        : <StatePanel tone="error" title="The route could not be loaded" message={error} actionLabel="Retry" onAction={reload} />)}
    </ScreenContainer>;
  }

  const { route, schedules, trips, dates, today } = data;
  // A date chip may disappear after a refresh (last trip departed).
  const selected = date && dates.includes(date) ? date : null;
  const shown = selected ? trips.filter((trip) => trip.tripDate === selected) : trips;
  const duration = formatDuration(route.estimatedDurationMinutes);
  const fare = formatFareRange(route.fare);

  return <ScreenContainer scrollable edges={["top"]} contentStyle={styles.content}>
    <DetailHeader title="Route" backLabel="Back to routes" onBack={back} onRefresh={reload} refreshing={loading} />
    {!!error && <StatePanel tone="error" title="Could not refresh" message={`${error} Showing the last loaded details.`} actionLabel="Retry" onAction={reload} />}

    <View style={{ gap: 6 }}>
      <Text accessibilityRole="header" style={ui.title}>{route.routeName}</Text>
      {!!route.description && <Text style={ui.body}>{route.description}</Text>}
      <View style={styles.facts}>
        <Fact icon="map-pin" text={`${route.stops.length} stops`} />
        {duration && <Fact icon="clock" text={`About ${duration}`} />}
        {fare && <Fact icon="ticket" text={fare} />}
      </View>
    </View>

    <RouteMap stops={route.stops} path={route.path} />

    <View style={ui.card}>
      <Text style={ui.sectionLabel}>STOPS IN ORDER</Text>
      <StopTimeline stops={route.stops} />
    </View>

    <View style={ui.card}>
      <Text style={ui.sectionLabel}>TIMETABLE AND FARES</Text>
      {schedules.length === 0
        ? <Text style={ui.body}>No regular departures are set for this route yet.</Text>
        : schedules.map((schedule, index) => <View key={schedule.id} style={[styles.scheduleRow, index > 0 && styles.divider]}>
          <Text style={[ui.strong, { width: 84 }]}>{formatClock(schedule.departureTime)}</Text>
          <Text style={[ui.body, { flex: 1 }]}>{formatDays(schedule.operatingDays)}</Text>
          <Text style={ui.strong}>{formatRupees(schedule.fareAmount)}</Text>
        </View>)}
    </View>

    <View style={{ gap: 10 }}>
      <Text style={ui.sectionLabel}>UPCOMING TRIPS</Text>
      {dates.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        <Chip label="All" selected={!selected} onPress={() => setDate(null)} />
        {dates.map((value) => <Chip key={value} label={formatTripDate(value, today)} selected={selected === value} onPress={() => setDate(value)} />)}
      </ScrollView>}

      {shown.length === 0
        ? <StatePanel icon="calendar-blank" title="No trips are currently scheduled" message="Trips appear here once they are published for booking. The timetable above shows the usual departure times." actionLabel="Refresh" onAction={reload} />
        : shown.map((trip) => <TripRow key={trip.id} trip={trip} today={today} onPress={() => openTrip(trip)} />)}
    </View>
  </ScreenContainer>;
}

function TripRow({ trip, today, onPress }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={`Trip ${formatTripDate(trip.tripDate, today)} at ${formatClock(trip.departureTime)}`} onPress={onPress}
    style={({ pressed }) => [ui.card, pressed && ui.pressed]}>
    <View style={ui.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={ui.meta}>{formatTripDate(trip.tripDate, today)}</Text>
        <Text style={ui.strong}>{formatClock(trip.departureTime)}{trip.expectedArrivalTime ? ` → ${formatClock(trip.expectedArrivalTime)}` : ""}</Text>
      </View>
      <Text style={ui.strong}>{formatRupees(trip.fareAmount)}</Text>
      <SaheliIcon name="caret-right" size={18} color={colors.textMuted} />
    </View>
    {trip.tripStatus === "scheduled"
      ? <SeatMeter available={trip.availableSeats} total={trip.totalSeats} />
      : <StatusPill status={trip.tripStatus} />}
  </Pressable>;
}

function Chip({ label, selected, onPress }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} aria-pressed={selected} onPress={onPress}
    style={({ pressed }) => [styles.chip, selected && styles.chipOn, pressed && ui.pressed]}>
    <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
  </Pressable>;
}

function Fact({ icon, text }) {
  return <View style={styles.fact}><SaheliIcon name={icon} size={16} color={colors.textMuted} /><Text style={ui.meta}>{text}</Text></View>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, paddingBottom: 24, gap: 16 },
  facts: { flexDirection: "row", flexWrap: "wrap", gap: 14, paddingTop: 4 },
  fact: { flexDirection: "row", alignItems: "center", gap: 6 },
  scheduleRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
  divider: { borderTopWidth: 1, borderTopColor: colors.divider },
  chips: { gap: 8, paddingRight: 8 },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: colors.border, justifyContent: "center" },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textSecondary, fontFamily: "Inter_500Medium", fontSize: 13 },
  chipTextOn: { color: colors.textOnPrimary, fontFamily: "Inter_600SemiBold" },
});
