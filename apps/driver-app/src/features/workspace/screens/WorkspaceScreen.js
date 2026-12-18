import React from 'react';
import { ActivityIndicator, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { BrandHeader, Button, Card, Copy, MenuItem, Notice, Page, Row, Section } from '../../../components/SkyUI';
import DriveArtwork from '../../../components/DriveArtwork';
import DriveIcon from '../../../components/DriveIcon';
import { useLanguage } from '../../../localization/LanguageProvider';
import { useDriver } from '../../auth/context/DriverProvider';
import { colors as c } from '../../../theme/colors';

const statusColors = { pending: [c.warning, c.warningSoft], approved: [c.success, c.successSoft], rejected: [c.error, c.errorSoft], unknown: [c.primary, c.primarySoft] };
const statusCopy = { pending: ['pendingTitle', 'pendingBody'], approved: ['approvedTitle', 'approvedBody'], rejected: ['rejectedTitle', 'rejectedBody'], unknown: ['unknown', 'unknownBody'] };
export function VerificationCard({ driver, full = false }) {
  const { t, language } = useLanguage();
  const status = Object.hasOwn(statusCopy, driver.verificationStatus) ? driver.verificationStatus : 'unknown';
  const [color, backgroundColor] = statusColors[status];
  return <Card>
    <Row style={{ justifyContent: 'space-between', marginBottom: 14 }}><View style={{ flex: 1 }}><Copy small muted>{t('verification')}</Copy><Copy style={{ color, fontFamily: 'DM_Sans_Bold' }}>{t(status)}</Copy></View><View style={{ padding: 11, borderRadius: 16, backgroundColor }}><DriveIcon name="verification" color={color} size={25} /></View></Row>
    <Copy style={{ fontSize: 19, fontFamily: 'Jakarta', lineHeight: 29 }}>{t(statusCopy[status][0])}</Copy><Copy muted small style={{ marginTop: 8 }}>{t(statusCopy[status][1])}</Copy>
    {full && driver.rejectionReason && status === 'rejected' && <Notice error>{t('reason')}: {driver.rejectionReason}</Notice>}
    {full && driver.verifiedAt && <Copy small muted style={{ marginTop: 12 }}>{t('reviewed')}: {new Date(driver.verifiedAt).toLocaleDateString(language === 'ur' ? 'ur-PK' : 'en-PK')}</Copy>}
    {!full && <MenuItem icon="verification" label={t('verification')} onPress={() => router.push('/verification')} />}
  </Card>;
}
export const maskIdentifier = (value) => value ? `•••• ${String(value).slice(-4)}` : null;

export default function WorkspaceScreen({ screen = 'home', secondary = false }) {
  const { t } = useLanguage();
  const { driver, error, refreshing, refresh, logout } = useDriver();
  const go = (path) => () => router.push(path);
  const labels = { home: 'home', trips: 'assigned', vehicle: 'vehicle', profile: 'profile', verification: 'verification', 'trip-details': 'details' };
  const item = (key, icon = key, path = `/${key}`) => <MenuItem key={key} icon={icon} label={t(key)} onPress={go(path)} />;
  const detail = (key, value, ltr = false) => <View key={key} style={{ paddingVertical: 10, borderBottomWidth: 1, borderColor: c.border }}><Copy muted small>{t(key)}</Copy><Copy ltr={ltr}>{value || t('notProvided')}</Copy></View>;
  if (!driver) return <Page><BrandHeader /><Copy title>{t(labels[screen] || screen)}</Copy>{error ? <><Notice error>{t(error)}</Notice><Button label={t('retry')} onPress={refresh} busy={refreshing} /><Button style={{ marginTop: 12 }} secondary label={t('logout')} onPress={logout} /></> : <ActivityIndicator style={{ marginTop: 60 }} size="large" color={c.primary} />}</Page>;
  const vehicle = driver.vehicleRecord || driver.vehicle;
  return <Page refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={c.primary} colors={[c.primary]} />}>
    <BrandHeader back={secondary ? () => router.canGoBack() ? router.back() : router.replace('/home') : undefined} />
    {!!error && <Notice error>{t(error)}</Notice>}
    {screen === 'home' ? <>
      <Copy small muted>{t('greeting')}</Copy><Row style={{ justifyContent: 'space-between', marginTop: 6 }}><View style={{ flex: 1 }}><Copy title>{driver.fullName}</Copy><Copy muted>{t('homeBody')}</Copy></View></Row>
      <View style={{ backgroundColor: c.primarySoft, borderRadius: 26, marginVertical: 22, overflow: 'hidden' }}><DriveArtwork compact /><View style={{ paddingHorizontal: 20, paddingBottom: 18 }}><Copy style={{ fontFamily: 'Jakarta', fontSize: 18 }}>{t('scheduleNote')}</Copy><Copy muted small style={{ marginTop: 6 }}>{t('scheduleBody')}</Copy></View></View>
      <VerificationCard driver={driver} />
      <Section>{t('assigned')}</Section><Card><Copy style={{ fontFamily: 'Jakarta', fontSize: 19 }}>{t('noTrips')}</Copy><Copy small muted style={{ marginTop: 7, marginBottom: 14 }}>{t('noTripsBody')}</Copy><Button secondary label={t('assigned')} onPress={go('/trips')} /></Card>
      <Section>{t('quick')}</Section><Card>{item('vehicle', 'vehicle', '/vehicle')}{item('history')}{item('notifications')}{item('performance')}</Card>
    </> : screen === 'verification' ? <>
      <Copy title>{t('verification')}</Copy><DriveArtwork variant="review" status={driver.verificationStatus} /><VerificationCard driver={driver} full /><Button label={t('refresh')} busy={refreshing} onPress={refresh} />
    </> : screen === 'profile' ? <>
      <Row style={{ marginBottom: 20 }}><View style={{ width: 64, height: 64, borderRadius: 22, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}><DriveIcon name="profile" size={34} /></View><View style={{ flex: 1 }}><Copy title>{t('profile')}</Copy><Copy muted>{driver.fullName}</Copy></View></Row>
      <VerificationCard driver={driver} /><Section>{t('account')}</Section><Card>{detail('name', driver.fullName)}{detail('email', driver.email, true)}{detail('phone', driver.phone, true)}{detail('accountStatus', driver.status === 'active' ? t('active') : t('unknown'))}</Card>
      <Section>{t('identity')}</Section><Card>{detail('cnic', maskIdentifier(driver.cnic), true)}{detail('license', maskIdentifier(driver.licenseNumber), true)}</Card><Notice>{t('readOnly')}</Notice><Card>{item('notifications')}{item('history')}{item('performance')}</Card><Button secondary label={t('logout')} onPress={logout} />
    </> : screen === 'vehicle' ? <>
      <Copy title>{t('vehicle')}</Copy><DriveArtwork compact />{vehicle ? <Card><Copy title style={{ fontSize: 23 }}>{vehicle.make} {vehicle.model}</Copy><View style={{ backgroundColor: c.primarySoft, padding: 14, borderRadius: 14, marginVertical: 15 }}><Copy ltr style={{ textAlign: 'center', color: c.primary, fontFamily: 'DM_Sans_Bold', fontSize: 21 }}>{vehicle.plateNumber}</Copy></View>{detail('type', ['suzuki', 'hiace', 'coaster'].includes(vehicle.type) ? t(vehicle.type) : t('notProvided'))}{detail('seatingCapacity', Number.isSafeInteger(vehicle.seatingCapacity) ? `${vehicle.seatingCapacity}` : t('notProvided'), true)}{detail('color', vehicle.color)}{detail('year', String(vehicle.year), true)}{detail('verification', t(vehicle.verificationStatus || 'unknown'))}{vehicle.rejectionReason && <Notice error>{t('reason')}: {vehicle.rejectionReason}</Notice>}</Card> : <Notice>{t('noVehicle')}</Notice>}<Notice>{t('vehicleReview')}</Notice><Copy small muted>{t('readOnly')}</Copy><MenuItem icon="verification" label={t('verification')} onPress={go('/verification')} />
    </> : screen === 'trips' ? <>
      <Copy title>{t('assigned')}</Copy><EmptyState title="noTrips" body="noTripsBody" /><Card>{item('details', 'trips', '/trip-details')}{item('roster')}{item('qr')}{item('gps')}{item('history')}</Card>
    </> : <>
      <Copy title>{t(screen === 'trip-details' ? 'details' : screen)}</Copy><EmptyState title={screen === 'gps' ? 'off' : screen === 'trip-details' ? 'details' : screen} body={`${screen === 'trip-details' ? 'details' : screen}Body`} review={screen === 'qr'} />
      {screen === 'trip-details' && <Card><Copy small>{t('lifecycle')}</Copy><Notice>{t('noControls')}</Notice>{item('roster')}{item('qr')}{item('gps')}</Card>}
    </>}
  </Page>;
}
export function EmptyState({ title, body, review = false }) {
  const { t } = useLanguage();
  return <View style={{ marginVertical: 18 }}><DriveArtwork variant={review ? 'review' : 'journey'} /><View style={{ alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: c.warningSoft, marginTop: 10 }}><Copy small style={{ color: c.warning }}>{t('future')}</Copy></View><Copy title style={{ fontSize: 23, marginTop: 15 }}>{t(title)}</Copy><Copy muted style={{ marginTop: 10, marginBottom: 16 }}>{t(body)}</Copy></View>;
}
