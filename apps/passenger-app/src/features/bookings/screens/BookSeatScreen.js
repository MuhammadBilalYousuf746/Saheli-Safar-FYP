import React, { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import ScreenContainer from "../../../components/ScreenContainer";
import SaheliLoader from "../../../components/SaheliLoader";
import SaheliIcon from "../../../components/icons/SaheliIcon";
import { colors } from "../../../theme/colors";
import { backOrReplace, IDENTITY_VERIFICATION } from "../../../navigation/passenger-navigation";
import useTransportQuery from "../../explore/hooks/useTransportQuery";
import { DetailHeader, StatePanel, ui } from "../../explore/components/TransportUI";
import { formatClock, formatRupees, formatTripDate } from "../../explore/services/transport.api";
import { createBooking, getBookingOptions, newBookingRequestKey } from "../services/booking.api";
import { FieldError, PrimaryButton, SecondaryButton } from "../components/BookingUI";

const VERIFICATION_COPY = {
  not_submitted: { title: "Verify your identity to book", body: "For every passenger's safety, only verified women can book. Submit your CNIC and a selfie; an administrator reviews them.", action: "Verify identity" },
  pending_review: { title: "Verification under review", body: "Your CNIC and selfie are being reviewed. You can book as soon as they are approved.", action: "View verification status" },
  rejected: { title: "Verification not approved", body: "Your identity verification was not approved. Check the reason and submit again to book.", action: "Submit again" },
};

// SRS 4.6: choose pickup and drop-off stops and one free seat, then confirm.
// The request carries an idempotency key (REQ-196): a retry after a network
// failure reuses it, so the seat is never booked twice.
export default function BookSeatScreen() {
  const router = useRouter();
  const { tripId } = useLocalSearchParams();
  const id = Array.isArray(tripId) ? tripId[0] : tripId;
  const { data, loading, error, status, reload } = useTransportQuery(() => getBookingOptions(id), [id]);

  const [pickupId, setPickupId] = useState(null);
  const [dropoffId, setDropoffId] = useState(null);
  const [seat, setSeat] = useState(null);
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [existingId, setExistingId] = useState(null);
  const [busy, setBusy] = useState(false);
  const requestKey = useRef(null);

  const back = () => backOrReplace(router, "/(passenger)/explore");
  const openBooking = (bookingId, created = false) => router.replace({ pathname: "/(passenger)/booking/[bookingId]", params: { bookingId, ...(created ? { created: "1" } : {}) } });

  if (!data) {
    return <ScreenContainer scrollable edges={["top"]} contentStyle={styles.content}>
      <DetailHeader title="Book a seat" backLabel="Back to trip" onBack={back} />
      {loading && <SaheliLoader label="Loading seats" />}
      {!!error && <StatePanel tone="error" title={status === 404 ? "Trip not available" : "Seats could not be loaded"} message={error}
        actionLabel={status === 404 ? "Go back" : "Retry"} onAction={status === 404 ? back : reload} />}
    </ScreenContainer>;
  }

  const { trip, stops, seats } = data;
  // Defaults: the whole route. A later refresh keeps valid choices.
  const pickup = stops.find((stop) => stop.id === pickupId) || stops[0];
  const dropoffCandidates = stops.filter((stop) => stop.stopOrder > (pickup?.stopOrder ?? 0));
  const dropoff = dropoffCandidates.find((stop) => stop.id === dropoffId) || dropoffCandidates[dropoffCandidates.length - 1];
  const chosenSeat = seats.find((item) => item.seatNumber === seat && item.isAvailable) ? seat : null;

  // Any change of choice starts a new booking attempt.
  const choose = (setter) => (value) => { setter(value); requestKey.current = null; setErrors({}); setSubmitError(""); };

  const confirm = async () => {
    const found = {};
    if (!pickup) found.pickup = "Choose where you will board.";
    if (!dropoff) found.dropoff = "Choose a drop-off stop after your pickup.";
    if (!chosenSeat) found.seat = seat ? `Seat ${seat} is no longer free. Choose another seat.` : "Choose a free seat.";
    setErrors(found);
    setSubmitError("");
    if (Object.keys(found).length) return;

    requestKey.current = requestKey.current || newBookingRequestKey();
    setBusy(true);
    try {
      const result = await createBooking({ tripId: trip.id, seatNumber: chosenSeat, pickupStopId: pickup.id, dropoffStopId: dropoff.id, idempotencyKey: requestKey.current });
      openBooking(result.booking.id, true);
    } catch (err) {
      setBusy(false);
      // No HTTP status = the request may not have reached the server; keep the
      // key so "Confirm" again is a safe retry of the same attempt.
      if (err.status) requestKey.current = null;
      if (err.code === "SEAT_TAKEN") {
        setSeat(null);
        setErrors({ seat: err.message });
        reload();
      } else if (err.code === "ALREADY_BOOKED") {
        setExistingId(err.data?.bookingId || null);
        setSubmitError(err.message);
      } else if (["TRIP_FULL", "TRIP_NOT_BOOKABLE", "VERIFICATION_REQUIRED"].includes(err.code)) {
        setSubmitError(err.message);
        reload();
      } else {
        setSubmitError(err.status ? err.message : `${err.message} Tap Confirm again to retry; you will not be booked twice.`);
      }
    }
  };

  const verification = data.verificationStatus !== "approved" ? VERIFICATION_COPY[data.verificationStatus] || VERIFICATION_COPY.not_submitted : null;
  const header = <>
    <DetailHeader title="Book a seat" backLabel="Back to trip" onBack={back} onRefresh={reload} refreshing={loading} />
    <View style={{ gap: 4 }}>
      <Text accessibilityRole="header" style={ui.title}>{trip.route.routeName}</Text>
      <Text style={ui.body}>{formatTripDate(trip.tripDate)} · departs {formatClock(trip.departureTime)} · {formatRupees(trip.fareAmount)}</Text>
    </View>
  </>;

  // ----- Not possible to book: explain why (REQ-049, Alternate Flow C) -----
  const blocked = existingId || data.existingBookingId
    ? <StatePanel icon="ticket" title="You already booked this trip" message="You can hold one seat per trip. Open your booking to see or cancel it." actionLabel="View my booking" onAction={() => openBooking(existingId || data.existingBookingId)} />
    : verification
      ? <View style={[ui.card, { alignItems: "center", gap: 12 }]}>
        <SaheliIcon name="identification-card" size={40} />
        <Text style={[ui.strong, { textAlign: "center" }]}>{verification.title}</Text>
        <Text style={[ui.body, { textAlign: "center" }]}>{verification.body}</Text>
        <PrimaryButton label={verification.action} icon="shield-check" onPress={() => router.push(IDENTITY_VERIFICATION.href)} />
      </View>
      : data.notBookableReason
        ? <StatePanel icon="calendar-blank" title="This trip cannot be booked" message={data.notBookableReason} actionLabel="Go back" onAction={back} />
        : trip.availableSeats === 0
          ? <StatePanel icon="seat" title="No seats available" message="Every seat on this trip is taken. Try another departure, or refresh in case a seat is released." actionLabel="Refresh" onAction={reload} />
          : null;

  if (blocked) {
    return <ScreenContainer scrollable edges={["top"]} contentStyle={styles.content}>{header}{blocked}</ScreenContainer>;
  }

  return <ScreenContainer scrollable edges={["top"]} contentStyle={styles.content}>
    {header}
    {!!error && <StatePanel tone="error" title="Could not refresh seats" message={error} actionLabel="Retry" onAction={reload} />}

    <View style={ui.card}>
      <Text style={ui.sectionLabel}>1 · PICKUP STOP</Text>
      <StopChoices stops={stops.slice(0, -1)} selectedId={pickup?.id} onSelect={(stopId) => { choose(setPickupId)(stopId); }} />
      <FieldError message={errors.pickup} />
    </View>

    <View style={ui.card}>
      <Text style={ui.sectionLabel}>2 · DROP-OFF STOP</Text>
      <StopChoices stops={dropoffCandidates} selectedId={dropoff?.id} onSelect={choose(setDropoffId)} />
      <FieldError message={errors.dropoff} />
    </View>

    <View style={ui.card}>
      <View style={ui.row}>
        <Text style={[ui.sectionLabel, { flex: 1 }]}>3 · CHOOSE A SEAT</Text>
        <Text style={ui.meta}>{trip.availableSeats} of {trip.totalSeats} free</Text>
      </View>
      <SeatGrid seats={seats} selected={chosenSeat} onSelect={choose(setSeat)} />
      <View style={styles.legend}>
        <Legend style={styles.seatFree} label="Free" />
        <Legend style={styles.seatSelected} label="Your seat" />
        <Legend style={styles.seatTaken} label="Taken" />
      </View>
      <FieldError message={errors.seat} />
    </View>

    <View style={[ui.card, styles.summary]}>
      <Text style={ui.sectionLabel}>YOUR TRIP</Text>
      <Text style={ui.strong}>{pickup?.stopName} → {dropoff?.stopName}</Text>
      <Text style={ui.body}>{chosenSeat ? `Seat ${chosenSeat}` : "No seat chosen yet"} · {formatRupees(trip.fareAmount)}</Text>
      <Text style={ui.meta}>Fare is set by Saheli Safar. No payment is taken in the app. You can cancel free of charge until boarding starts.</Text>
    </View>

    {!!submitError && <Text accessibilityRole="alert" style={styles.submitError}>{submitError}</Text>}
    {existingId && <SecondaryButton label="View my booking" icon="ticket" onPress={() => openBooking(existingId)} />}
    <PrimaryButton label={busy ? "Booking your seat" : `Confirm booking · ${formatRupees(trip.fareAmount)}`} icon="check-circle" busy={busy} onPress={confirm} />
  </ScreenContainer>;
}

function StopChoices({ stops, selectedId, onSelect }) {
  return <View style={styles.choices}>
    {stops.map((stop) => {
      const selected = stop.id === selectedId;
      return <Pressable key={stop.id} accessibilityRole="radio" accessibilityState={{ checked: selected }} aria-checked={selected}
        accessibilityLabel={`${stop.stopOrder}. ${stop.stopName}`} onPress={() => onSelect(stop.id)}
        style={({ pressed }) => [styles.choice, selected && styles.choiceOn, pressed && ui.pressed]}>
        <View style={[styles.radio, selected && styles.radioOn]}>{selected && <View style={styles.radioDot} />}</View>
        <Text style={[styles.choiceText, selected && styles.choiceTextOn]}>{stop.stopOrder}. {stop.stopName}</Text>
      </Pressable>;
    })}
  </View>;
}

// Seats laid out four to a row, like a van; numbers match the vehicle.
function SeatGrid({ seats, selected, onSelect }) {
  const rows = [];
  for (let index = 0; index < seats.length; index += 4) rows.push(seats.slice(index, index + 4));
  return <View style={styles.grid}>
    <View style={styles.driverRow}><SaheliIcon name="steering-wheel" size={22} color={colors.textMuted} /><Text style={ui.meta}>Front</Text></View>
    {rows.map((row, rowIndex) => <View key={rowIndex} style={styles.seatRow}>
      {row.map((item, column) => {
        const isSelected = item.seatNumber === selected;
        return <React.Fragment key={item.seatNumber}>
          {column === 2 && <View style={styles.aisle} />}
          <Pressable accessibilityRole="button" disabled={!item.isAvailable}
            accessibilityLabel={item.isAvailable ? `Seat ${item.seatNumber}${isSelected ? ", selected" : ", free"}` : `Seat ${item.seatNumber}, taken`}
            accessibilityState={{ disabled: !item.isAvailable, selected: isSelected }}
            onPress={() => onSelect(item.seatNumber)}
            style={({ pressed }) => [styles.seat, item.isAvailable ? styles.seatFree : styles.seatTaken, isSelected && styles.seatSelected, pressed && item.isAvailable && { opacity: 0.8 }]}>
            <Text style={[styles.seatText, !item.isAvailable && { color: colors.textMuted }, isSelected && { color: colors.textOnPrimary }]}>{item.seatNumber}</Text>
          </Pressable>
        </React.Fragment>;
      })}
    </View>)}
  </View>;
}

function Legend({ style, label }) {
  return <View style={styles.legendItem}><View style={[styles.legendSwatch, style]} /><Text style={ui.meta}>{label}</Text></View>;
}

const styles = StyleSheet.create({
  content: { paddingTop: 8, paddingBottom: 28, gap: 16 },
  choices: { gap: 6 },
  choice: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  choiceOn: { borderColor: colors.primary, backgroundColor: colors.accentLight },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.textMuted, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: colors.primaryLight },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primaryLight },
  choiceText: { flex: 1, color: colors.textSecondary, fontFamily: "Inter_500Medium", fontSize: 14 },
  choiceTextOn: { color: colors.textPrimary, fontFamily: "Inter_600SemiBold" },
  grid: { gap: 10, alignSelf: "center", paddingVertical: 6 },
  driverRow: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" },
  seatRow: { flexDirection: "row", gap: 10 },
  aisle: { width: 18 },
  seat: { width: 52, height: 52, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  seatFree: { backgroundColor: colors.surfaceAlt, borderColor: colors.primaryDark },
  seatTaken: { backgroundColor: colors.background, borderColor: colors.divider },
  seatSelected: { backgroundColor: colors.primary, borderColor: colors.primaryLight },
  seatText: { color: colors.textPrimary, fontFamily: "Inter_700Bold", fontSize: 15 },
  legend: { flexDirection: "row", justifyContent: "center", gap: 18 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendSwatch: { width: 16, height: 16, borderRadius: 5, borderWidth: 1 },
  summary: { borderLeftWidth: 3, borderLeftColor: colors.signature },
  submitError: { color: colors.error, fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 20, textAlign: "center" },
});
