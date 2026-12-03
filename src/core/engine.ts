/**
 * Arrive and leave, turned into pings for the hub. Pure: given what Android
 * reported and what we already knew, decide what (if anything) to send.
 *
 * Adapted from Punch'd's geofence engine, minus the time card:
 * - Android re-sends "arrived" every time the circles are registered (each
 *   app start, each reboot). An arrival at a place we're already inside is
 *   not news, so nothing is sent.
 * - Within a minute of registering, an arrival is how Android tells us where
 *   we already are, so it's marked `sync` (the hub updates presence without
 *   announcing "Alex arrived home").
 * - "Left" only counts for a place we were inside (Android may report
 *   "outside" for every circle on start-up).
 * - A quick leave-and-return at a circle's edge (GPS wobble) is sent as it
 *   happens; the hub, which is always on, holds the "left" announcement for
 *   a few minutes and drops both if you come back (docs/hub-api.md).
 */

export type GeoKind = 'enter' | 'exit';

/** What Android reported. */
export type GeoEvent = { kind: GeoKind; placeId: string; at: number };

/** A ping for the hub. */
export type Ping = {
  /** Unique, so a retried send is never counted twice. */
  id: string;
  kind: GeoKind | 'here';
  /** Place id; empty for a plain "here I am" location share. */
  placeId: string;
  placeName: string;
  at: number;
  /** Where the phone was, when a fix was available. */
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  /** Only Android catching up on where we already are: update, don't announce. */
  sync?: boolean;
};

export type GeoState = {
  /** Places Android says we're inside, with when we arrived. */
  inside: Record<string, number>;
  /** When the circles were last registered with Android. */
  registeredAt: number | null;
};

export const EMPTY_GEO_STATE: GeoState = { inside: {}, registeredAt: null };

/** Arrivals this soon after registering are Android catching up. */
export const SYNC_WINDOW_MS = 60_000;

export type EventResult = { state: GeoState; ping: Omit<Ping, 'id' | 'placeName'> | null };

/** What to do about one arrive/leave from Android. */
export function applyEvent(state: GeoState, event: GeoEvent, knownIds: string[]): EventResult {
  // A place since removed: forget it.
  if (!knownIds.includes(event.placeId)) {
    if (state.inside[event.placeId] == null) return { state, ping: null };
    const inside = { ...state.inside };
    delete inside[event.placeId];
    return { state: { ...state, inside }, ping: null };
  }

  if (event.kind === 'exit') {
    if (state.inside[event.placeId] == null) return { state, ping: null };
    const inside = { ...state.inside };
    delete inside[event.placeId];
    return {
      state: { ...state, inside },
      ping: { kind: 'exit', placeId: event.placeId, at: event.at },
    };
  }

  if (state.inside[event.placeId] != null) return { state, ping: null };
  const sync = state.registeredAt != null && event.at - state.registeredAt <= SYNC_WINDOW_MS;
  return {
    state: { ...state, inside: { ...state.inside, [event.placeId]: event.at } },
    ping: { kind: 'enter', placeId: event.placeId, at: event.at, ...(sync ? { sync } : {}) },
  };
}

/**
 * Drops places that no longer exist from what we think we're inside, so a
 * removed place can't hide a later departure.
 */
export function pruneInside(state: GeoState, knownIds: string[]): GeoState {
  const inside = Object.fromEntries(
    Object.entries(state.inside).filter(([id]) => knownIds.includes(id)),
  );
  return Object.keys(inside).length === Object.keys(state.inside).length
    ? state
    : { ...state, inside };
}

/**
 * Sets what we're inside from an actual GPS fix (e.g. when the circles are
 * first turned on), so the first real departure isn't missed. Arrival times
 * already known are kept.
 */
export function insideFromFix(state: GeoState, hereIds: string[], at: number): GeoState {
  const inside: Record<string, number> = {};
  for (const id of hereIds) inside[id] = state.inside[id] ?? at;
  return { ...state, inside };
}
