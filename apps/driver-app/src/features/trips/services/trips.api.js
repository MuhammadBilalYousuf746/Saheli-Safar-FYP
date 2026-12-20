import { apiRequest } from '../../../config/api';
import { getDriverSession } from '../../auth/services/auth-session';

// Driver trip operations (SRS 4.16 – 4.18, 4.31, 4.32). The server only
// returns trips assigned to the signed-in driver.

const authed = async (endpoint, options = {}) => {
  const session = await getDriverSession();
  if (!session?.accessToken) {
    const error = new Error('Your session has ended. Please log in again.');
    error.status = 401;
    throw error;
  }
  const response = await apiRequest(endpoint, { ...options, token: session.accessToken });
  if (response?.success !== true) throw new Error('The trip information could not be read. Please retry.');
  return response;
};

const text = (value, fallback = '') => (typeof value === 'string' ? value : fallback);
const num = (value, fallback = 0) => (Number.isFinite(value) ? value : fallback);
const stop = (value) => ({ id: text(value?.id), stopName: text(value?.stopName, 'Stop'), stopOrder: num(value?.stopOrder) });
const mapStop = (value) => ({ ...stop(value), latitude: num(value?.latitude, NaN), longitude: num(value?.longitude, NaN) });
const isPoint = (pair) => Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite);

export const parseRosterEntry = (entry) => ({
  id: text(entry?.id),
  seatNumber: num(entry?.seatNumber),
  passengerName: text(entry?.passengerName, 'Passenger'),
  pickupStop: stop(entry?.pickupStop),
  dropoffStop: stop(entry?.dropoffStop),
  status: text(entry?.status, 'confirmed'),
});

export const parseTrip = (trip) => withMapStops({
  id: text(trip?.id),
  tripDate: text(trip?.tripDate),
  departureTime: text(trip?.departureTime),
  expectedArrivalTime: trip?.expectedArrivalTime ? text(trip.expectedArrivalTime) : null,
  tripStatus: text(trip?.tripStatus, 'scheduled'),
  routeName: text(trip?.route?.routeName, 'Route'),
  vehicle: trip?.vehicle?.plateNumber ? {
    plateNumber: text(trip.vehicle.plateNumber),
    description: [trip.vehicle.color, trip.vehicle.make, trip.vehicle.model].filter((part) => typeof part === 'string' && part).join(' '),
  } : null,
  totalSeats: num(trip?.totalSeats),
  bookedSeats: num(trip?.bookedSeats),
  boardingOpensTime: text(trip?.boardingOpensTime),
  boardingOpensAt: Number.isFinite(Date.parse(trip?.boardingOpensAt)) ? Date.parse(trip.boardingOpensAt) : null,
  cancellationReason: trip?.cancellationReason ? text(trip.cancellationReason) : null,
  actions: {
    canStartBoarding: trip?.actions?.canStartBoarding === true,
    canCheckIn: trip?.actions?.canCheckIn === true,
    canStartTrip: trip?.actions?.canStartTrip === true,
    canCompleteTrip: trip?.actions?.canCompleteTrip === true,
  },
  stops: (Array.isArray(trip?.stops) ? trip.stops : []).map(mapStop),
  // [longitude, latitude] pairs for the route line.
  path: (Array.isArray(trip?.path) ? trip.path : []).filter(isPoint),
  roster: (Array.isArray(trip?.roster) ? trip.roster : []).map(parseRosterEntry),
  counts: {
    total: num(trip?.counts?.total),
    waiting: num(trip?.counts?.waiting),
    checkedIn: num(trip?.counts?.checkedIn),
    noShow: num(trip?.counts?.noShow),
  },
});

export async function listTrips(scope = 'upcoming') {
  const response = await authed(`/driver/trips?scope=${scope === 'past' ? 'past' : 'upcoming'}`);
  return (Array.isArray(response.trips) ? response.trips : []).map(parseTrip);
}

export async function getTrip(tripId) {
  return parseTrip((await authed(`/driver/trips/${encodeURIComponent(tripId)}`)).trip);
}

const action = (name) => async (tripId) => {
  const response = await authed(`/driver/trips/${encodeURIComponent(tripId)}/${name}`, { method: 'POST', body: {} });
  return { trip: parseTrip(response.trip), message: text(response.message) };
};

export const startBoarding = action('boarding');
export const startTrip = action('start');
export const completeTrip = action('complete');

// input: { ticket } from the camera, or { bookingId } from the roster.
export async function checkIn(tripId, input) {
  const response = await authed(`/driver/trips/${encodeURIComponent(tripId)}/check-in`, { method: 'POST', body: input });
  return parseRosterEntry(response.booking);
}

// Stops that can be drawn, computed once per load so the map is not rebuilt
// on every render.
function withMapStops(trip) {
  return { ...trip, mapStops: trip.stops.filter((item) => Number.isFinite(item.latitude) && Number.isFinite(item.longitude)) };
}

// Translation key for a trip error, or null to show the server's message.
export const tripErrorKey = (error) => {
  if (!error?.status) return 'network';
  return {
    TICKET_INVALID: 'ticketInvalid',
    TICKET_WRONG_TRIP: 'ticketWrongTrip',
    TICKET_EXPIRED: 'ticketExpired',
    ALREADY_CHECKED_IN: 'alreadyCheckedIn',
    DRIVER_NOT_APPROVED: 'notApprovedTrips',
    TRIP_CHANGED: 'tripChanged',
  }[error.code] || (error.status === 404 ? 'tripNotFound' : null);
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// "YYYY-MM-DD" in Asia/Karachi (UTC+05:00, no daylight saving).
const karachiToday = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

export const formatTripDate = (date, t) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return '';
  const today = karachiToday();
  if (date === today) return t('today');
  if (date === addDays(today, 1)) return t('tomorrow');
  const value = new Date(`${date}T00:00:00Z`);
  return `${DAYS[value.getUTCDay()]}, ${value.getUTCDate()} ${MONTHS[value.getUTCMonth()]}`;
};

export const formatClock = (time) => {
  const match = /^(\d{2}):(\d{2})$/.exec(time || '');
  if (!match) return '';
  const hours = Number(match[1]);
  return `${hours % 12 || 12}:${match[2]} ${hours >= 12 ? 'PM' : 'AM'}`;
};
