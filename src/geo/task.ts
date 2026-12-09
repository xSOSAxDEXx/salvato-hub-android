import { GeofencingEventType, type LocationRegion } from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { loaded, useApp } from '@/store/app';

import { handleGeoEvent } from './handle';
import { GEOFENCE_TASK } from './native';

/**
 * Android runs this when the phone arrives at or leaves a place, even with
 * the app closed. It must be defined as soon as the app's code loads, before
 * any screen, so the entry file (index.ts) imports it first.
 */
TaskManager.defineTask<{ eventType: GeofencingEventType; region: LocationRegion }>(
  GEOFENCE_TASK,
  async ({ data, error }) => {
    // A background task must never throw: Android would log a crash and the
    // event would be lost. handleGeoEvent already swallows its own errors;
    // this also covers anything odd in what Android handed us.
    try {
      if (error) {
        // e.g. location turned off or access taken away: Android has dropped every circle. Shown on the
        // Location screen, and marked lost so the next check (geo/ensure.ts) registers them again.
        await loaded();
        useApp.getState().patch({
          geoLostAt: Date.now(),
          lastError: `Arrive/leave stopped working: ${error.message || 'unknown error'}`.slice(
            0,
            200,
          ),
        });
        return;
      }
      if (!data?.region?.identifier) return;
      await handleGeoEvent({
        kind: data.eventType === GeofencingEventType.Enter ? 'enter' : 'exit',
        placeId: String(data.region.identifier),
        at: Date.now(),
      });
    } catch {
      // nothing useful to do in the background
    }
  },
);
