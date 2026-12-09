/**
 * Pings waiting to reach the hub. The phone is often off Wi-Fi, out of
 * signal, or asleep when it arrives or leaves somewhere, so every ping is
 * queued and sent in order once the hub answers. Pure functions.
 */
import type { Ping } from './engine';

/** Enough for weeks of normal comings and goings. */
export const MAX_OUTBOX = 500;
/** Older pings aren't news any more. */
export const MAX_AGE_MS = 14 * 86_400_000;
/** Pings per request. */
export const BATCH = 50;

/** The same arrive/leave reported twice (Android re-ran the job): same kind, place and time. */
export const samePing = (a: Ping, b: Ping) =>
  a.kind === b.kind && a.placeId === b.placeId && a.at === b.at;

/**
 * Adds a ping, dropping the oldest when full and anything too old. A repeat
 * (same id, or same kind, place and time) replaces the queued copy. Kept
 * oldest first, so the hub sees them in the order they happened.
 */
export function enqueue(outbox: Ping[], ping: Ping, now: number): Ping[] {
  const fresh = outbox.filter(
    (p) => now - p.at <= MAX_AGE_MS && p.id !== ping.id && !samePing(p, ping),
  );
  const next = [...fresh, ping].sort((a, b) => a.at - b.at);
  return next.length > MAX_OUTBOX ? next.slice(next.length - MAX_OUTBOX) : next;
}

/** The next pings to send, oldest first. */
export function nextBatch(outbox: Ping[], now: number): Ping[] {
  return outbox.filter((p) => now - p.at <= MAX_AGE_MS).slice(0, BATCH);
}

/** Removes the pings the hub confirmed. */
export function acknowledge(outbox: Ping[], ids: string[]): Ping[] {
  const done = new Set(ids);
  return outbox.filter((p) => !done.has(p.id));
}

/** Wait before the next try after `failures` failed sends: 30 s doubling to 30 min. */
export function retryDelayMs(failures: number): number {
  if (failures <= 0) return 0;
  return Math.min(30 * 60_000, 30_000 * 2 ** Math.min(failures - 1, 10));
}
