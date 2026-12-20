import React, { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
// The core encoder only: pure JavaScript, no canvas or Node APIs.
import QRCode from "qrcode/lib/core/qrcode";
import { colors } from "../../../theme/colors";

const QUIET_ZONE = 4; // modules of white border scanners need

// One SVG path for all dark modules keeps rendering fast on low-end phones.
const qrPath = (text) => {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const { size, data } = modules;
  let d = "";
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (data[row * size + col]) d += `M${col + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`;
    }
  }
  return { d, viewBox: size + QUIET_ZONE * 2 };
};

// SRS 4.32 / 4.8: the passenger's QR boarding ticket. The driver scans it;
// the server checks it, so the image alone grants nothing after boarding.
export default function QrTicket({ value, seatNumber, validText, size = 232 }) {
  const qr = useMemo(() => {
    try { return qrPath(value); } catch { return null; }
  }, [value]);

  if (!qr) return null;
  return <View style={styles.wrap}>
    <View accessible accessibilityRole="image" accessibilityLabel={`QR boarding ticket for seat ${seatNumber}`} style={styles.code}>
      <Svg width={size} height={size} viewBox={`0 0 ${qr.viewBox} ${qr.viewBox}`} shapeRendering="crispEdges">
        <Rect x="0" y="0" width={qr.viewBox} height={qr.viewBox} fill="#FFFFFF" />
        <Path d={qr.d} fill="#000000" />
      </Svg>
    </View>
    <Text style={styles.title}>Boarding ticket · Seat {seatNumber}</Text>
    {!!validText && <Text style={styles.valid}>{validText}</Text>}
    <Text style={styles.body}>Show this code to the driver when you board. Turn your screen brightness up if it does not scan.</Text>
  </View>;
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", gap: 8, padding: 18, borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  code: { padding: 8, borderRadius: 14, backgroundColor: "#FFFFFF" },
  title: { color: colors.textPrimary, fontFamily: "Inter_700Bold", fontSize: 16, lineHeight: 22, marginTop: 4 },
  valid: { color: colors.signature, fontFamily: "Inter_600SemiBold", fontSize: 13, lineHeight: 19 },
  body: { color: colors.textMuted, fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19, textAlign: "center" },
});
