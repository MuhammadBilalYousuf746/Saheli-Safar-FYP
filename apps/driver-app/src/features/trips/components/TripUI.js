import React, { useCallback, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Copy, Row } from '../../../components/SkyUI';
import DriveIcon from '../../../components/DriveIcon';
import { useLanguage } from '../../../localization/LanguageProvider';
import { colors as c } from '../../../theme/colors';
import { formatClock, formatTripDate } from '../services/trips.api';

// Loads when the screen gains focus and on demand. Only the latest request
// may update the screen; data already shown stays while a refresh runs.
export function useDriverQuery(fetcher, deps) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const sequence = useRef(0);
  const active = useRef(false);
  const load = useCallback(async () => {
    const attempt = ++sequence.current;
    setState((previous) => ({ ...previous, loading: true, error: null }));
    try {
      const data = await fetcher();
      if (active.current && attempt === sequence.current) setState({ data, loading: false, error: null });
    } catch (error) {
      if (active.current && attempt === sequence.current) setState((previous) => ({ ...previous, loading: false, error }));
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps -- callers pass the fetcher's inputs as deps
  useFocusEffect(useCallback(() => {
    active.current = true;
    void load();
    return () => { active.current = false; sequence.current += 1; };
  }, [load]));
  return { ...state, reload: load, setData: (data) => setState((previous) => ({ ...previous, data })) };
}

const TONES = {
  scheduled: [c.info, c.infoSoft], boarding: [c.warning, c.warningSoft], 'in-progress': [c.primary, c.primarySoft],
  completed: [c.success, c.successSoft], cancelled: [c.error, c.errorSoft],
  confirmed: [c.warning, c.warningSoft], 'checked-in': [c.success, c.successSoft], 'no-show': [c.error, c.errorSoft],
};

// kind: 'status' (trip) or 'booking' (roster entry).
export function StatusPill({ value, kind = 'status' }) {
  const { t } = useLanguage();
  const [color, backgroundColor] = TONES[value] || [c.textSecondary, c.primarySoft];
  const key = `${kind}_${value}`;
  let label = value;
  try { label = t(key); } catch { /* unknown status: show it as sent */ }
  return <View style={{ alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4, backgroundColor }}>
    <Copy small style={{ color, fontFamily: 'DM_Sans_Bold' }}>{label}</Copy>
  </View>;
}

export function TripCard({ trip, onPress }) {
  const { t, rtl } = useLanguage();
  const when = `${formatTripDate(trip.tripDate, t)} · ${formatClock(trip.departureTime)}`;
  return <Pressable accessibilityRole="button" accessibilityLabel={`${trip.routeName}, ${when}`} onPress={onPress}
    style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1, borderWidth: 1, borderColor: c.border, borderRadius: 22, backgroundColor: c.white, padding: 18, marginBottom: 12, gap: 8 })}>
    <Row style={{ justifyContent: 'space-between' }}>
      <StatusPill value={trip.tripStatus} />
      <View style={rtl && { transform: [{ scaleX: -1 }] }}><DriveIcon name="arrow" size={18} /></View>
    </Row>
    <Copy style={{ fontFamily: 'Jakarta', fontSize: 18, lineHeight: 26 }}>{trip.routeName}</Copy>
    <Copy muted small ltr={!rtl}>{when}</Copy>
    <Row style={{ gap: 16 }}>
      <Copy small>{trip.bookedSeats}/{trip.totalSeats} {t('seatsBooked')}</Copy>
      {trip.vehicle && <Copy small muted ltr>{trip.vehicle.plateNumber}</Copy>}
    </Row>
  </Pressable>;
}
