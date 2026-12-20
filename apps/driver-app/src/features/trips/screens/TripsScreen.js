import React, { useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { BrandHeader, Button, Card, Copy, Notice, Page } from '../../../components/SkyUI';
import DriveArtwork from '../../../components/DriveArtwork';
import { useLanguage } from '../../../localization/LanguageProvider';
import { colors as c } from '../../../theme/colors';
import { listTrips, tripErrorKey } from '../services/trips.api';
import { TripCard, useDriverQuery } from '../components/TripUI';

// SRS 4.16: the driver's assigned trips, upcoming and past.
export default function TripsScreen() {
  const { t } = useLanguage();
  const [scope, setScope] = useState('upcoming');
  const { data: trips, loading, error, reload } = useDriverQuery(() => listTrips(scope), [scope]);

  const errorText = error ? (tripErrorKey(error) ? t(tripErrorKey(error)) : error.message) : '';
  return <Page refreshControl={<RefreshControl refreshing={loading && !!trips} onRefresh={reload} tintColor={c.primary} colors={[c.primary]} />}>
    <BrandHeader />
    <Copy title>{t('assigned')}</Copy>

    <View accessibilityRole="tablist" style={{ flexDirection: 'row', padding: 4, marginVertical: 18, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.white }}>
      {['upcoming', 'past'].map((value) => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: scope === value }}
        onPress={() => setScope(value)}
        style={{ flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: scope === value ? c.primary : 'transparent' }}>
        <Copy small style={{ color: scope === value ? c.white : c.primary, fontFamily: 'DM_Sans_Bold' }}>{t(value)}</Copy>
      </Pressable>)}
    </View>

    {!!error && <><Notice error>{errorText}</Notice><Button secondary label={t('retry')} onPress={reload} /></>}
    {!trips && loading && <ActivityIndicator style={{ marginTop: 40 }} size="large" color={c.primary} />}
    {trips && trips.length === 0 && <Card>
      <DriveArtwork variant="journey" />
      <Copy style={{ fontFamily: 'Jakarta', fontSize: 19, marginTop: 12 }}>{t(scope === 'past' ? 'noPastTrips' : 'noUpcomingTrips')}</Copy>
      <Copy small muted style={{ marginTop: 6 }}>{t(scope === 'past' ? 'noPastTripsBody' : 'noUpcomingTripsBody')}</Copy>
    </Card>}
    {trips && trips.map((trip) => <TripCard key={trip.id} trip={trip} onPress={() => router.push(`/trip/${trip.id}`)} />)}
  </Page>;
}
