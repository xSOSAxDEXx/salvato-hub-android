/**
 * Fetches hub alerts and shows them as local notifications. Runs from the
 * background task (about every 15 minutes, notify/task.ts), when the app
 * comes to the front, after an arrive/leave ping, and from "Check now".
 * Safe to call often: one check at a time, and never throws.
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { CHANNELS, NOTICE_KINDS, nextCursor, noticesToShow, type NoticePage } from '@/core/notices';
import { getNotices, HubError } from '@/hub/api';
import { disconnectLocally } from '@/hub/sync';
import { getToken } from '@/hub/token';
import { loaded, useApp } from '@/store/app';

let channelsReady = false;

/** Android channels, one per kind (created once per run; Android keeps them). */
export async function ensureChannels(): Promise<void> {
  if (channelsReady || Platform.OS !== 'android') return;
  for (const kind of NOTICE_KINDS) {
    await Notifications.setNotificationChannelAsync(kind, {
      name: CHANNELS[kind].name,
      description: CHANNELS[kind].description,
      // eslint's import/namespace can't see this re-exported enum; TypeScript checks it.
      // eslint-disable-next-line import/namespace
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  channelsReady = true;
}

/** shown: alerts put on screen. waiting: new alerts held back because notifications are off. */
export type CheckResult = { shown: number; waiting: number };

let checking: Promise<CheckResult> | null = null;

/** Checks the hub once. */
export function checkNotices(): Promise<CheckResult> {
  checking ??= doCheck()
    .catch(() => ({ shown: 0, waiting: 0 }))
    .finally(() => {
      checking = null;
    });
  return checking;
}

async function doCheck(): Promise<CheckResult> {
  await loaded();
  const conn = useApp.getState().connection;
  const token = conn ? await getToken().catch(() => null) : null;
  if (!conn || !token) return { shown: 0, waiting: 0 };
  const cursor = useApp.getState().noticeCursor;
  let page: NoticePage;
  try {
    page = await getNotices(conn.hubUrl, token, cursor);
  } catch (e) {
    if (e instanceof HubError && e.revoked)
      await disconnectLocally('The hub no longer recognizes this phone. Pair again.');
    return { shown: 0, waiting: 0 };
  }
  const got = page;
  // First fetch (no cursor): take the hub's number, show nothing.
  const fresh = cursor === null ? [] : got.notices.filter((x) => x.n > cursor);
  let shown = 0;
  if (fresh.length) {
    // Notifications off: keep the cursor where it is, so these alerts show once they're allowed again
    // instead of being used up unseen.
    const allowed = await Notifications.getPermissionsAsync().then(
      (p) => p.granted,
      () => false,
    );
    if (!allowed) {
      useApp.getState().update(() => ({ noticesCheckedAt: Date.now() }));
      return { shown: 0, waiting: fresh.length };
    }
    await ensureChannels();
    for (const s of noticesToShow(fresh)) {
      await Notifications.scheduleNotificationAsync({
        identifier: s.id,
        content: { title: s.title, body: s.body || undefined },
        trigger: Platform.OS === 'android' ? { channelId: s.channel } : null,
      });
      shown++;
    }
  }
  useApp.getState().update((st) => ({
    noticeCursor: nextCursor(st.noticeCursor, got),
    noticesCheckedAt: Date.now(),
  }));
  return { shown, waiting: 0 };
}
