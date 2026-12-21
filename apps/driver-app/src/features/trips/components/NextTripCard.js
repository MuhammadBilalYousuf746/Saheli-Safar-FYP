import React, { useEffect } from 'react';
import { ActivityIndicator } from 'react-native';
import { router } from 'expo-router';
import { Button, Card, Copy } from '../../../components/SkyUI';
import { useLanguage } from '../../../localization/LanguageProvider';
import { colors as c } from '../../../theme/colors';
import { listTrips } from '../services/trips.api';
import { startSharing } from '../services/location-sharing';
import { TripCard, useDriverQuery } from './TripUI';

// Home: the driver's next assigned trip (SRS 4.16).
export default function NextTripCard({ approved }) {
  const { t } = useLanguage();
  const { data: trips, loading, error } = useDriverQuery(() => (approved ? listTrips('upcoming') : Promise.resolve([])), [approved]);
  // After the app restarts mid-trip, resume sharing (REQ-134).
  const liveId = trips?.find((trip) => trip.tripStatus === 'in-progress')?.id;
  useEffect(() => { if (liveId) startSharing(liveId); }, [liveId]);

  if (!approved) return <Card><Copy small muted>{t('notApprovedTrips')}</Copy></Card>;
  if (!trips && loading) return <Card><ActivityIndicator color={c.primary} /></Card>;
  const next = trips?.[0];
  if (!next) {
    return <Card>
      <Copy style={{ fontFamily: 'Jakarta', fontSize: 19 }}>{t(error ? 'tripLoadError' : 'noUpcomingTrips')}</Copy>
      <Copy small muted style={{ marginTop: 7, marginBottom: 14 }}>{t(error ? 'retry' : 'noUpcomingTripsBody')}</Copy>
      <Button secondary label={t('allTrips')} onPress={() => router.push('/trips')} />
    </Card>;
  }
  return <>
    <TripCard trip={next} onPress={() => router.push(`/trip/${next.id}`)} />
    {trips.length > 1 && <Button secondary label={`${t('allTrips')} · ${trips.length}`} onPress={() => router.push('/trips')} />}
  </>;
}
