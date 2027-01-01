An early version of the Fieldcopy app. It turns Morse code into text, and has a logbook. Decoding runs on your device and works offline.

**Fixed in Conversation mode, on all devices**

- Stations get the right name and place more often. "DINNER IS RDY" no longer names a station Rdy, and "OP KEN KEN TOKYO TOKYO" gives Ken in Tokyo.
- US states are recognized as places, as in "IN WI WI".

See [version 0.5.0](https://github.com/marcusingramd/fieldcopy/releases/tag/app-v0.5.0) for the practice pages, keyer, Shack, recordings and language models on Windows, and for the new backups on Windows and Android.

| For | File |
| --- | --- |
| Android 8 or later, 64-bit | `_android.apk` |
| Windows 10 or 11, Intel or AMD | `_windows_x64.exe` |
| Windows 11 on ARM | `_windows_arm64.exe` |
| Raspberry Pi 4 or 5, 64-bit | `_arm64.deb` |

**Android:** open the file on the phone. The first time, Android asks you to allow your browser to install apps. Allow it, then go back and choose Install. It installs over earlier versions and keeps your log and settings. Correcting and summarizing text with Gemini Nano only works on some newer phones, such as the Pixel 9 and later, and is off until you turn it on.

**Windows:** it installs over earlier versions and keeps your log and settings. The installer isn't signed yet, so Windows shows "Windows protected your PC". Choose **More info**, then **Run anyway**.

**Raspberry Pi:** run `sudo apt install ./` followed by the name of the file. The Accurate and Conversation modes can be too slow on a Pi 4.

The Android and Windows apps tell you in Settings when there is a new version. Logs only move between devices with Export and Import.

As this is an early version, please report problems under [Issues](https://github.com/marcusingramd/fieldcopy/issues).
