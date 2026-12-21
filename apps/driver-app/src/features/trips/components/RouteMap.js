import React, { useEffect, useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { colors } from "../../../theme/colors";
import { buildRouteMapHtml } from "./route-map-html";

// Phones: Leaflet inside a WebView (bundled in Expo Go, SDK 57).
// The web build uses RouteMap.web.js instead.
// baseUrl gives the generated page an https origin, so OpenStreetMap tile
// requests carry the Referer its tile usage policy requires.
// vehicle: { latitude, longitude, stale } to show the live position (4.10).
export default function RouteMap({ stops, path, height = 240, vehicle = null }) {
  const html = useMemo(() => buildRouteMapHtml({ stops, path }), [stops, path]);
  const web = useRef(null);
  const loaded = useRef(false);
  const vehicleScript = vehicle && Number.isFinite(vehicle.latitude) && Number.isFinite(vehicle.longitude)
    ? `window.__pendingVehicle=[${vehicle.latitude},${vehicle.longitude},${vehicle.stale ? "true" : "false"}];window.setVehicle&&window.setVehicle.apply(null,window.__pendingVehicle);true;`
    : "window.__pendingVehicle=null;window.setVehicle&&window.setVehicle(null);true;";
  // Move the marker inside the page; the map itself is not rebuilt.
  useEffect(() => { if (loaded.current) web.current?.injectJavaScript(vehicleScript); }, [vehicleScript]);
  return <View style={[styles.frame, { height }]} accessibilityLabel="Map of route stops">
    <WebView
      ref={web}
      onLoadEnd={() => { loaded.current = true; web.current?.injectJavaScript(vehicleScript); }}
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
