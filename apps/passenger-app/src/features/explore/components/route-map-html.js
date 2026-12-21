import { colors } from "../../../theme/colors";

// A self-contained Leaflet page (OpenStreetMap tiles) for SRS REQ-037 on
// phones (WebView): numbered stop markers and the route line, styled like the
// Admin Dashboard route map. The web build uses RouteMap.web.js (react-leaflet). Leaflet is loaded from unpkg with Subresource Integrity.
//
// Tiles: tile.openstreetmap.org. Its usage policy requires an HTTP Referer;
// browser requests without one get a "blocked" image instead of the map. The
// page therefore must have a real origin: the WebView's baseUrl (RouteMap.js).
// (CARTO basemaps were tried and need an API key.)
// If the map cannot load (offline), the page says so; the stop list on the
// screen still shows every stop.

const LEAFLET = "https://unpkg.com/leaflet@1.9.4/dist";
const PRIMARY = "#7c3aed"; // same as the Admin Dashboard route map

// JSON inside <script> must not be able to close the tag.
const safeJson = (value) => JSON.stringify(value).replace(/</g, "\\u003c");

export function buildRouteMapHtml({ stops = [], path = [] }) {
  const markers = stops.map((stop) => ({ n: stop.stopOrder, name: stop.stopName, lat: stop.latitude, lng: stop.longitude }));
  const line = (path.length >= 2 ? path : stops.map((stop) => [stop.longitude, stop.latitude]))
    .map(([lng, lat]) => [lat, lng]);

  return `<!DOCTYPE html>
<html><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<meta name="referrer" content="strict-origin-when-cross-origin">
<link rel="stylesheet" href="${LEAFLET}/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<style>
  html, body, #map { height: 100%; margin: 0; background: ${colors.surface}; }
  body { font-family: -apple-system, Roboto, "Segoe UI", sans-serif; }
  .stop { width: 28px; height: 28px; border-radius: 50%; background: ${PRIMARY}; color: #fff;
    border: 2px solid #fff; display: flex; align-items: center; justify-content: center; box-sizing: border-box;
    font: 700 12px/1 -apple-system, Roboto, "Segoe UI", sans-serif; box-shadow: 0 2px 6px rgba(0,0,0,.3); }
  .vehicle { width: 30px; height: 30px; border-radius: 50%; background: #F97316; border: 3px solid #fff; box-sizing: border-box;
    box-shadow: 0 0 0 6px rgba(249,115,22,.28), 0 2px 8px rgba(0,0,0,.35); }
  .vehicle.stale { background: #9CA3AF; box-shadow: 0 0 0 6px rgba(156,163,175,.3), 0 2px 8px rgba(0,0,0,.3); }
  .fallback { position: absolute; inset: 0; display: none; align-items: center; justify-content: center;
    padding: 16px; text-align: center; color: ${colors.textSecondary}; font-size: 13px; }
</style>
</head><body>
<div id="map" role="img" aria-label="Map of route stops"></div>
<div class="fallback" id="fallback">The map could not load. Check your connection. All stops are listed below the map.</div>
<script src="${LEAFLET}/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<script>
(function () {
  var markers = ${safeJson(markers)};
  var line = ${safeJson(line)};
  if (typeof L === "undefined" || markers.length === 0) {
    document.getElementById("fallback").style.display = "flex";
    return;
  }
  var map = L.map("map", { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);
  if (line.length >= 2) L.polyline(line, { color: "${PRIMARY}", weight: 5, opacity: 0.85 }).addTo(map);
  markers.forEach(function (stop) {
    var icon = L.divIcon({ className: "", html: '<div class="stop">' + stop.n + '</div>', iconSize: [28, 28], iconAnchor: [14, 14], tooltipAnchor: [0, -14] });
    L.marker([stop.lat, stop.lng], { icon: icon, title: stop.name, keyboard: false })
      .bindTooltip(stop.n + ". " + stop.name.replace(/[<>&]/g, ""), { direction: "top" })
      .addTo(map);
  });
  var bounds = L.latLngBounds(markers.map(function (stop) { return [stop.lat, stop.lng]; }).concat(line));
  map.fitBounds(bounds, { padding: [32, 32], maxZoom: 16 });

  // Live vehicle position (SRS 4.10), moved by the app without reloading
  // the page: window.setVehicle(lat, lng, stale) / window.setVehicle(null).
  var vehicle = null;
  window.setVehicle = function (lat, lng, stale) {
    if (typeof lat !== "number" || typeof lng !== "number") {
      if (vehicle) { map.removeLayer(vehicle); vehicle = null; }
      return;
    }
    var icon = L.divIcon({ className: "", html: '<div class="vehicle' + (stale ? " stale" : "") + '"></div>', iconSize: [30, 30], iconAnchor: [15, 15] });
    if (!vehicle) vehicle = L.marker([lat, lng], { icon: icon, keyboard: false, zIndexOffset: 1000 }).bindTooltip("Vehicle", { direction: "top" }).addTo(map);
    else { vehicle.setLatLng([lat, lng]); vehicle.setIcon(icon); }
  };
  if (window.__pendingVehicle) window.setVehicle.apply(null, window.__pendingVehicle);
})();
</script>
</body></html>`;
}
