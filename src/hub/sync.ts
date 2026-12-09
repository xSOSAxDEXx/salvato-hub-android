/**
 * Keeps the phone and the hub in step: sends queued pings and swaps place
 * lists. Safe to call often; it does nothing while a send is running, while
 * waiting out a retry delay, or when the phone isn't connected.
 */
import { HUB_DOWN_CHANNEL } from '@/core/hubDown';
import { acknowledge, nextBatch, retryDelayMs } from '@/core/outbox';
import { clearedPairingData, REVOKED_TEXT } from '@/core/pairing';
import { mergePlaces } from '@/core/places';
import { notificationsAllowed, postLocal } from '@/notify/local';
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
  if (err.revoked) return revokedLocally();
  // Every failure (no network, DNS, TLS, Tailscale off, timeout, hub error) keeps the pings queued
  // with their own times; the next flush (app opens, next arrive/leave, the 15-minute background check,
  // "Share my location now") sends them in order.
  useApp.getState().update((s) => ({
    failures: s.failures + 1,
    nextTryAt: Date.now() + retryDelayMs(s.failures + 1),
    lastError: err.message,
    lastErrorCode: err.code,
    lastErrorAt: Date.now(),
  }));
}

/**
 * Forgets the hub on this phone: token, connection, and what belonged to that
 * pairing (queued pings, last fix, inside-places, alert cursor; core/pairing.ts),
 * so none of it reaches a later pairing. Places and tracking stay.
 */
export async function disconnectLocally(reason: string | null = null): Promise<void> {
  // State first (synchronously), so a second caller already sees "not connected".
  useApp.getState().patch({ ...clearedPairingData(), connection: null, lastError: reason });
  await clearToken().catch(() => {});
}

/**
 * The hub answered 401: it no longer knows this phone (revoked or removed).
 * Unpairs and, the first time only, posts "Pair this phone again", since in
 * the background nobody would otherwise notice alerts had stopped.
 */
export async function revokedLocally(): Promise<void> {
  const wasPaired = !!useApp.getState().connection;
  await disconnectLocally(REVOKED_TEXT.reason);
  if (!wasPaired || !(await notificationsAllowed())) return;
  await postLocal({
    id: 'hub-revoked', // one id: a repeat replaces it instead of stacking
    channel: HUB_DOWN_CHANNEL,
    title: REVOKED_TEXT.title,
    body: REVOKED_TEXT.body,
    open: 'connect',
  }).catch(() => {});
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
    if (e instanceof HubError && e.revoked) await revokedLocally();
  }
}
