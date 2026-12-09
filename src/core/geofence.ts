/**
 * Keeping Android's geofences registered. Pure, so it's tested.
 *
 * Android drops every geofence on a restart, and can on an app update, when
 * location is turned off, or when the app is force-stopped or its data
 * cleared, and it never tells the app. Nor can an app ask what's registered.
 * So the app remembers what it registered and when (which boot, which
 * install), and registers again when any of that has changed. Registering
 * again is idempotent: the same place ids replace the old ones.
 */

/** What the app last registered with Android. */
export type GeofenceReg = {
  /** The regions, as JSON: a change of places means registering again. */
  key: string;
  /** How many places. */
  count: number;
  /** When. */
  at: number;
  /** Android's boot counter then (null: not readable on this phone). */
  bootCount: number | null;
  /** When this install of the app was last updated (null: unknown). */
  appUpdatedAt: number | null;
};

export type RegisterReason =
  /** Never registered, or Android has no geofence task for the app. */
  | 'not-registered'
  /** The places changed (added, moved, removed, tracking turned on). */
  | 'places'
  /** The phone restarted since. */
  | 'reboot'
  /** The app was updated since. */
  | 'app-updated'
  /** Android reported geofencing stopped (e.g. location turned off). */
  | 'lost'
  /** The app was opened: register as it always has, in case something else dropped them. */
  | 'app-start'
  /** Nothing seen, but it's been a while: cheap insurance. */
  | 'refresh';

/** Re-register at least this often even when nothing seems wrong. */
export const REFRESH_MS = 6 * 3600e3;

export type RegisterInput = {
  /** What should be registered now (null: nothing, e.g. tracking off or no places). */
  key: string | null;
  reg: GeofenceReg | null;
  /** Whether expo-task-manager has the geofence task. */
  started: boolean;
  /** When Android last said geofencing stopped working. */
  lostAt: number | null;
  bootCount: number | null;
  appUpdatedAt: number | null;
  /** First check since the app's screens opened. */
  appStart: boolean;
  now: number;
};

/** Why to register now, 'stop' to remove what's there, or null to leave it alone. */
export function registerReason(i: RegisterInput): RegisterReason | 'stop' | null {
  if (!i.key) return i.reg || i.started ? 'stop' : null;
  if (!i.reg || !i.started) return 'not-registered';
  if (i.reg.key !== i.key) return 'places';
  if (i.lostAt != null && i.lostAt >= i.reg.at) return 'lost';
  if (i.bootCount != null && i.reg.bootCount != null && i.bootCount !== i.reg.bootCount)
    return 'reboot';
  if (i.appUpdatedAt != null && i.reg.appUpdatedAt != null && i.appUpdatedAt !== i.reg.appUpdatedAt)
    return 'app-updated';
  if (i.appStart) return 'app-start';
  if (i.now - i.reg.at > REFRESH_MS || i.reg.at > i.now) return 'refresh';
  return null;
}

/** The number of places Android should be watching, as far as the app can tell. */
export function registeredCount(reg: GeofenceReg | null, lostAt: number | null): number {
  if (!reg) return 0;
  if (lostAt != null && lostAt >= reg.at) return 0;
  return reg.count;
}
