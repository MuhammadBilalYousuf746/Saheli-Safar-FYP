import { useEffect, useMemo } from "react";
import L from "leaflet";
import { MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";

// Karachi city centre.
const KARACHI = [24.8607, 67.0011];

// Numbered stop markers drawn with CSS, so no marker image assets are needed.
const stopIcon = (number, { selected = false, draft = false } = {}) => L.divIcon({
  className: "",
  html: `<span class="route-map-stop${selected ? " is-selected" : ""}${draft ? " is-draft" : ""}">${number}</span>`,
  iconSize: [28, 28],
  iconAnchor: [14, 14],
  tooltipAnchor: [0, -14],
});

// Live vehicle marker (SRS 4.27): orange, grey when stale, red when off route.
const vehicleIcon = ({ stale, offRoute, selected }) => L.divIcon({
  className: "",
  html: `<span class="route-map-vehicle${stale ? " is-stale" : ""}${offRoute ? " is-off-route" : ""}${selected ? " is-selected" : ""}"></span>`,
  iconSize: [26, 26],
  iconAnchor: [13, 13],
  tooltipAnchor: [0, -13],
});

const ClickHandler = ({ onMapClick }) => {
  useMapEvents({
    click: (event) => onMapClick?.(Number(event.latlng.lat.toFixed(6)), Number(event.latlng.lng.toFixed(6))),
  });
  return null;
};

// Fits the view to the stops and path whenever fitKey changes.
const FitBounds = ({ points, fitKey }) => {
  const map = useMap();
  useEffect(() => {
    if (points.length === 1) map.setView(points[0], 15);
    else if (points.length > 1) map.fitBounds(points, { padding: [32, 32], maxZoom: 16 });
    // Only refit when the caller asks, not on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, fitKey]);
  return null;
};

/**
 * Leaflet map of a route.
 * - stops: [{ stopName, latitude, longitude }] in order
 * - path: [[longitude, latitude], ...] route line (GeoJSON order)
 * - draftPath: line being drawn, shown dashed
 * - onMapClick(lat, lng): enables click-to-place
 * - onStopMove(index, lat, lng): makes stops draggable
 * - vehicles: [{ id, latitude, longitude, label, stale, offRoute, selected }]
 *   live positions; onVehicleClick(id) selects one
 */
export default function RouteMap({
  stops = [],
  path = [],
  draftPath = null,
  selectedIndex = null,
  onMapClick,
  onStopMove,
  onStopClick,
  fitKey = "initial",
  height = 460,
  label = "Route map",
  vehicles = [],
  onVehicleClick,
}) {
  const line = useMemo(() => path.map(([lng, lat]) => [lat, lng]), [path]);
  const draftLine = useMemo(() => (draftPath || []).map(([lng, lat]) => [lat, lng]), [draftPath]);
  const points = useMemo(
    () => [...stops.map((stop) => [stop.latitude, stop.longitude]), ...line],
    [stops, line]
  );

  return (
    <div className={`route-map${onMapClick ? " is-placing" : ""}`} style={{ height }} role="region" aria-label={label}>
      <MapContainer center={KARACHI} zoom={12} scrollWheelZoom style={{ height: "100%", width: "100%" }}>
        {/* OpenStreetMap requires a Referer; the page itself sends none. */}
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          referrerPolicy="strict-origin-when-cross-origin"
          maxZoom={19}
        />
        <FitBounds points={points} fitKey={fitKey} />
        {onMapClick && <ClickHandler onMapClick={onMapClick} />}
        {line.length > 1 && <Polyline positions={line} pathOptions={{ color: "#7c3aed", weight: 5, opacity: draftPath ? 0.35 : 0.85 }} />}
        {draftLine.length > 0 && <Polyline positions={draftLine} pathOptions={{ color: "#db2777", weight: 4, dashArray: "8 8" }} />}
        {stops.map((stop, index) => (
          <Marker
            key={stop.id || `${index}-${stop.latitude}-${stop.longitude}`}
            position={[stop.latitude, stop.longitude]}
            icon={stopIcon(index + 1, { selected: selectedIndex === index, draft: !stop.id })}
            draggable={Boolean(onStopMove)}
            eventHandlers={{
              dragend: (event) => {
                const { lat, lng } = event.target.getLatLng();
                onStopMove?.(index, Number(lat.toFixed(6)), Number(lng.toFixed(6)));
              },
              click: () => onStopClick?.(index),
            }}
            keyboard={false}
          >
            <Tooltip direction="top">{index + 1}. {stop.stopName || "New stop"}</Tooltip>
          </Marker>
        ))}
        {vehicles.map((vehicle) => (
          <Marker
            key={`vehicle-${vehicle.id}`}
            position={[vehicle.latitude, vehicle.longitude]}
            icon={vehicleIcon(vehicle)}
            zIndexOffset={vehicle.selected ? 2000 : 1000}
            eventHandlers={{ click: () => onVehicleClick?.(vehicle.id) }}
            keyboard={false}
          >
            <Tooltip direction="top">{vehicle.label}</Tooltip>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}
