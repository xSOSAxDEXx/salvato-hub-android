import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { pruneInside } from '@/core/engine';
import { sendHeartbeat } from '@/hub/heartbeat';
import { flushOutbox, syncPlaces } from '@/hub/sync';
import { livePlaces, useApp } from '@/store/app';

import { ensureGeofences } from './ensure';
import { regionsFor } from './native';

/** The first registration after the screens open always registers (core/geofence.ts 'app-start'). */
let appStartPending = true;

export function useHydrated(): boolean {
  return useSyncExternalStore(
    useApp.persist.onFinishHydration,
    useApp.persist.hasHydrated,
    useApp.persist.hasHydrated,
  );
}

/**
 * Keeps arrive and leave running: registers the places with Android when the
 * app opens, when places or the switch change, and checks again (restart,
 * update, location off and on) whenever the app comes to the front; catches
 * up with the hub then too. Mounted once, in the root layout.
 */
export function useGeofencing(): void {
  const ready = useHydrated();
  const tracking = useApp((s) => s.tracking);
  const places = useApp((s) => s.places);
  const connected = useApp((s) => !!s.connection);

  const regionKey = JSON.stringify(tracking ? regionsFor(places) : []);
  useEffect(() => {
    if (!ready) return;
    useApp.getState().update((s) => ({
      geo: pruneInside(
        s.geo,
        livePlaces(s.places).map((p) => p.id),
      ),
    }));
    const appStart = appStartPending;
    appStartPending = false;
    void ensureGeofences({ appStart });
  }, [regionKey, ready]);

  // Location access or location itself can be switched off while the app runs, and the phone may
  // have restarted since the app last came to the front: check again each time it does.
  useEffect(() => {
    if (!ready) return;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void ensureGeofences();
    });
    return () => sub.remove();
  }, [ready]);

  useEffect(() => {
    if (!ready || !connected) return;
    const catchUp = () => {
      void syncPlaces();
      void flushOutbox(true).then(() => sendHeartbeat());
    };
    catchUp();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') catchUp();
    });
    return () => sub.remove();
  }, [ready, connected]);
}
