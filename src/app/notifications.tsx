import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';

import { checkNotices } from '@/notify/check';
import { startNoticeChecks } from '@/notify/useNotices';
import { useApp } from '@/store/app';
import { Body, Button, Card, Row, Screen, whenText } from '@/ui/kit';

type Access = 'granted' | 'ask' | 'blocked';

/**
 * Hub alerts on this phone: permission, the background check, and where
 * to choose which alerts (the hub's Settings → Notifications, per person).
 */
export default function NotificationsScreen() {
  const connection = useApp((s) => s.connection);
  const checkedAt = useApp((s) => s.noticesCheckedAt);
  const [access, setAccess] = useState<Access | null>(null);
  const [background, setBackground] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(() => {
    Notifications.getPermissionsAsync().then(
      (p) => setAccess(p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'blocked'),
      () => setAccess('ask'),
    );
    BackgroundTask.getStatusAsync().then(
      (s) => setBackground(s === BackgroundTask.BackgroundTaskStatus.Available),
      () => setBackground(false),
    );
  }, []);
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);

  const allow = async () => {
    const p = await Notifications.requestPermissionsAsync().catch(() => null);
    refresh();
    if (p?.granted) {
      setNote('Alerts are on.');
      void startNoticeChecks();
    } else setNote('Android said no. Open settings to allow notifications.');
  };

  const checkNow = async () => {
    setBusy(true);
    setNote(null);
    try {
      const { shown, waiting } = await checkNotices();
      setNote(
        waiting
          ? `${waiting} alert${waiting === 1 ? ' is' : 's are'} waiting. Allow notifications to see ${waiting === 1 ? 'it' : 'them'}.`
          : shown
            ? `${shown} new alert${shown === 1 ? '' : 's'}.`
            : 'Nothing new.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card title="This phone">
        {access === 'granted' ? (
          <Body tone="good">Notifications are allowed.</Body>
        ) : access === 'blocked' ? (
          <Body tone="danger">
            Notifications are turned off for Salvato Hub in Android settings.
          </Body>
        ) : (
          <Body>Allow notifications so the hub can alert you.</Body>
        )}
        {access === 'ask' ? (
          <Button label="Allow notifications" onPress={() => void allow()} />
        ) : null}
        {access === 'blocked' ? (
          <Button label="Open app settings" onPress={() => Linking.openSettings()} />
        ) : null}
        {background === false ? (
          <Body tone="danger">
            Android is limiting background work for this app, so alerts come only when you open it.
            Set the app’s battery use to “Unrestricted”.
          </Body>
        ) : (
          <Body muted>
            The app checks the hub about every 15 minutes, longer when the phone is idle. Alerts can
            arrive a few minutes after the fact.
          </Body>
        )}
      </Card>

      <Card title="Hub alerts">
        {connection ? (
          <>
            <Body muted>Last checked {whenText(checkedAt)}.</Body>
            <Row>
              <Button label="Check now" busy={busy} onPress={() => void checkNow()} />
              <Button
                label="Choose alerts"
                kind="plain"
                onPress={() => router.navigate({ pathname: '/', params: { open: 'notify' } })}
              />
            </Row>
            <Body muted>
              Choose alerts opens the hub at Settings → Notifications. Each kind can also be
              silenced in Android settings for the app.
            </Body>
          </>
        ) : (
          <>
            <Body muted>Connect to the hub first.</Body>
            <Button label="Connect" onPress={() => router.push('/connect')} />
          </>
        )}
      </Card>

      {note ? <Body muted>{note}</Body> : null}
      <Body muted>
        No push service: alerts are fetched from your hub over Tailscale. Arrive/leave uses the
        phone’s location services (Android’s geofencing).
      </Body>
    </Screen>
  );
}
