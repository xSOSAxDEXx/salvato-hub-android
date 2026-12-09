/**
 * The phone readings behind "Location health" (modules/hub-device, Android
 * only). Optional: a build without the module (or the test runner) gets
 * nulls, and the app carries on as before.
 */
import { requireOptionalNativeModule } from 'expo';

import type { NativeReadings } from '@/core/health';

type HubDeviceNative = {
  readings(): NativeReadings;
  openBatteryOptimization(): boolean;
  openNotificationSettings(): boolean;
  openAppDetails(): boolean;
};

const native = requireOptionalNativeModule<HubDeviceNative>('HubDevice');

export function deviceReadings(): NativeReadings | null {
  try {
    return native?.readings() ?? null;
  } catch {
    return null;
  }
}

const tryOpen = (fn: (() => boolean) | undefined) => {
  try {
    return fn ? fn() : false;
  } catch {
    return false;
  }
};

export const openBatteryOptimization = () => tryOpen(native?.openBatteryOptimization);
export const openNotificationSettings = () => tryOpen(native?.openNotificationSettings);
export const openAppDetails = () => tryOpen(native?.openAppDetails);
