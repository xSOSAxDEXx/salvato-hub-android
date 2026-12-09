/**
 * Reading back what the app saved on the phone. Pure, so it's tested.
 *
 * Saved data can be damaged (storage full mid-write, an old app version, a
 * bug). Before this, a value that failed to parse stopped the saved state
 * from ever loading: the background task waited for it forever and screens
 * read fields of the wrong type and crashed on launch. Now each field is
 * checked on its own; a bad one falls back to its default and the rest is
 * kept. The device token is never part of this (it's in SecureStore).
 */
import type { Ping } from './engine';
import { cleanPlace, type Place } from './places';

export type Restored = { state: Record<string, unknown>; version: number };

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown, max = 300) => typeof v === 'string' && v.length <= max;

function cleanPing(v: unknown): Ping | null {
  if (!isObj(v) || !str(v.id, 80) || !num(v.at)) return null;
  if (v.kind !== 'enter' && v.kind !== 'exit' && v.kind !== 'here') return null;
  const p: Ping = {
    id: v.id as string,
    kind: v.kind,
    placeId: str(v.placeId, 80) ? (v.placeId as string) : '',
    placeName: str(v.placeName, 80) ? (v.placeName as string) : '',
    at: v.at as number,
  };
  if (num(v.latitude) && num(v.longitude)) {
    p.latitude = v.latitude as number;
    p.longitude = v.longitude as number;
    if (num(v.accuracy)) p.accuracy = v.accuracy as number;
  }
  if (v.sync === true) p.sync = true;
  return p;
}

const CHECKS: Record<string, (v: unknown) => unknown> = {
  connection: (v) =>
    v === null ||
    (isObj(v) &&
      str(v.hubUrl) &&
      /^https:\/\//.test(v.hubUrl as string) &&
      str(v.deviceId, 80) &&
      str(v.person, 80) &&
      str(v.deviceName, 80))
      ? v
      : undefined,
  places: (v) =>
    Array.isArray(v) ? v.map(cleanPlace).filter((p): p is Place => p !== null) : undefined,
  tracking: (v) => (typeof v === 'boolean' ? v : undefined),
  geo: (v) => {
    if (!isObj(v) || !isObj(v.inside)) return undefined;
    const inside: Record<string, number> = {};
    for (const [k, t] of Object.entries(v.inside)) if (num(t)) inside[k] = t as number;
    return { inside, registeredAt: num(v.registeredAt) ? v.registeredAt : null };
  },
  // registeredKey (up to 0.3.4) is left out: the first check after the update registers again.
  geoReg: (v) =>
    v === null ||
    (isObj(v) &&
      typeof v.key === 'string' &&
      num(v.count) &&
      num(v.at) &&
      (v.bootCount === null || num(v.bootCount)) &&
      (v.appUpdatedAt === null || num(v.appUpdatedAt)))
      ? v
      : undefined,
  geoLostAt: (v) => (v === null || num(v) ? v : undefined),
  lastEventAt: (v) => (v === null || num(v) ? v : undefined),
  outbox: (v) =>
    Array.isArray(v) ? v.map(cleanPing).filter((p): p is Ping => p !== null) : undefined,
  failures: (v) => (num(v) && (v as number) >= 0 ? v : undefined),
  nextTryAt: (v) => (num(v) ? v : undefined),
  lastSentAt: (v) => (v === null || num(v) ? v : undefined),
  lastError: (v) => (v === null || str(v) ? v : undefined),
  lastErrorCode: (v) =>
    v === null || (str(v, 20) && /^[a-z_0-9]+$/.test(v as string)) ? v : undefined,
  lastErrorAt: (v) => (v === null || num(v) ? v : undefined),
  lastCheckAt: (v) => (v === null || num(v) ? v : undefined),
  heartbeatAt: (v) => (v === null || num(v) ? v : undefined),
  heartbeatDigest: (v) => (v === null || str(v, 2000) ? v : undefined),
  lastFix: (v) =>
    v === null ||
    (isObj(v) &&
      num(v.latitude) &&
      num(v.longitude) &&
      num(v.at) &&
      (v.accuracy === undefined || num(v.accuracy)))
      ? v
      : undefined,
  placesSyncedAt: (v) => (v === null || num(v) ? v : undefined),
  noticeCursor: (v) =>
    v === null || (num(v) && Number.isInteger(v) && (v as number) >= 0) ? v : undefined,
  noticesCheckedAt: (v) => (v === null || num(v) ? v : undefined),
  hubOkAt: (v) => (v === null || num(v) ? v : undefined),
  hubDownAlertedAt: (v) => (v === null || num(v) ? v : undefined),
};

/** Saved text → the fields that are valid (unknown or bad ones left out), or null if unreadable. */
export function restoreState(text: string | null): Restored | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(raw) || !isObj(raw.state)) return null;
  const state: Record<string, unknown> = {};
  for (const [k, check] of Object.entries(CHECKS)) {
    if (!(k in raw.state)) continue;
    const v = check(raw.state[k]);
    if (v !== undefined) state[k] = v;
  }
  return { state, version: num(raw.version) ? (raw.version as number) : 0 };
}
