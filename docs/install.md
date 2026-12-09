# Installing and setting up

## 1. Build the APK

GitHub → this repo → **Actions** → **Android preview build** → **Run
workflow**. It takes about 15–25 minutes and publishes a pre-release named
"Salvato Hub test build N".

## 2. Install on the phone

1. On the phone, open the release page (Releases on the repo's front page)
   and tap `salvato-hub-N.apk` under Assets.
2. Open the download. Allow installs from your browser if Android asks.
3. Updates: install a newer build over the old one. Settings and places stay.

## 3. Connect to the hub

Needs Tailscale on the phone, signed in to the same tailnet as the hub.

1. On the hub: Settings → Devices → **Pair a phone**, pick the person.
2. In the app: **Connect**, enter the hub address and the code.

The app then opens the hub. The first time, the hub treats the app as a new
device: approve it from the admin phone (Settings → People & access), then sign
in with your PIN, like any phone.

## 4. Turn on arrive and leave

1. **Places** → **Add a place**: Home first. Paste coordinates from Google
   Maps (long-press the spot, tap the numbers to copy) or stand there and
   tap **Use where I am now**. 150 m suits a house; 250 m+ for work.
2. Tap **📍** at the top of the hub screen, then turn on **Ping the hub when I arrive or leave**.
3. Android asks for location: choose **While using the app**, then on the
   next page **Allow all the time**. Without "all the time", Android won't
   tell the app about arrivals with the app closed.
4. Open **📍** → **Location health** and fix anything marked ✗. Each row
   has a button to the right system setting. The ones that matter most:
   - **Battery: Unrestricted** (the button shows Android's "let it run in the
     background" dialog). Optimized can hold arrive/leave back for hours.
   - Samsung: Settings → Battery → **Background usage limits**. Salvato Hub
     must not be under Sleeping or Deep sleeping apps; add it to **Never
     sleeping apps**. One UI doesn't always tell apps, so check by hand.
   - Samsung: Settings → General management → Reset → **Auto restart at set
     times**. Off is best. Android forgets every geofence on a restart; the
     app registers them again about 90 seconds after the phone is unlocked,
     but nothing is tracked between the restart and the first unlock.
   - Tailscale: in the Tailscale app, turn on **Always-on VPN** (or Android
     Settings → Network → VPN → Tailscale → Always-on VPN), and set Tailscale's
     battery to Unrestricted too. When the hub can't be reached, pings wait on
     the phone and go out later with their original times.

## 5. Test

- Tap **Share my location now**: the hub shows your last known location.
- Walk or drive out past the circle and back. Expect the "left" ping within
  a few minutes (Android batches location to save battery) and "arrived"
  similarly. The hub only announces "left" if you stay gone 3 minutes.
- After installing an update, restarting the phone or turning location off
  and on, open **📍** once: **Location health** shows "Watching N places"
  and when they were registered. The hub's Settings → Family location →
  Devices shows the same for every phone, and warns when one goes quiet for
  12 hours or can't track.

## iPhone family members

No app needed: OwnTracks, set up as in docs/hub-api.md → OwnTracks. Or a
spare Android phone with this app, paired to their name.
