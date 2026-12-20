import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { colors } from "../../../theme/colors";
import { buildRouteMapHtml } from "./route-map-html";

// Phones: Leaflet inside a WebView (bundled in Expo Go, SDK 57).
// The web build uses RouteMap.web.js instead.
// baseUrl gives the generated page an https origin, so OpenStreetMap tile
// requests carry the Referer its tile usage policy requires.
export default function RouteMap({ stops, path, height = 240 }) {
  const html = useMemo(() => buildRouteMapHtml({ stops, path }), [stops, path]);
  return <View style={[styles.frame, { height }]} accessibilityLabel="Map of route stops">
    <WebView
      originWhitelist={["*"]}
      source={{ html, baseUrl: "https://sahelisafar.app/" }}
      style={styles.web}
      nestedScrollEnabled
      setSupportMultipleWindows={false}
      javaScriptEnabled
      domStorageEnabled={false}
      allowsLinkPreview={false}
    />
  </View>;
}

const styles = StyleSheet.create({
  frame: { borderRadius: 18, overflow: "hidden", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  web: { flex: 1, backgroundColor: colors.surface },
});
