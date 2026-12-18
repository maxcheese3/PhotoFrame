# Frame integration notes

Last updated: 2026-12-14.

The frame is an AEEZO PF1007L-family Android photo frame. It now runs our kiosk app
as its Home app, displays this server's `/slideshow` over the LAN, and has its Wi-Fi
MAC pinned so it keeps the same DHCP address across reboots.

## Frame facts

| Item | Value |
| --- | --- |
| Model / board | AEEZO `astar-m86_8723cs` (Allwinner A33) |
| OS | Android 6.0.1 (MOB30R), SELinux disabled, rooted ADB |
| Screen | 1280 x 800, 160 dpi |
| WebView | 44.0.2403.119 (2016; frame-facing JS must stay ES5) |
| Serial | `a0082c7916e700000000` |
| USB | `1f3a:1002` - ADB, root, no key prompt |
| Wi-Fi chip | AIC8800; MAC pinned to `02:b1:08:b3:ef:e2` |
| LAN address | `192.168.50.103` (DHCP; server is `192.168.50.23:8090`) |
| Kiosk app | `win.maxcheese3.framekiosk`, set as default Home |

## Access

### USB ADB (root)

1. On the frame: Settings -> About -> tap **Model Number** until the password
   dialog appears -> enter `YHK88888888` -> switch **IS CLOSED** to **is open**.
2. Plug USB into this PC; `adb devices` shows `a0082c7916e700000000 device`.
   The mode survives reboots on this unit.

### Wi-Fi ADB

`persist.adb.tcp.port=5555` is set permanently (verified across reboots):

```powershell
adb connect 192.168.50.103:5555
scripts\find-frame.ps1    # if the IP ever changes
```

There is no key prompt (root adbd), so anyone on the LAN can control the frame.
Keep the network trusted; see the security note below about the vendor app.

## Kiosk app

- APK: `frame-app\build\framekiosk.apk` (package `win.maxcheese3.framekiosk`,
  version 1.3).
- It is the **default Home app**: Android boots straight into it. Verified after
  several real reboots (`mHomeProcess` / `mCurrentFocus` =
  `framekiosk.MainActivity`).
- Settings open from the gear in the top-right corner, a long-press, or a
  three-finger tap. They cover the slideshow URL, seconds per photo, shuffle,
  Ken Burns, clock/date, screen brightness, and keep-screen-on. The screen shows
  the effective URL and has Reset defaults / Cancel / Save and reload; changing
  the URL is no longer a bare prompt.
- Settings live in `/data/data/win.maxcheese3.framekiosk/shared_prefs/kiosk.xml`
  (`url`, `interval`, `shuffle`, `kenburns`, `clock`, `brightness`,
  `keep_screen_on`). The app appends the slideshow query parameters itself.
- Default URL: `http://192.168.50.23:8090/slideshow` - plain LAN HTTP because
  WebView 44's certificate store does not trust the current Cloudflare TLS chain.

### Local slideshow mirror

- The kiosk keeps an app-private mirror in
  `/data/data/win.maxcheese3.framekiosk/files/slideshow-cache/`: `slideshow.html`,
  `slideshow.json`, `base.txt`, and the current images under `images/`.
- On launch it serves the cached page/list immediately. One background sync runs
  right away and then every **60 seconds**: it fetches `/api/slideshow`, downloads
  any new `/files/...` images, atomically replaces the page/list, and deletes local
  images that the server no longer returns.
- New photos appear after the next successful sync and the slideshow's own 60 s
  list refresh. Hiding or deleting a photo on the server removes it from the frame
  at the next successful sync. The server remains the source of truth.
- If the server or LAN is unavailable, the frame keeps displaying its last complete
  mirror and keeps retrying; no internet connection is required for display. A
  cold start was verified with outbound TCP to `192.168.50.23:8090` blocked: the
  page and list came from cache, all four cached image files were present, and
  there was no crash.
- Docker Desktop on WSL2 (NAT mode) publishes the app port to the Windows host
  but LAN devices such as the frame can time out connecting to
  `192.168.50.23:8090` even though ping works; the frame logs
  `sync failed: failed to connect ... (port 8090)`. Fix by allowing inbound
  TCP 8090 on the Public firewall profile restricted to the local subnet
  (elevated PowerShell: `New-NetFirewallRule -DisplayName 'PhotoFrame LAN 8090'
  -Direction Inbound -Protocol TCP -LocalPort 8090 -RemoteAddress LocalSubnet
  -Profile Public -Action Allow`), or by enabling Docker Desktop mirrored
  networking. Until then, refresh the mirror manually over ADB and relaunch
  the kiosk with `adb install -r` + start Home (avoid `am force-stop`).
