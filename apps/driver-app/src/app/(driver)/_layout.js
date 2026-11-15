import React from 'react';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DriveIcon from '../../components/DriveIcon';
import { useLanguage } from '../../localization/LanguageProvider';
import { colors as c } from '../../theme/colors';
export default function DriverTabs() {
  const { t, rtl } = useLanguage();
  const insets = useSafeAreaInsets();
  return <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: c.primary, tabBarInactiveTintColor: c.textSecondary, tabBarStyle: { backgroundColor: c.white, borderTopColor: c.border, height: 66 + Math.max(8, insets.bottom), paddingTop: 7, paddingBottom: Math.max(8, insets.bottom) }, tabBarLabelStyle: { fontFamily: rtl ? 'Urdu' : 'DM_Sans', fontSize: rtl ? 14 : 12, lineHeight: 24 }, sceneStyle: { backgroundColor: c.background } }}>
    {['home', 'trips', 'vehicle', 'profile'].map((name) => <Tabs.Screen key={name} name={name} options={{ title: t(name === 'vehicle' ? 'myVehicle' : name), tabBarIcon: ({ color }) => <DriveIcon name={name} color={color} /> }} />)}
  </Tabs>;
}
