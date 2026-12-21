import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { BrandHeader, Button, Card, Copy, Notice, Page, Row, Section } from '../../../components/SkyUI';
import { useLanguage } from '../../../localization/LanguageProvider';
import { colors as c } from '../../../theme/colors';
import { checkIn, completeTrip, formatClock, formatTripDate, getTrip, startBoarding, startTrip, tripErrorKey } from '../services/trips.api';
import { StatusPill, useDriverQuery } from '../components/TripUI';
import RouteMap from '../components/RouteMap';
import LocationSharingCard, { useSharingState } from '../components/LocationSharingCard';
import { getSharingState, startSharing, stopSharing } from '../services/location-sharing';

const back = () => (router.canGoBack() ? router.back() : router.replace('/trips'));

// SRS 4.17 – 4.18, 4.31: trip details, passenger roster and lifecycle
// controls. Every button calls the server, which re-checks the state.
export default function TripScreen() {
  const { t, rtl } = useLanguage();
  const { tripId } = useLocalSearchParams();
  const id = Array.isArray(tripId) ? tripId[0] : tripId;
  const { data: trip, loading, error, reload, setData } = useDriverQuery(() => getTrip(id), [id]);
  const [busy, setBusy] = useState('');
  const [confirming, setConfirming] = useState('');
  const [notice, setNotice] = useState(null);

  // The server decides when boarding may start. While waiting for it, reload
  // when boarding opens (and every 30 s, in case the phone clock is off), so
  // the button turns on without a manual refresh.
  const waitingForBoarding = trip?.tripStatus === 'scheduled' && !trip.actions.canStartBoarding;
  useEffect(() => {
    if (!waitingForBoarding) return undefined;
    const untilOpen = trip.boardingOpensAt ? trip.boardingOpensAt - Date.now() + 1000 : null;
    const timers = [setInterval(reload, 30000)];
    if (untilOpen !== null && untilOpen > 0 && untilOpen < 30000) timers.push(setTimeout(reload, untilOpen));
    return () => { clearInterval(timers[0]); if (timers[1]) clearTimeout(timers[1]); };
  }, [waitingForBoarding, trip?.boardingOpensAt, reload]);

  // GPS sharing runs while the trip is in progress (4.17 Step 3, 4.19) and
  // stops when it completes or is cancelled (REQ-132).
  const sharing = useSharingState();
  const tripStatus = trip?.tripStatus;
  const tripKey = trip?.id;
  useEffect(() => {
    if (!tripKey) return;
    if (tripStatus === 'in-progress') startSharing(tripKey);
    else if (['completed', 'cancelled'].includes(tripStatus) && getSharingState().tripId === tripKey) stopSharing();
  }, [tripKey, tripStatus]);

  const message = (err) => (tripErrorKey(err) ? t(tripErrorKey(err)) : err.message);

  const run = async (name, fn, successKey) => {
    setBusy(name);
    setNotice(null);
    try {
      const result = await fn();
      if (result?.trip) setData(result.trip);
      else await reload();
      setNotice({ text: successKey ? t(successKey) : result?.message, error: false });
      setConfirming('');
    } catch (err) {
      setNotice({ text: message(err), error: true });
      setConfirming('');
      if (err.status === 409) reload();
    } finally {
      setBusy('');
    }
  };

  if (!trip) {
    return <Page><BrandHeader back={back} />
      {loading && <ActivityIndicator style={{ marginTop: 60 }} size="large" color={c.primary} />}
      {!!error && <><Notice error>{message(error)}</Notice><Button secondary label={t('retry')} onPress={reload} /></>}
    </Page>;
  }

  const { actions, counts } = trip;
  const confirmBox = (key, label, onConfirm) => <Card style={{ borderColor: c.primary }}>
    <Copy small>{t(key)}</Copy>
    <Row style={{ marginTop: 14 }}>
      <Button style={{ flex: 1 }} secondary label={t('cancel')} disabled={!!busy} onPress={() => setConfirming('')} />
      <Button style={{ flex: 1 }} label={label} busy={!!busy} onPress={onConfirm} />
    </Row>
  </Card>;

  return <Page refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={c.primary} colors={[c.primary]} />}>
    <BrandHeader back={back} />
    {!!error && <Notice error>{message(error)}</Notice>}

    <StatusPill value={trip.tripStatus} />
    <Copy title style={{ marginTop: 10 }}>{trip.routeName}</Copy>
    <Copy muted ltr={!rtl}>{formatTripDate(trip.tripDate, t)} · {t('departs')} {formatClock(trip.departureTime)}{trip.expectedArrivalTime ? ` · ${t('arrives')} ${formatClock(trip.expectedArrivalTime)}` : ''}</Copy>
    {trip.vehicle && <View style={{ backgroundColor: c.primarySoft, padding: 12, borderRadius: 14, marginTop: 14 }}>
      <Copy ltr style={{ textAlign: 'center', color: c.primary, fontFamily: 'DM_Sans_Bold', fontSize: 18 }}>{trip.vehicle.plateNumber}</Copy>
      {!!trip.vehicle.description && <Copy small muted ltr style={{ textAlign: 'center' }}>{trip.vehicle.description}</Copy>}
    </View>}

    {trip.tripStatus === 'cancelled' && <Notice error>{t('tripCancelledNote')}{trip.cancellationReason ? ` ${trip.cancellationReason}` : ''}</Notice>}
    {!!notice && <Notice error={notice.error}>{notice.text}</Notice>}

    {/* Lifecycle controls (4.31) */}
    <View style={{ gap: 12, marginTop: 18 }}>
      {trip.tripStatus === 'scheduled' && <>
        <Button label={t('startBoarding')} disabled={!actions.canStartBoarding} busy={busy === 'boarding'}
          onPress={() => run('boarding', () => startBoarding(trip.id), 'boardingStarted')} />
        {!actions.canStartBoarding && !!trip.boardingOpensTime && <Copy small muted style={{ textAlign: 'center' }}>{t('boardingOpensAt')} {formatClock(trip.boardingOpensTime)}</Copy>}
      </>}
      {actions.canCheckIn && <Button label={t('scanTickets')} onPress={() => router.push(`/scan/${trip.id}`)} />}
      {actions.canStartTrip && confirming !== 'start' && <Button secondary label={t('startTrip')} disabled={!!busy} onPress={() => setConfirming('start')} />}
      {confirming === 'start' && confirmBox('startTripConfirm', t('startTrip'), () => run('start', () => startTrip(trip.id), 'tripStarted'))}
      {actions.canCompleteTrip && confirming !== 'complete' && <Button label={t('completeTrip')} disabled={!!busy} onPress={() => setConfirming('complete')} />}
      {confirming === 'complete' && confirmBox('completeTripConfirm', t('completeTrip'), () => run('complete', () => completeTrip(trip.id), 'tripCompleted'))}
    </View>

    {trip.tripStatus === 'in-progress' && <View style={{ marginTop: 16 }}><LocationSharingCard tripId={trip.id} sharing={sharing} /></View>}

    {/* Roster (4.17) */}
    <Section>{t('passengers')} · {counts.total}</Section>
    {counts.total > 0 && <Row style={{ gap: 16, marginBottom: 10, flexWrap: 'wrap' }}>
      <Copy small style={{ color: c.success }}>{counts.checkedIn} {t('checkedInCount')}</Copy>
      <Copy small style={{ color: c.warning }}>{counts.waiting} {t('waitingCount')}</Copy>
      {counts.noShow > 0 && <Copy small style={{ color: c.error }}>{counts.noShow} {t('noShowCount')}</Copy>}
    </Row>}
    <Card style={{ paddingVertical: 6 }}>
      {trip.roster.length === 0 && <Copy small muted style={{ paddingVertical: 12 }}>{t('noPassengers')}</Copy>}
      {trip.roster.map((entry, index) => <View key={entry.id} style={{ paddingVertical: 12, borderTopWidth: index ? 1 : 0, borderColor: c.border, gap: 8 }}>
        <Row>
          <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <Copy small muted style={{ fontSize: 10, lineHeight: 12 }}>{t('seat')}</Copy>
            <Copy ltr style={{ fontFamily: 'DM_Sans_Bold', color: c.primary, fontSize: 17, lineHeight: 20 }}>{entry.seatNumber}</Copy>
          </View>
          <View style={{ flex: 1 }}>
            <Copy style={{ fontFamily: 'DM_Sans_Bold' }} ltr>{entry.passengerName}</Copy>
            <Copy small muted ltr>{entry.pickupStop.stopName} → {entry.dropoffStop.stopName}</Copy>
          </View>
          <StatusPill value={entry.status} kind="booking" />
        </Row>
        {actions.canCheckIn && entry.status === 'confirmed' && (confirming === entry.id
          ? confirmBox('checkInConfirm', t('checkIn'), () => run(entry.id, async () => { await checkIn(trip.id, { bookingId: entry.id }); return null; }, 'checkedIn'))
          : <Pressable accessibilityRole="button" accessibilityLabel={`${t('checkIn')} ${entry.passengerName}`} disabled={!!busy} onPress={() => setConfirming(entry.id)}
            style={({ pressed }) => ({ alignSelf: rtl ? 'flex-start' : 'flex-end', paddingHorizontal: 14, minHeight: 40, justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: c.border, opacity: pressed ? 0.6 : 1 })}>
            <Copy small style={{ color: c.primary, fontFamily: 'DM_Sans_Bold' }}>{t('checkIn')}</Copy>
          </Pressable>)}
      </View>)}
    </Card>

    {/* Stops (4.17) */}
    <Section>{t('stops')}</Section>
    {trip.mapStops.length > 0 && <View style={{ marginBottom: 12 }}>
      <RouteMap stops={trip.mapStops} path={trip.path} height={260}
        vehicle={trip.tripStatus === 'in-progress' && sharing.tripId === trip.id && sharing.lastFix ? { latitude: sharing.lastFix.latitude, longitude: sharing.lastFix.longitude, stale: false } : null} />
    </View>}
    <Card style={{ paddingVertical: 6 }}>
      {trip.stops.map((stop, index) => <Row key={stop.id} style={{ paddingVertical: 10, borderTopWidth: index ? 1 : 0, borderColor: c.border }}>
        <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
          <Copy small ltr style={{ color: c.primary, fontFamily: 'DM_Sans_Bold' }}>{stop.stopOrder}</Copy>
        </View>
        <Copy style={{ flex: 1 }} ltr>{stop.stopName}</Copy>
      </Row>)}
    </Card>
  </Page>;
}
