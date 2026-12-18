export function parseTrustedProxyList(value) {
  return String(value || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

export function normalizeIp(value) {
  return String(value || '').trim().replace(/^::ffff:/i, '');
}

function ipv4Octets(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const octets = parts.map((part) => Number(part));
  if (octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return octets;
}

function ipv4InCidr(ip, cidr) {
  const [network, bitsText] = String(cidr).split('/');
  const bits = Number(bitsText);
  const ipOctets = ipv4Octets(ip);
  const netOctets = ipv4Octets(network);
  if (!ipOctets || !netOctets || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  if (bits === 0) return true;

  const toInt = (octets) => ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
  const mask = bits === 32 ? 0xffffffff : (0xffffffff << (32 - bits)) >>> 0;
  return (toInt(ipOctets) & mask) === (toInt(netOctets) & mask);
}

export function isTrustedProxy(remote, trustedProxies = []) {
  const ip = normalizeIp(remote);
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true;

  for (const entry of trustedProxies) {
    const trusted = normalizeIp(entry);
    if (trusted.includes('/')) {
      if (ipv4InCidr(ip, trusted)) return true;
    } else if (ip === trusted) {
      return true;
    }
  }

  // Docker Desktop/bridge traffic reaches the published port from a
  // 172.16.0.0/12 gateway or container address, even when the real client is
  // remote. Forwarded headers are trusted from that range by default; set
  // TRUSTED_PROXY_IPS to add other proxy addresses/networks.
  const octets = ipv4Octets(ip);
  return Boolean(octets && octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31);
}

export function clientIp(req, trustedProxies = parseTrustedProxyList(process.env.TRUSTED_PROXY_IPS)) {
  const remote = normalizeIp(req.socket?.remoteAddress || '') || 'unknown';
  if (!isTrustedProxy(remote, trustedProxies)) return remote;

  const getHeader = (name) => {
    if (typeof req.get === 'function') return req.get(name);
    return req.headers?.[name.toLowerCase()];
  };

  const cloudflareIp = normalizeIp(getHeader('cf-connecting-ip') || '');
  if (cloudflareIp) return cloudflareIp;

  const forwardedFor = getHeader('x-forwarded-for');
  if (forwardedFor) {
    const first = normalizeIp(String(forwardedFor).split(',')[0]);
    if (first) return first;
  }

  return remote;
}
