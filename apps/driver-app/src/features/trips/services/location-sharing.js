import { Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as SecureStore from 'expo-secure-store';
import { apiRequest } from '../../../config/api';
import { getDriverSession } from '../../auth/services/auth-session';

// Driver GPS sharing during an in-progress trip (SRS 4.19, 4.33).
//
// - Every ~10 seconds the latest fixes are sent to the backend, which checks
//   that this driver is assigned to the in-progress trip (REQ-130).
// - On phones it uses a background location task, so sharing continues when
//   the app is in the background (REQ-129). Where background location is not
//   available (web, or Expo Go without the permission) it falls back to a
//   foreground watch and says so.
// - Fixes that could not be sent (no network) are kept and sent with the next
//   update, so sharing resumes on its own (REQ-134).
// - It stops when the trip completes or the server says the trip is no
//   longer active (REQ-132).

export const LOCATION_TASK = 'saheli-driver-trip-location';
const TRIP_KEY = 'saheli_driver_sharing_trip';
const SEND_EVERY_MS = 10000;
const MAX_PENDING = 30;
const IS_WEB = Platform.OS === 'web';

let state = { tripId: null, status: 'stopped', mode: null, lastSentAt: null, error: null };
let pending = [];
let lastSendAttempt = 0;
let sending = false;
let watcher = null;
const listeners = new Set();

const setState = (patch) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener(state));
};

export const getSharingState = () => state;
export const subscribeSharing = (listener) => {
  listeners.add(listener);
  listener(state);
  return () => listeners.delete(listener);
};

// The task may run while the app's screens are not loaded, so the trip id
// is kept in storage too.
const storeTrip = async (tripId) => {
  try {
    if (IS_WEB) return;
    if (tripId) await SecureStore.setItemAsync(TRIP_KEY, tripId);
    else await SecureStore.deleteItemAsync(TRIP_KEY);
  } catch { /* storage unavailable: the in-memory id still works */ }
};
const storedTrip = async () => {
  if (state.tripId) return state.tripId;
  try { return IS_WEB ? null : await SecureStore.getItemAsync(TRIP_KEY); } catch { return null; }
};

const toFix = (location) => ({
  latitude: location.coords.latitude,
  longitude: location.coords.longitude,
  accuracy: Number.isFinite(location.coords.accuracy) ? location.coords.accuracy : null,
  speed: Number.isFinite(location.coords.speed) && location.coords.speed >= 0 ? location.coords.speed : null,
  heading: Number.isFinite(location.coords.heading) && location.coords.heading >= 0 ? location.coords.heading : null,
  recordedAt: Math.round(location.timestamp || Date.now()),
});

const flush = async (tripId, force = false) => {
  if (sending || pending.length === 0) return;
  if (!force && Date.now() - lastSendAttempt < SEND_EVERY_MS - 500) return;
  const session = await getDriverSession().catch(() => null);
  if (!session?.accessToken) { setState({ error: 'session' }); return; }
  sending = true;
  lastSendAttempt = Date.now();
  const batch = pending.slice(-MAX_PENDING);
  try {
    await apiRequest(`/driver/trips/${encodeURIComponent(tripId)}/location`, { method: 'POST', token: session.accessToken, body: { locations: batch } });
    pending = pending.filter((fix) => !batch.includes(fix));
    setState({ status: 'sharing', lastSentAt: Date.now(), error: null });
  } catch (error) {
    if (error.code === 'TRIP_NOT_ACTIVE' || error.status === 404 || error.status === 403) {
      await stopSharing();
      setState({ status: 'stopped', error: error.code === 'TRIP_NOT_ACTIVE' ? 'tripEnded' : 'notAllowed' });
    } else {
      // Keep the fixes; they go with the next update (REQ-134).
      pending = pending.slice(-MAX_PENDING);
      setState({ error: error.status ? 'server' : 'offline' });
    }
  } finally {
    sending = false;
  }
};

const accept = async (locations, tripId) => {
  if (!tripId || !Array.isArray(locations) || locations.length === 0) return;
  pending.push(...locations.map(toFix));
  if (pending.length > MAX_PENDING) pending = pending.slice(-MAX_PENDING);
  setState({ lastFix: pending[pending.length - 1] });
  await flush(tripId);
};

// Background task: defined once, at app start (imported by the root layout).
if (!IS_WEB && !TaskManager.isTaskDefined(LOCATION_TASK)) {
  TaskManager.defineTask(LOCATION_TASK, async ({ data, error }) => {
    if (error) return;
    const tripId = await storedTrip();
    await accept(data?.locations, tripId);
  });
}

const startBackground = async () => {
  if (IS_WEB) return false;
  try {
    const background = await Location.requestBackgroundPermissionsAsync();
    if (background.status !== 'granted') return false;
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false)) return true;
    await Location.startLocationUpdatesAsync(LOCATION_TASK, {
      accuracy: Location.Accuracy.High,
      timeInterval: SEND_EVERY_MS,
      distanceInterval: 0,
      deferredUpdatesInterval: SEND_EVERY_MS,
      showsBackgroundLocationIndicator: true,
      pausesUpdatesAutomatically: false,
      foregroundService: {
        notificationTitle: 'Saheli Safar · trip in progress',
        notificationBody: 'Sharing your location with your passengers.',
        killServiceOnDestroy: false,
      },
    });
    return true;
  } catch {
    // Not available here (for example in Expo Go): use the foreground watch.
    return false;
  }
};

const startForeground = async (tripId) => {
  if (watcher) return;
  watcher = await Location.watchPositionAsync(
    { accuracy: Location.Accuracy.High, timeInterval: SEND_EVERY_MS, distanceInterval: 0 },
    (location) => { accept([location], tripId); },
    () => setState({ error: 'noFix' })
  );
};

// Start (or keep) sharing for this trip. Safe to call again.
export async function startSharing(tripId) {
  if (state.tripId === tripId && ['sharing', 'starting'].includes(state.status)) return state;
  if (state.tripId && state.tripId !== tripId) await stopSharing();
  setState({ tripId, status: 'starting', error: null, mode: null });
  await storeTrip(tripId);

  try {
    const foreground = await Location.requestForegroundPermissionsAsync();
    if (foreground.status !== 'granted') {
      setState({ status: 'denied', error: 'denied' });
      return state;
    }
    if (!IS_WEB && !(await Location.hasServicesEnabledAsync().catch(() => true))) {
      setState({ status: 'gps-off', error: 'gpsOff' });
      return state;
    }
    const background = await startBackground();
    // The foreground watch also runs with background sharing, so the
    // driver's own screen updates promptly; sends are de-duplicated by time.
    await startForeground(tripId);
    setState({ status: 'sharing', mode: background ? 'background' : 'foreground' });
    // Send a first fix straight away instead of waiting 10 seconds.
    const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null);
    if (current) { pending.push(toFix(current)); await flush(tripId, true); }
  } catch {
    setState({ status: 'error', error: 'noFix' });
  }
  return state;
}

export async function stopSharing() {
  watcher?.remove();
  watcher = null;
  if (!IS_WEB) {
    try {
      if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
    } catch { /* not running */ }
  }
  pending = [];
  await storeTrip(null);
  setState({ tripId: null, status: 'stopped', mode: null, lastFix: null });
}
