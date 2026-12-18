# FrameKiosk

A small Android kiosk app: a fullscreen WebView that shows the PhotoFrame
slideshow and reconnects automatically. Built for the living-room photo frame.

- Fullscreen, hides the status/navigation bars
- On-frame settings screen: slideshow URL, seconds per photo, shuffle, Ken Burns,
  clock/date, brightness, and keep-screen-on, with a live preview of the URL
- Open settings with the gear in the top-right corner, a long-press anywhere,
  or a three-finger tap; changes reload the slideshow immediately
- Keeps an app-private mirror of the slideshow page, photo list and images; it
  syncs every 60 seconds, downloads new photos, removes photos deleted or hidden
  on the server, and keeps showing the last complete mirror when the server or LAN
  is unavailable
- Retries the page after 10 s only when no cached copy is available
- Restarts on boot
- Default URL: `http://192.168.50.23:8090/slideshow`
- Targets SDK 28 (runs on Android 6+), so it installs on old frame firmware

Settings are stored in `shared_prefs/kiosk.xml` under `url`, `interval`,
`shuffle`, `kenburns`, `clock`, `brightness` (0 = system), and
`keep_screen_on`. The app appends the slideshow parameters to the URL itself,
so the URL field only needs the page address.

The local mirror is in `files/slideshow-cache/` (`slideshow.html`,
`slideshow.json`, `base.txt`, and `images/`). It is app-private internal storage,
survives APK updates, and is erased by clearing app data. Changing the URL's
origin/path invalidates it; changing only the slideshow query options does not.
The server remains the source of truth: new photos are downloaded and deleted or
hidden photos are pruned on the next successful sync.

## Build (no Android Studio needed)

```powershell
.\build.ps1
```

Produces `build\framekiosk.apk` (currently version 1.3, versionCode 4). The script
needs JDK 17 and Android build-tools 34 + platform 34 - this machine has them in
`..\tools` (see the main README of the PhotoFrame project), otherwise set
`ANDROID_HOME` and `JAVA_HOME`.

## Install on the frame

With ADB enabled on the frame (see `../docs/FRAME.md`):

```powershell
..\tools\platform-tools\adb.exe install -r build\framekiosk.apk
..\tools\platform-tools\adb.exe shell am start -n win.maxcheese3.framekiosk/.MainActivity
```

Avoid `am force-stop` when working remotely: on the actual frame it has been
followed by a reboot and Wi-Fi drop. An `install -r` is sufficient for updates,
and the slideshow page/list updates automatically every 60 seconds.

Optional - start the kiosk at boot as the Home app (Android 6, so use the
on-screen Home chooser instead of `cmd package`):

```powershell
..\tools\platform-tools\adb.exe shell am start -a android.intent.action.MAIN -c android.intent.category.HOME
```
