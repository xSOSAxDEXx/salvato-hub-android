#!/usr/bin/env bash
mkdir -p shots
app=com.salvatohub.app
look() {
  echo "=== LOOK $1"
  adb exec-out screencap -p > "shots/$1.png"
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null
  adb shell cat /sdcard/ui.xml | grep -oE '(text|content-desc)="[^"]+"|bounds="[^"]+"' | grep -A1 -E '^(text|content-desc)' | grep -v '^--' | paste - - | head -40
}
adb install -r "$1"
adb shell wm size; adb shell wm density
adb logcat -c
echo "##### warm link"
adb shell monkey -p $app -c android.intent.category.LAUNCHER 1 > /dev/null
sleep 25; look 1-launch
adb shell am start -W -a android.intent.action.VIEW -d "salvatohub://notifications" $app
sleep 3; look 2-warm-3s
sleep 8; look 3-warm-11s
adb shell input swipe 160 450 160 150; sleep 2; look 4-warm-scrolled
echo "##### second warm link, other screen"
adb shell am start -W -a android.intent.action.VIEW -d "salvatohub://location" $app
sleep 8; look 5-warm-location
echo "##### cold link"
adb shell am force-stop $app; sleep 2
adb shell am start -W -a android.intent.action.VIEW -d "salvatohub://notifications" $app
sleep 20; look 6-cold
echo "##### logs"
adb logcat -d -b crash | head -60
adb logcat -d -s ReactNativeJS:V ReactNative:W AndroidRuntime:E | tail -60
