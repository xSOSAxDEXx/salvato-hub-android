import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';

import { EMPTY_GEO_STATE, type GeoState, type Ping } from '@/core/engine';
import type { GeofenceReg } from '@/core/geofence';
import type { ErrorCode } from '@/core/health';
import { restoreState } from '@/core/persisted';
import type { Place } from '@/core/places';

/** A GPS reading. Only the latest is kept on the phone: no location history. */
export type Fix = { latitude: number; longitude: number; accuracy?: number; at: number };

export type Connection = {
  hubUrl: string;
  deviceId: string;
  /** Who this phone belongs to in the hub (e.g. "Alex"). */
  person: string;
  deviceName: string;
};

type Data = {
  connection: Connection | null;
  places: Place[];
  tracking: boolean;
  geo: GeoState;
  /** What was last registered with Android, when, and on which boot (core/geofence.ts). */
  geoReg: GeofenceReg | null;
  /** When Android last said geofencing stopped (location off, access taken away). */
  geoLostAt: number | null;
  /** The last arrive/leave Android handed the app (whether or not it was news). */
  lastEventAt: number | null;
  outbox: Ping[];
  failures: number;
  nextTryAt: number;
  lastSentAt: number | null;
  lastError: string | null;
  /** The last failed send to the hub, as a short code (core/health.ts), for the heartbeat. */
  lastErrorCode: ErrorCode | null;
  lastErrorAt: number | null;
  /** When the background check last ran (about every 15 minutes). */
  lastCheckAt: number | null;
  /** The last heartbeat the hub accepted, and what it said (core/health.ts heartbeatDigest). */
  heartbeatAt: number | null;
  heartbeatDigest: string | null;
  lastFix: Fix | null;
  placesSyncedAt: number | null;
  /** The last hub alert number this phone has seen (null: not fetched yet). */
  noticeCursor: number | null;
  noticesCheckedAt: number | null;
  /** When the hub last answered, and when this phone last said it couldn't (core/hubDown.ts). */
  hubOkAt: number | null;
  hubDownAlertedAt: number | null;
};

type Actions = {
  patch: (p: Partial<Data>) => void;
  /** Applies a change worked out from the latest state (safe across awaits). */
  update: (fn: (s: Data) => Partial<Data>) => void;
};

export const INITIAL: Data = {
  connection: null,
  places: [],
  tracking: false,
  geo: EMPTY_GEO_STATE,
  geoReg: null,
  geoLostAt: null,
  lastEventAt: null,
  outbox: [],
  failures: 0,
  nextTryAt: 0,
  lastSentAt: null,
  lastError: null,
  lastErrorCode: null,
  lastErrorAt: null,
  lastCheckAt: null,
  heartbeatAt: null,
  heartbeatDigest: null,
  lastFix: null,
  placesSyncedAt: null,
  noticeCursor: null,
  noticesCheckedAt: null,
  hubOkAt: null,
  hubDownAlertedAt: null,
};

type Saved = Data & Actions;

/**
 * AsyncStorage, read and written defensively. A damaged save is read field by
 * field (core/persisted.ts) instead of failing the whole load, and a failed
 * write (storage full) is ignored rather than becoming an unhandled error;
 * the next change writes again.
 */
export const safeStorage: PersistStorage<Saved> = {
  getItem: async (name) => {
    try {
      return restoreState(await AsyncStorage.getItem(name)) as StorageValue<Saved> | null;
    } catch {
      return null;
    }
  },
  setItem: async (name, value) => {
    try {
      await AsyncStorage.setItem(name, JSON.stringify(value));
    } catch {
      // storage full or unavailable: keep running on what's in memory
    }
  },
  removeItem: async (name) => {
    try {
      await AsyncStorage.removeItem(name);
    } catch {
      // nothing to do
    }
  },
};

/**
 * Everything the app keeps, on this phone only. The device token is not
 * here: it lives in the Android Keystore (hub/token.ts).
 */
export const useApp = create<Data & Actions>()(
  persist(
    (set) => ({
      ...INITIAL,
      patch: (p) => set(p),
      update: (fn) => set((s) => fn(s)),
    }),
    {
      name: 'salvato-hub',
      version: 1,
      storage: safeStorage,
      partialize: ({ patch: _p, update: _u, ...data }) => data as Saved,
    },
  ),
);

type Persisted = {
  persist: { hasHydrated: () => boolean; onFinishHydration: (fn: () => void) => () => void };
};

/**
 * The background task can run before saved data has loaded. Waits for that
 * load (rather than starting a second one that could undo our change).
 */
export function loaded(store: Persisted = useApp, maxWaitMs = 5000): Promise<void> {
  if (store.persist.hasHydrated()) return Promise.resolve();
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = store.persist.onFinishHydration(() => {
      clearTimeout(timer);
      stop();
      resolve();
    });
    // Never wait forever: if loading the save fails, carry on with what's in memory.
    timer = setTimeout(() => {
      stop();
      resolve();
    }, maxWaitMs);
  });
}

/** Places not removed. */
export const livePlaces = (places: Place[]) => places.filter((p) => !p.deleted);
