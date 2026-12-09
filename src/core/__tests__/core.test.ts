import { applyEvent, EMPTY_GEO_STATE, insideFromFix, pruneInside, SYNC_WINDOW_MS } from '../engine';
import { checkHubUrl, cleanPairReply, normalizePairCode } from '../hubUrl';
import { HUB_DOWN_MS, hubDownText, lastHubOk, shouldAlertHubDown } from '../hubDown';
import {
  CHANNELS,
  cleanNoticePage,
  MAX_SHOWN,
  nextCursor,
  NOTICE_KINDS,
  noticesQuery,
  noticesToShow,
  OLD_CHANNEL_IDS,
  OPEN_TARGETS,
  openTarget,
  summaryChannel,
  tapTarget,
} from '../notices';
import { clearedPairingData } from '../pairing';
import { LocateError, locateProblemText, withTimeout } from '../locate';
import { acknowledge, enqueue, MAX_AGE_MS, MAX_OUTBOX, nextBatch, retryDelayMs } from '../outbox';
import { restoreState } from '../persisted';
import {
  cleanPlace,
  MAX_GEOFENCES,
  watchablePlaces,
  clampRadius,
  distanceMeters,
  distanceText,
  mergePlaces,
  newId,
  parseCoordinates,
  placeProblem,
  placesAt,
  type Place,
} from '../places';

const T0 = Date.UTC(2026, 11, 3, 15, 0);
const place = (id: string, over: Partial<Place> = {}): Place => ({
  id,
  name: id,
  latitude: 40.0,
  longitude: -100.0,
  radiusMeters: 150,
  updatedAt: T0,
  ...over,
});

describe('engine', () => {
  const ids = ['home', 'work'];

  it('sends an arrival, then ignores a repeat while inside', () => {
    const a = applyEvent(EMPTY_GEO_STATE, { kind: 'enter', placeId: 'home', at: T0 }, ids);
    expect(a.ping).toEqual({ kind: 'enter', placeId: 'home', at: T0 });
    const b = applyEvent(a.state, { kind: 'enter', placeId: 'home', at: T0 + 5000 }, ids);
    expect(b.ping).toBeNull();
    expect(b.state).toBe(a.state);
  });

  it('marks arrivals just after registering as sync', () => {
    const s = { ...EMPTY_GEO_STATE, registeredAt: T0 };
    const a = applyEvent(s, { kind: 'enter', placeId: 'home', at: T0 + 2000 }, ids);
    expect(a.ping?.sync).toBe(true);
    const late = applyEvent(
      s,
      { kind: 'enter', placeId: 'work', at: T0 + SYNC_WINDOW_MS + 1 },
      ids,
    );
    expect(late.ping?.sync).toBeUndefined();
  });

  it('only sends a departure from a place we were in', () => {
    const none = applyEvent(EMPTY_GEO_STATE, { kind: 'exit', placeId: 'home', at: T0 }, ids);
    expect(none.ping).toBeNull();
    const inHome = { ...EMPTY_GEO_STATE, inside: { home: T0 - 1000 } };
    const left = applyEvent(inHome, { kind: 'exit', placeId: 'home', at: T0 }, ids);
    expect(left.ping).toEqual({ kind: 'exit', placeId: 'home', at: T0 });
    expect(left.state.inside).toEqual({});
  });

  it('forgets removed places without pinging', () => {
    const s = { ...EMPTY_GEO_STATE, inside: { gone: T0 } };
    const r = applyEvent(s, { kind: 'exit', placeId: 'gone', at: T0 + 1 }, ids);
    expect(r.ping).toBeNull();
    expect(r.state.inside).toEqual({});
    expect(pruneInside({ ...s, inside: { gone: 1, home: 2 } }, ids).inside).toEqual({ home: 2 });
    const same = { ...s, inside: { home: 2 } };
    expect(pruneInside(same, ids)).toBe(same);
  });

  it('sets inside from a fix, keeping known arrival times', () => {
    const s = { ...EMPTY_GEO_STATE, inside: { home: 5, work: 6 } };
    expect(insideFromFix(s, ['home'], 99).inside).toEqual({ home: 5 });
    expect(insideFromFix(s, ['home', 'gym'], 99).inside).toEqual({ home: 5, gym: 99 });
  });
});

