# Hub location API (contract)

What the Salvato Hub server provides for this app and for OwnTracks. The
hub keeps the same file as `docs/location-api.md` (`salvato-home-hub`),
implemented in `routes/location.js`. Change both repos together; the hub
file is the reference. This app sends pings in batches of 50 (under the
hub's limit of 100).

All endpoints are under `/api/location/`, are reached over HTTPS through
Tailscale (`https://<hub>.<tailnet>.ts.net`), and require the hub's
`X-Hub: 1` header. The app also sends `X-App-Version: <app version>` on
every call (the hub records it as the device's app version). The hub's
host-name check already accepts `*.ts.net`.
Pairing screens show the address from `data\tailscale-url.txt`.

## Devices and tokens

- A parent or the admin opens **Settings → Family location → Pair a phone**, picks
  the person, and gets an 8-character code (A–Z, 0–9). The code works
  **once**, for **10 minutes**, and is stored hashed.
- Pairing returns a **device token**: 32 random bytes, base64url. The hub
  stores only its SHA-256 hash, with the person, device name, platform,
  app version, created and last-seen times.
- The token is good for `/api/location/*` only. It is **not** a sign-in to
  the main hub app (the in-app hub screen signs in the normal way).
- Revoking a device on the Devices page makes its next call answer 401;
  the app then forgets the token (and its queued pings, last fix and alert
  cursor, which belonged to that pairing) and posts one "Pair this phone
  again" notification.
- Pair attempts are rate-limited: 10 per 10 minutes per address (then
  `429 { "error": "Too many tries. Wait a few minutes." }`). A code is
  8 characters from 36 (about 2.8 × 10¹² values), used once and expires in
  10 minutes, so guessing within that limit is not practical.

### `POST /api/location/pair`

```json
{
  "code": "AB12CD34",
  "deviceName": "Galaxy Z Fold7",
  "platform": "android",
  "app": "salvato-hub-android",
  "version": "0.1.0"
}
```

→ `200 { "deviceId": "dev_…", "token": "…", "person": "Alex" }`
→ `400/401 { "error": "That code is wrong or expired." }`

### `DELETE /api/location/device`

Bearer token. The hub forgets this device. → `204`

## Pings

### `POST /api/location/pings`

Bearer token. Up to 100 pings a request (more are ignored, so send them in
batches of 100 at most), oldest first. Body limit 256 KB:

```json
{
  "pings": [
    {
      "id": "g_k3j9x0a1b2c3",
      "kind": "enter",
      "placeId": "p_…",
      "placeName": "Home",
      "at": 1764777600000,
      "latitude": 40.01,
      "longitude": -100.02,
      "accuracy": 12,
      "sync": true
    }
  ]
}
```

- `kind`: `enter`, `exit`, or `here` (a "share my location now"; `placeId`
  may be empty).
- `id` is unique per ping; a repeat is accepted and ignored (the phone
  retries after network failures).
- `sync: true`: Android catching up on where the phone already is (just
  after the places were registered). Update presence, **don't announce**.
- Coordinates are optional (no recent fix).
- `at` is when the phone handled the arrive/leave, in ms. The hub keeps it
  apart from when the ping arrived (pings can wait days in the phone's
  queue), shows `at` in the timeline, and de-duplicates by id and by
  (device, kind, place, `at`), so a retried or re-queued ping is stored once.

→ `200 { "accepted": ["g_…", …] }`. A 2xx settles the whole batch; drop
malformed pings rather than failing the request.

What the hub does with them:

1. **Last known location** per person: the newest ping with coordinates
   (lat, lon, accuracy, time). Only the latest is kept.
2. **Presence** per person: which place they're at (or "away since …").
3. **Announcements** in the family feed:
   - `enter` (not `sync`): "Alex arrived at Home" right away.
   - `exit`: held **3 minutes**; dropped (with the matching `enter`) if
     the same person re-enters the same place within that time. GPS at a
     circle's edge flaps; the hub is always on, so it does the waiting.
4. **Log**: arrive/leave times kept 30 days, then deleted.

Who sees what (household decision, 2026-12-03): each person opts in on
their own phone and can pause. Adults' place-level presence ("Home",
"Away since 3:10 PM") is visible to the household. Kids' presence and
locations are visible to parents and the admin only. Exact coordinates
and the log are for parents and the admin.

## Health (v0.36)

### `POST /api/location/heartbeat`

Bearer token. How arrive/leave is doing on this phone, so the hub can warn
when a phone goes quiet or can't track. The app sends it from its background
check (about every 15 minutes; at most hourly unless something below
changed) and when it opens. **No coordinates, names or tokens.** Body limit
8 KB; unknown fields are ignored, known ones are clipped to their type:

```json
{
  "version": "0.4.0",
  "at": 1764777600000,
  "tracking": true,
  "places": 3,
  "permissions": {
    "location": "always",
    "batteryUnrestricted": true,
    "backgroundRestricted": false,
    "standbyBucket": 10,
    "notifications": true,
    "locationOn": true
  },
  "geofences": { "count": 3, "registeredAt": 1764777000000, "lostAt": null, "restoredAt": null },
  "queue": 0,
  "lastError": "unreachable",
  "lastErrorAt": 1764770000000,
  "lastEventAt": 1764776000000,
  "lastSentAt": 1764776000000,
  "lastCheckAt": 1764777600000
}
```

- `permissions.location`: `always`, `whileUsing`, `undetermined`, `denied`
  or `unknown`. `standbyBucket`: Android's app standby bucket (10 active …
  45 restricted; Samsung's sleeping apps usually land at 45). `null` means
  the phone can't tell.
- `geofences.count`: places the app has registered with Android (0 when
  tracking is off or Android reported geofencing stopped). Android doesn't
  let an app confirm they're still registered; the app registers again after
  a restart, an app update, a loss, and every 6 hours.
- `lastError`: the last failed send, as a code: `unreachable` (no network,
  DNS, TLS or Tailscale: the app can't tell these apart), `timeout`,
  `stalled`, `revoked`, `forbidden`, `hub_4xx`, `hub_5xx`, `bad_reply`.

→ `200 { "ok": true }`. Hubs before v0.36 answer 404; the app ignores that.

What the hub does with it (Settings → Family location → Devices, Today's hub
status, and phone alerts):

- **Quiet phone**: an app phone with no call at all (heartbeat, alerts check
  or pings) for **12 hours**; an OwnTracks phone with nothing for
  **24 hours** (it reports only on movement, so a quiet night at home is
  normal).
- **Can't track** (from the latest heartbeat, while `tracking` is on):
  location not `always`, battery not unrestricted, background restricted or
  standby bucket 45+, location turned off, or `geofences.count` 0 with
  places set up.
- Each problem is shown on the Devices page and Today's hub status, and sent
  once a day while it lasts as a `system` alert to the house admin and a
  `family` alert to the phone's owner. It clears on its own when a later
  heartbeat (or any call, for a quiet phone) shows things are fine.

## Places

Household-wide, shared by every phone and by OwnTracks.

```json
{
  "id": "p_…",
  "name": "Home",
  "latitude": 40.01,
  "longitude": -100.02,
  "radiusMeters": 150,
  "updatedAt": 1764777600000,
  "deleted": false
}
```

- `GET /api/location/places` → `{ "places": [...] }`
- `PUT /api/location/places` with `{ "places": [...] }` (a parent's or the admin's phone only; others get 403): the hub merges by
  `id`, keeping the copy with the newer `updatedAt`, and answers with the
  full merged list. Radius 100–2000 m, name ≤ 40 chars, ≤ 20 places.
  Removed places stay as `deleted: true` for 30 days so every phone hears.

## Notifications (v0.27)

### `GET /api/location/notices?after=<n>`

Bearer token. The alerts the hub has for this phone's person since notice
number `after`, oldest first, at most 30 a call:

```json
{
  "notices": [
    { "n": 41, "at": 1764850000000, "kind": "chat", "title": "Alex", "body": "Dinner at 6" }
  ],
  "next": 41
}
```

- Call without `after` (a newly paired phone) to get just `next`: no backlog.
- Paging: when 30 come back, `next` is the 30th one's `n`; call again with
  it to get the rest. Fewer than 30 means you're caught up (`next` is the
  hub's newest number).
- Keep `next` and send it as `after` on the next call. If `after` is larger
  than the hub's newest number (the hub was restored), the answer is the
  same as without `after`.
- `kind` (hub v0.33): `family` (arrived/left), `chat`, `polls`, `tasks`,
  `pay` (paychecks and deposits, parents only), `billsDue`, `billsSoon`
  (parents only), `digest` (Sunday "your week"), `system` (hub health,
  house admin only), `security` (new phones, invites used, first sign-in
  on a device; admin and parents). The hub already applied the person's
  choices (Settings → Notifications) and roles.
- The app drops kinds it doesn't know (the cursor still moves past them),
  so a new kind needs an app update. `security` is sent as `family` unless
  the call lists it in `kinds=` (comma-separated, e.g.
  `?after=40&kinds=family,chat,security`), because apps up to 0.3.3 don't
  know it. From 0.3.4 the app sends `kinds=` with every kind it knows.
- Money, chat, digest, system and security alerts use Android channels set
  to private on the lock screen (text hidden until unlocked). A tap opens
  the hub at the matching page (`#chat`, `#bills`, `#money`, `#calendar`,
  `#today`; a fixed list in the app, never a value from the hub).
- The app checks about every 15 minutes in the background and whenever it
  opens; Android may stretch that when the phone is idle.
- When checks have failed for 24 hours, the app shows one notification on
  channel `hubDown`, once per outage ("Can't reach the home hub", or "The
  hub answered with an error" when it answered but not usefully); the hub
  can't report its own outage.

## OwnTracks (iPhone)

An iPhone uses the free OwnTracks app in **HTTP** mode:

- URL: `https://<hub>.<tailnet>.ts.net/api/location/owntracks`
- Authentication: on; username = the person's name, password = a device
  token made with **Pair a phone → iPhone: OwnTracks** (shown once).
- Mode: Significant changes (good battery).
- OwnTracks can't send `X-Hub`; this one endpoint is exempt and accepts
  only HTTP Basic with a valid OwnTracks token.
- `_type: "location"` → a `here` ping; `_type: "transition"` with
  `event: "enter" | "leave"` and `desc` (the region name) → `enter`/`exit`
  for the place with that name. Answer `[]`.
- `GET /api/location/owntracks/waypoints.otrw` (same auth): the places as
  an OwnTracks waypoints file, to import under Regions.

## Signed-in endpoints (the web app)

Normal hub session (approved device + PIN):

- `GET /api/location/presence` → `{ presence: [...], myDevices: <n> }`: presence filtered for the viewer as above; `myDevices` is how many paired phones (app or OwnTracks, not revoked) the viewer has.
- `GET /api/location/log?member=<id>&days=7` → `{ log: [...] }`: arrive/leave log (parents, or your own), 1–30 days.
- `POST /api/location/share { latitude, longitude, accuracy }` → `{ ok, placeName }`: "Share my location now" from the browser.
- `PUT /api/location/places { places }` (parents): same merge as the phone endpoint.
- `POST /api/location/import <Punchd export JSON>` (parents) → `{ places, added, updated }`: places with a matching name are updated, others added. The same import runs for files dropped in `data\placedrop\` (moved to `done\` or `bad\`); from v0.28 each import is all-or-nothing.
- `POST /api/location/codes { member, kind: "app" | "owntracks" }` (parents): a pairing code, or OwnTracks settings with a token shown once.
- `GET /api/location/devices`, `DELETE /api/location/devices/<id>` (parents): list and remove paired phones.

Live updates: open `/api/stream` connections get `{"coll":"presence","id":<member>,"doc":<view>}` lines, filtered per viewer.
