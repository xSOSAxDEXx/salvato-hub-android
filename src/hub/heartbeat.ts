/**
 * The heartbeat: how arrive/leave is doing on this phone, sent to the hub so
 * it can warn the person and the house admin when a phone goes quiet or can't
 * track (docs/hub-api.md). Sent from the background check and when the app
 * opens, at most hourly unless something changed. Never throws.
 */
import Constants from 'expo-constants';

import { heartbeatBody, heartbeatDigest, shouldSendHeartbeat } from '@/core/health';
import { deviceReadings } from '@/geo/device';
import { getLocationAccess } from '@/geo/native';
import { notificationsAllowed } from '@/notify/local';
import { livePlaces, loaded, useApp } from '@/store/app';

import { HubError, sendHeartbeatRequest } from './api';
import { revokedLocally } from './sync';
import { getToken } from './token';

const APP_VERSION = Constants.expoConfig?.version ?? '0';

let sending: Promise<void> | null = null;

export function sendHeartbeat(force = false): Promise<void> {
  sending ??= doSend(force)
    .catch(() => {})
    .finally(() => {
      sending = null;
    });
  return sending;
}

async function doSend(force: boolean): Promise<void> {
  await loaded();
  const conn = useApp.getState().connection;
  const token = conn ? await getToken().catch(() => null) : null;
  if (!conn || !token) return;
  const [access, notifications] = await Promise.all([
    getLocationAccess().catch(() => null),
    notificationsAllowed().catch(() => null),
  ]);
  const s = useApp.getState();
  const now = Date.now();
  const body = heartbeatBody(
    {
      tracking: s.tracking,
      places: livePlaces(s.places).length,
      access,
      notifications,
      readings: deviceReadings(),
      reg: s.geoReg,
      lostAt: s.geoLostAt,
      queue: s.outbox.length,
      lastErrorCode: s.lastErrorCode,
      lastErrorAt: s.lastErrorAt,
      lastEventAt: s.lastEventAt,
      lastSentAt: s.lastSentAt,
      lastCheckAt: s.lastCheckAt,
    },
    APP_VERSION,
    now,
  );
  if (!force && !shouldSendHeartbeat(body, { at: s.heartbeatAt, digest: s.heartbeatDigest }, now))
    return;
  try {
    await sendHeartbeatRequest(conn.hubUrl, token, body);
    useApp.getState().patch({ heartbeatAt: now, heartbeatDigest: heartbeatDigest(body) });
  } catch (e) {
    if (e instanceof HubError && e.revoked) await revokedLocally();
    // An older hub (404) or no network: nothing to show; the next check tries again.
  }
}
