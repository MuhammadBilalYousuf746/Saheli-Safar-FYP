import express from "express";
import cors from "cors";
import helmet from "helmet";
import { createCorsOptions } from "./config/cors.js";

import {
  createEmailProvider,
  createPasswordResetEmailSender,
  createAdminEmailChangeSender,
  createAdminEmailChangeNoticeSender,
  createTeamNotifier,
} from "./config/email.js";
import passengerRoutes from "./modules/passenger/routes/passenger.routes.js";
import driverRoutes from "./modules/driver/routes/driver.routes.js";
import adminRoutes from "./modules/admin/routes/admin.routes.js";
import contactRoutes from "./modules/contact/routes/contact.routes.js";
import { createVehicleRoutes, createAdminVehicleRoutes } from "./modules/vehicle/vehicle.routes.js";
import { createAdminTransportRoutes } from "./modules/transport/transport.routes.js";
import { createPassengerTransportRoutes } from "./modules/transport/passenger-transport.routes.js";
import { createDriverTripRoutes } from "./modules/transport/driver-trips.routes.js";
import {
  createAdminTrackingRoutes,
  createDriverTrackingRoutes,
  createPassengerTrackingRoutes,
} from "./modules/tracking/tracking.routes.js";
import { createAdminBookingRoutes, createPassengerBookingRoutes } from "./modules/booking/booking.routes.js";
import { createApiLimiter } from "./middlewares/rateLimiters.js";
import { errorHandler } from "./middlewares/errorHandler.js";

const app = express();

if (process.env.TRUST_PROXY_HOPS !== undefined) {
  const trustedProxyHops = Number(process.env.TRUST_PROXY_HOPS);

  if (!Number.isInteger(trustedProxyHops) || trustedProxyHops < 0) {
    throw new Error("TRUST_PROXY_HOPS must be a non-negative integer.");
  }

  app.set("trust proxy", trustedProxyHops);
}

app.use(helmet());

app.use(cors(createCorsOptions()));

// Mount Contact before shared body parsing to preserve its smaller body limit.
app.use("/api/contact", createApiLimiter(), contactRoutes);

app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false }));

app.locals.sendVerificationEmail = createEmailProvider();
app.locals.sendPasswordResetEmail = createPasswordResetEmailSender();
app.locals.sendAdminEmailChange = createAdminEmailChangeSender();
app.locals.notifyAdminEmailChange = createAdminEmailChangeNoticeSender();
app.locals.notifyTeam = createTeamNotifier();

app.use("/api", createApiLimiter());

app.get("/api/health", (req, res) => {
  return res.status(200).json({
    success: true,
    message: "Saheli Safar API is running",
  });
});

// Mounted before /api/passenger so its routes are matched first.
app.use("/api/passenger/transport", createPassengerTransportRoutes());
app.use("/api/passenger/bookings", createPassengerBookingRoutes());
app.use("/api/passenger/tracking", createPassengerTrackingRoutes());
app.use("/api/passenger", passengerRoutes);
app.use("/api/driver/trips", createDriverTrackingRoutes());
app.use("/api/driver/trips", createDriverTripRoutes());
app.use("/api/driver", driverRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/vehicle", createVehicleRoutes());
app.use("/api/admin/vehicles", createAdminVehicleRoutes());
app.use("/api/admin/transport", createAdminTransportRoutes());
app.use("/api/admin/bookings", createAdminBookingRoutes());
app.use("/api/admin/tracking", createAdminTrackingRoutes());

app.use((req, res) => {
  return res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

app.use(errorHandler);

export default app;
