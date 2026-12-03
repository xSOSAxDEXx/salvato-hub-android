import * as SecureStore from 'expo-secure-store';

/**
 * The device token the hub issued at pairing. Kept in the Android Keystore
 * (encrypted, this app only, never backed up), not in app storage. The hub
 * can revoke it at any time from its Devices page.
 */
const KEY = 'hub-device-token';

export const getToken = () => SecureStore.getItemAsync(KEY);
export const setToken = (token: string) => SecureStore.setItemAsync(KEY, token);
export const clearToken = () => SecureStore.deleteItemAsync(KEY);
