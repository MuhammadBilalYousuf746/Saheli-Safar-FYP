import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Copy, Row } from '../../../components/SkyUI';
import { useLanguage } from '../../../localization/LanguageProvider';
import { colors as c } from '../../../theme/colors';
import { getSharingState, startSharing, subscribeSharing } from '../services/location-sharing';

export function useSharingState() {
  const [sharing, setSharing] = useState(getSharingState);
  useEffect(() => subscribeSharing(setSharing), []);
  return sharing;
}

const ERROR_KEYS = { denied: 'locationDenied', gpsOff: 'gpsOff', noFix: 'noFix', offline: 'offline', server: 'sendFailed', tripEnded: 'sharingStopped', notAllowed: 'sharingStopped', session: 'expired' };

// SRS 4.19: shows the driver whether her location is reaching passengers,
// and why not (REQ-133).
export default function LocationSharingCard({ tripId, sharing }) {
  const { t } = useLanguage();
  // Clock for "last sent N seconds ago", refreshed every 5 seconds.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);

  const mine = sharing.tripId === tripId;
  const active = mine && sharing.status === 'sharing';
  const problem = mine ? ERROR_KEYS[sharing.error] : null;
  const blocked = !mine || ['denied', 'gps-off', 'stopped', 'error'].includes(sharing.status);
  const secondsAgo = sharing.lastSentAt ? Math.max(0, Math.round((Math.max(now, sharing.lastSentAt) - sharing.lastSentAt) / 1000)) : null;
  const color = active && !problem ? c.success : problem ? c.error : c.warning;

  return <Card style={{ borderColor: color }}>
    <Row>
      <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: color }} />
      <Copy style={{ fontFamily: 'DM_Sans_Bold', flex: 1 }}>{t('liveLocation')}</Copy>
    </Row>
    <Copy small style={{ marginTop: 8 }}>
      {mine && sharing.status === 'starting' ? t('sharingStarting') : active ? t('sharingOn') : t('sharingStopped')}
    </Copy>
    {active && <Copy small muted>{sharing.mode === 'background' ? t('sharingBackground') : t('sharingForegroundOnly')}</Copy>}
    {active && <Copy small muted>{secondsAgo === null ? t('notSentYet') : `${t('lastSent')}: ${secondsAgo} ${t('secondsAgo')}`}</Copy>}
    {!!problem && <Copy small style={{ color: c.error, marginTop: 6 }}>{t(problem)}</Copy>}
    {blocked && <Button secondary style={{ marginTop: 12 }} label={t('shareAgain')} onPress={() => startSharing(tripId)} />}
  </Card>;
}
