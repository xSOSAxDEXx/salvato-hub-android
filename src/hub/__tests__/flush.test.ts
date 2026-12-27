/**
 * The outbox against a fake hub: every kind of failure keeps the pings queued
 * with their own times, and the next flush sends them oldest first, once.
 */
import type { Ping } from '@/core/engine';
import { enqueue } from '@/core/outbox';
import { INITIAL, useApp } from '@/store/app';

import { flushOutbox } from '../sync';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories can't import
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('../token', () => ({
  getToken: jest.fn(async () => 'tok_aaaaaaaaaaaaaaaaaaaaaaaa'),
  clearToken: jest.fn(async () => {}),
}));
jest.mock('@/notify/local', () => ({
  notificationsAllowed: jest.fn(async () => false),
  postLocal: jest.fn(async () => {}),
}));

// Relative to now: pings older than 14 days (MAX_AGE_MS) are dropped, so a fixed date would start failing.
const T0 = Date.now() - 2 * 3_600_000;
const HUB = 'https://hub.example.test';
const ping = (id: string, kind: Ping['kind'], at: number): Ping => ({
  id,
  kind,
  placeId: 'p_home00001',
  placeName: '',
  at,
});

const fetchMock = jest.fn();
const sentBodies = () =>
  fetchMock.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body) as { pings: Ping[] });
const ok = (accepted: string[]) =>
  Promise.resolve({ ok: true, status: 200, json: async () => ({ accepted }) });

function queue(...pings: Ping[]) {
  let outbox: Ping[] = [];
  for (const p of pings) outbox = enqueue(outbox, p, T0 + 60_000);
  useApp.setState({
    ...INITIAL,
    connection: { hubUrl: HUB, deviceId: 'dev_x', person: 'Test', deviceName: 'Phone' },
    outbox,
  });
}

beforeAll(async () => {
  global.fetch = fetchMock as unknown as typeof fetch;
  await useApp.persist.rehydrate();
});
beforeEach(() => {
  fetchMock.mockReset();
  jest.useRealTimers();
});

it('a DNS failure or no network keeps the pings queued, with a retry wait', async () => {
  queue(ping('g_a', 'exit', T0), ping('g_b', 'enter', T0 + 1000));
  fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
  await flushOutbox();
  const s = useApp.getState();
  expect(s.outbox.map((p) => p.id)).toEqual(['g_a', 'g_b']);
  expect(s.failures).toBe(1);
  expect(s.lastErrorCode).toBe('unreachable');
  expect(s.nextTryAt).toBeGreaterThan(Date.now());
  // inside the retry wait a normal flush doesn't even try
  await flushOutbox();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('a forced flush (Share now, the background check) sends them in order, original times kept', async () => {
  // queued out of order: the later leave first
  queue(ping('g_late', 'exit', T0 + 50_000), ping('g_early', 'enter', T0));
  useApp.setState({ failures: 3, nextTryAt: Date.now() + 600_000 });
  fetchMock.mockImplementationOnce(() => ok(['g_early', 'g_late']));
  await flushOutbox(true);
  const [body] = sentBodies();
  expect(body.pings.map((p) => [p.id, p.at])).toEqual([
    ['g_early', T0],
    ['g_late', T0 + 50_000],
  ]);
  const s = useApp.getState();
  expect(s.outbox).toHaveLength(0);
  expect(s.failures).toBe(0);
  expect(s.lastSentAt).not.toBeNull();
});

it('a hub error (5xx) keeps them queued', async () => {
  queue(ping('g_a', 'exit', T0));
  fetchMock.mockImplementationOnce(() =>
    Promise.resolve({ ok: false, status: 503, json: async () => ({ error: 'busy' }) }),
  );
  await flushOutbox(true);
  expect(useApp.getState().outbox).toHaveLength(1);
  expect(useApp.getState().lastErrorCode).toBe('hub_5xx');
});

it('a hub that never answers times out and keeps them queued', async () => {
  jest.useFakeTimers({ now: T0 + 120_000 });
  queue(ping('g_a', 'exit', T0));
  fetchMock.mockImplementationOnce(
    (_url: string, init: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) =>
        init.signal.addEventListener('abort', () => reject(new Error('Aborted'))),
      ),
  );
  const done = flushOutbox(true);
  await jest.advanceTimersByTimeAsync(16_000);
  await done;
  expect(useApp.getState().outbox).toHaveLength(1);
  expect(useApp.getState().lastErrorCode).toBe('timeout');
});

it('a repeat of the same event is sent once', async () => {
  queue(ping('g_1', 'exit', T0), ping('g_2', 'exit', T0));
  fetchMock.mockImplementationOnce(() => ok(['g_2']));
  await flushOutbox(true);
  expect(sentBodies()[0].pings).toHaveLength(1);
  expect(useApp.getState().outbox).toHaveLength(0);
});

it('nothing is sent before the phone is paired; the pings wait', async () => {
  queue(ping('g_a', 'exit', T0));
  useApp.setState({ connection: null });
  await flushOutbox(true);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(useApp.getState().outbox).toHaveLength(1);
});
