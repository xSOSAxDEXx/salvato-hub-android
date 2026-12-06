/**
 * Places: named circles (Home, Work, Gym) the phone watches. Pure functions,
 * no React Native imports, so they run in plain Node tests.
 *
 * Android only watches circles, and misses arrivals at small ones, so the
 * radius is kept between 100 m and 2 km.
 */

export type LatLng = { latitude: number; longitude: number };

export type Place = LatLng & {
  /** Random, stable id: what the hub and Android know the place by. */
  id: string;
  name: string;
  radiusMeters: number;
  /** Last edit (ms), so the phone and the hub can tell which copy is newer. */
  updatedAt: number;
  /** Removed: kept briefly so the removal reaches the hub. */
  deleted?: boolean;
};

export const MIN_RADIUS_M = 100;
export const MAX_RADIUS_M = 2000;
export const DEFAULT_RADIUS_M = 150;
export const RADIUS_CHOICES = [100, 150, 250, 500, 1000] as const;
export const MAX_PLACES = 20;
export const MAX_NAME = 40;

const EARTH_M = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Metres between two points (haversine). */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const validLatLng = (lat: number, lon: number) =>
  Number.isFinite(lat) &&
  Number.isFinite(lon) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lon) <= 180 &&
  !(lat === 0 && lon === 0);

/**
 * Reads coordinates as pasted from Google Maps ("40.0123, -100.0234"),
 * Apple Maps, or typed with a space. Also takes N/S/E/W suffixes
 * ("40.0123 N, 100.0234 W"). Returns null when it can't tell.
 */
export function parseCoordinates(text: string): LatLng | null {
  const t = text.replace(/[()°]/g, ' ').trim();
  const m = t.match(/^(-?\d+(?:\.\d+)?)\s*([NS])?\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*([EW])?$/i);
  if (!m) return null;
  let lat = Number(m[1]);
  let lon = Number(m[3]);
  if (m[2]?.toUpperCase() === 'S') lat = -Math.abs(lat);
  if (m[4]?.toUpperCase() === 'W') lon = -Math.abs(lon);
  if (!validLatLng(lat, lon)) return null;
  return { latitude: round6(lat), longitude: round6(lon) };
}

/** 6 decimals is about 10 cm: plenty, and keeps stored numbers tidy. */
export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export const clampRadius = (r: number) =>
  Math.min(MAX_RADIUS_M, Math.max(MIN_RADIUS_M, Math.round(Number.isFinite(r) ? r : 0)));

export type PlaceDraft = {
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
};

/** What's wrong with a place before saving, or null when it's fine. */
export function placeProblem(draft: PlaceDraft, others: Place[], id?: string): string | null {
  const name = draft.name.trim();
  if (!name) return 'Give the place a name.';
  if (name.length > MAX_NAME) return `Keep the name under ${MAX_NAME} characters.`;
  if (!validLatLng(draft.latitude, draft.longitude)) return 'Those coordinates are not valid.';
  if (draft.radiusMeters < MIN_RADIUS_M || draft.radiusMeters > MAX_RADIUS_M)
    return `Radius must be ${MIN_RADIUS_M}–${MAX_RADIUS_M} m.`;
  const live = others.filter((p) => !p.deleted && p.id !== id);
  if (live.some((p) => p.name.trim().toLowerCase() === name.toLowerCase()))
    return 'Another place already has that name.';
  if (!id && live.length >= MAX_PLACES) return `Up to ${MAX_PLACES} places.`;
  return null;
}

/** A random id (not crypto-grade; it only has to be unique per household). */
export function newId(prefix = 'p', rand: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 12; i++) s += Math.floor(rand() * 36).toString(36);
  return `${prefix}_${s}`;
}

/**
 * Merges the phone's places with the hub's: the newer edit of each wins,
 * and removals older than 30 days are dropped for good.
 */
export function mergePlaces(local: Place[], remote: Place[], now: number): Place[] {
  const byId = new Map<string, Place>();
  for (const p of [...local, ...remote]) {
    const have = byId.get(p.id);
    if (!have || p.updatedAt > have.updatedAt) byId.set(p.id, p);
  }
  const keep = 30 * 86_400_000;
  return [...byId.values()]
    .filter((p) => !p.deleted || now - p.updatedAt < keep)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Short distance text: "80 m", "1.4 km", "23 km". */
export function distanceText(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  if (m < 10_000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m / 1000)} km`;
}

/** The places you're inside right now, judged from a GPS fix (for the status screen). */
export function placesAt(fix: LatLng & { accuracy?: number }, places: Place[]): Place[] {
  const slack = Math.min(fix.accuracy ?? 0, 100);
  return places.filter((p) => !p.deleted && distanceMeters(fix, p) <= p.radiusMeters + slack);
}

/** Android lets one app watch at most 100 circles. */
export const MAX_GEOFENCES = 100;

/**
 * A place from the hub or from storage, checked: a well-formed id and name,
 * real coordinates, a radius inside the limits. Anything else is null, so one
 * bad place can't make Android refuse the whole list.
 */
export function cleanPlace(raw: unknown): Place | null {
  if (!raw || typeof raw !== 'object') return null;
  const x = raw as Record<string, unknown>;
  if (typeof x.id !== 'string' || !/^p_[a-z0-9]{6,24}$/.test(x.id)) return null;
  if (typeof x.name !== 'string' || !x.name.trim()) return null;
  const latitude = Number(x.latitude);
  const longitude = Number(x.longitude);
  const radius = Number(x.radiusMeters);
  if (!validLatLng(latitude, longitude) || !Number.isFinite(radius)) return null;
  const updatedAt = Number(x.updatedAt);
  return {
    id: x.id,
    name: x.name.trim().slice(0, MAX_NAME),
    latitude,
    longitude,
    radiusMeters: clampRadius(radius),
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0,
    ...(x.deleted === true ? { deleted: true } : {}),
  };
}

/** The places to hand to Android: live, valid, and no more than it accepts. */
export function watchablePlaces(places: Place[]): Place[] {
  return places
    .filter((p) => !p.deleted)
    .map(cleanPlace)
    .filter((p): p is Place => p !== null)
    .slice(0, MAX_GEOFENCES);
}
