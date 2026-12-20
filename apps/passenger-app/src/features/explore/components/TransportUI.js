import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import BackButton from "../../../components/BackButton";
import SaheliIcon from "../../../components/icons/SaheliIcon";
import { IconAction } from "../../profile/components/ProfilePrimitives";
import { colors } from "../../../theme/colors";
import { TRIP_STATUS } from "../services/transport.api";

// Small shared pieces for the Explore screens (SRS 4.5).

export function DetailHeader({ title, backLabel, onBack, onRefresh, refreshing }) {
  return <View style={ui.header}>
    <BackButton compact label={backLabel} onPress={onBack} />
    <Text accessibilityRole="header" numberOfLines={1} style={ui.headerTitle}>{title}</Text>
    {onRefresh ? <IconAction label="Refresh" icon="arrow-clockwise" busy={refreshing} disabled={refreshing} onPress={onRefresh} /> : <View style={{ width: 48 }} />}
  </View>;
}

// REQ-038 (empty) and REQ-039 (error with retry).
export function StatePanel({ icon = "info", title, message, actionLabel, onAction, tone = "neutral" }) {
  const error = tone === "error";
  return <View accessibilityLiveRegion="polite" accessibilityRole={error ? "alert" : undefined} style={[ui.state, error && ui.stateError]}>
    <SaheliIcon name={error ? "warning-circle" : icon} size={34} color={error ? colors.error : colors.primaryLight} />
    <Text style={ui.stateTitle}>{title}</Text>
    {!!message && <Text style={ui.stateBody}>{message}</Text>}
    {!!onAction && <Pressable accessibilityRole="button" accessibilityLabel={actionLabel} onPress={onAction}
      style={({ pressed }) => [ui.stateAction, pressed && ui.pressed]}>
      <SaheliIcon name="arrow-clockwise" size={18} />
      <Text style={ui.stateActionText}>{actionLabel}</Text>
    </Pressable>}
  </View>;
}

const TONES = {
  info: { bg: colors.infoSurface, fg: colors.info },
  warning: { bg: colors.warningSurface, fg: colors.warning },
  success: { bg: colors.successSurface, fg: colors.success },
  error: { bg: colors.errorSurface, fg: colors.error },
  muted: { bg: colors.surfaceAlt, fg: colors.textSecondary },
};

// statuses: TRIP_STATUS by default; bookings pass BOOKING_STATUS.
export function StatusPill({ status, statuses = TRIP_STATUS }) {
  const meta = statuses[status] || { label: status, tone: "muted" };
  const tone = TONES[meta.tone] || TONES.muted;
  return <View style={[ui.pill, { backgroundColor: tone.bg }]}>
    <Text style={[ui.pillText, { color: tone.fg }]}>{meta.label}</Text>
  </View>;
}

export function SeatMeter({ available, total }) {
  const booked = Math.max(0, total - available);
  const ratio = total > 0 ? booked / total : 1;
  const full = available === 0;
  const low = !full && available <= Math.max(2, Math.ceil(total * 0.2));
  const fill = full ? colors.error : low ? colors.warning : colors.success;
  return <View accessible accessibilityLabel={full ? "No seats available" : `${available} of ${total} seats available`} style={ui.meterWrap}>
    <View style={ui.meterTrack}><View style={[ui.meterFill, { width: `${Math.round(ratio * 100)}%`, backgroundColor: fill }]} /></View>
    <Text style={[ui.meterText, full && { color: colors.error }]}>{full ? "No seats available" : `${available} of ${total} seats free`}</Text>
  </View>;
}

// Ordered stops as a vertical line, first and last highlighted.
export function StopTimeline({ stops }) {
  return <View style={ui.timeline}>
    {stops.map((stop, index) => {
      const end = index === 0 || index === stops.length - 1;
      return <View key={stop.id} style={ui.stopRow}>
        <View style={ui.rail}>
          <View style={[ui.dot, end && ui.dotEnd]}><Text style={[ui.dotText, end && ui.dotTextEnd]}>{stop.stopOrder}</Text></View>
          {index < stops.length - 1 && <View style={ui.line} />}
        </View>
        <Text style={[ui.stopName, end && ui.stopNameEnd]}>{stop.stopName}</Text>
      </View>;
    })}
  </View>;
}

export const ui = StyleSheet.create({
  header: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  headerTitle: { flex: 1, textAlign: "center", color: colors.textSecondary, fontFamily: "Inter_500Medium", fontSize: 14 },
  card: { padding: 16, borderRadius: 20, backgroundColor: colors.surface, gap: 10 },
  sectionLabel: { color: colors.textMuted, fontFamily: "Inter_600SemiBold", fontSize: 11, letterSpacing: 1.1, lineHeight: 18 },
  title: { color: colors.textPrimary, fontFamily: "Inter_700Bold", fontSize: 20, lineHeight: 28 },
  body: { color: colors.textSecondary, fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 21 },
  meta: { color: colors.textMuted, fontFamily: "Inter_400Regular", fontSize: 12, lineHeight: 18 },
  strong: { color: colors.textPrimary, fontFamily: "Inter_600SemiBold", fontSize: 14, lineHeight: 22 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  pressed: { backgroundColor: colors.accentLight },
  state: { alignItems: "center", gap: 10, paddingVertical: 28, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.surface },
  stateError: { backgroundColor: colors.errorSurface },
  stateTitle: { color: colors.textPrimary, fontFamily: "Inter_600SemiBold", fontSize: 15, lineHeight: 22, textAlign: "center" },
  stateBody: { color: colors.textSecondary, fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 21, textAlign: "center" },
  stateAction: { minHeight: 44, paddingHorizontal: 16, borderRadius: 14, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: colors.border },
  stateActionText: { color: colors.primaryLight, fontFamily: "Inter_600SemiBold", fontSize: 13 },
  pill: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillText: { fontFamily: "Inter_600SemiBold", fontSize: 11, lineHeight: 16 },
  meterWrap: { gap: 6 },
  meterTrack: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceAlt, overflow: "hidden" },
  meterFill: { height: 6, borderRadius: 3 },
  meterText: { color: colors.textSecondary, fontFamily: "Inter_500Medium", fontSize: 12, lineHeight: 18 },
  timeline: { gap: 0 },
  stopRow: { flexDirection: "row", gap: 12, minHeight: 40 },
  rail: { width: 26, alignItems: "center" },
  dot: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.primaryDark, alignItems: "center", justifyContent: "center" },
  dotEnd: { backgroundColor: colors.signature, borderColor: colors.signature },
  dotText: { color: colors.textSecondary, fontFamily: "Inter_600SemiBold", fontSize: 11 },
  dotTextEnd: { color: colors.textOnPrimary },
  line: { flex: 1, width: 2, minHeight: 14, backgroundColor: colors.primaryDark },
  stopName: { flex: 1, paddingTop: 2, color: colors.textSecondary, fontFamily: "Inter_400Regular", fontSize: 14, lineHeight: 20 },
  stopNameEnd: { color: colors.textPrimary, fontFamily: "Inter_600SemiBold" },
});
