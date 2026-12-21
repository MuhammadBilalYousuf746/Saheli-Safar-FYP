import React, { useEffect, useMemo } from "react";
import L from "leaflet";
import { MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { colors } from "../../../theme/colors";

// Web: the same react-leaflet map as the Admin Dashboard route pages
// (apps/admin-dashboard/src/features/transport/components/RouteMap.jsx),
// read-only for drivers (copied from the passenger app, driver colours):
// OpenStreetMap tiles, numbered stop markers and the route line. Phones use
// RouteMap.js (the same look inside a WebView).

const KARACHI = [24.8607, 67.0011];
const PRIMARY = colors.primary; // driver app brand blue

// Marker styles, injected once (the admin app keeps these in transport.css).
const STYLE_ID = "saheli-route-map-styles";
const ensureStyles = () => {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .saheli-route-map .leaflet-container { font-family: DM_Sans, -apple-system, "Segoe UI", Roboto, sans-serif; background: #e5e3df; }
    .route-map-stop { display: flex; align-items: center; justify-content: center; width: 28px; height: 28px;
      border: 2px solid #fff; border-radius: 50%; background: ${PRIMARY}; color: #fff; font-size: 12px; font-weight: 700;
      box-shadow: 0 2px 6px rgb(0 0 0 / 30%); }
    .route-map-vehicle { display: block; width: 30px; height: 30px; box-sizing: border-box; border: 3px solid #fff; border-radius: 50%;
      background: #F97316; box-shadow: 0 0 0 6px rgb(249 115 22 / 28%), 0 2px 8px rgb(0 0 0 / 35%); }
    .route-map-vehicle.is-stale { background: #9CA3AF; box-shadow: 0 0 0 6px rgb(156 163 175 / 30%), 0 2px 8px rgb(0 0 0 / 30%); }`;
  document.head.appendChild(style);
};

const stopIcon = (number) => L.divIcon({
  className: "",
  html: `<span class="route-map-stop">${number}</span>`,
  iconSize: [28, 28],
  iconAnchor: [14, 14],
  tooltipAnchor: [0, -14],
});

const vehicleIcon = (stale) => L.divIcon({
  className: "",
  html: `<span class="route-map-vehicle${stale ? " is-stale" : ""}"></span>`,
  iconSize: [30, 30],
  iconAnchor: [15, 15],
});

const FitBounds = ({ points }) => {
  const map = useMap();
  const key = JSON.stringify(points);
  useEffect(() => {
    // The map is created before React Native Web finishes laying out its
    // container, so Leaflet first measures the wrong size. Re-measure, then fit.
    const fit = () => {
      map.invalidateSize();
      if (points.length === 1) map.setView(points[0], 15);
      else if (points.length > 1) map.fitBounds(points, { padding: [32, 32], maxZoom: 16 });
    };
    fit();
    const timer = setTimeout(fit, 250);
    return () => clearTimeout(timer);
    // Refit only when the stops or line change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
};

// vehicle: { latitude, longitude, stale } to show the live position (4.10).
export default function RouteMap({ stops = [], path = [], height = 240, vehicle = null }) {
  ensureStyles();
  const line = useMemo(() => (path.length >= 2 ? path : stops.map((stop) => [stop.longitude, stop.latitude]))
    .map(([lng, lat]) => [lat, lng]), [path, stops]);
  const points = useMemo(() => [...stops.map((stop) => [stop.latitude, stop.longitude]), ...line], [stops, line]);

  return <div className="saheli-route-map" role="region" aria-label="Map of route stops"
    style={{ height, borderRadius: 18, overflow: "hidden", border: `1px solid ${colors.border}`, position: "relative", isolation: "isolate", zIndex: 0 }}>
    <MapContainer center={KARACHI} zoom={12} scrollWheelZoom={false} style={{ height: "100%", width: "100%" }}>
      {/* OpenStreetMap requires a Referer (tile usage policy). */}
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        referrerPolicy="strict-origin-when-cross-origin"
        maxZoom={19}
      />
      <FitBounds points={points} />
      {line.length > 1 && <Polyline positions={line} pathOptions={{ color: PRIMARY, weight: 5, opacity: 0.85 }} />}
      {stops.map((stop, index) => (
        <Marker key={stop.id || index} position={[stop.latitude, stop.longitude]} icon={stopIcon(stop.stopOrder || index + 1)} keyboard={false}>
          <Tooltip direction="top">{stop.stopOrder || index + 1}. {stop.stopName}</Tooltip>
        </Marker>
      ))}
      {vehicle && Number.isFinite(vehicle.latitude) && Number.isFinite(vehicle.longitude) &&
        <Marker position={[vehicle.latitude, vehicle.longitude]} icon={vehicleIcon(vehicle.stale)} keyboard={false} zIndexOffset={1000}>
          <Tooltip direction="top">Vehicle</Tooltip>
        </Marker>}
    </MapContainer>
  </div>;
}
