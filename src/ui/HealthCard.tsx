import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Text, View } from 'react-native';

import { healthItems, type HealthFix, type NativeReadings } from '@/core/health';
import {
  deviceReadings,
  openAppDetails,
  openBatteryOptimization,
  openNotificationSettings,
} from '@/geo/device';
import { ensureGeofences } from '@/geo/ensure';
import { getLocationAccess, type LocationAccess } from '@/geo/native';
import { sendHeartbeat } from '@/hub/heartbeat';
import { notificationsAllowed } from '@/notify/local';
import { livePlaces, useApp } from '@/store/app';

import { Body, Button, Card, useColors, whenText } from './kit';

const FIX_LABEL: Record<Exclude<HealthFix, null>, string> = {
  location: 'Open location permission',
  battery: 'Allow in the background',
  notifications: 'Open notification settings',
  appDetails: 'Open app info (Battery)',
};

function openFix(fix: Exclude<HealthFix, null>) {
  const ok =
    fix === 'battery'
      ? openBatteryOptimization()
      : fix === 'notifications'
        ? openNotificationSettings()
        : fix === 'appDetails'
          ? openAppDetails()
          : false;
  // location permission lives in App info → Permissions; also the fallback for the others
  if (!ok) void Linking.openSettings();
}

/**
 * "Location health": each thing that has to be right for arrive and leave to
 * reach the hub, with a one-tap link to the setting that fixes it, and when
 * things last happened. Re-read whenever the app comes back from settings.
 */
export function HealthCard() {
  const c = useColors();
  const tracking = useApp((s) => s.tracking);
  const placeCount = useApp((s) => livePlaces(s.places).length);
  const reg = useApp((s) => s.geoReg);
  const lostAt = useApp((s) => s.geoLostAt);
  const lastEventAt = useApp((s) => s.lastEventAt);
  const lastSentAt = useApp((s) => s.lastSentAt);
  const queue = useApp((s) => s.outbox.length);
  const lastError = useApp((s) => s.lastError);
  const lastErrorAt = useApp((s) => s.lastErrorAt);
  const lastCheckAt = useApp((s) => s.lastCheckAt);
  const heartbeatAt = useApp((s) => s.heartbeatAt);

  const [access, setAccess] = useState<LocationAccess | null>(null);
  const [notifications, setNotifications] = useState<boolean | null>(null);
  const [readings, setReadings] = useState<NativeReadings | null>(() => deviceReadings());

  // Permissions are read asynchronously; the native readings are instant.
  const refreshAsync = useCallback(() => {
    getLocationAccess().then(setAccess, () => setAccess(null));
    notificationsAllowed().then(setNotifications, () => setNotifications(null));
  }, []);
  useEffect(() => {
    refreshAsync();
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') return;
      setReadings(deviceReadings());
      refreshAsync();
      // back from a settings page: register again if that fixed it, and tell the hub
      void ensureGeofences().then(() => sendHeartbeat());
    });
    return () => sub.remove();
  }, [refreshAsync]);

  const items = healthItems({ tracking, placeCount, access, notifications, readings, reg, lostAt });
  const restored = readings?.native.restoreAt;

  return (
    <Card title="Location health">
      {items.map((it) => (
        <View key={it.key} style={{ gap: 4, paddingVertical: 4 }}>
          <Text
            style={{
              fontSize: 16,
              fontWeight: '600',
              color: it.ok === false ? c.danger : c.text,
            }}>
            {it.ok === true ? '✓ ' : it.ok === false ? '✗ ' : '? '}
            {it.label}
          </Text>
          <Body muted>{it.detail}</Body>
          {it.fix && it.ok !== true ? (
            <Button label={FIX_LABEL[it.fix]} kind="plain" onPress={() => openFix(it.fix!)} />
          ) : null}
        </View>
      ))}
      <Body muted>
        Last arrive/leave from Android: {whenText(lastEventAt)}. Last sent to the hub:{' '}
        {whenText(lastSentAt)}. Waiting to send: {queue}.
      </Body>
      <Body muted>
        Places registered: {whenText(reg?.at)}
        {restored ? ` (after a restart: ${whenText(restored)})` : ''}. Background check:{' '}
        {whenText(lastCheckAt)}. Hub told: {whenText(heartbeatAt)}.
      </Body>
      {lastError && lastErrorAt ? (
        <Body muted>
          Last problem ({whenText(lastErrorAt)}): {lastError}
        </Body>
      ) : null}
    </Card>
  );
}
