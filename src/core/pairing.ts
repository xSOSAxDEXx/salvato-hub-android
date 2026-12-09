/**
 * What a phone forgets when it stops being paired, or is paired again.
 * Queued pings, the last fix and "which places am I inside" belong to the
 * person the phone was paired as; sent to a later pairing (maybe someone
 * else, since a pairing always gets a new device id) they would put that
 * person in the wrong place. Places and the tracking switch are the
 * phone's own settings and stay. Pure, so it's tested.
 */
import { EMPTY_GEO_STATE, type GeoState, type Ping } from './engine';
import type { ErrorCode } from './health';

export type PairingData = {
  outbox: Ping[];
  lastFix: null;
  geo: GeoState;
  failures: number;
  nextTryAt: number;
  lastSentAt: number | null;
  noticeCursor: number | null;
  noticesCheckedAt: number | null;
  hubOkAt: number | null;
  hubDownAlertedAt: number | null;
  lastErrorCode: ErrorCode | null;
  lastErrorAt: number | null;
  heartbeatAt: number | null;
  heartbeatDigest: string | null;
};

/** The fields to reset on disconnect, on a revoked token, and on every new pairing. */
export function clearedPairingData(): PairingData {
  return {
    outbox: [],
    lastFix: null,
    geo: EMPTY_GEO_STATE,
    failures: 0,
    nextTryAt: 0,
    lastSentAt: null,
    // a new pairing (maybe for someone else) starts its alerts fresh, and an old
    // "hub last answered" time mustn't raise a hub-down alert for the new one
    noticeCursor: null,
    noticesCheckedAt: null,
    hubOkAt: null,
    hubDownAlertedAt: null,
    // the new pairing hears this phone's health straight away
    lastErrorCode: null,
    lastErrorAt: null,
    heartbeatAt: null,
    heartbeatDigest: null,
  };
}

/** The local notification when the hub stops recognizing this phone (shown once per unpairing). */
export const REVOKED_TEXT = {
  reason: 'The hub no longer recognizes this phone. Pair again.',
  title: 'Pair this phone again',
  body: 'The hub no longer recognizes this phone, so alerts and arrive/leave have stopped. Open the app to pair it again.',
};
