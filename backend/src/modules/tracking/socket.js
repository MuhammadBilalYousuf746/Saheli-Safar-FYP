import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import { authenticateAccessToken } from "../auth/auth.middleware.js";
import { ADMIN_ROOM, setRealtimeServer, tripRoom } from "./realtime.js";
import { flagStaleTrips, getTrackingSnapshot } from "./tracking.service.js";

// Socket.io real-time channel (SRS 4.33, 3.x "Real-time communication").
//
// Client connects with { auth: { token: <access token> } }. Then:
//   "trip:join"    { tripId } -> ack { ok, snapshot } | { ok:false, message }
//                  joins trip:<tripId> only if authorized (REQ-223, REQ-224)
//   "trip:leave"   { tripId }
//   "admin:monitor"           -> joins the admins room (administrators only)
// Server events: "trip:location", "trip:stale", "trip:status", "trip:ended",
// "deviation:alert", "deviation:ended".
// Clients rejoin after a reconnect (REQ-076, REQ-134, REQ-188).

const STALE_SWEEP_MS = 5000;

export function createSocketServer(httpServer, corsOptions) {
  const io = new Server(httpServer, {
    cors: { origin: corsOptions.origin, credentials: false },
    serveClient: false,
  });

  // REQ-224: authenticate every connection before it can join anything.
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      const user = await authenticateAccessToken(token);
      if (!user) return next(new Error("UNAUTHORIZED"));
      socket.data.user = user;
      // Close the connection when the access token expires; the client
      // reconnects with a fresh token.
      const exp = jwt.decode(token)?.exp;
      if (exp) {
        const ms = exp * 1000 - Date.now();
        const timer = setTimeout(() => socket.disconnect(true), Math.max(0, Math.min(ms, 2 ** 31 - 1)));
        socket.once("disconnect", () => clearTimeout(timer));
      }
      return next();
    } catch {
      return next(new Error("UNAUTHORIZED"));
    }
  });

  io.on("connection", (socket) => {
    const user = socket.data.user;

    socket.on("trip:join", async (payload, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const tripId = String(payload?.tripId || "");
      if (!mongoose.isObjectIdOrHexString(tripId)) return reply({ ok: false, message: "Trip not found." });
      try {
        // Same authorization as the REST snapshot; refused users get no location (REQ-073).
        const snapshot = await getTrackingSnapshot(tripId, { id: user.id, role: user.role });
        await socket.join(tripRoom(tripId));
        return reply({ ok: true, snapshot });
      } catch (error) {
        return reply({ ok: false, code: error.code || null, message: error.statusCode ? error.message : "Tracking is unavailable right now." });
      }
    });

    socket.on("trip:leave", (payload) => {
      const tripId = String(payload?.tripId || "");
      if (tripId) socket.leave(tripRoom(tripId));
    });

    socket.on("admin:monitor", async (_payload, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      if (user.role !== "admin") return reply({ ok: false, message: "Only administrators can monitor trips." });
      await socket.join(ADMIN_ROOM);
      return reply({ ok: true });
    });
  });

  // Stale-GPS sweep (REQ-226).
  const sweep = setInterval(() => { flagStaleTrips().catch(() => {}); }, STALE_SWEEP_MS);
  sweep.unref?.();
  const close = io.close.bind(io);
  io.close = (...args) => { clearInterval(sweep); setRealtimeServer(null); return close(...args); };

  setRealtimeServer(io);
  return io;
}
