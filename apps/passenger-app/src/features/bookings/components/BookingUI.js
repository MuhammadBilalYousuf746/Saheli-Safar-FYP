import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import SaheliLoader from "../../../components/SaheliLoader";
import SaheliIcon from "../../../components/icons/SaheliIcon";
import { colors } from "../../../theme/colors";

// Buttons and rows shared by the booking screens (SRS 4.6, 4.7).

export function PrimaryButton({ label, onPress, busy = false, disabled = false, tone = "primary", icon }) {
  const danger = tone === "danger";
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy, disabled: disabled || busy }} aria-busy={busy}
    disabled={disabled || busy} onPress={onPress}
    style={({ pressed }) => [styles.primary, danger && styles.danger, (disabled || busy) && styles.disabled, pressed && styles.pressedPrimary]}>
    {busy ? <SaheliLoader mode="inline" color={colors.textOnPrimary} label={label} />
      : <>{icon && <SaheliIcon name={icon} size={20} color={danger ? colors.textPrimary : colors.textOnPrimary} />}
        <Text style={[styles.primaryText, danger && { color: colors.textPrimary }]}>{label}</Text></>}
  </Pressable>;
}

export function SecondaryButton({ label, onPress, icon, disabled = false }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.secondary, disabled && styles.disabled, pressed && styles.pressedSecondary]}>
    {icon && <SaheliIcon name={icon} size={19} />}
    <Text style={styles.secondaryText}>{label}</Text>
  </Pressable>;
}

export function DetailRow({ icon, label, value, last = false }) {
  return <View style={[styles.row, last && { borderBottomWidth: 0 }]}>
    {icon && <SaheliIcon name={icon} size={18} color={colors.textMuted} />}
    <Text style={styles.rowLabel}>{label}</Text>
    <Text selectable style={styles.rowValue}>{value}</Text>
  </View>;
}

export function FieldError({ message }) {
  if (!message) return null;
  return <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.fieldError}>{message}</Text>;
}

const styles = StyleSheet.create({
  primary: { minHeight: 56, borderRadius: 16, backgroundColor: colors.primary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 18 },
  danger: { backgroundColor: colors.errorSurface, borderWidth: 1, borderColor: colors.error },
  disabled: { opacity: 0.5 },
  pressedPrimary: { backgroundColor: colors.buttonPressed },
  primaryText: { color: colors.textOnPrimary, fontFamily: "Inter_700Bold", fontSize: 15 },
  secondary: { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.border, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16 },
  pressedSecondary: { backgroundColor: colors.accentLight },
  secondaryText: { color: colors.primaryLight, fontFamily: "Inter_600SemiBold", fontSize: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.divider },
  rowLabel: { width: 92, color: colors.textSecondary, fontFamily: "Inter_400Regular", fontSize: 12 },
  rowValue: { flex: 1, color: colors.textPrimary, fontFamily: "Inter_500Medium", fontSize: 14, lineHeight: 20 },
  fieldError: { color: colors.error, fontFamily: "Inter_500Medium", fontSize: 12, lineHeight: 18 },
});
