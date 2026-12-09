import { applyEvent, insideFromFix, type GeoEvent, type Ping } from '@/core/engine';
import { enqueue } from '@/core/outbox';
import { newId, placesAt } from '@/core/places';
import { flushOutbox } from '@/hub/sync';
import { checkNotices } from '@/notify/check';
import { livePlaces, loaded, useApp, type Fix } from '@/store/app';

import { deviceReadings } from './device';
import { currentFix, recentFix } from './native';

/** Events are handled one after another, so a quick leave-then-return stays in order. */
let queue: Promise<void> = Promise.resolve();

/** Handles one arrive/leave from Android: works out the ping, queues it, sends it. */
export function handleGeoEvent(event: GeoEvent): Promise<void> {
  // A failure is shown on the Location screen (lastError) instead of vanishing; the queue carries on with the next event.
  queue = queue
    .then(() => handleOne(event))
    .catch((e: unknown) => {
      useApp.getState().patch({
        lastError:
          `An arrive/leave couldn't be handled: ${e instanceof Error ? e.message : String(e)}`.slice(
            0,
            200,
          ),
      });
    });
  return queue;
}

async function handleOne(event: GeoEvent): Promise<void> {
  await loaded();
  useApp.getState().patch({ lastEventAt: event.at });
  const s = useApp.getState();
  if (!s.tracking) return;
  const places = livePlaces(s.places);
  // After a restart the places are registered again natively (modules/hub-device), not from here:
  // Android's "you're inside" right after that is catch-up too, so count that registration as well.
  const restoredAt = deviceReadings()?.native.restoreAt ?? null;
  const registeredAt = Math.max(s.geo.registeredAt ?? 0, restoredAt ?? 0) || null;
  const result = applyEvent(
    { ...s.geo, registeredAt },
    event,
    places.map((p) => p.id),
  );
  s.patch({ geo: result.state });
  if (!result.ping) return;
  const fix = await recentFix();
  const placeName = places.find((p) => p.id === result.ping!.placeId)?.name ?? '';
  queuePing({ ...result.ping, placeName }, fix);
  await flushOutbox();
  // Android woke us anyway: a good moment to pick up hub alerts too.
  await checkNotices();
}

function queuePing(ping: Omit<Ping, 'id'>, fix: Fix | null) {
  const full: Ping = {
    ...ping,
    id: newId('g'),
    ...(fix ? { latitude: fix.latitude, longitude: fix.longitude, accuracy: fix.accuracy } : {}),
  };
  useApp.getState().update((s) => ({
    outbox: enqueue(s.outbox, full, Date.now()),
    ...(fix && (!s.lastFix || fix.at >= s.lastFix.at) ? { lastFix: fix } : {}),
  }));
}

/**
 * "Share my location now": a fresh fix, sent as a "here" ping (the hub
 * saves it as your last known location). Also corrects which places
 * we're inside, in case Android missed something.
 */
export async function shareHere(): Promise<Fix> {
  await loaded();
  const fix = await currentFix();
  const places = livePlaces(useApp.getState().places);
  const here = placesAt(fix, places);
  useApp.getState().update((s) => ({
    geo: s.tracking
      ? insideFromFix(
          s.geo,
          here.map((p) => p.id),
          fix.at,
        )
      : s.geo,
  }));
  queuePing(
    {
      kind: 'here',
      placeId: here[0]?.id ?? '',
      placeName: here[0]?.name ?? '',
      at: fix.at,
    },
    fix,
  );
  await flushOutbox(true);
  return fix;
}

/**
 * Turning tracking on: start from where we actually are, so the first
 * departure counts and Android's catch-up arrivals aren't announced.
 */
export async function primeFromFix(): Promise<void> {
  const fix = await currentFix().catch(() => null);
  if (!fix) return;
  const places = livePlaces(useApp.getState().places);
  useApp.getState().update((s) => ({
    geo: insideFromFix(
      s.geo,
      placesAt(fix, places).map((p) => p.id),
      fix.at,
    ),
    lastFix: fix,
  }));
}
