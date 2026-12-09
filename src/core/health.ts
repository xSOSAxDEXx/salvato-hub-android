/**
 * Phone readings (modules/hub-device) and short error codes for failed sends.
 * Pure, so it's tested.
 */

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
