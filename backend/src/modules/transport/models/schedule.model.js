import mongoose from "mongoose";

// Technical time representation: HH:mm and named weekdays in Asia/Karachi.
// This stores a timetable; it does not generate recurring Trip documents.
const scheduleSchema = new mongoose.Schema(
  {
    route: { type: mongoose.Schema.Types.ObjectId, ref: "Route", required: true },
    departureTime: { type: String, required: true, match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
    operatingDays: {
      type: [String],
      required: true,
      enum: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
      validate: {
        validator: (days) => days.length > 0 && new Set(days).size === days.length,
        message: "Operating days must be nonempty and must not repeat.",
      },
    },
    // Default fare for trips of this schedule (SRS 4.24 Step 2, REQ-163).
    // Copied onto each Trip at creation; whole Pakistani rupees.
    fareAmount: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isSafeInteger, message: "Fare must be a whole number." },
    },
    // Technical encoding; the documents do not prescribe status literals here.
    status: { type: String, enum: ["active", "inactive"], required: true, default: "active" },
  },
  { timestamps: true, versionKey: false }
);

scheduleSchema.index({ route: 1, status: 1, departureTime: 1 });

const Schedule = mongoose.model("Schedule", scheduleSchema);

export default Schedule;
