import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { BrandHeader, Button, Card, Copy, Notice, Page } from '../../../components/SkyUI';
import { useLanguage } from '../../../localization/LanguageProvider';
import { colors as c } from '../../../theme/colors';
import { checkIn, tripErrorKey } from '../services/trips.api';

const back = (tripId) => () => (router.canGoBack() ? router.back() : router.replace(`/trip/${tripId}`));

// SRS 4.32: the driver scans a passenger's QR ticket; the server decides.
// After each scan the camera pauses until the driver taps "Scan next", so
// one ticket held in view is not submitted again and again.
export default function ScanScreen() {
  const { t } = useLanguage();
  const { tripId } = useLocalSearchParams();
  const id = Array.isArray(tripId) ? tripId[0] : tripId;
  const [permission, requestPermission] = useCameraPermissions();
  const [focused, setFocused] = useState(true);
  const [result, setResult] = useState(null); // { ok, title, body }
  const [checking, setChecking] = useState(false);
  const [cameraFailed, setCameraFailed] = useState(false);
  const locked = useRef(false);

  // The camera runs only while this screen is visible.
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));

  const onScanned = async ({ data }) => {
    if (locked.current) return;
    locked.current = true;
    setChecking(true);
    try {
      const booking = await checkIn(id, { ticket: String(data || '') });
      setResult({ ok: true, title: `${t('checkedIn')} · ${t('seat')} ${booking.seatNumber}`, body: `${booking.passengerName} · ${booking.pickupStop.stopName} → ${booking.dropoffStop.stopName}` });
    } catch (err) {
      const key = tripErrorKey(err);
      setResult({ ok: false, title: key ? t(key) : err.message, body: key && err.status ? err.message : '' });
    } finally {
      setChecking(false);
    }
  };

  const scanNext = () => {
    setResult(null);
    locked.current = false;
  };

  const goBack = back(id);
  const scanning = focused && !result && !checking;

  return <Page>
    <BrandHeader back={goBack} />
    <Copy title>{t('scanTitle')}</Copy>
    <Copy muted style={{ marginTop: 6, marginBottom: 16 }}>{t('scanHint')}</Copy>

    {!permission ? <ActivityIndicator style={{ marginTop: 40 }} size="large" color={c.primary} />
      : !permission.granted ? <Card>
        <Copy>{t(permission.canAskAgain === false ? 'cameraDenied' : 'cameraNeeded')}</Copy>
        {permission.canAskAgain !== false && <Button style={{ marginTop: 14 }} label={t('allowCamera')} onPress={requestPermission} />}
      </Card>
      : cameraFailed ? <Notice error>{t('cameraError')}</Notice>
      : <View style={{ aspectRatio: 1, width: '100%', borderRadius: 24, overflow: 'hidden', backgroundColor: c.black }}>
        {focused && <CameraView style={{ flex: 1 }} facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={scanning ? onScanned : undefined}
          onMountError={() => setCameraFailed(true)} />}
        {checking && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' }}>
          <ActivityIndicator size="large" color={c.white} />
          <Copy style={{ color: c.white, marginTop: 10 }}>{t('checking')}</Copy>
        </View>}
      </View>}

    {result && <View accessibilityLiveRegion="assertive" style={{ marginTop: 16, padding: 18, borderRadius: 20, backgroundColor: result.ok ? c.successSoft : c.errorSoft, gap: 6 }}>
      <Copy style={{ fontFamily: 'Jakarta', fontSize: 19, lineHeight: 28, color: result.ok ? c.success : c.error }}>{result.title}</Copy>
      {!!result.body && <Copy small ltr>{result.body}</Copy>}
    </View>}

    <View style={{ gap: 12, marginTop: 16 }}>
      {result && <Button label={t('scanNext')} onPress={scanNext} />}
      <Button secondary label={t('backToTrip')} onPress={goBack} />
    </View>
  </Page>;
}
