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
4. Samsung: Settings → Apps → Salvato Hub → Battery → **Unrestricted**, so
   One UI doesn't put the app to sleep and delay pings.

## 5. Test

- Tap **Share my location now**: the hub shows your last known location.
- Walk or drive out past the circle and back. Expect the "left" ping within
  a few minutes (Android batches location to save battery) and "arrived"
  similarly. The hub only announces "left" if you stay gone 3 minutes.

## iPhone family members

No app needed: OwnTracks, set up as in docs/hub-api.md → OwnTracks. Or a
spare Android phone with this app, paired to their name.
