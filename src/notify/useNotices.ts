import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { tapTarget } from '@/core/notices';
import { useHydrated } from '@/geo/useGeofencing';
import { useApp } from '@/store/app';

import { checkNotices, ensureChannels } from './check';
import { NOTICE_TASK } from './task';

// Alerts that arrive while the app is open still show as a banner.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Registers the 15-minute background check (geo/check.ts) once; it survives restarts. */
export async function startBackgroundCheck(): Promise<void> {
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (
      status === BackgroundTask.BackgroundTaskStatus.Available &&
      !(await TaskManager.isTaskRegisteredAsync(NOTICE_TASK))
    )
      await BackgroundTask.registerTaskAsync(NOTICE_TASK, { minimumInterval: 15 });
  } catch {
    // Background work restricted on this phone: alerts still come when the app opens.
  }
}

/** Starts the background check, and checks for alerts now. */
export async function startNoticeChecks(): Promise<void> {
  await ensureChannels().catch(() => {});
  await startBackgroundCheck();
  await checkNotices();
}

/**
 * Keeps hub alerts running while the phone is paired: registers the
 * background check, and checks whenever the app comes to the front. The
 * background check is registered for tracking alone too (it keeps the places
 * registered with Android even before the phone is paired).
 * Mounted once, in the root layout.
 */
export function useNotices(): void {
  const ready = useHydrated();
  const connected = useApp((s) => !!s.connection);
  const tracking = useApp((s) => s.tracking);
  useEffect(() => {
    if (ready && tracking && !connected) void startBackgroundCheck();
  }, [ready, tracking, connected]);
  useEffect(() => {
    if (!ready || !connected) return;
    void startNoticeChecks();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void checkNotices();
    });
    return () => sub.remove();
  }, [ready, connected]);
}

/**
 * A tap on an alert opens the hub at the page it's about (or the pairing
 * screen for "Pair this phone again"). Only whitelisted targets are used
 * (core/notices.ts tapTarget); anything else just opens the app. Hub pages go
 * through the home screen's `open` param, which sets the page's #hash.
 * Mounted once, in the root layout.
 */
export function useNotificationTaps(): void {
  const ready = useHydrated();
  useEffect(() => {
    if (!ready) return;
    const go = (r: Notifications.NotificationResponse | null) => {
      const to = tapTarget(r?.notification.request.content.data);
      if (!to) return;
      if (to === 'connect') router.push('/connect');
      else if (useApp.getState().connection)
        router.navigate({ pathname: '/', params: { open: to } });
    };
    // The tap that started the app (it was closed), then taps while it runs.
    Notifications.getLastNotificationResponseAsync().then(
      (r) => {
        go(r);
        if (r) void Notifications.clearLastNotificationResponseAsync().catch(() => {});
      },
      () => {},
    );
    const sub = Notifications.addNotificationResponseReceivedListener(go);
    return () => sub.remove();
  }, [ready]);
}
