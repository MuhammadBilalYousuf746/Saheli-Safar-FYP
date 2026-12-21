import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LanguageProvider, useLanguage } from '../localization/LanguageProvider';
import { DriverProvider, useDriver } from '../features/auth/context/DriverProvider';
import { colors as c } from '../theme/colors';
// Registers the background location task at app start (SRS 4.19 REQ-129).
import '../features/trips/services/location-sharing';

function Routes() {
  const { ready: languageReady } = useLanguage();
  const { ready, session } = useDriver();
  const [loaded, fontError] = useFonts({
    DM_Sans: require('@expo-google-fonts/dm-sans/400Regular/DMSans_400Regular.ttf'),
    DM_Sans_Bold: require('@expo-google-fonts/dm-sans/700Bold/DMSans_700Bold.ttf'),
    Jakarta: require('@expo-google-fonts/plus-jakarta-sans/700Bold/PlusJakartaSans_700Bold.ttf'),
    Urdu: require('@expo-google-fonts/noto-naskh-arabic/400Regular/NotoNaskhArabic_400Regular.ttf'),
  });
  if ((!loaded && !fontError) || !ready || !languageReady) return <View style={{ flex: 1, backgroundColor: c.background, justifyContent: 'center' }}><ActivityIndicator size="large" color={c.primary} /></View>;
  return <><StatusBar style="dark" /><Stack screenOptions={{ headerShown: false, animation: 'none', contentStyle: { backgroundColor: c.background } }}>
    <Stack.Screen name="index" />
    <Stack.Protected guard={!session}><Stack.Screen name="login" /><Stack.Screen name="register" /></Stack.Protected>
    <Stack.Protected guard={!!session}><Stack.Screen name="(driver)" />{['verification', 'trip-details', 'roster', 'qr', 'gps', 'history', 'notifications', 'performance'].map((name) => <Stack.Screen key={name} name={name} />)}<Stack.Screen name="trip/[tripId]" /><Stack.Screen name="scan/[tripId]" /></Stack.Protected>
  </Stack></>;
}
export default function RootLayout() { return <SafeAreaProvider><LanguageProvider><DriverProvider><Routes /></DriverProvider></LanguageProvider></SafeAreaProvider>; }
