/**
 * "Location health": everything that has to be right for arrive and leave to
 * reach the hub, for the row on the Location screen and the heartbeat the
 * phone sends the hub (docs/hub-api.md). Pure, so it's tested.
 */
import { registeredCount, type GeofenceReg } from './geofence';

/** Android's standby bucket for "restricted": where Samsung's sleeping apps usually land. */
export const BUCKET_RESTRICTED = 45;

/** What modules/hub-device reads from the phone (null where Android can't tell). */
export type NativeReadings = {
  sdk: number;
  manufacturer: string;
  ignoringBatteryOptimizations: boolean | null;
  backgroundRestricted: boolean | null;
  standbyBucket: number | null;
  bootCount: number | null;
  uptimeMs: number;
  packageUpdatedAt: number | null;
  locationOn: boolean;
  native: {
    trigger: string | null;
    triggerAt: number | null;
    restoreResult: string | null;
    restoreCount: number;
    restoreAt: number | null;
  };
};

export type LocationAccessState = 'always' | 'whileUsing' | 'undetermined' | 'denied';

export type HealthInput = {
  tracking: boolean;
  placeCount: number;
  access: LocationAccessState | null;
  notifications: boolean | null;
  readings: NativeReadings | null;
  reg: GeofenceReg | null;
  lostAt: number | null;
};

/** The system setting that fixes an item. */
export type HealthFix = 'location' | 'battery' | 'notifications' | 'appDetails' | null;

export type HealthItem = {
  key: 'location' | 'battery' | 'sleeping' | 'notifications' | 'geofences' | 'locationOn';
  /** true: fine, false: a problem, null: can't tell on this phone. */
  ok: boolean | null;
  label: string;
  detail: string;
  fix: HealthFix;
};

const isSamsung = (r: NativeReadings | null) => /samsung/i.test(r?.manufacturer ?? '');

/** True when Android or One UI is holding the app back in the background. */
export function sleeping(r: NativeReadings | null): boolean | null {
  if (!r) return null;
  if (r.backgroundRestricted === true) return true;
  if (r.standbyBucket != null && r.standbyBucket >= BUCKET_RESTRICTED) return true;
  if (r.backgroundRestricted == null && r.standbyBucket == null) return null;
  return false;
}

/** The rows of "Location health", in the order they're worth fixing. */
export function healthItems(i: HealthInput): HealthItem[] {
  const r = i.readings;
  const items: HealthItem[] = [];
  items.push({
    key: 'location',
    ok: i.access == null ? null : i.access === 'always',
    label: 'Location: Allow all the time',
    detail:
      i.access === 'always'
        ? 'Android tells the app about arrivals even when it is closed.'
        : 'Without "Allow all the time", Android stops watching your places when the app closes.',
    fix: 'location',
  });
  if (r && !r.locationOn)
    items.push({
      key: 'locationOn',
      ok: false,
      label: 'Location is turned off',
      detail: 'Android drops every place while location is off. Turn it on in quick settings.',
      fix: null,
    });
  items.push({
    key: 'battery',
    ok: r?.ignoringBatteryOptimizations ?? null,
    label: 'Battery: Unrestricted',
    detail:
      r?.ignoringBatteryOptimizations === true
        ? 'Android runs the app straight away when you arrive or leave.'
        : r?.ignoringBatteryOptimizations === false
          ? 'Optimized battery can hold arrive/leave back for hours. Tap to allow it to run in the background.'
          : "This phone can't tell. In App info → Battery, choose Unrestricted.",
    fix: r ? 'battery' : 'appDetails',
  });
  const sl = sleeping(r);
  items.push({
    key: 'sleeping',
    ok: sl == null ? null : !sl,
    label: isSamsung(r) ? 'Not a sleeping app' : 'Background use allowed',
    detail:
      sl === true
        ? isSamsung(r)
          ? 'One UI has put the app to sleep. Settings → Battery → Background usage limits: remove Salvato Hub from Sleeping and Deep sleeping apps and add it to Never sleeping apps.'
          : 'Android is restricting the app in the background. In App info → Battery, choose Unrestricted.'
        : isSamsung(r)
          ? 'Also check Settings → Battery → Background usage limits: Salvato Hub should be under Never sleeping apps. One UI does not always say.'
          : 'Android is not holding the app back.',
    fix: 'appDetails',
  });
  items.push({
    key: 'notifications',
    ok: i.notifications,
    label: 'Notifications allowed',
    detail: i.notifications
      ? 'Hub alerts can show.'
      : 'Hub alerts (and "the hub is unreachable") are held back.',
    fix: 'notifications',
  });
  if (i.tracking && i.placeCount > 0) {
    const n = registeredCount(i.reg, i.lostAt);
    items.push({
      key: 'geofences',
      ok: n > 0,
      label: n > 0 ? `Watching ${n} place${n === 1 ? '' : 's'}` : 'No places registered',
      detail:
        n > 0
          ? 'Registered again after restarts, updates and every 6 hours. Android does not let apps check that they are still there.'
          : 'Android is not watching your places. Check the items above, then open this screen again.',
      fix: null,
    });
  }
  return items;
}

