import * as Location from 'expo-location';

import { LocateError, withTimeout } from '@/core/locate';
import { watchablePlaces, type Place } from '@/core/places';
import type { Fix } from '@/store/app';

/**
 * The phone side of arrive and leave (from Punch'd): the circles are
 * registered with Android, which wakes the app's background task on arriving
 * or leaving, even with the app closed. Android does the watching with
 * Google Play location, so there's no always-on GPS and little battery use.
 */

export const GEOFENCE_TASK = 'salvato-hub-geofence';

export type LocationAccess = 'always' | 'whileUsing' | 'undetermined' | 'denied';

export async function getLocationAccess(): Promise<LocationAccess> {
  const fg = await Location.getForegroundPermissionsAsync();
  if (!fg.granted) return fg.canAskAgain ? 'undetermined' : 'denied';
  const bg = await Location.getBackgroundPermissionsAsync();
  return bg.granted ? 'always' : 'whileUsing';
}

/**
 * Asks for location "while using", then "all the time" (Android shows the
 * second on its settings page). Only called after the app explains why.
 */
export async function requestLocationAccess(): Promise<LocationAccess> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) return fg.canAskAgain ? 'undetermined' : 'denied';
  const bg = await Location.requestBackgroundPermissionsAsync();
  return bg.granted ? 'always' : 'whileUsing';
}

const toFix = (pos: Location.LocationObject): Fix => ({
  latitude: pos.coords.latitude,
  longitude: pos.coords.longitude,
  accuracy: pos.coords.accuracy ?? undefined,
  at: pos.timestamp,
});

/**
 * A fresh reading, for "Share my location now" and new places. Asks for
 * location "while using" first if it hasn't been asked yet (sharing once
 * doesn't need "all the time"). Falls back to the phone's last reading
 * (up to 15 minutes old) if a fresh one takes longer than 20 seconds.
 * Throws a LocateError saying what went wrong.
 */
export async function currentFix(): Promise<Fix> {
  const on = await Location.hasServicesEnabledAsync().catch(() => true);
  if (!on) throw new LocateError('off');
  let fg = await Location.getForegroundPermissionsAsync();
  if (!fg.granted && fg.canAskAgain) fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) throw new LocateError(fg.canAskAgain ? 'denied' : 'blocked');
  try {
    const pos = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      20_000,
    );
    return toFix(pos);
  } catch {
    let last: Location.LocationObject | null = null;
    try {
      last = await Location.getLastKnownPositionAsync({ maxAge: 15 * 60_000 });
    } catch {
      last = null;
    }
    if (last) return toFix(last);
    throw new LocateError('nofix');
  }
}

/** The phone's latest reading if it's recent (instant; may be null). For pings. */
export async function recentFix(maxAgeMs = 5 * 60_000): Promise<Fix | null> {
  const pos = await Location.getLastKnownPositionAsync({ maxAge: maxAgeMs }).catch(() => null);
  return pos ? toFix(pos) : null;
}

/** The circles to watch (valid places only, at most Android's 100). The region id is the place id. */
export function regionsFor(places: Place[]): Location.LocationRegion[] {
  return watchablePlaces(places).map((p) => ({
    identifier: p.id,
    latitude: p.latitude,
    longitude: p.longitude,
    radius: p.radiusMeters,
    notifyOnEnter: true,
    notifyOnExit: true,
  }));
}

/** Whether expo-task-manager has the geofence task (it can't say whether Android still has the circles). */
export async function hasGeofenceTask(): Promise<boolean> {
  return Location.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false);
}

/**
 * Registers the circles with Android. Registering again replaces what Android
 * had for this task (one PendingIntent, same ids), so it never duplicates.
 */
export async function registerGeofences(regions: Location.LocationRegion[]): Promise<void> {
  await Location.startGeofencingAsync(GEOFENCE_TASK, regions);
}

/** Location turned on in quick settings (true when it can't be read). */
export async function locationServicesOn(): Promise<boolean> {
  return Location.hasServicesEnabledAsync().catch(() => true);
}

export async function stopGeofences(): Promise<void> {
  if (await Location.hasStartedGeofencingAsync(GEOFENCE_TASK).catch(() => false)) {
    await Location.stopGeofencingAsync(GEOFENCE_TASK);
  }
}
