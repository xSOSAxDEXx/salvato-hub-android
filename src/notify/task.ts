import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { backgroundCheck } from '@/geo/check';

/** The name stays as it was in 0.3.x, so phones updating keep their registered task. */
export const NOTICE_TASK = 'salvato-hub-notices';

/**
 * Android runs this about every 15 minutes (longer when the phone is idle),
 * even with the app closed, once it has a network. It keeps arrive and leave
 * registered, sends anything queued, the heartbeat, and fetches hub alerts
 * (geo/check.ts). Like the arrive/leave task, it's defined as soon as the
 * app's code loads (index.ts imports it), before any screen.
 */
TaskManager.defineTask(NOTICE_TASK, async () => {
  try {
    await backgroundCheck();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});
