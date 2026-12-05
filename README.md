# Salvato Hub (Android)

The Salvato Home Hub on your phone. It opens straight into the full hub
(Today, House, Calendar, Meals, Bills, Money, Photos, Chat), served by the hub
on the OptiPlex, and adds what a browser can't do well:

- **Arrive and leave**: places (Home, Work, Gym) are circles registered with
  Android. Arriving or leaving one pings the hub, even with the app closed.
  Android watches with Google Play location, so there's no always-on GPS.
- **Last known location**: each ping carries the phone's latest fix, and
  "Share my location now" sends a fresh one. The hub keeps only the latest.
- **Places by coordinates**: paste from Google Maps or use where you are,
  with a 100 m – 1 km radius.
- **The whole hub**: the app's main screen. Android back steps back through
  hub pages; photo uploads and barcode scans can use the camera.
- **Works offline**: pings queue on the phone (up to 2 weeks) and send in
  order once the hub answers.

The geofencing comes from Punch'd (`xSOSAxDEXx/Time`, `src/geofence/`).

## Install

See [docs/install.md](docs/install.md). Short version: Actions → **Android
preview build** → Run workflow; then open the release on the phone and tap
the `.apk`.

## How it fits together

```
Android geofence ─▶ src/geo/task.ts ─▶ src/geo/handle.ts ─▶ src/core/engine.ts
                                              │                (what to send)
                                              ▼
                                       src/core/outbox.ts ─▶ src/hub/sync.ts ─▶ hub
```

- `src/core/`: pure logic (engine, outbox, places, address checks), tested.
- `src/geo/`: Android geofencing, location access, the background task.
- `src/hub/`: the hub API client, sync, and the token (Android Keystore).
- `src/app/`: screens (Expo Router). `src/ui/kit.tsx`: shared components.
- `docs/hub-api.md`: the endpoints the hub provides.

## Develop

```bash
npm ci             # exactly the versions in package-lock.json
npm run check      # typecheck + lint + prettier + jest
npm run android    # dev build on a connected phone
```

## Security

- The hub is reached over HTTPS (Tailscale) only; http addresses are refused.
- The device token lives in the Android Keystore (expo-secure-store), never
  in app storage, and the app has Android backup turned off.
- No household data (addresses, coordinates, names) is in this repo. Places
  live on the phone and the hub.
- Only the latest location is kept on the phone.
