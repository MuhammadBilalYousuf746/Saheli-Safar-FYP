// Time helpers for schedules and trips. All service times are Asia/Karachi
// (UTC+05:00 all year; Pakistan does not observe daylight saving time).

import { toKarachiDate } from "./models/trip.model.js";

export { toKarachiDate };

const KARACHI_OFFSET = "+05:00";
const DAY_MS = 24 * 60 * 60 * 1000;

export const WEEKDAYS = Object.freeze([
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
]);

export const isCalendarDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export const isClockTime = (value) =>
  typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);

// "2026-12-21" + "07:30" -> the instant 07:30 in Karachi on that date.
export const karachiDateTime = (date, time) => {
  if (!isCalendarDate(date) || !isClockTime(time)) {
    throw new RangeError("A valid YYYY-MM-DD date and HH:mm time are required.");
  }
  return new Date(`${date}T${time}:00.000${KARACHI_OFFSET}`);
};

// "HH:mm" of an instant in Karachi.
export const toKarachiTime = (date) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Karachi",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);

export const weekdayOf = (date) => WEEKDAYS[new Date(`${date}T00:00:00.000Z`).getUTCDay()];

export const addDays = (date, days) =>
  new Date(new Date(`${date}T00:00:00.000Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);

export const daysBetween = (from, to) =>
  Math.round((new Date(`${to}T00:00:00.000Z`) - new Date(`${from}T00:00:00.000Z`)) / DAY_MS);

// Dates in [fromDate, toDate] whose weekday is in operatingDays.
export const operatingDatesBetween = (fromDate, toDate, operatingDays) => {
  const days = new Set(operatingDays);
  const dates = [];
  for (let date = fromDate; date <= toDate; date = addDays(date, 1)) {
    if (days.has(weekdayOf(date))) dates.push(date);
  }
  return dates;
};

export const addMinutes = (date, minutes) => new Date(date.getTime() + minutes * 60 * 1000);

// Two half-open windows [start, end) overlap.
export const windowsOverlap = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;
