import React, { useEffect, useRef, useState } from "react";
import { Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import ScreenContainer from "../../../components/ScreenContainer";
import SaheliLoader from "../../../components/SaheliLoader";
import SaheliIcon from "../../../components/icons/SaheliIcon";
import { colors } from "../../../theme/colors";
import useTransportQuery from "../hooks/useTransportQuery";
import { formatClock, formatDuration, formatFareRange, formatTripDate, listRoutes, seatsLabel } from "../services/transport.api";
import { StatePanel, StatusPill, ui } from "../components/TransportUI";

// SRS 4.5 Step 1 / REQ-033: the published fixed routes with their stops,
// fares and next trip. Search matches a route name or any stop on it.
export default function ExploreScreen() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [focused, setFocused] = useState(false);
  const input = useRef(null);

  // Ask the server only after typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 350);
    return () => clearTimeout(timer);
  }, [query]);

  const { data: routes, loading, error, reload } = useTransportQuery(() => listRoutes({ search }), [search]);
  const searching = !!search;
  const clear = () => { setQuery(""); setSearch(""); input.current?.focus(); };
  const openRoute = (route) => router.push({ pathname: "/(passenger)/route/[routeId]", params: { routeId: route.id } });

  return <ScreenContainer scrollable keyboardAvoiding edges={["top"]} contentStyle={styles.content}>
    <View style={styles.intro}>
      <Text accessibilityRole="header" style={ui.title}>Find your route</Text>
      <Text style={ui.body}>Fixed women-only routes across Karachi. Pick a route to see its stops, trips, fares and free seats.</Text>
    </View>

    <View style={[styles.search, focused && styles.focused]}>
      <SaheliIcon name="magnifying-glass" size={22} />
      <TextInput ref={input} accessibilityLabel="Search routes or stops" value={query} onChangeText={setQuery}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onSubmitEditing={() => { setSearch(query.trim()); Keyboard.dismiss(); }}
        placeholder="Search a route or stop, e.g. Saddar" placeholderTextColor={colors.textMuted} keyboardAppearance="dark"
        selectionColor={colors.primary} autoCapitalize="none" autoCorrect={false} returnKeyType="search" maxLength={60}
        underlineColorAndroid="transparent" style={styles.input} />
      {!!query && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={clear} style={styles.clear}>
        <SaheliIcon name="x" size={20} color={colors.textSecondary} />
      </Pressable>}
    </View>

    {!routes && loading && <SaheliLoader label="Loading routes" />}

    {!!error && <StatePanel tone="error" title="Routes could not be loaded" message={routes ? `${error} The list below may be out of date.` : error} actionLabel="Retry" onAction={reload} />}

    {routes && <>
      <View style={ui.row}>
        <Text accessibilityLiveRegion="polite" style={[ui.meta, { flex: 1 }]}>
          {routes.length} {routes.length === 1 ? "route" : "routes"}{searching ? ` matching “${search}”` : " available"}
        </Text>
        {loading && <SaheliLoader mode="inline" color={colors.primaryLight} label="Refreshing routes" />}
      </View>

      {routes.length === 0 && (searching
        ? <StatePanel icon="magnifying-glass" title="No matching routes" message="Try another stop or area name, or clear the search." actionLabel="Clear search" onAction={clear} />
        : <StatePanel icon="bus" title="No routes yet" message="Saheli Safar routes will appear here as soon as they are published." actionLabel="Refresh" onAction={reload} />)}

      {routes.map((route) => <RouteCard key={route.id} route={route} onPress={() => openRoute(route)} />)}
    </>}
  </ScreenContainer>;
}

function RouteCard({ route, onPress }) {
  const first = route.stops[0]?.stopName;
  const last = route.stops[route.stops.length - 1]?.stopName;
  const middle = route.stops.slice(1, -1).map((stop) => stop.stopName);
  const fare = formatFareRange(route.fare);
  const duration = formatDuration(route.estimatedDurationMinutes);
  const next = route.nextTrip;

  return <Pressable accessibilityRole="button" accessibilityLabel={`Open route ${route.routeName}`} onPress={onPress}
    style={({ pressed }) => [ui.card, styles.card, pressed && ui.pressed]}>
    <View style={ui.row}>
      <View style={styles.badge}><SaheliIcon name="bus" size={24} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={ui.strong}>{route.routeName}</Text>
        <Text style={ui.meta}>{route.stops.length} stops{duration ? ` · about ${duration}` : ""}</Text>
      </View>
      <SaheliIcon name="caret-right" size={18} color={colors.textMuted} />
    </View>

    <View style={styles.ends}>
      <Text style={styles.endText} numberOfLines={1}>{first}</Text>
      <SaheliIcon name="arrow-right" size={16} color={colors.textMuted} />
      <Text style={styles.endText} numberOfLines={1}>{last}</Text>
    </View>
    {middle.length > 0 && <Text style={ui.meta} numberOfLines={2}>Via {middle.join(" · ")}</Text>}

    <View style={styles.facts}>
      {fare && <Fact icon="ticket" text={fare} />}
      {route.departureTimes.length > 0 && <Fact icon="clock" text={route.departureTimes.map(formatClock).join(", ")} />}
    </View>

    <View style={styles.next}>
      {next ? <>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={ui.meta}>Next trip</Text>
          <Text style={ui.strong}>{formatTripDate(next.tripDate)} · {formatClock(next.departureTime)}</Text>
        </View>
        {next.tripStatus === "scheduled"
          ? <Text style={[styles.seats, next.availableSeats === 0 && { color: colors.error }]}>{seatsLabel(next)}</Text>
          : <StatusPill status={next.tripStatus} />}
      </> : <Text style={ui.meta}>No trips are currently scheduled on this route.</Text>}
    </View>
  </Pressable>;
}

function Fact({ icon, text }) {
  return <View style={styles.fact}><SaheliIcon name={icon} size={16} color={colors.textMuted} /><Text style={ui.meta}>{text}</Text></View>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, paddingBottom: 24, gap: 14 },
  intro: { gap: 6 },
  search: { minHeight: 56, paddingLeft: 16, paddingRight: 4, borderRadius: 17, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, flexDirection: "row", alignItems: "center", gap: 10 },
  focused: { borderColor: colors.focus },
  input: { flex: 1, minWidth: 0, minHeight: 52, color: colors.textPrimary, fontFamily: "Inter_400Regular", fontSize: 15, paddingVertical: 10, ...(Platform.OS === "web" ? { outlineStyle: "none" } : {}) },
  clear: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  card: { gap: 12 },
  badge: { width: 44, height: 44, alignItems: "center", justifyContent: "center", backgroundColor: colors.accentLight, borderRadius: 15 },
  ends: { flexDirection: "row", alignItems: "center", gap: 8 },
  endText: { flexShrink: 1, color: colors.textPrimary, fontFamily: "Inter_500Medium", fontSize: 13 },
  facts: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  fact: { flexDirection: "row", alignItems: "center", gap: 6 },
  next: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.divider },
  seats: { color: colors.success, fontFamily: "Inter_600SemiBold", fontSize: 12 },
});
