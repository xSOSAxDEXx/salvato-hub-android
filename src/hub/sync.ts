/**
 * Keeps the phone and the hub in step: sends queued pings and swaps place
 * lists. Safe to call often; it does nothing while a send is running, while
 * waiting out a retry delay, or when the phone isn't connected.
 */
import { acknowledge, nextBatch, retryDelayMs } from '@/core/outbox';
import { mergePlaces } from '@/core/places';
import { loaded, useApp } from '@/store/app';

import { getPlaces, HubError, putPlaces, sendPings } from './api';
import { clearToken, getToken } from './token';

let sending: Promise<void> | null = null;

/** Sends what's waiting, oldest first. `force` skips the retry wait (a tap on "Send now"). */
export function flushOutbox(force = false): Promise<void> {
  sending ??= doFlush(force).finally(() => {
    sending = null;
  });
  return sending;
}

async function doFlush(force: boolean): Promise<void> {
  await loaded();
  const conn = useApp.getState().connection;
  if (!conn) return;
  if (!force && Date.now() < useApp.getState().nextTryAt) return;
  const token = await getToken().catch(() => null);
  if (!token) return;
  for (let round = 0; round < 20; round++) {
    const batch = nextBatch(useApp.getState().outbox, Date.now());
    if (!batch.length) return;
    try {
      await sendPings(conn.hubUrl, token, batch);
      // A 2xx answer settles the whole batch: the hub stores repeats as
      // already seen and refuses malformed pings for good, so neither is
      // worth sending again.
      useApp.getState().update((s) => ({
        outbox: acknowledge(
          s.outbox,
          batch.map((p) => p.id),
        ),
        failures: 0,
        nextTryAt: 0,
        lastSentAt: Date.now(),
        lastError: null,
      }));
    } catch (e) {
      await failed(e);
      return;
    }
  }
}

async function failed(e: unknown) {
  const err = e instanceof HubError ? e : new HubError(String(e), 0);
  if (err.revoked) await disconnectLocally('The hub no longer recognizes this phone. Pair again.');
  useApp.getState().update((s) => ({
    failures: s.failures + 1,
    nextTryAt: Date.now() + retryDelayMs(s.failures + 1),
    lastError: err.message,
  }));
}

/** Forgets the hub on this phone (token and connection); places and tracking stay. */
export async function disconnectLocally(reason: string | null = null): Promise<void> {
  await clearToken().catch(() => {});
  useApp.getState().patch({ connection: null, lastError: reason, failures: 0, nextTryAt: 0 });
}

/** Swaps place lists with the hub; the newer edit of each place wins. */
export async function syncPlaces(): Promise<void> {
  await loaded();
  const conn = useApp.getState().connection;
  const token = conn ? await getToken().catch(() => null) : null;
  if (!conn || !token) return;
  try {
    const remote = await getPlaces(conn.hubUrl, token);
    const merged = mergePlaces(useApp.getState().places, remote, Date.now());
    let saved: typeof remote;
    try {
      saved = await putPlaces(conn.hubUrl, token, merged);
    } catch (e) {
      // Only parents' phones may change places: take the hub's list and drop local edits.
      if (!(e instanceof HubError && e.forbidden)) throw e;
      useApp.getState().patch({
        places: remote,
        placesSyncedAt: Date.now(),
        lastError: 'Only a parent can change places. Showing the family list.',
      });
      return;
    }
    useApp.getState().update((s) => ({
      // Edits made while this ran are kept.
      places: mergePlaces(s.places, saved, Date.now()),
      placesSyncedAt: Date.now(),
    }));
  } catch (e) {
    if (e instanceof HubError && e.revoked)
      await disconnectLocally('The hub no longer recognizes this phone. Pair again.');
  }
}
