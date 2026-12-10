#!/bin/bash
set -x
APK=$(ls android/app/build/outputs/apk/debug/*.apk | head -1); ls -l "$APK"
echo "APK_SHA256 $(sha256sum "$APK" | cut -d' ' -f1) size=$(stat -c %s "$APK")"
unzip -l "$APK" | grep -E "lib/" | awk '{print $4}' | cut -d/ -f2 | sort | uniq -c
adb logcat -c
adb install -r "$APK" && echo INSTALL_OK
adb shell am start -W -n com.livingideas.library/.MainActivity
sleep 6
node scripts/ci/android-smoke.js android-smoke.json
echo "=== logcat tail (errors)"; adb logcat -d *:E | tail -40
