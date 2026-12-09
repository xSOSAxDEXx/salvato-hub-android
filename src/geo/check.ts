/**
 * The background check, about every 15 minutes (notify/task.ts), and only
 * when the phone has a network (WorkManager waits for one, so it also runs
 * soon after the network comes back). In order:
 *  1. places from the hub (a change is registered straight away),
 *  2. Android still watching them (restart, update, location off and on),
 *  3. anything queued is sent, oldest first,
 *  4. the heartbeat (at most hourly unless something changed),
 *  5. hub alerts.
 * Each step is independent: one failing doesn't stop the rest. Never throws.
 */
import { sendHeartbeat } from '@/hub/heartbeat';
import { flushOutbox, syncPlaces } from '@/hub/sync';
import { checkNotices } from '@/notify/check';
import { loaded, useApp } from '@/store/app';

import { ensureGeofences } from './ensure';

const step = (p: Promise<unknown>) => p.catch(() => {});

export async function backgroundCheck(): Promise<void> {
  await loaded();
  useApp.getState().patch({ lastCheckAt: Date.now() });
  const connected = !!useApp.getState().connection;
  if (connected) await step(syncPlaces());
  await step(ensureGeofences());
  if (!connected) return;
  // Forced: this runs at most every 15 minutes anyway, and right after the network is back the
  // retry wait (up to 30 minutes) would only hold the pings longer.
  await step(flushOutbox(true));
  await step(sendHeartbeat());
  await step(checkNotices());
}
