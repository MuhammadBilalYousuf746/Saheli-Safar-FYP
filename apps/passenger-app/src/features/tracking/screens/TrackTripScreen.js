import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import ScreenContainer from "../../../components/ScreenContainer";
import SaheliLoader from "../../../components/SaheliLoader";
import SaheliIcon from "../../../components/icons/SaheliIcon";
import { colors } from "../../../theme/colors";
import { backOrReplace } from "../../../navigation/passenger-navigation";
import RouteMap from "../../explore/components/RouteMap";
import { DetailHeader, StatePanel, StatusPill, ui } from "../../explore/components/TransportUI";
import { useTripTracking } from "../services/tracking";

const ago = (iso, now) => {
  if (!iso) return "";
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `${seconds} seconds ago`;
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
};

const etaText = (stopEta) => {
  if (!stopEta) return "Not available yet";
  if (stopEta.passed) return "Passed";
  if (stopEta.etaMinutes === null) return "Not available yet";
  if (stopEta.etaMinutes <= 1) return `Arriving now (${stopEta.etaTime})`;
  return `About ${stopEta.etaMinutes} min (${stopEta.etaTime})`;
};

function Banner({ tone, icon, children }) {
  const surface = { warning: colors.warningSurface, error: colors.errorSurface, success: colors.successSurface, info: colors.infoSurface }[tone];
  const color = { warning: colors.warning, error: colors.error, success: colors.success, info: colors.info }[tone];
  return <View accessibilityLiveRegion="polite" style={[styles.banner, { backgroundColor: surface }]}>
    <SaheliIcon name={icon} size={22} color={color} />
    <Text style={[ui.body, { flex: 1 }]}>{children}</Text>
  </View>;
}

// SRS 4.10: live vehicle position, ETA to the passenger's stops, and clear
// states for "not started", "no recent update", "connection lost" and
// "trip ended" (REQ-069 – REQ-076).
export default function TrackTripScreen() {
  const router = useRouter();
  const { tripId: param, bookingId } = useLocalSearchParams();
  const tripId = Array.isArray(param) ? param[0] : param;
  const { snapshot, tracking, connection, ended, error, code, now, reload } = useTripTracking(tripId);
  const back = () => (bookingId ? backOrReplace(router, `/(passenger)/booking/${bookingId}`) : backOrReplace(router, "/(passenger)/bookings"));

  if (!snapshot) {
    return <ScreenContainer scrollable edges={["top"]} contentStyle={styles.content}>
      <DetailHeader title="Track trip" backLabel="Back" onBack={back} />
      {!error && <SaheliLoader label="Loading live trip" />}
      {!!error && <StatePanel tone="error"
        title={code === "TRACKING_FORBIDDEN" ? "You cannot track this trip" : code === "NOT_FOUND" ? "Trip not found" : "Tracking could not be loaded"}
        message={code === "TRACKING_FORBIDDEN" ? "Only passengers with a booking on this trip can see where it is." : error}
        actionLabel={code === "TRACKING_FORBIDDEN" || code === "NOT_FOUND" ? "Back" : "Retry"}
        onAction={code === "TRACKING_FORBIDDEN" || code === "NOT_FOUND" ? back : reload} />}
    </ScreenContainer>;
  }

  const { trip, stops, path, booking } = snapshot;
  const status = ended || tracking?.tripStatus || trip.tripStatus;
  const location = status === "in-progress" ? tracking?.location : null;
  const stale = Boolean(location && tracking?.isStale);
  const etaFor = (stopId) => tracking?.eta?.stops?.find((stop) => stop.stopId === stopId);
  const pickup = stops.find((stop) => stop.id === booking?.pickupStopId);
  const dropoff = stops.find((stop) => stop.id === booking?.dropoffStopId);
  const checkedIn = booking?.status === "checked-in";
  const vehicleText = trip.vehicle ? [trip.vehicle.color, trip.vehicle.make, trip.vehicle.model].filter(Boolean).join(" ") : "";

  return <ScreenContainer scrollable edges={["top"]} contentStyle={styles.content}>
    <DetailHeader title="Track trip" backLabel="Back" onBack={back} onRefresh={reload} />

    <View style={{ gap: 6 }}>
      <Text style={ui.title}>{trip.route.routeName}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <StatusPill status={status} />
        <Text style={ui.meta}>Departs {trip.departureTime}</Text>
      </View>
    </View>

    {status === "completed" && <Banner tone="success" icon="check-circle">This trip has ended. Live tracking is no longer available.</Banner>}
    {status === "cancelled" && <Banner tone="error" icon="warning-circle">This trip was cancelled.</Banner>}
    {(status === "scheduled" || status === "boarding") && <Banner tone="info" icon="clock">
      {status === "boarding" ? "Boarding is open. The vehicle's live location appears here once the trip starts." : "The vehicle's live location appears here once the trip starts."}
    </Banner>}
    {status === "in-progress" && connection === "lost" && <Banner tone="warning" icon="warning-circle">Connection lost. Reconnecting… The position below may be out of date.</Banner>}
    {status === "in-progress" && !location && <Banner tone="info" icon="clock">The trip has started. Waiting for the vehicle's first location update…</Banner>}
    {stale && <Banner tone="warning" icon="warning-circle">No recent update from the vehicle. Last update {ago(tracking.lastUpdateAt, now)}.</Banner>}

    <RouteMap stops={stops} path={path} height={300}
      vehicle={location ? { latitude: location.latitude, longitude: location.longitude, stale } : null} />

    {location && <Text accessibilityLiveRegion="polite" style={ui.meta}>
      {stale ? "Last known position" : "Live position"} · updated {ago(tracking.lastUpdateAt, now)}{connection === "live" ? "" : " · offline"}
    </Text>}

    {location && <View style={[ui.card, { gap: 12 }]}>
      {!checkedIn && pickup && <View style={styles.eta}>
        <SaheliIcon name="map-pin" size={22} color={colors.signature} />
        <View style={{ flex: 1 }}>
          <Text style={ui.meta}>Arrives at your pickup · {pickup.stopName}</Text>
          <Text style={ui.strong}>{etaText(etaFor(pickup.id))}</Text>
        </View>
      </View>}
      {dropoff && <View style={styles.eta}>
        <SaheliIcon name="map-pin" size={22} color={colors.primaryLight} />
        <View style={{ flex: 1 }}>
          <Text style={ui.meta}>Arrives at your drop-off · {dropoff.stopName}</Text>
          <Text style={ui.strong}>{etaText(etaFor(dropoff.id))}</Text>
        </View>
      </View>}
      <Text style={ui.meta}>Times are estimates based on the route and may change with traffic.</Text>
    </View>}

    {!!trip.vehicle && <View style={[ui.card, styles.eta]}>
      <SaheliIcon name="bus" size={22} color={colors.textMuted} />
      <View style={{ flex: 1 }}>
        <Text style={ui.strong}>{trip.vehicle.plateNumber}</Text>
        {!!vehicleText && <Text style={ui.meta}>{vehicleText}{trip.driver?.fullName ? ` · ${trip.driver.fullName}` : ""}</Text>}
      </View>
    </View>}
  </ScreenContainer>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, paddingBottom: 28, gap: 16 },
  banner: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 18 },
  eta: { flexDirection: "row", alignItems: "center", gap: 12 },
});
