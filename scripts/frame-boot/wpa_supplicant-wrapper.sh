#!/system/bin/sh
# Installed as /system/bin/wpa_supplicant; the original binary stays as wpa_supplicant.real.
# The AIC8800 has no stored MAC and picks a random one on every boot, which makes DHCP hand out
# a different IP each time. This pins the MAC before wpa_supplicant associates.
CONF=/data/local/frame-boot.conf
[ -r "$CONF" ] && . "$CONF"

# Drop the AiMOR vendor control port (TCP/UDP 7806) on every boot. The app is
# disabled too, but this keeps the cloud control channel closed at the firewall.
IPT=/system/bin/iptables
if [ -x "$IPT" ]; then
  "$IPT" -C OUTPUT -p tcp --dport 7806 -j DROP 2>/dev/null || "$IPT" -I OUTPUT 1 -p tcp --dport 7806 -j DROP
  "$IPT" -C OUTPUT -p udp --dport 7806 -j DROP 2>/dev/null || "$IPT" -I OUTPUT 1 -p udp --dport 7806 -j DROP
  log -t frame-block "blocked AiMOR port 7806 (tcp/udp)"
fi

if [ -n "$MAC" ]; then
  i=0
  while [ ! -e /sys/class/net/wlan0/address ] && [ "$i" -lt 10 ]; do
    sleep 1
    i=$((i + 1))
  done
  cur=$(cat /sys/class/net/wlan0/address 2>/dev/null)
  if [ -n "$cur" ] && [ "$cur" != "$MAC" ]; then
    ip link set wlan0 down
    ip link set wlan0 address "$MAC"
    log -t frame-fixmac "wpa_supplicant start: wlan0 $cur -> $MAC"
  fi
fi
exec /system/bin/wpa_supplicant.real "$@"
