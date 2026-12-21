// Real-time hub (SRS 4.33): services publish trip events here; the Socket.io
// server (socket.js) delivers them. Without a Socket.io server (tests,
// scripts) publishing is a no-op.
//
// Rooms:
//   trip:<tripId>  authorized viewers of one trip (passengers with a
//                  confirmed / checked-in booking, the assigned driver, admins)
//   admins         administrators monitoring all active trips (4.27)

let io = null;

export const setRealtimeServer = (server) => { io = server; };
export const getRealtimeServer = () => io;

export const tripRoom = (tripId) => `trip:${tripId}`;
export const ADMIN_ROOM = "admins";

// To the trip's viewers and to monitoring administrators.
export const publishTripEvent = (tripId, event, payload) => {
  if (!io) return;
  io.to(tripRoom(String(tripId))).to(ADMIN_ROOM).emit(event, { tripId: String(tripId), ...payload });
};

export const publishAdminEvent = (event, payload) => {
  if (!io) return;
  io.to(ADMIN_ROOM).emit(event, payload);
};

// REQ-228: when a trip completes or is cancelled its channel closes.
export const closeTripChannel = (tripId, tripStatus) => {
  if (!io) return;
  const room = tripRoom(String(tripId));
  io.to(room).to(ADMIN_ROOM).emit("trip:ended", { tripId: String(tripId), tripStatus });
  io.in(room).socketsLeave(room);
};
