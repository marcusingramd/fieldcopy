An early version of the Fieldcopy app. It turns Morse code into text, and has a logbook. Decoding runs on your device and works offline.

**New on Windows**

- **Practice:** the lessons, exercises and reference pages of [fieldcopy.net](https://fieldcopy.net/), with the same scoring.
- **Keyer:** send with a straight key or paddles and see your timing, or type and have it sent.
- **Shack:** a map with live DX, POTA and SOTA spots, space weather, and a band forecast that works offline.
- **Recordings:** record what the decoder hears, play it back and correct the text.
- **Language models:** download a small AI model in Settings to correct decoded text or sum up a conversation. It runs on your computer, needs 3 to 5 GB of memory and can make mistakes. The app runs it with Microsoft's Foundry Local, which connects to Microsoft for its list of models and may report that it is running. Your text is not sent.

**New on Windows and Android**

- **Backups:** choose what to export and import: progress, logbook, settings, decoded text and recordings. The files also work on [fieldcopy.net](https://fieldcopy.net/). Version 0.4.0 can't open files that have recordings or leave out your progress.

**Fixed on Android:** the title and the buttons of the decoder stay on one line with larger text.

Raspberry Pi has no new features in this version.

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
