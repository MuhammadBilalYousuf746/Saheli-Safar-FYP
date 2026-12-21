// Geometry for live tracking (SRS 4.33 basic ETA, 4.34 route deviation).
// Paths are GeoJSON-ordered [longitude, latitude] pairs. Distances are
// metres; for city-scale routes a local flat projection is accurate enough.

const EARTH_RADIUS_M = 6371000;
const toRad = (deg) => (deg * Math.PI) / 180;

export const haversineMeters = ([lng1, lat1], [lng2, lat2]) => {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
};

// Cumulative distance at each vertex of the path.
export const cumulativeLengths = (path) => {
  const lengths = [0];
  for (let i = 1; i < path.length; i += 1) lengths.push(lengths[i - 1] + haversineMeters(path[i - 1], path[i]));
  return lengths;
};

// Closest point of the path to `point`: { distance } from the route and
// { along } = distance travelled along the route to that closest point.
export const projectOnPath = (path, point, lengths = cumulativeLengths(path)) => {
  if (!Array.isArray(path) || path.length === 0) return { distance: Infinity, along: 0 };
  if (path.length === 1) return { distance: haversineMeters(path[0], point), along: 0 };

  // Flat metres around the point.
  const [lng0, lat0] = point;
  const kx = 111320 * Math.cos(toRad(lat0));
  const ky = 110540;
  const xy = ([lng, lat]) => [(lng - lng0) * kx, (lat - lat0) * ky];

  let best = { distance: Infinity, along: 0 };
  for (let i = 1; i < path.length; i += 1) {
    const [ax, ay] = xy(path[i - 1]);
    const [bx, by] = xy(path[i]);
    const dx = bx - ax;
    const dy = by - ay;
    const segment = dx * dx + dy * dy;
    const t = segment === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / segment));
    const px = ax + t * dx;
    const py = ay + t * dy;
    const distance = Math.hypot(px, py);
    if (distance < best.distance) {
      best = { distance, along: lengths[i - 1] + t * (lengths[i] - lengths[i - 1]) };
    }
  }
  return best;
};

// Basic ETA (REQ-225): remaining distance along the route divided by the
// route's planned average speed (length / estimated duration). A stop the
// vehicle has passed (by more than PASSED_MARGIN_M) gets no ETA.
const PASSED_MARGIN_M = 60;
const FALLBACK_SPEED_MPS = 20 / 3.6; // 20 km/h city traffic

export const computeEta = ({ path, stops, estimatedDurationMinutes, point, now = new Date() }) => {
  if (!Array.isArray(path) || path.length < 2) return null;
  const lengths = cumulativeLengths(path);
  const total = lengths[lengths.length - 1];
  const plannedSeconds = (estimatedDurationMinutes || 0) * 60;
  const speed = total > 0 && plannedSeconds > 0 ? total / plannedSeconds : FALLBACK_SPEED_MPS;

  const position = projectOnPath(path, point, lengths);
  const at = (seconds) => new Date(now.getTime() + seconds * 1000);

  const stopEtas = stops.map((stop) => {
    const stopAlong = projectOnPath(path, [stop.longitude, stop.latitude], lengths).along;
    const remaining = stopAlong - position.along;
    const passed = remaining < -PASSED_MARGIN_M;
    const seconds = passed ? null : Math.round(Math.max(0, remaining) / speed);
    return { stopId: String(stop._id || stop.id), passed, etaSeconds: seconds, etaAt: seconds === null ? null : at(seconds) };
  });

  const remainingMeters = Math.max(0, total - position.along);
  const finalSeconds = Math.round(remainingMeters / speed);
  return {
    distanceFromRouteMeters: Math.round(position.distance),
    remainingMeters: Math.round(remainingMeters),
    finalEtaSeconds: finalSeconds,
    finalEtaAt: at(finalSeconds),
    stops: stopEtas,
  };
};
