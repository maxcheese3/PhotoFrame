# PhotoFrame

A small self-hosted website for a WiFi photo frame. Friends and family upload
photos from their phones, the site keeps them at full resolution (only files over
5 MB are scaled down to fit 1280 x 800), and the frame displays them as a slideshow.

- Public gallery + upload for anyone (25 photos per IP per day by default)
- Portland mid-century design: Rose City logo and hero art with bridge, MAX,
  bicycle, and fir-tree motifs; automatic light/dark mode follows the device
- Masonry photo wall, keyboard-friendly lightbox, drag-and-drop uploads with
  previews, and live "new photos" notifications
- Optional "Temp" upload mode: silly photos leave the wall and frame after 7 days
  but remain in the admin library until deleted
- Crop-free, aspect-ratio-preserving storage: full resolution up to 5 MB, larger
  files scaled to fit 1280 x 800; every upload is auto-oriented and re-encoded as
  JPEG (metadata is not preserved)
- Admin area for managing photos (rename, hide from frame, delete)
- Likes (🚲) and comments on each photo from the lightbox; the frame shows a
  small, unobtrusive caption when a photo has more than one like or comments
- Fullscreen slideshow for the frame with optional Ken Burns motion, a clock,
  shuffle and a configurable interval; photos are aspect-fit in portrait or
  landscape, never stretched or cropped
- Frame-side local mirror: the kiosk syncs the slideshow every 60 seconds and
  keeps showing its last complete copy when the LAN server is unavailable
- Ready for a Cloudflare tunnel at `frame.maxcheese3.win`

## Requirements

- Node.js 22+ (developed on Node 24)
- Windows, macOS or Linux

## Setup

```powershell
npm install
```

Configuration lives in `.env` (already created, see `.env.example` for all options).
The admin password and session secret are generated for you in `.env` -
**keep that file private** (it is git-ignored).

## Run

### Docker (WSL2)

Docker Desktop must be using its WSL2 backend. From the project root:

```powershell
docker compose up -d --build
```

Useful commands:

```powershell
docker compose logs -f
docker compose restart
docker compose down
```

The app runs in the `photoframe` container with `restart: unless-stopped`. Its
SQLite database and uploads live in the Compose-managed `photoframe_app-data`
Docker volume rather than the Windows filesystem, which avoids SQLite locking
problems on bind mounts. Do not run the Docker container and the local Node
server at the same time - both use port 8090.

The previous manually-created `photoframe-data` volume was copied into
`photoframe_app-data` when the Compose setup was tidied; it is retained only as
a rollback copy and can be removed with
`docker volume rm photoframe-data` once you no longer need it.

To import a data directory into an empty volume, stop the app first, then run:

```powershell
docker run --rm --user root -v photoframe_app-data:/data -v "${PWD}\data:/seed:ro" `
  photoframe:latest sh -c "mkdir -p /data/uploads && cp -a /seed/photoframe.db* /data/ && cp -a /seed/uploads/. /data/uploads/ && chown -R node:node /data"
```

### Directly with Node

```powershell
npm start
```

- Gallery: <http://localhost:8090/>
- Admin: <http://localhost:8090/admin> (username is not needed, just the password)
- Slideshow (for the frame): <http://localhost:8090/slideshow>

From other devices on the LAN use `http://192.168.50.23:8090`. If Windows resolves
`localhost` to IPv6 first and the page times out, use `http://127.0.0.1:8090/`.

## Tests

```powershell
npm test
```

## Public access via Cloudflare tunnel

`cloudflared` is already installed on this machine. There are two ways to set it up.

### Option A - tunnel token (what you've used before)

1. In the Cloudflare dashboard: **Zero Trust > Networks > Tunnels > Create a tunnel**
   (name it e.g. `photoframe`), then under **Public Hostnames** add
   `frame.maxcheese3.win` pointing to `http://localhost:8090`.
