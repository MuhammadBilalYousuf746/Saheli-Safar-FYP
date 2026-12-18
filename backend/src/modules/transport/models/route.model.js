import mongoose from "mongoose";

// Physical geometry choice: GeoJSON LineString, with [longitude, latitude] pairs.
const routeGeometrySchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["LineString"], required: true },
    coordinates: {
      type: [[Number]],
      required: true,
      validate: {
        validator: (points) => points.length >= 2 && points.every((point) =>
          point.length === 2 && point.every(Number.isFinite) &&
          Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90
        ),
        message: "Route geometry requires at least two valid longitude/latitude pairs.",
      },
    },
  },
  { _id: false }
);

const routeSchema = new mongoose.Schema(
  {
    routeName: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 300, default: "" },
    // Planned travel time from first to last stop. Used to work out when a
    // trip ends, so a driver or vehicle is not assigned to overlapping trips
    // (SRS 4.24 Step 3 "availability").
    estimatedDurationMinutes: {
      type: Number,
      required: true,
      min: 5,
      max: 600,
      default: 60,
      validate: { validator: Number.isSafeInteger, message: "Duration must be a whole number of minutes." },
    },
    routeGeometry: { type: routeGeometrySchema, required: true },
    // Technical encoding of the SRS active/deactivated route distinction.
    status: { type: String, enum: ["active", "inactive"], required: true, default: "active" },
  },
  { timestamps: true, versionKey: false }
);

routeSchema.index({ status: 1, routeName: 1 });

const Route = mongoose.model("Route", routeSchema);

export default Route;
