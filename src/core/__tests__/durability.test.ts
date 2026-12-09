import { applyEvent, EMPTY_GEO_STATE, SYNC_WINDOW_MS, type Ping } from '../engine';
import { registerReason, registeredCount, REFRESH_MS, type GeofenceReg } from '../geofence';
import { errorCode } from '../health';
import { acknowledge, enqueue, nextBatch } from '../outbox';
import { restoreState } from '../persisted';

const T0 = Date.UTC(2026, 11, 3, 15, 0);
const KEY = '[{"identifier":"p_home00001"}]';

const reg = (over: Partial<GeofenceReg> = {}): GeofenceReg => ({
  key: KEY,
  count: 1,
  at: T0,
  bootCount: 7,
  appUpdatedAt: 1000,
  ...over,
});

const base = {
  key: KEY,
  reg: reg(),
  started: true,
  lostAt: null,
  bootCount: 7,
  appUpdatedAt: 1000,
  appStart: false,
  now: T0 + 60_000,
};

describe('geofence re-registration', () => {
  it('leaves a healthy registration alone (idempotent)', () => {
    expect(registerReason(base)).toBeNull();
    // asking again changes nothing
    expect(registerReason(base)).toBeNull();
  });

  it('registers when nothing is registered, or Android has no task', () => {
    expect(registerReason({ ...base, reg: null })).toBe('not-registered');
    expect(registerReason({ ...base, started: false })).toBe('not-registered');
  });

  it('registers again after a restart (boot counter moved)', () => {
    expect(registerReason({ ...base, bootCount: 8 })).toBe('reboot');
    // a phone that can't read the counter falls back to the 6-hour refresh
    expect(registerReason({ ...base, bootCount: null })).toBeNull();
    expect(registerReason({ ...base, bootCount: null, now: T0 + REFRESH_MS + 1 })).toBe('refresh');
  });

  it('registers again after an app update', () => {
    expect(registerReason({ ...base, appUpdatedAt: 2000 })).toBe('app-updated');
  });

  it('registers again after Android said geofencing stopped (location off and on)', () => {
    expect(registerReason({ ...base, lostAt: T0 + 1 })).toBe('lost');
    // a loss before the last registration is already handled
    expect(registerReason({ ...base, lostAt: T0 - 1 })).toBeNull();
  });

  it('registers again when places change, and stops when there are none', () => {
    expect(registerReason({ ...base, key: '[{"identifier":"p_work00001"}]' })).toBe('places');
    expect(registerReason({ ...base, key: null })).toBe('stop');
    expect(registerReason({ ...base, key: null, reg: null, started: false })).toBeNull();
  });

  it('registers on app start (as before), and every 6 hours', () => {
    expect(registerReason({ ...base, appStart: true })).toBe('app-start');
    expect(registerReason({ ...base, now: T0 + REFRESH_MS + 1 })).toBe('refresh');
    // a clock that went backwards
    expect(registerReason({ ...base, now: T0 - 1000 })).toBe('refresh');
  });

  it('a restart wins over the other reasons, so the log says why', () => {
    expect(registerReason({ ...base, bootCount: 8, appStart: true })).toBe('reboot');
  });

  it('counts registered places, zero once lost', () => {
    expect(registeredCount(reg({ count: 3 }), null)).toBe(3);
    expect(registeredCount(reg({ count: 3 }), T0 + 1)).toBe(0);
    expect(registeredCount(null, null)).toBe(0);
  });
});

