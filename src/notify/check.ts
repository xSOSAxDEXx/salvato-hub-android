/**
 * Fetches hub alerts and shows them as local notifications. Runs from the
 * background task (about every 15 minutes, notify/task.ts), when the app
 * comes to the front, after an arrive/leave ping, and from "Check now".
 * Safe to call often: one check at a time, and never throws.
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { HUB_DOWN_CHANNEL, HUB_DOWN_TEXT, shouldAlertHubDown } from '@/core/hubDown';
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
  await Notifications.setNotificationChannelAsync(HUB_DOWN_CHANNEL, {
    name: HUB_DOWN_TEXT.name,
    description: HUB_DOWN_TEXT.description,
    // eslint-disable-next-line import/namespace
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  channelsReady = true;
}

let checking: Promise<number> | null = null;

/** Checks the hub once. Resolves with how many alerts were shown. */
export function checkNotices(): Promise<number> {
  checking ??= doCheck()
    .catch(() => 0)
    .finally(() => {
      checking = null;
    });
  return checking;
}

async function doCheck(): Promise<number> {
  await loaded();
  const conn = useApp.getState().connection;
  const token = conn ? await getToken().catch(() => null) : null;
  if (!conn || !token) return 0;
  const cursor = useApp.getState().noticeCursor;
  let page: NoticePage;
  try {
    page = await getNotices(conn.hubUrl, token, cursor);
  } catch (e) {
    if (e instanceof HubError && e.revoked) {
      await disconnectLocally('The hub no longer recognizes this phone. Pair again.');
      return 0;
    }
    return hubDown();
  }
  const got = page;
  // First fetch (no cursor): take the hub's number, show nothing.
  const fresh = cursor === null ? [] : got.notices.filter((x) => x.n > cursor);
  let shown = 0;
  if (fresh.length && (await Notifications.getPermissionsAsync()).granted) {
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
    hubOkAt: Date.now(),
  }));
  return shown;
}

/** A failed check: after a day without the hub, say so once (core/hubDown.ts). */
async function hubDown(): Promise<number> {
  const now = Date.now();
  if (!shouldAlertHubDown(useApp.getState(), now)) return 0;
  if (!(await Notifications.getPermissionsAsync()).granted) return 0;
  await ensureChannels();
  await Notifications.scheduleNotificationAsync({
    identifier: `hub-down-${now}`,
    content: { title: HUB_DOWN_TEXT.title, body: HUB_DOWN_TEXT.body },
    trigger: Platform.OS === 'android' ? { channelId: HUB_DOWN_CHANNEL } : null,
  });
  useApp.getState().update(() => ({ hubDownAlertedAt: now }));
  return 1;
}