- The cache is internal app storage, separate from the SD card. It survives APK
  updates but is erased by clearing the app's data. Changing the URL's origin or
  path invalidates it; changing only query parameters (interval, shuffle, etc.)
  does not.
- Photo-list changes (new, hidden or deleted photos) need no restart. The sync
  also refreshes the cached page HTML, but the running WebView keeps the page it
  already loaded, so HTML/CSS/JS changes apply at the next kiosk launch. Avoid
  `am force-stop` while remote: on this unit it has left the frame without its
  Home/keep-awake app and it can reboot or drop Wi-Fi. For a page change or APK
  update, use `adb install -r` (it stops the app automatically) and start Home
  immediately afterwards:

  ```powershell
  adb install -r frame-app\build\framekiosk.apk
  adb shell "am start -a android.intent.action.MAIN -c android.intent.category.HOME"
  ```

## Stable Wi-Fi MAC / IP

The AIC8800 has no stored MAC and picks a random `88:00:33:...` address each boot,
so DHCP handed out a new IP every time. Fix, derived from the
[wesbos/photo-frame-dashboard](https://github.com/wesbos/photo-frame-dashboard)
PF1007L notes:

- `/system/bin/wpa_supplicant` is a shell wrapper; the real binary is
  `/system/bin/wpa_supplicant.real`.
- The wrapper reads `/data/local/frame-boot.conf` (`MAC=02:b1:08:b3:ef:e2`),
  sets `wlan0`'s address, then execs the real supplicant - before association,
  so the router only ever sees the pinned MAC.
- It logs each boot to logcat: `adb logcat -s frame-fixmac`:
  `wpa_supplicant start: wlan0 88:00:33:77:78:15 -> 02:b1:08:b3:ef:e2`

Installer (USB ADB, idempotent, remounts `/system` rw/ro):

```powershell
scripts\frame-boot\install-mac.ps1
```

Repo files: `scripts\frame-boot\{wpa_supplicant-wrapper.sh,frame-boot.conf,install-mac.sh,install-mac.ps1}`.

Verification on 2026-12-14: three boots (two deliberate reboots plus a power blip)
all came up with MAC `02:b1:08:b3:ef:e2` and IP `192.168.50.103`, with the kiosk
auto-started. Optional: reserve `02:b1:08:b3:ef:e2` -> `192.168.50.103` in the
router's DHCP table to make it explicit.

- Change the MAC: edit `MAC=` in `/data/local/frame-boot.conf`, reboot.
- Recovery if Wi-Fi stops working (over USB ADB):

  ```sh
  mount -o remount,rw /system
  mv /system/bin/wpa_supplicant.real /system/bin/wpa_supplicant
  reboot
  ```

- `/data/wifimac.txt` and `/system/bin/setmacaddr` (init service `engsetmacaddr`)
  are unrelated legacy XRADIO logic; they do not affect `wlan0`.

## Stock AiMOR app (why we do not use it)

`com.efercro.os.aimor` is a privileged system launcher. Its slideshow library is
**cloud-account driven**; local files are not supported for internal storage:

- A test JPEG in `/sdcard/DCIM/` was indexed by MediaStore ("Storage: Pictures 5")
  and still never appeared in Gallery/Slideshow.
- Injecting a row into its `MEDIA_BEAN` DB did nothing; the app wipes and rebuilds
  that table from its cloud on launch.
- An exFAT card mounts at `/storage/extsd` (`df` reported 59.5 GB free; the vendor
  UI showed 27.80 GB available), and the vendor app can browse it
  under **Storage > File preview** (the SD root, `DCIM/Camera`, `Pictures`, etc.).
  But the "Play ext storage" control exists only in the hidden Recovery Mode
  layout (`fragment_recovery`, obfuscated `res/TY.xml`, `tb_play_ext_storage`),
  set to `visibility=gone`; it never appears with the card inserted. Recovery
  Mode itself only offers Backup / Restore / Clear user data / Factory reset /
  Reset network. The normal Slideshow and Gallery screens stay cloud-only, so
  there is no user-facing way to play SD-card photos.
- A vendor DB backup is on the frame at `/data/local/tmp/db_aimor.db.bak`.

**Status (2026-12-14):** the AiMOR app is disabled with
`pm disable-user --user 0 com.efercro.os.aimor`, and outbound TCP/UDP 7806 is
dropped by the boot wrapper. The rules survived a real reboot, and the vendor app
had no running process. To reverse the app disable:

```sh
pm enable com.efercro.os.aimor
```

The vendor app accepts root shell commands from the vendor's cloud service (TCP
7806 outbound). The on-device block is sufficient for normal use; a router-level
outbound block is optional extra defense. Keep ADB available only on a trusted
network.