describe('boot path: catch-up after the places are registered again', () => {
  const ids = ['home', 'work'];

  it('a restart inside a place records nothing new (no false arrival)', () => {
    const inside = { inside: { home: T0 }, registeredAt: T0 };
    // Android's "you're inside Home" right after the restore
    const r = applyEvent(
      { ...inside, registeredAt: T0 + 3600e3 },
      { kind: 'enter', placeId: 'home', at: T0 + 3600e3 + 5000 },
      ids,
    );
    expect(r.ping).toBeNull();
  });

  it('an arrival missed while the places were gone is sent as catch-up (sync)', () => {
    const restoredAt = T0 + 3600e3;
    const r = applyEvent(
      { inside: {}, registeredAt: restoredAt },
      { kind: 'enter', placeId: 'work', at: restoredAt + SYNC_WINDOW_MS - 1 },
      ids,
    );
    expect(r.ping).toMatchObject({ kind: 'enter', placeId: 'work', sync: true });
  });

  it('a departure missed while the places were gone is still sent', () => {
    const r = applyEvent(
      { inside: { home: T0 }, registeredAt: T0 + 3600e3 },
      { kind: 'exit', placeId: 'home', at: T0 + 3600e3 + 2000 },
      ids,
    );
    expect(r.ping).toMatchObject({ kind: 'exit', placeId: 'home' });
  });

  it('Android saying "outside" for places we were never in sends nothing', () => {
    const r = applyEvent(EMPTY_GEO_STATE, { kind: 'exit', placeId: 'work', at: T0 }, ids);
    expect(r.ping).toBeNull();
  });
});

describe('outbox: retries, order and repeats', () => {
  const ping = (id: string, kind: Ping['kind'], at: number, placeId = 'p_home00001'): Ping => ({
    id,
    kind,
    placeId,
    placeName: '',
    at,
  });

  it('keeps original times and sends oldest first, however they were queued', () => {
    let o = enqueue([], ping('g_c', 'enter', T0 + 30_000, 'p_work00001'), T0 + 40_000);
    o = enqueue(o, ping('g_a', 'exit', T0), T0 + 40_000);
    o = enqueue(o, ping('g_b', 'here', T0 + 10_000, ''), T0 + 40_000);
    expect(nextBatch(o, T0 + 50_000).map((p) => [p.id, p.at])).toEqual([
      ['g_a', T0],
      ['g_b', T0 + 10_000],
      ['g_c', T0 + 30_000],
    ]);
  });

  it('a repeat of the same arrive/leave (new id, same kind, place and time) is queued once', () => {
    let o = enqueue([], ping('g_1', 'exit', T0), T0);
    o = enqueue(o, ping('g_2', 'exit', T0), T0);
    expect(o.map((p) => p.id)).toEqual(['g_2']);
    // same place and time but a different kind is a different event
    o = enqueue(o, ping('g_3', 'enter', T0), T0);
    expect(o).toHaveLength(2);
  });

  it('only what the hub confirmed leaves the queue', () => {
    let o = enqueue([], ping('g_1', 'exit', T0), T0);
    o = enqueue(o, ping('g_2', 'enter', T0 + 1, 'p_work00001'), T0);
    expect(acknowledge(o, ['g_1']).map((p) => p.id)).toEqual(['g_2']);
  });
});

describe('error codes', () => {
  it('maps failures to short codes', () => {
    expect(errorCode(0)).toBe('unreachable'); // DNS, TLS, Tailscale off and no signal all look like this
    expect(errorCode(0, 'timeout')).toBe('timeout');
    expect(errorCode(0, 'stalled')).toBe('stalled');
    expect(errorCode(401)).toBe('revoked');
    expect(errorCode(403)).toBe('forbidden');
    expect(errorCode(429)).toBe('hub_4xx');
    expect(errorCode(502)).toBe('hub_5xx');
    expect(errorCode(200, 'bad_reply')).toBe('bad_reply');
  });
});

describe('restoring the new saved fields', () => {
  it('keeps good values, drops bad ones, ignores the old registeredKey', () => {
    const saved = {
      geoReg: reg(),
      geoLostAt: T0,
      lastEventAt: T0,
      lastErrorCode: 'unreachable',
      registeredKey: 'x',
    };
    const r = restoreState(JSON.stringify({ state: saved, version: 1 }))!.state;
    expect(r.geoReg).toEqual(reg());
    expect(r.lastErrorCode).toBe('unreachable');
    expect(r).not.toHaveProperty('registeredKey');
    const bad = restoreState(
      JSON.stringify({ state: { geoReg: { key: 1 }, lastErrorCode: 'DROP TABLE' }, version: 1 }),
    )!.state;
    expect(bad).not.toHaveProperty('geoReg');
    expect(bad).not.toHaveProperty('lastErrorCode');
  });
});
