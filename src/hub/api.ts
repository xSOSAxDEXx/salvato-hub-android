/**
 * Talking to the Salvato Home Hub. The endpoints are described in
 * docs/hub-api.md; the hub side is built to match.
 *
 * Every request carries the device token as a Bearer header and the hub's
 * `X-Hub: 1` header (its CSRF guard). Nothing else identifies the phone.
 */
import Constants from 'expo-constants';

import type { Ping } from '@/core/engine';
import type { Place } from '@/core/places';

export class HubError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when the hub couldn't be reached. */
    readonly status: number,
  ) {
    super(message);
  }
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
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: ctrl.signal,
      credentials: 'omit',
    });
  } catch {
    throw new HubError('Could not reach the hub. Is Tailscale on?', 0);
  } finally {
    clearTimeout(timer);
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Some answers have no body.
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
export function pair(hubUrl: string, code: string, deviceName: string): Promise<PairResult> {
  return request<PairResult>(hubUrl, '/api/location/pair', {
    method: 'POST',
    body: {
      code,
      deviceName,
      platform: 'android',
      app: 'salvato-hub-android',
      version: Constants.expoConfig?.version ?? '0',
    },
  });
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
  return Array.isArray(r?.places) ? r.places.filter(isPlace) : [];
}

export async function putPlaces(hubUrl: string, token: string, places: Place[]): Promise<Place[]> {
  const r = await request<{ places?: Place[] }>(hubUrl, '/api/location/places', {
    method: 'PUT',
    token,
    body: { places },
  });
  return Array.isArray(r?.places) ? r.places.filter(isPlace) : places;
}

/** Tells the hub to forget this phone. */
export function unpair(hubUrl: string, token: string): Promise<unknown> {
  return request(hubUrl, '/api/location/device', { method: 'DELETE', token });
}

/** Only well-formed places from the hub are used. */
function isPlace(p: unknown): p is Place {
  if (!p || typeof p !== 'object') return false;
  const x = p as Record<string, unknown>;
  return (
    typeof x.id === 'string' &&
    typeof x.name === 'string' &&
    typeof x.latitude === 'number' &&
    typeof x.longitude === 'number' &&
    typeof x.radiusMeters === 'number' &&
    typeof x.updatedAt === 'number'
  );
}
