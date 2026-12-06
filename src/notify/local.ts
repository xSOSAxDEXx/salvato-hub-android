/**
 * Android notification channels and posting a local notification. Shared by
 * the alerts check (notify/check.ts) and the "pair again" notice
 * (hub/sync.ts), so it imports neither.
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { HUB_DOWN_CHANNEL, HUB_DOWN_CHANNEL_TEXT } from '@/core/hubDown';
import { CHANNELS, NOTICE_KINDS, OLD_CHANNEL_IDS, type TapTarget } from '@/core/notices';

let channelsReady = false;

// eslint's import/namespace can't see these re-exported enums; TypeScript checks them.
/* eslint-disable import/namespace */
const IMPORTANCE = {
  default: Notifications.AndroidImportance.DEFAULT,
  high: Notifications.AndroidImportance.HIGH,
};
const VISIBILITY = {
  private: Notifications.AndroidNotificationVisibility.PRIVATE,
  public: Notifications.AndroidNotificationVisibility.PUBLIC,
};
/* eslint-enable import/namespace */

/** Android channels, one per kind (created once per run; Android keeps them). */
export async function ensureChannels(): Promise<void> {
  if (channelsReady || Platform.OS !== 'android') return;
  for (const kind of NOTICE_KINDS) {
    const c = CHANNELS[kind];
    await Notifications.setNotificationChannelAsync(c.id, {
      name: c.name,
      description: c.description,
      importance: IMPORTANCE[c.importance],
      lockscreenVisibility: c.private ? VISIBILITY.private : VISIBILITY.public,
    });
  }
  await Notifications.setNotificationChannelAsync(HUB_DOWN_CHANNEL, {
    name: HUB_DOWN_CHANNEL_TEXT.name,
    description: HUB_DOWN_CHANNEL_TEXT.description,
    importance: IMPORTANCE.default,
  });
  // The channels these replaced (they showed text on the lock screen). Android won't change an
  // existing channel's lock-screen setting, so they got new ids; drop the old ones if still there.
  const have = new Set(
    (await Notifications.getNotificationChannelsAsync().catch(() => [])).map((c) => c.id),
  );
  for (const id of OLD_CHANNEL_IDS)
    if (have.has(id)) await Notifications.deleteNotificationChannelAsync(id).catch(() => {});
  channelsReady = true;
}

export async function notificationsAllowed(): Promise<boolean> {
  return Notifications.getPermissionsAsync().then(
    (p) => p.granted,
    () => false,
  );
}

/** Puts one notification on screen. `open` is where a tap goes (OPEN_TARGETS, or the pairing screen). */
export async function postLocal(n: {
  id: string;
  channel: string;
  title: string;
  body?: string;
  open?: TapTarget;
}): Promise<void> {
  await ensureChannels();
  await Notifications.scheduleNotificationAsync({
    identifier: n.id,
    content: {
      title: n.title,
      body: n.body || undefined,
      ...(n.open ? { data: { open: n.open } } : {}),
    },
    trigger: Platform.OS === 'android' ? { channelId: n.channel } : null,
  });
}
