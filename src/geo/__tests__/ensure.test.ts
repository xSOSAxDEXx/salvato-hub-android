/**
 * Registering the places with Android: once when needed, again after a
 * restart, an update or a loss, never twice for nothing.
 */
import type { NativeReadings } from '@/core/health';
import type { Place } from '@/core/places';
import { INITIAL, useApp } from '@/store/app';

import { ensureGeofences } from '../ensure';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories can't import
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const mockAndroid = {
  started: false,
  access: 'always' as 'always' | 'whileUsing',
  registered: [] as unknown[][],
  stops: 0,
};
jest.mock('../native', () => ({
  regionsFor: (places: Place[]) =>
    places
      .filter((p) => !p.deleted)
      .map((p) => ({ identifier: p.id, latitude: p.latitude, longitude: p.longitude })),
  hasGeofenceTask: async () => mockAndroid.started,
  registerGeofences: async (regions: unknown[]) => {
    mockAndroid.registered.push(regions);
    mockAndroid.started = true;
  },
  stopGeofences: async () => {
    mockAndroid.stops++;
    mockAndroid.started = false;
  },
  getLocationAccess: async () => mockAndroid.access,
  locationServicesOn: async () => true,
}));

let mockReadings: NativeReadings | null = null;
jest.mock('../device', () => ({ deviceReadings: () => mockReadings }));

const T0 = Date.UTC(2026, 11, 9, 7, 0);
const place = (id: string): Place => ({
  id,
  name: 'A place',
  latitude: 40.01,
  longitude: -100.01,
  radiusMeters: 150,
  updatedAt: T0,
});
const phone = (over: Partial<NativeReadings> = {}): NativeReadings => ({
  sdk: 36,
  manufacturer: 'samsung',
  ignoringBatteryOptimizations: true,
  backgroundRestricted: false,
  standbyBucket: 10,
  bootCount: 41,
  uptimeMs: 1000,
  packageUpdatedAt: 5000,
  locationOn: true,
  native: { trigger: null, triggerAt: null, restoreResult: null, restoreCount: 0, restoreAt: null },
  ...over,
});

beforeAll(async () => {
  await useApp.persist.rehydrate();
});
beforeEach(() => {
  Object.assign(mockAndroid, { started: false, access: 'always', registered: [], stops: 0 });
  mockReadings = phone();
  useApp.setState({ ...INITIAL, tracking: true, places: [place('p_home00001')] });
});

it('registers once, then leaves it alone (no duplicates)', async () => {
  expect(await ensureGeofences({ appStart: true })).toBe('not-registered');
  expect(await ensureGeofences()).toBeNull();
  expect(await ensureGeofences()).toBeNull();
  expect(mockAndroid.registered).toHaveLength(1);
  expect(useApp.getState().geoReg).toMatchObject({ count: 1, bootCount: 41, appUpdatedAt: 5000 });
  expect(useApp.getState().geo.registeredAt).toBe(useApp.getState().geoReg!.at);
});

it('two callers at once register once', async () => {
  const r = await Promise.all([ensureGeofences(), ensureGeofences(), ensureGeofences()]);
  expect(r.filter(Boolean)).toEqual(['not-registered']);
  expect(mockAndroid.registered).toHaveLength(1);
});

it('registers again after a restart, and after an app update', async () => {
  await ensureGeofences();
  mockReadings = phone({ bootCount: 42 });
  expect(await ensureGeofences()).toBe('reboot');
  mockReadings = phone({ bootCount: 42, packageUpdatedAt: 9000 });
  expect(await ensureGeofences()).toBe('app-updated');
  expect(mockAndroid.registered).toHaveLength(3);
  expect(await ensureGeofences()).toBeNull();
});

it('registers again after Android reported geofencing stopped', async () => {
  await ensureGeofences();
  useApp.setState({ geoLostAt: Date.now() + 1 });
  expect(await ensureGeofences()).toBe('lost');
  expect(useApp.getState().geoLostAt).toBeNull();
});

it('waits while location access is not "all the time", then registers', async () => {
  mockAndroid.access = 'whileUsing';
  expect(await ensureGeofences()).toBe('blocked');
  expect(useApp.getState().geoReg).toBeNull();
  expect(mockAndroid.registered).toHaveLength(0);
  mockAndroid.access = 'always';
  expect(await ensureGeofences()).toBe('not-registered');
});

it('waits while location is off (Android would drop them anyway)', async () => {
  mockReadings = phone({ locationOn: false });
  expect(await ensureGeofences()).toBe('blocked');
  mockReadings = phone();
  expect(await ensureGeofences()).toBe('not-registered');
});

it('registers the new list when places change, and stops when tracking is off', async () => {
  await ensureGeofences();
  useApp.setState({ places: [place('p_home00001'), place('p_work00001')] });
  expect(await ensureGeofences()).toBe('places');
  expect(useApp.getState().geoReg!.count).toBe(2);
  useApp.setState({ tracking: false });
  expect(await ensureGeofences()).toBe('stop');
  expect(mockAndroid.stops).toBe(1);
  expect(useApp.getState().geoReg).toBeNull();
});
