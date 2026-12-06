/**
 * Fetches hub alerts and shows them as local notifications. Runs from the
 * background task (about every 15 minutes, notify/task.ts), when the app
 * comes to the front, after an arrive/leave ping, and from "Check now".
 * Safe to call often: one check at a time, and never throws.
 */
import { HUB_DOWN_CHANNEL, hubDownText, shouldAlertHubDown } from '@/core/hubDown';
import { nextCursor, noticesToShow, type NoticePage } from '@/core/notices';
import { getNotices, HubError } from '@/hub/api';
import { revokedLocally } from '@/hub/sync';
import { getToken } from '@/hub/token';
import { loaded, useApp } from '@/store/app';

import { notificationsAllowed, postLocal } from './local';

export { ensureChannels } from './local';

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
    if (e instanceof HubError && e.revoked) {
      await revokedLocally();
      return { shown: 0, waiting: 0 };
    }
    return hubDown(e instanceof HubError ? e.status : 0);
  }
  const got = page;
  // First fetch (no cursor): take the hub's number, show nothing.
  const fresh = cursor === null ? [] : got.notices.filter((x) => x.n > cursor);
  let shown = 0;
  if (fresh.length) {
    // Notifications off: keep the cursor where it is, so these alerts show once they're allowed again
    // instead of being used up unseen.
    if (!(await notificationsAllowed())) {
      // The hub did answer, so this isn't an outage.
      useApp.getState().update(() => ({ noticesCheckedAt: Date.now(), hubOkAt: Date.now() }));
      return { shown: 0, waiting: fresh.length };
    }
    for (const s of noticesToShow(fresh)) {
      await postLocal(s);
      shown++;
    }
  }
  useApp.getState().update((st) => ({
    noticeCursor: nextCursor(st.noticeCursor, got),
    noticesCheckedAt: Date.now(),
    hubOkAt: Date.now(),
  }));
  return { shown, waiting: 0 };
}

/**
 * A failed check: after a day without alerts from the hub, say so once (core/hubDown.ts).
 * `status` 0 is no answer at all; anything else is an answer that wasn't alerts.
 */
async function hubDown(status: number): Promise<CheckResult> {
  const none = { shown: 0, waiting: 0 };
  const now = Date.now();
  if (!shouldAlertHubDown(useApp.getState(), now)) return none;
  if (!(await notificationsAllowed())) return none;
  await postLocal({ id: `hub-down-${now}`, channel: HUB_DOWN_CHANNEL, ...hubDownText(status) });
  useApp.getState().update(() => ({ hubDownAlertedAt: now }));
  return { shown: 1, waiting: 0 };
}
