#!/bin/bash
# Installs the app on an emulated phone, starts listening, and leaves it in the background for a while.
set -u
app=net.fieldcopy.app
adb install -r "$1" || exit 1
for p in RECORD_AUDIO POST_NOTIFICATIONS; do adb shell pm grant $app android.permission.$p; done
adb logcat -c
adb shell am start -W -n $app/.MainActivity

texts() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  adb shell cat /sdcard/ui.xml | tr '>' '\n' | grep "$app" | grep -oE ' (text|content-desc)="[^"]+"' | sort -u | tr '\n' ';'
  echo
}

# Presses what has a text, once it is there.
press() {
  for _ in $(seq 20); do
    adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
    at=$(adb shell cat /sdcard/ui.xml | tr '>' '\n' | grep -E "text=\"$1\"" | grep -oE 'bounds="[^"]+"' | tail -1 | grep -oE '[0-9]+' | tr '\n' ' ')
    if [ -n "$at" ]; then
      set -- "$1" $at
      adb shell input tap $((($2 + $4) / 2)) $((($3 + $5) / 2))
      echo "Pressed $1"
      return
    fi
    sleep 3
  done
  echo "Nothing says $1"
  return 1
}

works=0
press "Keep history" && sleep 2 && press "Start listening" || works=1
sleep 10
texts
adb exec-out screencap -p > listening.png
sleep 20
echo "Later: $(texts | grep -oE '"(Decoding|Listening|No sound coming in|[0-9]+ Hz[^"]*)"' | tr '\n' ' ')"
echo "Service: $(adb shell dumpsys activity services $app | grep -cE 'isForeground=true')"
adb shell dumpsys audio | grep -iE "recording|src:VOICE_RECOGNITION" | grep "$app" | tail -2
adb shell input keyevent KEYCODE_HOME
sleep 25
echo "In the background: $(adb shell dumpsys audio | grep "$app" | grep -iE "rec|silenced" | tail -4)"
adb shell dumpsys activity services $app | grep -q 'isForeground=true' || { echo "It stopped in the background"; works=1; }
adb shell pidof $app || { echo "It closed"; works=1; }
adb shell am start -W -n $app/.MainActivity > /dev/null
sleep 5
texts
sleep 20
echo "Later: $(texts | grep -oE '"(Decoding|Listening|No sound coming in|[0-9]+ Hz[^"]*)"' | tr '\n' ' ')"
adb exec-out screencap -p > back.png
press "Stop" || works=1
sleep 2
adb shell dumpsys activity services $app | grep -q 'isForeground=true' && { echo "It did not stop"; works=1; }
adb logcat -d | grep -E "AndroidRuntime|FATAL|UnsatisfiedLink|RustStdoutStderr|DEBUG  *:|Tauri|chromium.*(ERROR|CONSOLE)" | tail -60
exit $works
