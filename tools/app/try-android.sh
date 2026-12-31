#!/bin/bash
# Installs the app on an emulated phone, starts listening, and leaves it in the background for a while.
set -u
app=net.fieldcopy.app
adb install -r "$1" || exit 1
for p in RECORD_AUDIO POST_NOTIFICATIONS; do adb shell pm grant $app android.permission.$p; done
# Messages about other apps on the emulator would cover this one.
adb shell settings put global hide_error_dialogs 1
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
    at=$(adb shell cat /sdcard/ui.xml | tr '>' '\n' | grep -E "(text|content-desc|hint)=\"$1\"" | grep -oE 'bounds="[^"]+"' | tail -1 | grep -oE '[0-9]+' | tr '\n' ' ')
    if [ -n "$at" ]; then
      set -- "$1" $at
      adb shell input tap $((($2 + $4) / 2)) $((($3 + $5) / 2))
      echo "Pressed $1"
      return
    fi
    sleep 3
  done
  echo "Nothing says $1. In front: $(adb shell dumpsys window | grep -m1 mCurrentFocus)"
  texts
  return 1
}

down() {
  adb shell input swipe 500 1500 500 300 200
  sleep 1
}

works=0
adb shell dumpsys package $app | grep primaryCpuAbi
# The emulator's home screen can start late and cover the app.
sleep 10
if adb shell dumpsys window | grep mCurrentFocus | grep -q -i launcher; then
  echo "The home screen covered the app: $(adb shell pidof $app || echo it is closed)"
  adb shell am start -W -n $app/.MainActivity
fi
press "Keep" && sleep 2 && press "Start listening" || { adb logcat -d -b crash | tail -40; exit 1; }
sleep 10
texts
adb exec-out screencap -p > listening.png
sleep 20
echo "Later: $(texts | grep -oE '"(Waiting for a signal|No sound coming in|[0-9]+ Hz[^"]*)"' | tr '\n' ' ')"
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
echo "Later: $(texts | grep -oE '"(Waiting for a signal|No sound coming in|[0-9]+ Hz[^"]*)"' | tr '\n' ' ')"
press "Record" && sleep 20 && press "Stop recording" || works=1
adb exec-out screencap -p > back.png
press "Stop" || works=1
sleep 2
adb shell dumpsys activity services $app | grep -q 'isForeground=true' && { echo "It did not stop"; works=1; }

# What was recorded must play.
press "History" && press "Recordings" && press "Play" && press "Pause" || works=1
adb exec-out screencap -p > recordings.png
press "Correct text" && sleep 2 || works=1
texts
press "Back" && press "Back" || works=1

# Conversation mode loads its own model, and the log its database.
press "Fast" && press "Conversation" && sleep 15 && press "Start listening" && sleep 8 || works=1
adb exec-out screencap -p > conversation.png
press "Stop" || works=1
press "Logbook" && press "New contact" && sleep 2 && press "Callsign" && sleep 1 || works=1
adb shell input text W1ABC
sleep 1
adb exec-out screencap -p > contact.png
adb shell dumpsys input_method | grep -q "mInputShown=true" && adb shell input keyevent KEYCODE_BACK && sleep 1
press "Log contact" || works=1
sleep 2
adb shell am force-stop $app
adb shell am start -W -n $app/.MainActivity > /dev/null
press "Logbook" && press "W1ABC" || works=1
sleep 2
adb exec-out screencap -p > logbook.png
# This phone has no Gemini Nano, but the library must get as far as to say so.
adb shell am force-stop $app
adb shell am start -W -n $app/.MainActivity > /dev/null
press "Settings" && sleep 5 && press "Check again" && sleep 5 || works=1
said=$(texts)
echo "$said"
echo "$said" | grep -q "Internal error" && works=1
adb exec-out screencap -p > settings.png
press "Back" && press "Practice" && press "I know the alphabet" && press "Word copy" && press "Start" && sleep 6 || works=1
adb exec-out screencap -p > practice.png
adb shell dumpsys audio | grep "$app" | grep -i player | tail -2
press "Exit" || works=1

# Shack gets its spots from the internet, and works out the forecast itself.
press "Shack" && press "Your station" && press "Town, coordinates, locator or callsign" && sleep 1 || works=1
adb shell input text london
sleep 8
texts
# There are several Londons.
press "United Kingdom" && sleep 25 || works=1
adb exec-out screencap -p > shack.png
said=$(texts)
echo "$said"
echo "$said" | grep -q "IO91" || { echo "The station is not London"; works=1; }
press "Space weather" && sleep 2 || works=1
texts
adb logcat -d -s System.err FileNotFoundException | tail -5
press "Keyer" && press "Keyboard" && press "Text to send" && sleep 1 || works=1
adb shell input text "CQ%sCQ%sDE%sK1ABC%sSK"
sleep 6
adb exec-out screencap -p > keyer.png
adb shell dumpsys input_method | grep -q "mInputShown=true" && adb shell input keyevent KEYCODE_BACK && sleep 1
press "Settings" || works=1
for _ in 1 2 3 4 5 6; do down; done
press "Licenses" && sleep 2 || works=1
adb exec-out screencap -p > licenses.png
press "Back" || works=1
for _ in 1 2 3 4 5 6; do down; done
press "Delete everything" && sleep 1 && press "Delete everything" && sleep 5 || works=1
adb shell pidof $app && { echo "It is still open"; works=1; }
adb shell am start -W -n $app/.MainActivity > /dev/null
press "Keep" && press "Logbook" && sleep 2 || works=1
texts | grep -q W1ABC && { echo "The log is still there"; works=1; }
echo "Crashes:"
adb logcat -d -b crash | tail -80
adb logcat -d | grep -E "UnsatisfiedLink|RustStdoutStderr|ActivityManager: (Process $app|Killing .*$app)|lowmemorykiller.*$app|libc  *: Fatal|chromium.*(ERROR|CONSOLE)" | tail -40
exit $works
