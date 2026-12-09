/**
 * Keeps Android watching the places. Called when the app opens, comes to the
 * front, when places change, and from the background check about every 15
 * minutes (notify/task.ts). The decision is pure (core/geofence.ts); this runs
 * it. One call at a time, so two callers can't register over each other.
 */
import { registerReason, type RegisterReason } from '@/core/geofence';
import { livePlaces, loaded, useApp } from '@/store/app';

import { deviceReadings } from './device';
import {
  getLocationAccess,
  hasGeofenceTask,
  locationServicesOn,
  regionsFor,
  registerGeofences,
  stopGeofences,
} from './native';

export type EnsureResult = RegisterReason | 'stop' | 'blocked' | null;

let chain: Promise<unknown> = Promise.resolve();

/** `appStart`: the app's screens just opened (registers as it always has). */
export function ensureGeofences(opts: { appStart?: boolean } = {}): Promise<EnsureResult> {
  const run = chain.then(() => ensureOnce(opts.appStart ?? false));
  chain = run.catch(() => {});
  return run;
}

async function ensureOnce(appStart: boolean): Promise<EnsureResult> {
  await loaded();
  const s = useApp.getState();
  const regions = s.tracking ? regionsFor(livePlaces(s.places)) : [];
  const key = regions.length ? JSON.stringify(regions) : null;
  const r = deviceReadings();
  const now = Date.now();
  const reason = registerReason({
    key,
    reg: s.geoReg,
    started: await hasGeofenceTask(),
    lostAt: s.geoLostAt,
    bootCount: r?.bootCount ?? null,
    appUpdatedAt: r?.packageUpdatedAt ?? null,
    appStart,
    now,
  });
  if (!reason) return null;
  if (reason === 'stop') {
    await stopGeofences().catch(() => {});
    useApp.getState().patch({ geoReg: null, geoLostAt: null });
    return 'stop';
  }
  // Android refuses without "all the time" access, and drops everything while location is off:
  // leave it marked as not registered, so the next check (or opening the app) tries again.
  const access = await getLocationAccess().catch(() => 'undetermined' as const);
  const on = r ? r.locationOn : await locationServicesOn();
  if (access !== 'always' || !on) {
    useApp.getState().patch({ geoReg: null });
    return 'blocked';
  }
  try {
    await registerGeofences(regions);
  } catch (e) {
    useApp.getState().patch({
      geoReg: null,
      lastError: `Android refused the places: ${e instanceof Error ? e.message : String(e)}`.slice(
        0,
        200,
      ),
    });
    return 'blocked';
  }
  const at = Date.now();
  useApp.getState().update((st) => ({
    geoReg: {
      key: key!,
      count: regions.length,
      at,
      bootCount: r?.bootCount ?? null,
      appUpdatedAt: r?.packageUpdatedAt ?? null,
    },
    geoLostAt: null,
    // Android now re-sends "arrived" for where we are: those are catch-up, not news (core/engine.ts).
    geo: { ...st.geo, registeredAt: at },
  }));
  return reason;
}
