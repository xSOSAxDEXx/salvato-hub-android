import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { pruneInside } from '@/core/engine';
import { flushOutbox, syncPlaces } from '@/hub/sync';
import { livePlaces, useApp } from '@/store/app';

import { getLocationAccess, regionsFor, stopGeofences, syncGeofences } from './native';

/** Android forgets the circles on restart, so the first sync of each run registers them. */
let registeredThisRun = false;

export function useHydrated(): boolean {
  return useSyncExternalStore(
    useApp.persist.onFinishHydration,
    useApp.persist.hasHydrated,
    useApp.persist.hasHydrated,
  );
}

/**
 * Keeps arrive and leave running: registers the circles with Android when
 * places or the switch change, and catches up with the hub whenever the app
 * comes to the front. Mounted once, in the root layout.
 */
export function useGeofencing(): void {
  const ready = useHydrated();
  const tracking = useApp((s) => s.tracking);
  const places = useApp((s) => s.places);
  const connected = useApp((s) => !!s.connection);

  const regionKey = JSON.stringify(tracking ? regionsFor(places) : []);
  useEffect(() => {
    if (!ready) return;
    const regions = JSON.parse(regionKey) as ReturnType<typeof regionsFor>;
    const { registeredKey, patch, update } = useApp.getState();
    update((s) => ({
      geo: pruneInside(
        s.geo,
        livePlaces(s.places).map((p) => p.id),
      ),
    }));
    const run = regions.length
      ? syncGeofences(regions, registeredThisRun ? registeredKey : null)
      : stopGeofences().then(() => ({ key: null, registered: false }));
    registeredThisRun = true;
    run.then(
      ({ key, registered }) => {
        patch({ registeredKey: key });
        // Android now re-sends "arrived" for where we are: mark those as catch-up.
        if (registered) update((s) => ({ geo: { ...s.geo, registeredAt: Date.now() } }));
      },
      // Without "all the time" location access Android refuses; the home screen says so.
      () => patch({ registeredKey: null }),
    );
  }, [regionKey, ready]);

  // Location access can be taken away in Android settings while the app runs;
  // Android then drops the circles silently. Re-check whenever the app comes
  // back, so the Location screen shows the warning instead of "Watching".
  useEffect(() => {
    if (!ready) return;
    const check = () => {
      if (!useApp.getState().tracking) return;
      getLocationAccess().then(
        (a) => {
          const st = useApp.getState();
          if (a !== 'always') return st.patch({ registeredKey: null });
          // Access is back (or was never lost) but nothing is registered: try again.
          const regions = st.registeredKey ? [] : regionsFor(st.places);
          if (regions.length)
            syncGeofences(regions, null).then(
              ({ key }) => useApp.getState().patch({ registeredKey: key }),
              () => {},
            );
        },
        () => {},
      );
    };
    check();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') check();
    });
    return () => sub.remove();
  }, [ready]);

  useEffect(() => {
    if (!ready || !connected) return;
    const catchUp = () => {
      void syncPlaces();
      void flushOutbox(true);
    };
    catchUp();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') catchUp();
    });
    return () => sub.remove();
  }, [ready, connected]);
}
