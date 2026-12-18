import crypto from 'node:crypto';

const COOKIE_NAME = 'pf_admin';
const SESSION_DAYS = 7;

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

function hmac(secret, value) {
  return crypto.createHmac('sha256', secret).update(value).digest();
}

function safeEqual(a, b) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export function createAuth({ password, secret }) {
  const salt = crypto.randomBytes(16);
  const passwordHash = crypto.scryptSync(password, salt, 64);

  function checkPassword(candidate) {
    if (typeof candidate !== 'string' || candidate.length === 0) return false;
    const candidateHash = crypto.scryptSync(candidate, salt, 64);
    return crypto.timingSafeEqual(candidateHash, passwordHash);
  }

  function createSessionCookie() {
    const exp = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
    const payload = b64url(JSON.stringify({ exp }));
    const sig = b64url(hmac(secret, payload));
    return `${COOKIE_NAME}=${payload}.${sig}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`;
  }

  function clearSessionCookie() {
    return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
  }

  function parseCookies(header) {
    const out = {};
    if (!header) return out;
    for (const part of header.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
    }
    return out;
  }

  function isAuthenticated(req) {
    const cookies = parseCookies(req.headers.cookie);
    const raw = cookies[COOKIE_NAME];
    if (!raw) return false;
    const dot = raw.lastIndexOf('.');
    if (dot === -1) return false;
    const payload = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    if (!safeEqual(sig, b64url(hmac(secret, payload)))) return false;
    try {
      const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      return typeof exp === 'number' && exp > Date.now();
    } catch {
      return false;
    }
  }

  function requireAdmin(req, res, next) {
    if (isAuthenticated(req)) return next();
    res.status(401).json({ error: 'Not logged in' });
  }

  return {
    checkPassword,
    createSessionCookie,
    clearSessionCookie,
    isAuthenticated,
    requireAdmin,
  };
}

export function createLoginThrottle({ maxAttempts = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const attempts = new Map();

  function prune(now) {
    if (attempts.size < 5000) return;
    for (const [key, entry] of attempts) {
      if (entry.resetAt <= now) attempts.delete(key);
    }
  }

  return {
    isBlocked(ip) {
      const entry = attempts.get(ip);
      if (!entry) return false;
      if (entry.resetAt <= Date.now()) {
        attempts.delete(ip);
        return false;
      }
      return entry.count >= maxAttempts;
    },
    fail(ip) {
      const now = Date.now();
      prune(now);
      const entry = attempts.get(ip);
      if (!entry || entry.resetAt <= now) {
        attempts.set(ip, { count: 1, resetAt: now + windowMs });
      } else {
        entry.count += 1;
      }
    },
    succeed(ip) {
      attempts.delete(ip);
    },
    retryAfterSeconds(ip) {
      const entry = attempts.get(ip);
      if (!entry) return 0;
      return Math.max(0, Math.ceil((entry.resetAt - Date.now()) / 1000));
    },
  };
}
