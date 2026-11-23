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
    routeName: { type: String, required: true, trim: true },
    routeGeometry: { type: routeGeometrySchema, required: true },
    // Technical encoding of the SRS active/deactivated route distinction.
    status: { type: String, enum: ["active", "inactive"], required: true, default: "active" },
  },
  { timestamps: true, versionKey: false }
);

routeSchema.index({ status: 1, routeName: 1 });

const Route = mongoose.model("Route", routeSchema);

export default Route;
