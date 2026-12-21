import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { API_BASE_URL, apiRequest } from "../../../config/api";
import { getPassengerAccessToken } from "../../auth/services/auth-session";

// Live trip tracking for passengers (SRS 4.10, 4.34).
// 1. The REST snapshot gives the map, stops and the last known position.
// 2. A Socket.io connection then joins the trip's room (the server checks
//    the booking again, REQ-223) and receives each new position.
// 3. On a reconnect the screen joins again and takes a fresh snapshot, so it
//    never shows positions from before the gap as current (REQ-076).

const SOCKET_URL = API_BASE_URL.replace(/\/api\/?$/, "");

export const getTrackingSnapshot = async (tripId) => {
  const response = await apiRequest(`/passenger/tracking/${encodeURIComponent(tripId)}`, { authenticated: true });
  if (!response?.trip) throw new Error("Tracking is unavailable right now.");
  const { success, ...snapshot } = response;
  void success;
  return snapshot;
};

// Marks the vehicle stale on the phone too, in case the server's "stale"
// event is missed while the connection is down.
const isStale = (tracking, now) => {
  if (!tracking?.lastUpdateAt) return false;
  return tracking.isStale || now - new Date(tracking.lastUpdateAt).getTime() > (tracking.staleAfterSeconds || 30) * 1000;
};

// Returns { snapshot, tracking, connection, ended, error, code, now, reload }.
// connection: "connecting" | "live" | "lost".
export function useTripTracking(tripId) {
  const [snapshot, setSnapshot] = useState(null);
  const [tracking, setTracking] = useState(null);
  const [connection, setConnection] = useState("connecting");
  const [ended, setEnded] = useState(null);
  const [error, setError] = useState("");
  const [code, setCode] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const socketRef = useRef(null);

  const apply = useCallback((next) => {
    setSnapshot(next);
    setTracking(next.tracking);
    if (["completed", "cancelled"].includes(next.trip?.tripStatus)) setEnded(next.trip.tripStatus);
  }, []);

  const reload = useCallback(async () => {
    try {
      setError("");
      apply(await getTrackingSnapshot(tripId));
    } catch (err) {
      setError(err.message);
      setCode(err.code || (err.status === 404 ? "NOT_FOUND" : null));
    }
  }, [apply, tripId]);

  useEffect(() => {
    if (!tripId) return undefined;
    let active = true;
    reload();

    const socket = io(SOCKET_URL, {
      transports: ["websocket"],
      // A fresh token on every (re)connect: the server closes the socket
      // when the access token expires.
      auth: (send) => { getPassengerAccessToken().then((token) => send({ token })).catch(() => send({})); },
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
    });
    socketRef.current = socket;

    const join = () => {
      socket.emit("trip:join", { tripId }, (reply) => {
        if (!active) return;
        if (reply?.ok) {
          setConnection("live");
          setError("");
          apply(reply.snapshot);
        } else {
          setConnection("lost");
          setCode(reply?.code || null);
          setError(reply?.message || "Tracking is unavailable right now.");
        }
      });
    };
    socket.on("connect", join);
    socket.on("disconnect", () => active && setConnection("lost"));
    socket.on("connect_error", () => active && setConnection("lost"));
    socket.on("trip:location", (event) => {
      if (active && event?.tripId === tripId && event.tracking) setTracking(event.tracking);
    });
    socket.on("trip:stale", (event) => {
      if (active && event?.tripId === tripId) setTracking((current) => (current ? { ...current, isStale: true } : current));
    });
    socket.on("trip:status", (event) => {
      if (!active || event?.tripId !== tripId) return;
      setSnapshot((current) => (current ? { ...current, trip: { ...current.trip, tripStatus: event.tripStatus } } : current));
      setTracking((current) => (current ? { ...current, tripStatus: event.tripStatus, isActive: event.tripStatus === "in-progress" } : current));
    });
    socket.on("trip:ended", (event) => {
      if (!active || event?.tripId !== tripId) return;
      setEnded(event.tripStatus || "completed");
      setTracking((current) => (current ? { ...current, isActive: false, location: null } : current));
    });

    const clock = setInterval(() => setNow(Date.now()), 5000);
    return () => {
      active = false;
      clearInterval(clock);
      socket.emit("trip:leave", { tripId });
      socket.disconnect();
      socketRef.current = null;
    };
  }, [apply, reload, tripId]);

  const stale = isStale(tracking, now);
  return { snapshot, tracking: tracking && { ...tracking, isStale: stale }, connection, ended, error, code, now, reload };
}
