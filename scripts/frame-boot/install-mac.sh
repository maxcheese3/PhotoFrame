#!/system/bin/sh
# Runs on the frame (root ADB). Installs the wpa_supplicant wrapper that pins the Wi-Fi MAC.
# Safe to re-run; it only moves the original binary once.
set -e
B=/system/bin
T=/data/local/tmp/frame-boot

if [ ! -e "$B/wpa_supplicant.real" ]; then
  magic=$(dd if="$B/wpa_supplicant" bs=4 count=1 2>/dev/null | od -An -c | tr -d ' ')
  if [ "$magic" != "177ELF" ]; then
    echo "FAIL: $B/wpa_supplicant is not the original ELF binary"
    exit 1
  fi
  echo "moving original binary to wpa_supplicant.real"
  mv "$B/wpa_supplicant" "$B/wpa_supplicant.real"
fi

cp "$T/wpa_supplicant-wrapper.sh" "$B/wpa_supplicant"
chown root:shell "$B/wpa_supplicant"
chmod 0755 "$B/wpa_supplicant"

cp "$T/frame-boot.conf" /data/local/frame-boot.conf
chown root:root /data/local/frame-boot.conf
chmod 0600 /data/local/frame-boot.conf
sync

echo "installed"
ls -la "$B/wpa_supplicant" "$B/wpa_supplicant.real" /data/local/frame-boot.conf
echo "wrapper first line: $(head -n 1 "$B/wpa_supplicant")"