## Uploaded photo handling

- Files at or below 5 MB keep their full pixel dimensions.
- Files over 5 MB are scaled to fit inside 1280 x 800, without enlargement,
  cropping or any aspect-ratio change.
- Every upload is auto-oriented and re-encoded as JPEG quality 82; original
  EXIF/metadata is not preserved.
- Slideshow layout: the stage fills the WebView in either orientation (verified
  visually in portrait 800x1280 and tested at landscape 1280x800), and the page
  computes explicit contain-fit `width`, `height`, `left` and `top` in JavaScript
  for every photo. It does not rely on CSS `object-fit`, which distorted images in
  WebView 44. Photos are letterboxed, never stretched, and are refitted on a
  resize/orientation change.
- WebView 44 ignores EXIF orientation in `<img>`, so orientation is normalized by
  the server before the frame sees the file.

## Slideshow options

The slideshow is plain HTML/JS (ES5) served by this server and refreshed every
60 seconds. URL parameters:

| Parameter | Default | Meaning |
| --- | --- | --- |
| `interval` | `15` | Seconds per photo (clamped 4-600) |
| `shuffle` | off | `?shuffle=1` for random order |
| `kenburns` | on | `?kenburns=0` disables the slow zoom/pan |
| `clock` | off | `?clock=1` shows a clock and date |

These are exactly the controls the kiosk settings screen edits; it builds this
URL and reloads. You can still set them directly in the kiosk URL.

Touch interaction on the slideshow page:

- Tap the photo to show or hide the bottom controls.
- Swipe left for the next photo and swipe right for the previous photo; the
  on-screen Prev/Next buttons do the same, including returning to the photo
  you came from after swiping back.
- Pause stops automatic advance and the Ken Burns motion; Play resumes it.
- Gallery opens a thumbnail grid of the frame's photos. Tapping a thumbnail
  jumps to that photo; Close returns to the slideshow. The grid uses the
  server's cached thumbnails when available and falls back to the mirrored
  full image.

On this frame the Ken Burns animation renders at roughly 45-50 fps with a
27 ms 90th-percentile frame time; if it ever feels too heavy, set the kiosk URL
to `.../slideshow?kenburns=0`.

## Notes and history

- First contact was at the old DHCP address `192.168.50.24`; only TCP 8086
  (AiMOR's paired file service) was open, and USB initially exposed mass storage
  only. Root USB ADB came from the hidden test-app switch, then Wi-Fi ADB and
  the kiosk app followed.
- Around 15:12 on 2026-12-14 the frame dropped off USB and Wi-Fi for ~2 minutes
  and returned with its clock reset; there was no kernel panic/log (`/proc/last_kmsg`
  absent), which is consistent with a power interruption rather than a software
  crash. The MAC pin, IP and kiosk came back on their own. If reboots recur,
  check the power adapter/cable.
- On 2026-12-14 the stock SD path was retested with the exFAT card and test photos
  (`df` reported 59.5 GB free on `/storage/extsd`; the vendor UI showed 27.80 GB
  available). The vendor app browses the card but never exposes a play control (see
  above), so we added the touchscreen settings to the kiosk instead. The test
  files and stale MediaStore rows were removed; the card is left empty (standard
  `DCIM`/`Pictures` folders only).
- A remote `am force-stop` during the local-cache offline test was followed by a
  frame reboot. It returned with its cache, MAC, IP and kiosk intact, and the boot
  wrapper restored the 7806 rules. Routine restarts now avoid force-stop.
- Photos looked stretched on the frame while the website was correct (WebView 44
  mishandled `object-fit: contain` on the animated slideshow images, and the
  portrait-oriented frame squeezed the old fixed 1280x800 stage). The slideshow
  now fills the viewport and sets explicit contain-fit dimensions in JS; verified
  with an on-frame screenshot in portrait.
- The web server side (upload, gallery, admin, slideshow) is independent of the
  frame; see the main README.
