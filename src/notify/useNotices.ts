import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { useEffect } from 'react';
import { AppState } from 'react-native';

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

/** Starts the 15-minute background check (once), and checks now. */
export async function startNoticeChecks(): Promise<void> {
  await ensureChannels().catch(() => {});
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
  await checkNotices();
}

/**
 * Keeps hub alerts running while the phone is paired: registers the
 * background check, and checks whenever the app comes to the front.
 * Mounted once, in the root layout.
 */
export function useNotices(): void {
  const ready = useHydrated();
  const connected = useApp((s) => !!s.connection);
  useEffect(() => {
    if (!ready || !connected) return;
    void startNoticeChecks();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void checkNotices();
    });
    return () => sub.remove();
  }, [ready, connected]);
}