/** What went wrong with the hub, as a short code for the heartbeat and the log (no addresses, no text). */
export type ErrorCode =
  | 'unreachable'
  | 'timeout'
  | 'stalled'
  | 'revoked'
  | 'forbidden'
  | 'hub_4xx'
  | 'hub_5xx'
  | 'bad_reply';

export function errorCode(status: number, kind?: 'timeout' | 'stalled' | 'bad_reply'): ErrorCode {
  if (kind) return kind;
  if (status === 0) return 'unreachable';
  if (status === 401) return 'revoked';
  if (status === 403) return 'forbidden';
  if (status >= 500) return 'hub_5xx';
  if (status >= 400) return 'hub_4xx';
  return 'bad_reply';
}

export type HeartbeatState = {
  tracking: boolean;
  places: number;
  access: LocationAccessState | null;
  notifications: boolean | null;
  readings: NativeReadings | null;
  reg: GeofenceReg | null;
  lostAt: number | null;
  queue: number;
  lastErrorCode: ErrorCode | null;
  lastErrorAt: number | null;
  lastEventAt: number | null;
  lastSentAt: number | null;
  lastCheckAt: number | null;
};

/** The heartbeat body (docs/hub-api.md). Never a location, name or token. */
export function heartbeatBody(s: HeartbeatState, version: string, now: number) {
  const r = s.readings;
  return {
    version,
    at: now,
    tracking: s.tracking,
    places: s.places,
    permissions: {
      location: s.access ?? 'unknown',
      batteryUnrestricted: r?.ignoringBatteryOptimizations ?? null,
      backgroundRestricted: r?.backgroundRestricted ?? null,
      standbyBucket: r?.standbyBucket ?? null,
      notifications: s.notifications,
      locationOn: r ? r.locationOn : null,
    },
    geofences: {
      count: s.tracking ? registeredCount(s.reg, s.lostAt) : 0,
      registeredAt: s.reg?.at ?? null,
      lostAt: s.lostAt,
      restoredAt: r?.native.restoreAt ?? null,
    },
    queue: s.queue,
    lastError: s.lastErrorCode,
    lastErrorAt: s.lastErrorAt,
    lastEventAt: s.lastEventAt,
    lastSentAt: s.lastSentAt,
    lastCheckAt: s.lastCheckAt,
  };
}

export type HeartbeatBody = ReturnType<typeof heartbeatBody>;

/** Send at most every this often unless something changed. */
export const HEARTBEAT_MS = 55 * 60_000;

/** The parts that matter for a warning, so a change is sent straight away. */
export function heartbeatDigest(b: HeartbeatBody): string {
  return JSON.stringify([b.tracking, b.permissions, b.geofences.count, b.lastError]);
}

export function shouldSendHeartbeat(
  b: HeartbeatBody,
  last: { at: number | null; digest: string | null },
  now: number,
): boolean {
  if (last.at == null || now - last.at >= HEARTBEAT_MS || last.at > now) return true;
  return heartbeatDigest(b) !== last.digest;
}
