# CLAUDE.md

Salvato Hub Android: companion app for the Salvato Home Hub
(`xSOSAxDEXx/salvato-home-hub`). Expo SDK 58, React Native 0.88, Expo
Router, zustand. Android only (iPhone family members use OwnTracks).

## Commands

```bash
npm run check   # typecheck + lint + prettier --check + privacy + jest; must pass before every commit
npm test -- src/core   # the pure logic tests
npm run format
```

The APK is built only by GitHub Actions (`android-preview.yml`, manual).
`check.yml` runs on every push and PR. `package-lock.json` is committed and
both workflows install with `npm ci` (cached). Change dependencies with
`npx expo install <pkg>` or `npm install <pkg>` and commit the updated
lockfile in the same PR.

## Rules

- **No household data in the repo**: no addresses, coordinates, hub
  hostnames, tailnet names, or people's names beyond the app's own name.
  Places live on the phone and the hub. Tests use made-up coordinates
  (lat 40.0x, lon -100.0x). `scripts/privacy-check.mjs` (in `npm run check`)
  fails on phone numbers other than 555-01xx, coordinates outside that box,
  real tailnet names and personal emails.
- **HTTPS only** to the hub (`src/core/hubUrl.ts`). Never add cleartext
  traffic or `usesCleartextTraffic`.
- The device token stays in `expo-secure-store` (`src/hub/token.ts`), never
  in zustand/AsyncStorage, logs, or the WebView.
- Keep only the latest location on the phone (`lastFix`). No history.
- Logic that decides what to send lives in `src/core/` as pure functions
  with tests. React Native code stays thin.
- The geofence task and the hub-alerts task (`src/notify/task.ts`) are
  defined in `index.ts` before the router (background wakes load no screens).
- Hub alerts are fetched from the hub: no push service. Don't add Google or
  Firebase services. (expo-notifications bundles firebase-messaging, unused
  because the app never registers for push; geofencing uses the phone's
  location services, which on most phones means Google Play services.)
- `docs/hub-api.md` is the contract with the hub. Change it together with
  the hub's routes.
- UI: labels on every control, 44 px+ tap targets, AA contrast (same rules
  as the hub).