describe('places', () => {
  it('parses pasted coordinates', () => {
    expect(parseCoordinates('40.012345, -100.023456')).toEqual({
      latitude: 40.012345,
      longitude: -100.023456,
    });
    expect(parseCoordinates('(40.1, -100.2)')).toEqual({ latitude: 40.1, longitude: -100.2 });
    expect(parseCoordinates('40.1 -100.2')).toEqual({ latitude: 40.1, longitude: -100.2 });
    expect(parseCoordinates('40.1° N, 100.2° W')).toEqual({ latitude: 40.1, longitude: -100.2 });
    expect(parseCoordinates('40.01234567,-100.1')).toEqual({
      latitude: 40.012346,
      longitude: -100.1,
    });
    expect(parseCoordinates('0, 0')).toBeNull();
    expect(parseCoordinates('95, 10')).toBeNull();
    expect(parseCoordinates('home')).toBeNull();
    expect(parseCoordinates('')).toBeNull();
  });

  it('measures distance', () => {
    // One degree of latitude is about 111.2 km.
    const d = distanceMeters({ latitude: 40, longitude: -100 }, { latitude: 41, longitude: -100 });
    expect(d).toBeGreaterThan(111_000);
    expect(d).toBeLessThan(111_400);
    expect(distanceText(84)).toBe('80 m');
    expect(distanceText(1440)).toBe('1.4 km');
    expect(distanceText(23_400)).toBe('23 km');
  });

  it('checks a place before saving', () => {
    const others = [place('a', { name: 'Home' })];
    const ok = { name: 'Gym', latitude: 40, longitude: -100, radiusMeters: 150 };
    expect(placeProblem(ok, others)).toBeNull();
    expect(placeProblem({ ...ok, name: ' ' }, others)).toMatch(/name/);
    expect(placeProblem({ ...ok, name: 'home' }, others)).toMatch(/already/);
    expect(placeProblem({ ...ok, name: 'Home' }, others, 'a')).toBeNull();
    expect(placeProblem({ ...ok, latitude: 91 }, others)).toMatch(/coordinates/);
    expect(placeProblem({ ...ok, radiusMeters: 50 }, others)).toMatch(/Radius/);
    expect(
      placeProblem({ ...ok, name: 'Home' }, [place('a', { name: 'Home', deleted: true })]),
    ).toBeNull();
  });

  it('clamps the radius', () => {
    expect(clampRadius(20)).toBe(100);
    expect(clampRadius(5000)).toBe(2000);
    expect(clampRadius(Number.NaN)).toBe(100);
    expect(clampRadius(249.6)).toBe(250);
  });

  it('makes ids', () => {
    expect(newId('p', () => 0.5)).toBe('p_iiiiiiiiiiii');
    expect(newId()).toMatch(/^p_[a-z0-9]{12}$/);
  });

  it('merges by newest edit and drops old removals', () => {
    const local = [place('a', { name: 'Home', updatedAt: T0 + 10 }), place('b', { updatedAt: T0 })];
    const remote = [
      place('a', { name: 'House', updatedAt: T0 }),
      place('b', { deleted: true, updatedAt: T0 + 5 }),
      place('c', { deleted: true, updatedAt: T0 - 31 * 86_400_000 }),
    ];
    const m = mergePlaces(local, remote, T0 + 100);
    expect(m.map((p) => [p.id, p.name, !!p.deleted])).toEqual([
      ['b', 'b', true],
      ['a', 'Home', false],
    ]);
  });

  it('finds places at a fix', () => {
    const home = place('home', { latitude: 40, longitude: -100, radiusMeters: 150 });
    const near = { latitude: 40.001, longitude: -100 }; // ~111 m north
    expect(placesAt(near, [home]).map((p) => p.id)).toEqual(['home']);
    const far = { latitude: 40.002, longitude: -100 }; // ~222 m
    expect(placesAt(far, [home])).toEqual([]);
    expect(placesAt({ ...far, accuracy: 80 }, [home]).map((p) => p.id)).toEqual(['home']);
  });
});

