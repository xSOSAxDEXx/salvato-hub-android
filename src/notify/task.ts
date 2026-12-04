import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { checkNotices } from './check';

export const NOTICE_TASK = 'salvato-hub-notices';

/**
 * Android runs this about every 15 minutes (longer when the phone is idle),
 * even with the app closed. Like the arrive/leave task, it's defined as soon
 * as the app's code loads (index.ts imports it), before any screen.
 */
TaskManager.defineTask(NOTICE_TASK, async () => {
  try {
    await checkNotices();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});
