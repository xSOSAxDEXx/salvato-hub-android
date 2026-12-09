/**
 * Talking to the Salvato Home Hub. The endpoints are described in
 * docs/hub-api.md; the hub side is built to match.
 *
 * Every request carries the device token as a Bearer header, the hub's
 * `X-Hub: 1` header (its CSRF guard) and `X-App-Version` (shown on the hub's
 * device list, so an out-of-date phone is easy to spot). Nothing else
 * identifies the phone.
 */
import Constants from 'expo-constants';

import type { Ping } from '@/core/engine';
import { errorCode, type ErrorCode, type HeartbeatBody } from '@/core/health';
import { cleanPairReply } from '@/core/hubUrl';
import { cleanNoticePage, noticesQuery, type NoticePage } from '@/core/notices';
import { cleanPlace, type Place } from '@/core/places';

export class HubError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when the hub couldn't be reached. */
    readonly status: number,
    kind?: 'timeout' | 'stalled' | 'bad_reply',
  ) {
    super(message);
    this.code = errorCode(status, kind);
  }
  /**
   * A short code for the heartbeat (core/health.ts). A failed DNS lookup, a TLS error, Tailscale
   * off and no signal all look the same from here ('unreachable'): React Native's fetch says only
   * "Network request failed". All of them are queued and retried the same way.
   */
  readonly code: ErrorCode;
  /** The hub no longer knows this phone (revoked or removed). */
  get revoked() {
    return this.status === 401;
  }
  /** Allowed in, but not for this (e.g. a kid's phone changing places). */
  get forbidden() {
    return this.status === 403;
  }
}

const TIMEOUT_MS = 15_000;
const APP_VERSION = Constants.expoConfig?.version ?? '0';

async function request<T>(
  hubUrl: string,
  path: string,
  init: { method?: string; body?: unknown; token?: string | null } = {},
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${hubUrl}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        'X-Hub': '1',
        'X-App-Version': APP_VERSION,
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: ctrl.signal,
      credentials: 'omit',
    });
  } catch {
    clearTimeout(timer);
    if (ctrl.signal.aborted) throw new HubError('The hub took too long to answer.', 0, 'timeout');
    throw new HubError('Could not reach the hub. Is Tailscale on?', 0);
  }
  // The timeout also covers reading the body: a hub that sends headers and then stalls would otherwise hang
  // this call forever, and with it every later check and ping flush in this process (they run one at a time).
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Some answers have no body; a stalled one is cut off by the timer.
    if (ctrl.signal.aborted) {
      throw new HubError('The hub stopped answering. Try again in a minute.', 0, 'stalled');
    }
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `The hub answered ${res.status}.`;
    throw new HubError(msg, res.status);
  }
  return data as T;
}

export type PairResult = { deviceId: string; token: string; person: string };

/** Trades a one-time code from the hub (Settings → Devices → Pair a phone) for a device token. */
export async function pair(hubUrl: string, code: string, deviceName: string): Promise<PairResult> {
  const r = await request<unknown>(hubUrl, '/api/location/pair', {
    method: 'POST',
    body: {
      code,
      deviceName,
      platform: 'android',
      app: 'salvato-hub-android',
      version: APP_VERSION,
    },
  });
  const clean = cleanPairReply(r);
  if (!clean) throw new HubError('The hub gave an unexpected answer.', 0);
  return clean;
}

/** Sends pings; the hub answers with the ids it stored (repeats included). */
export async function sendPings(hubUrl: string, token: string, pings: Ping[]): Promise<string[]> {
  const r = await request<{ accepted?: string[] }>(hubUrl, '/api/location/pings', {
    method: 'POST',
    token,
    body: { pings },
  });
  return Array.isArray(r?.accepted) ? r.accepted : [];
}

export async function getPlaces(hubUrl: string, token: string): Promise<Place[]> {
  const r = await request<{ places?: Place[] }>(hubUrl, '/api/location/places', { token });
  return Array.isArray(r?.places) ? cleanPlaces(r.places) : [];
}

export async function putPlaces(hubUrl: string, token: string, places: Place[]): Promise<Place[]> {
  const r = await request<{ places?: Place[] }>(hubUrl, '/api/location/places', {
    method: 'PUT',
    token,
    body: { places },
  });
  return Array.isArray(r?.places) ? cleanPlaces(r.places) : places;
}

/**
 * Hub alerts for this phone's person after `after` (docs/hub-api.md). No
 * `after` (first fetch): the hub answers with just its cursor.
 */
export async function getNotices(
  hubUrl: string,
  token: string,
  after: number | null,
): Promise<NoticePage> {
  const q = noticesQuery(after); // also lists every kind this app knows (kinds=), so none is downgraded
  const page = cleanNoticePage(
    await request<unknown>(hubUrl, `/api/location/notices${q}`, { token }),
  );
  if (!page) throw new HubError('The hub sent alerts this app could not read.', 200, 'bad_reply');
  return page;
}

/**
 * How this phone's arrive/leave is doing (permissions, places registered, queue, last error), so the
 * hub can warn when it goes quiet or can't track. No location in it. Hubs before v0.36 answer 404.
 */
export async function sendHeartbeatRequest(
  hubUrl: string,
  token: string,
  body: HeartbeatBody,
): Promise<void> {
  await request(hubUrl, '/api/location/heartbeat', { method: 'POST', token, body });
}

/** Tells the hub to forget this phone. */
export function unpair(hubUrl: string, token: string): Promise<unknown> {
  return request(hubUrl, '/api/location/device', { method: 'DELETE', token });
}

/** Only well-formed places from the hub are used (real coordinates, radius in range). */
function cleanPlaces(list: unknown[]): Place[] {
  return list.map(cleanPlace).filter((p): p is Place => p !== null);
}
