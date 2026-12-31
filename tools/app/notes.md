This is an early version for trying out. It holds the decoder and the logbook, and works offline.

| For | File |
| --- | --- |
| Android 8 or later, 64-bit | `_android.apk` |
| Windows 10 or 11, Intel or AMD | `_windows_x64.exe` |
| Windows 11 on ARM | `_windows_arm64.exe` |
| Raspberry Pi 4 or 5, 64-bit | `_arm64.deb` |

**Android:** open the file on the phone. Android asks you to allow your browser to install apps the first time.

**Windows:** the installer isn't signed yet, so Windows shows "Windows protected your PC". Choose **More info**, then **Run anyway**.

**Raspberry Pi:** run `sudo apt install ./` followed by the name of the file. The Accurate and Conversation modes can be too slow on a Pi 4.

Logs only move between devices with Export and Import in the logbook.