2. Copy the connector token and put it in `.env`:

   ```
   CLOUDFLARE_TUNNEL_TOKEN=eyJhIjoi...
   ```

3. Start it on the host (the current default):

   ```powershell
   scripts\start-tunnel.ps1
   ```

   Or run it in Docker with the Compose `tunnel` profile. For the Docker
   connector, first change this hostname's service in the Cloudflare dashboard
   from `http://localhost:8090` to `http://photoframe:8090`, stop the host
   tunnel, then run:

   ```powershell
   docker compose --profile tunnel up -d
   ```

No `cloudflared` login or `config.yml` is needed in this mode - the ingress
rules live in the dashboard.

### Option B - named tunnel with a local config

```powershell
cloudflared tunnel login                      # opens browser, pick maxcheese3.win
cloudflared tunnel create photoframe           # note the tunnel ID it prints
cloudflared tunnel route dns photoframe frame.maxcheese3.win
```

Then copy `cloudflared\config.yml.example` to `cloudflared\config.yml`, put the
tunnel ID in it, and run:

```powershell
cloudflared --config cloudflared\config.yml tunnel run
```

To run it as a Windows service instead: `cloudflared service install` (run once
from an elevated shell, with the config in `%USERPROFILE%\.cloudflared\config.yml`).

The site is designed to work behind Cloudflare: the real visitor IP is read from
`CF-Connecting-IP` / `X-Forwarded-For` when the request arrives from a trusted
proxy (loopback, Docker's `172.16.0.0/12` bridge range, or an address/network
listed in `TRUSTED_PROXY_IPS`). The daily limit counts each saved photo per
client IP per server-local calendar day; it resets at local midnight, and
deleting photos does not refund the day's count.

## Keeping it running

- Docker: the container uses `restart: unless-stopped`, so Docker Desktop starts
  it again automatically.
- Local Node: `scripts\start.ps1` starts the web server.
- For autostart without Docker, create a Task Scheduler task that runs
  `scripts\start.ps1` at logon, and install cloudflared as a service as described
  above.

## Frame integration

See [docs/FRAME.md](docs/FRAME.md) for the full story. Short version: the frame
runs the included kiosk app (`frame-app/`) as its **default Home app** and shows
`http://192.168.50.23:8090/slideshow` fullscreen over the LAN. The stock AiMOR
app cannot display locally added photos (its library is cloud-account driven, and
its SD-card play control is hidden in an engineering-only layout). The kiosk has
an on-frame settings screen for the URL, timing, shuffle, Ken Burns, clock,
brightness and keep-awake - open it with the top-right gear, a long-press, or a
three-finger tap. The Wi-Fi MAC is pinned by `scripts\frame-boot/`, so the frame
keeps the same DHCP address (`192.168.50.103`) across reboots.

The kiosk also mirrors the slideshow page, photo list and images into app-private
storage on the frame. It syncs every 60 seconds, downloads new photos, removes
photos deleted or hidden on the server at the next successful sync, and starts
offline from its last complete mirror. The frame therefore only needs LAN access
to the server; internet/Cloudflare is only for remote uploads. The stock AiMOR app
is disabled, and the boot wrapper drops its TCP/UDP 7806 control port.

Useful frame scripts:

- `scripts\find-frame.ps1` - locate the frame's Wi-Fi ADB on the subnet
- `scripts\frame-boot\install-mac.ps1` - re-install the MAC pin over USB ADB

### Slideshow parameters

`/slideshow?interval=15&shuffle=1&kenburns=0&clock=1` - all optional:
`interval` seconds (default 15), `shuffle=1`, `kenburns=0` to disable the slow
zoom, `clock=1` to show time and date. The kiosk settings screen edits these for
you and reloads the page.

On the frame, tap the photo to show or hide the controls. Swipe left/right (or
use Prev/Next) to move through photos, Pause/Play to stop or resume automatic
advance, and Gallery to open a thumbnail grid; tapping a thumbnail jumps to
that photo.