describe('outbox', () => {
  const ping = (id: string, at: number) => ({
    id,
    kind: 'enter' as const,
    placeId: 'h',
    placeName: 'Home',
    at,
  });

  it('queues in time order without duplicates', () => {
    let o = enqueue([], ping('b', T0 + 10), T0 + 10);
    o = enqueue(o, ping('a', T0), T0 + 10);
    o = enqueue(o, ping('a', T0), T0 + 10);
    expect(o.map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('drops old pings and caps the size', () => {
    const old = ping('old', T0 - MAX_AGE_MS - 1);
    expect(enqueue([old], ping('n', T0), T0).map((p) => p.id)).toEqual(['n']);
    let o: ReturnType<typeof enqueue> = [];
    for (let i = 0; i < MAX_OUTBOX + 5; i++) o = enqueue(o, ping(`p${i}`, T0 + i), T0 + i);
    expect(o).toHaveLength(MAX_OUTBOX);
    expect(o[0].id).toBe('p5');
    expect(nextBatch(o, T0 + 600)).toHaveLength(50);
    expect(acknowledge(o, ['p5', 'p6'])[0].id).toBe('p7');
  });

  it('backs off', () => {
    expect(retryDelayMs(0)).toBe(0);
    expect(retryDelayMs(1)).toBe(30_000);
    expect(retryDelayMs(3)).toBe(120_000);
    expect(retryDelayMs(50)).toBe(30 * 60_000);
  });
});

describe('hub address', () => {
  it('accepts https and bare names', () => {
    expect(checkHubUrl('salvato-hub.tail1234.ts.net')).toEqual({
      ok: true,
      url: 'https://salvato-hub.tail1234.ts.net',
    });
    expect(checkHubUrl(' https://hub.example.ts.net/ ')).toEqual({
      ok: true,
      url: 'https://hub.example.ts.net',
    });
  });

  it('refuses http, credentials, bare hosts and queries', () => {
    expect(checkHubUrl('http://192.168.1.5:8080').ok).toBe(false);
    expect(checkHubUrl('https://u:p@hub.example.ts.net').ok).toBe(false);
    expect(checkHubUrl('https://localhost').ok).toBe(false);
    expect(checkHubUrl('https://hub.example.ts.net/?x=1').ok).toBe(false);
    expect(checkHubUrl('').ok).toBe(false);
  });

  it('normalizes pairing codes', () => {
    expect(normalizePairCode('ab12-cd34')).toBe('AB12CD34');
    expect(normalizePairCode('AB12 CD3')).toBeNull();
  });

  it('checks the pairing reply before anything is saved', () => {
    const token = 'a'.repeat(43);
    expect(cleanPairReply({ deviceId: 'dev_0123456789ab', token, person: ' Alex ' })).toEqual({
      deviceId: 'dev_0123456789ab',
      token,
      person: 'Alex',
    });
    // a missing or very long name no longer pairs and then unpairs at the next launch
    expect(cleanPairReply({ deviceId: 'dev_1', token })?.person).toBe('Someone');
    expect(
      cleanPairReply({ deviceId: 'dev_1', token, person: 'x'.repeat(200) })?.person,
    ).toHaveLength(80);
    expect(cleanPairReply({ deviceId: 'dev_1', token: 'short' })).toBeNull();
    expect(cleanPairReply({ token })).toBeNull();
    expect(cleanPairReply({ deviceId: 'dev 1<', token })).toBeNull();
    expect(cleanPairReply(null)).toBeNull();
  });
});

describe('places from the hub or storage', () => {
  const good = {
    id: 'p_abc123def',
    name: ' Home ',
    latitude: 40,
    longitude: -100,
    radiusMeters: 150,
    updatedAt: T0,
  };

  it('keeps a good place and tidies it', () => {
    expect(cleanPlace(good)).toEqual({ ...good, name: 'Home' });
    expect(cleanPlace({ ...good, radiusMeters: 5 })?.radiusMeters).toBe(100);
    expect(cleanPlace({ ...good, deleted: true })?.deleted).toBe(true);
  });

  it('drops places that would make Android refuse the list', () => {
    expect(cleanPlace(null)).toBeNull();
    expect(cleanPlace({ ...good, latitude: 123 })).toBeNull();
    expect(cleanPlace({ ...good, longitude: 'east' })).toBeNull();
    expect(cleanPlace({ ...good, latitude: 0, longitude: 0 })).toBeNull();
    expect(cleanPlace({ ...good, id: '../x' })).toBeNull();
    expect(cleanPlace({ ...good, name: '' })).toBeNull();
    expect(cleanPlace({ ...good, radiusMeters: NaN })).toBeNull();
  });

  it('hands Android only live, valid places, at most 100', () => {
    const many = Array.from({ length: 130 }, (_, i) =>
      place(`p_${String(i).padStart(8, '0')}`, { latitude: 40 + i / 1000 }),
    );
    const bad = place('p_badbadbad', { latitude: 999 });
    const gone = place('p_gonegone1', { deleted: true });
    const w = watchablePlaces([bad, gone, ...many]);
    expect(w).toHaveLength(MAX_GEOFENCES);
    expect(w.some((p) => p.id === bad.id || p.id === gone.id)).toBe(false);
  });
});

describe('restoring saved state', () => {
  const save = (state: unknown, version = 1) => JSON.stringify({ state, version });

  it('reads a normal save back', () => {
    const r = restoreState(
      save({
        tracking: true,
        places: [place('p_home00001')],
        outbox: [{ id: 'g_1', kind: 'enter', placeId: 'p_home00001', placeName: 'Home', at: T0 }],
        lastFix: { latitude: 40, longitude: -100, at: T0 },
        connection: {
          hubUrl: 'https://hub.example.ts.net',
          deviceId: 'dev_1',
          person: 'Sam',
          deviceName: 'Pixel',
        },
        geo: { inside: { p_home00001: T0 }, registeredAt: null },
      }),
    );
    expect(r?.version).toBe(1);
    expect(r?.state.tracking).toBe(true);
    expect(r?.state.places).toHaveLength(1);
    expect(r?.state.outbox).toHaveLength(1);
  });

  it('returns null for unreadable saves instead of throwing', () => {
    expect(restoreState(null)).toBeNull();
    expect(restoreState('{"state": {"tracking": tr')).toBeNull();
    expect(restoreState('[]')).toBeNull();
    expect(restoreState('{"state": 5}')).toBeNull();
  });

  it('drops only the damaged fields', () => {
    const r = restoreState(
      save({
        tracking: 'yes',
        lastFix: { latitude: '40', longitude: -100, at: T0 },
        places: [place('p_home00001'), { id: 'p_broken01', name: 7 }],
        outbox: [
          { id: 'g_1', kind: 'teleport', at: T0 },
          { id: 'g_2', kind: 'exit', at: T0, placeId: 'p_home00001' },
        ],
        geo: { inside: { p_home00001: 'later' }, registeredAt: 'x' },
        connection: {
          hubUrl: 'http://cleartext.example',
          deviceId: 'd',
          person: 'p',
          deviceName: 'n',
        },
        failures: -3,
        mystery: 1,
      }),
    );
    expect(r?.state).toEqual({
      places: [place('p_home00001')],
      outbox: [{ id: 'g_2', kind: 'exit', at: T0, placeId: 'p_home00001', placeName: '' }],
      geo: { inside: {}, registeredAt: null },
    });
  });
});

describe('locate helpers', () => {
  it('explains each problem and offers settings only when blocked', () => {
    expect(locateProblemText(new LocateError('off')).text).toMatch(/turned off/);
    expect(locateProblemText(new LocateError('denied')).settings).toBe(false);
    expect(locateProblemText(new LocateError('blocked')).settings).toBe(true);
    expect(locateProblemText(new Error('boom')).text).toMatch(/fix in time/);
  });
  it('times out a slow promise and passes a fast one through', async () => {
    await expect(withTimeout(new Promise(() => {}), 10)).rejects.toThrow('timeout');
    await expect(withTimeout(Promise.resolve(5), 1000)).resolves.toBe(5);
  });
});

describe('hub down', () => {
  it('alerts once per outage, after a day', () => {
    expect(shouldAlertHubDown({ hubOkAt: null, hubDownAlertedAt: null }, T0)).toBe(false);
    expect(shouldAlertHubDown({ hubOkAt: T0, hubDownAlertedAt: null }, T0 + HUB_DOWN_MS - 1)).toBe(
      false,
    );
    expect(shouldAlertHubDown({ hubOkAt: T0, hubDownAlertedAt: null }, T0 + HUB_DOWN_MS)).toBe(
      true,
    );
    const alerted = T0 + HUB_DOWN_MS;
    expect(
      shouldAlertHubDown({ hubOkAt: T0, hubDownAlertedAt: alerted }, alerted + 5 * HUB_DOWN_MS),
    ).toBe(false);
    // back up, then down again for a day: a new outage
    const back = alerted + 3600e3;
    expect(
      shouldAlertHubDown({ hubOkAt: back, hubDownAlertedAt: alerted }, back + HUB_DOWN_MS),
    ).toBe(true);
  });

  it('a phone updated while the hub was already down still alerts', () => {
    // 0.3.2 had no hubOkAt; its last successful check stands in for it
    const updated = { hubOkAt: null, hubDownAlertedAt: null, noticesCheckedAt: T0 };
    expect(lastHubOk(updated)).toBe(T0);
    expect(shouldAlertHubDown(updated, T0 + HUB_DOWN_MS - 1)).toBe(false);
    expect(shouldAlertHubDown(updated, T0 + HUB_DOWN_MS)).toBe(true);
    // once the hub answers, hubOkAt wins over the older check time
    const back = { ...updated, hubOkAt: T0 + 5 * HUB_DOWN_MS };
    expect(lastHubOk(back)).toBe(T0 + 5 * HUB_DOWN_MS);
    expect(shouldAlertHubDown(back, T0 + 5.5 * HUB_DOWN_MS)).toBe(false);
    // never reached at all: nothing to compare with
    expect(shouldAlertHubDown({ ...updated, noticesCheckedAt: null }, T0 + 9 * HUB_DOWN_MS)).toBe(
      false,
    );
  });

  it('says "can\'t reach" only when nothing answered', () => {
    expect(hubDownText(0).title).toBe("Can't reach the home hub");
    for (const status of [200, 403, 404, 429, 500]) {
      const t = hubDownText(status);
      expect(t.title).toBe('The hub answered with an error');
      expect(t.body).toContain(String(status));
    }
  });
});

describe('hub alerts', () => {
  const page = (next: number, notices: unknown[]) => ({ next, notices });
  const n = (num: number, kind = 'chat', title = `Alert ${num}`) => ({
    n: num,
    at: T0,
    kind,
    title,
    body: 'Body',
  });

  it('knows the v0.31 kinds', () => {
    const p = cleanNoticePage(page(3, [n(2, 'digest'), n(3, 'system'), n(1, 'nonsense')]));
    expect(p?.notices.map((x) => x.kind)).toEqual(['digest', 'system']);
  });

  it('keeps only well-formed notices, oldest first', () => {
    const p = cleanNoticePage(
      page(9, [
        n(9),
        { n: 3, kind: 'nope', title: 'x' },
        n(4, 'pay'),
        { n: 5, kind: 'chat' },
        'junk',
      ]),
    );
    expect(p?.notices.map((x) => x.n)).toEqual([4, 9]);
    expect(cleanNoticePage({ notices: [] })).toBeNull();
    expect(cleanNoticePage(page(-1, []))).toBeNull();
    expect(
      cleanNoticePage(page(2, [n(2, 'tasks', `  Chore\n due   today `)]))?.notices[0].title,
    ).toBe('Chore due today');
  });

  it('shows a few one by one and sums up the rest', () => {
    const few = noticesToShow([1, 2].map((i) => cleanNoticePage(page(i, [n(i)]))!.notices[0]));
    expect(few.map((s) => s.id)).toEqual(['hub-1', 'hub-2']);
    expect(few[0].channel).toBe('chat2');
    expect(few[0].open).toBe('chat');
    const many = cleanNoticePage(
      page(
        12,
        [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => n(i)),
      ),
    )!;
    const shown = noticesToShow(many.notices);
    expect(shown).toHaveLength(MAX_SHOWN);
    expect(shown[0].title).toBe('6 more hub alerts');
    expect(shown.slice(1).map((s) => s.id)).toEqual(['hub-9', 'hub-10', 'hub-11', 'hub-12']);
  });

  it('starts from the hub cursor without a backlog, and recovers if the hub went back', () => {
    expect(nextCursor(null, { next: 40, notices: [] })).toBe(40);
    expect(nextCursor(30, { next: 41, notices: [] })).toBe(41);
    expect(nextCursor(50, { next: 12, notices: [] })).toBe(12);
  });

  it('every kind has an Android channel', () => {
    for (const k of NOTICE_KINDS) expect(CHANNELS[k].name).toBeTruthy();
  });

  it('knows the hub v0.33 kinds, security included, and asks for all of them', () => {
    expect([...NOTICE_KINDS].sort()).toEqual(
      [
        'billsDue',
        'billsSoon',
        'chat',
        'digest',
        'family',
        'pay',
        'polls',
        'security',
        'system',
        'tasks',
      ].sort(),
    );
    const p = cleanNoticePage(page(4, [n(4, 'security', 'New phone paired')]));
    expect(p?.notices[0].kind).toBe('security');
    expect(CHANNELS.security.importance).toBe('high');
    // kinds= lists every kind, so the hub doesn't send security as family
    const kinds = (q: string) => new URLSearchParams(q.slice(1)).get('kinds')?.split(',');
    expect(kinds(noticesQuery(null))).toEqual([...NOTICE_KINDS]);
    expect(kinds(noticesQuery(41))).toContain('security');
    expect(new URLSearchParams(noticesQuery(41).slice(1)).get('after')).toBe('41');
    expect(new URLSearchParams(noticesQuery(null).slice(1)).has('after')).toBe(false);
  });

  it('keeps money, chat, digest, system and security off the lock screen, on new channel ids', () => {
    const priv = NOTICE_KINDS.filter((k) => CHANNELS[k].private);
    expect(priv.sort()).toEqual(
      ['billsDue', 'billsSoon', 'chat', 'digest', 'pay', 'security', 'system'].sort(),
    );
    const ids = NOTICE_KINDS.map((k) => CHANNELS[k].id);
    expect(new Set(ids).size).toBe(ids.length);
    // Android keeps an old channel's lock-screen setting, so no private kind may reuse an id from 0.3.x
    for (const old of OLD_CHANNEL_IDS) expect(ids).not.toContain(old);
    for (const k of priv) if (k !== 'security') expect(OLD_CHANNEL_IDS).toContain(k);
  });

  it('puts a summary on the channel of the most important kind in it', () => {
    const list = [
      n(1, 'digest'),
      n(2, 'billsDue'),
      n(3, 'family'),
      ...[4, 5, 6, 7].map((i) => n(i, 'chat')),
    ];
    const shown = noticesToShow(cleanNoticePage(page(7, list))!.notices);
    expect(shown[0].title).toBe('3 more hub alerts');
    expect(shown[0].channel).toBe(CHANNELS.billsDue.id); // not the oldest one's (digest)
    expect(summaryChannel([n(1, 'polls'), n(2, 'security')] as never)).toBe('security');
  });

  it('a tap opens only whitelisted places', () => {
    expect(tapTarget({ open: 'chat' })).toBe('chat');
    expect(tapTarget({ open: 'bills' })).toBe('bills');
    expect(tapTarget({ open: 'connect' })).toBe('connect');
    for (const bad of [
      null,
      undefined,
      'chat',
      {},
      { open: 'javascript:alert(1)' },
      { open: 'https://elsewhere.example' },
      { open: '#chat' },
      { open: 'invite=abc' },
      { open: ['chat'] },
      { open: 7 },
    ])
      expect(tapTarget(bad)).toBeNull();
    // the route param accepts hub pages only, not the app's own screens
    expect(openTarget('notify')).toBe('notify');
    expect(openTarget('connect')).toBeNull();
    for (const s of noticesToShow(
      cleanNoticePage(
        page(
          9,
          NOTICE_KINDS.map((k, i) => n(i + 1, k)),
        ),
      )!.notices,
    ))
      expect(OPEN_TARGETS).toContain(s.open);
  });
  it('a saved cursor survives a restart; a bad one is dropped', () => {
    const r = restoreState(
      JSON.stringify({ state: { noticeCursor: 17, noticesCheckedAt: T0 }, version: 1 }),
    );
    expect(r?.state.noticeCursor).toBe(17);
    expect(
      restoreState(JSON.stringify({ state: { noticeCursor: -2 }, version: 1 }))?.state.noticeCursor,
    ).toBe(undefined);
  });
});

describe('pairing', () => {
  it('a disconnect or new pairing forgets what belonged to the old one', () => {
    const c = clearedPairingData();
    expect(c.outbox).toEqual([]);
    expect(c.lastFix).toBeNull();
    expect(c.geo).toEqual(EMPTY_GEO_STATE);
    expect(c.noticeCursor).toBeNull();
    expect(c.hubOkAt).toBeNull();
    expect(c.hubDownAlertedAt).toBeNull();
    expect(c.failures).toBe(0);
    // the phone's own settings stay
    expect(c.lastErrorCode).toBeNull();
    for (const k of ['places', 'tracking', 'geoReg', 'connection']) expect(c).not.toHaveProperty(k);
    // queued pings for the old pairing are gone after applying it
    const before = {
      places: [place('p_home00001')],
      tracking: true,
      outbox: [
        enqueue([], { id: 'g_1', kind: 'enter', placeId: 'h', placeName: 'Home', at: T0 }, T0)[0],
      ],
      geo: { inside: { p_home00001: T0 }, registeredAt: T0 },
    };
    const after = { ...before, ...clearedPairingData() };
    expect(after.outbox).toHaveLength(0);
    expect(after.geo.inside).toEqual({});
    expect(after.places).toHaveLength(1);
    expect(after.tracking).toBe(true);
    // a fresh object each time: clearing can't be undone by a later mutation of a shared one
    expect(clearedPairingData().outbox).not.toBe(clearedPairingData().outbox);
  });
});
