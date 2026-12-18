import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { openDatabase } from './db.js';
import { clientIp as resolveClientIp, parseTrustedProxyList } from './client-ip.js';
import { createAuth, createLoginThrottle } from './auth.js';
import { createFrameVariant, createThumbnail, processImage } from './images.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const envPath = path.join(ROOT, '.env');
if (fs.existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

const PORT = Number(process.env.PORT || 8090);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const THUMB_DIR = path.join(DATA_DIR, 'thumbs');
const FRAME_DIR = path.join(DATA_DIR, 'frame');
const MAX_PER_DAY = Number(process.env.MAX_UPLOADS_PER_IP_PER_DAY || 25);
const MAX_FILE_MB = Number(process.env.MAX_FILE_MB || 25);
const MAX_FILES = Number(process.env.MAX_FILES_PER_REQUEST || 10);
const TEMP_PHOTO_DAYS = 7;
const TRUSTED_PROXY_IPS = parseTrustedProxyList(process.env.TRUSTED_PROXY_IPS);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

if (!ADMIN_PASSWORD) {
  console.error('ADMIN_PASSWORD is not set. Copy .env.example to .env and set it.');
  process.exit(1);
}

let sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret) {
  const secretFile = path.join(DATA_DIR, 'session-secret');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(secretFile)) {
    sessionSecret = fs.readFileSync(secretFile, 'utf8').trim();
  } else {
    sessionSecret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, sessionSecret, { mode: 0o600 });
  }
}

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(THUMB_DIR, { recursive: true });
fs.mkdirSync(FRAME_DIR, { recursive: true });

const db = openDatabase(DATA_DIR);
const auth = createAuth({ password: ADMIN_PASSWORD, secret: sessionSecret });
const loginThrottle = createLoginThrottle();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));

function clientIp(req) {
  return resolveClientIp(req, TRUSTED_PROXY_IPS);
}

function todayKey() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function secondsUntilTomorrow() {
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return Math.max(1, Math.ceil((tomorrow - now) / 1000));
}

function publicPhoto(row) {
  const expiresAt = row.expires_at || null;
  return {
    id: row.id,
    url: `/files/${row.filename}`,
    thumbUrl: `/thumbs/${row.filename}`,
    title: row.title,
    uploader: row.uploader,
    width: row.width,
    height: row.height,
    createdAt: row.created_at,
    visible: !!row.visible,
    temporary: Boolean(expiresAt),
    expiresAt,
    expired: expiresAt ? Date.parse(expiresAt) <= Date.now() : false,
    likeCount: db.getLikeCount(row.id),
    commentCount: db.getCommentCount(row.id),
  };
}

function publicPhotoRow(id) {
  const row = db.getPhoto(id);
  if (!row || !row.visible) return null;
  if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) return null;
  return row;
}

function serializeComment(row) {
  return {
    id: row.id,
    author: row.author,
    body: row.body,
    createdAt: row.created_at,
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: MAX_FILES },
  fileFilter(req, file, cb) {
    if (/^image\//.test(file.mimetype)) return cb(null, true);
    cb(Object.assign(new Error('Only image files are allowed'), { status: 415 }));
  },
});

app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));

app.get('/admin', (req, res) => res.sendFile(path.join(ROOT, 'public', 'admin.html')));
app.get('/slideshow', (req, res) => res.sendFile(path.join(ROOT, 'public', 'slideshow.html')));
app.get('/healthz', (req, res) => res.json({ ok: true }));

app.get('/files/:name', (req, res) => {
  const name = req.params.name;
  if (!/^[0-9a-f-]{36}\.jpg$/.test(name)) return res.status(404).end();
  if (!db.getPhotoByFilename(name)) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(path.join(UPLOAD_DIR, name));
});

app.get('/thumbs/:name', async (req, res) => {
  const name = req.params.name;
  if (!/^[0-9a-f-]{36}\.jpg$/.test(name)) return res.status(404).end();
  if (!db.getPhotoByFilename(name)) return res.status(404).end();

  const thumbPath = path.join(THUMB_DIR, name);
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  if (fs.existsSync(thumbPath)) return res.sendFile(thumbPath);

  const tmpPath = `${thumbPath}.${crypto.randomUUID()}.tmp`;
  try {
    await createThumbnail(path.join(UPLOAD_DIR, name), tmpPath);
    await fs.promises.rename(tmpPath, thumbPath);
    return res.sendFile(thumbPath);
  } catch (err) {
    await fs.promises.unlink(tmpPath).catch(() => {});
    if (fs.existsSync(thumbPath)) return res.sendFile(thumbPath);
    if (err.code === 'ENOENT') return res.status(404).end();
    console.error(err);
    return res.status(500).end();
  }
});

app.get('/frame/:name', async (req, res) => {
  const name = req.params.name;
  if (!/^[0-9a-f-]{36}\.jpg$/.test(name)) return res.status(404).end();
  if (!db.getPhotoByFilename(name)) return res.status(404).end();

  const framePath = path.join(FRAME_DIR, name);
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  if (fs.existsSync(framePath)) return res.sendFile(framePath);

  const tmpPath = `${framePath}.${crypto.randomUUID()}.tmp`;
  try {
    await createFrameVariant(path.join(UPLOAD_DIR, name), tmpPath);
    await fs.promises.rename(tmpPath, framePath);
    return res.sendFile(framePath);
  } catch (err) {
    await fs.promises.unlink(tmpPath).catch(() => {});
    if (fs.existsSync(framePath)) return res.sendFile(framePath);
    if (err.code === 'ENOENT') return res.status(404).end();
    console.error(err);
    return res.status(500).end();
  }
});

app.get('/api/photos', (req, res) => {
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 60));
  const { rows, total } = db.listPhotos({ offset, limit });
  res.json({ photos: rows.map(publicPhoto), total, offset, limit });
});

app.get('/api/photos/:id/comments', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || !publicPhotoRow(id)) return res.status(404).json({ error: 'Photo not found' });
  const ip = clientIp(req);
  res.json({
    comments: db.listComments(id).map(serializeComment),
    likeCount: db.getLikeCount(id),
    commentCount: db.getCommentCount(id),
    likedByMe: db.hasLiked(id, ip),
  });
});

app.post('/api/photos/:id/like', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || !publicPhotoRow(id)) return res.status(404).json({ error: 'Photo not found' });
  const result = db.toggleLike(id, clientIp(req));
  res.json({ ...result, commentCount: db.getCommentCount(id) });
});

app.post('/api/photos/:id/comments', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || !publicPhotoRow(id)) return res.status(404).json({ error: 'Photo not found' });
  const body = String(req.body?.body || '').trim();
  if (!body) return res.status(400).json({ error: 'Comment cannot be empty' });
  if (body.length > 500) return res.status(400).json({ error: 'Comment is too long' });
  const author = String(req.body?.author || '').trim().slice(0, 40) || null;
  const ip = clientIp(req);
  if (db.recentCommentCountByIp(ip) >= 30) {
    return res.status(429).json({ error: 'Too many comments today. Try again tomorrow.' });
  }
  const comment = db.addComment({ photoId: id, author, body, ip });
  res.status(201).json({
    comment: serializeComment(comment),
    likeCount: db.getLikeCount(id),
    commentCount: db.getCommentCount(id),
    likedByMe: db.hasLiked(id, ip),
  });
});

app.get('/api/slideshow', (req, res) => {
  res.json({
    photos: db.slideshowPhotos().map((row) => ({
      id: row.id,
      url: `/files/${row.filename}`,
      thumbUrl: `/thumbs/${row.filename}`,
      frameUrl: `/frame/${row.filename}`,
      title: row.title,
      uploader: row.uploader,
      likeCount: db.getLikeCount(row.id),
      commentCount: db.getCommentCount(row.id),
      comments: db.listComments(row.id).slice(-3).map(serializeComment),
    })),
    frameWidth: 1280,
    frameHeight: 800,
    serverTime: new Date().toISOString(),
  });
});

app.post('/api/photos', (req, res, next) => {
  upload.array('photos', MAX_FILES)(req, res, async (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: `Each photo must be under ${MAX_FILE_MB} MB` });
      }
      if (err.code === 'LIMIT_FILE_COUNT') {
        return res.status(400).json({ error: `At most ${MAX_FILES} photos per upload` });
      }
      return res.status(err.status || 400).json({ error: err.message || 'Upload failed' });
    }

    const files = req.files || [];
    if (files.length === 0) return res.status(400).json({ error: 'No photos uploaded' });

    const ip = clientIp(req);
    const day = todayKey();
    const uploader = String(req.body?.uploader || '').trim().slice(0, 40) || null;
    const temporary = /^(1|true|on|yes)$/i.test(String(req.body?.temporary || ''));
    const expiresAt = temporary
      ? new Date(Date.now() + TEMP_PHOTO_DAYS * 24 * 60 * 60 * 1000).toISOString()
      : null;

    const saved = [];
    const failed = [];
    let limitHit = false;

    for (const file of files) {
      if (limitHit) {
        failed.push({ name: file.originalname, error: 'Daily limit reached' });
        continue;
      }

      const slot = db.reserveUploadSlot(ip, day, MAX_PER_DAY);
      if (slot === null) {
        limitHit = true;
        failed.push({ name: file.originalname, error: 'Daily limit reached' });
        continue;
      }

      try {
        const image = await processImage(file.buffer);
        const filename = `${crypto.randomUUID()}.jpg`;
        await fs.promises.writeFile(path.join(UPLOAD_DIR, filename), image.data);
        const id = db.addPhoto({
          filename,
          originalName: file.originalname,
          uploader,
          mime: image.mime,
          width: image.width,
          height: image.height,
          bytes: image.data.length,
          ip,
          expiresAt,
        });
        saved.push({
          id,
          name: file.originalname,
          width: image.width,
          height: image.height,
          temporary,
          expiresAt,
        });
      } catch (e) {
        db.releaseUploadSlot(ip, day);
        failed.push({ name: file.originalname, error: e.message || 'Could not process image' });
      }
    }

    if (saved.length === 0) {
      const status = limitHit ? 429 : 422;
      if (limitHit) res.set('Retry-After', String(secondsUntilTomorrow()));
      return res.status(status).json({
        error: limitHit
          ? `Daily limit of ${MAX_PER_DAY} photos per person reached. Try again tomorrow.`
          : failed[0]?.error || 'No photos could be saved',
        failed,
        remaining: Math.max(0, MAX_PER_DAY - db.getUploadCount(ip, day)),
      });
    }

    res.status(201).json({
      saved,
      failed,
      remaining: Math.max(0, MAX_PER_DAY - db.getUploadCount(ip, day)),
    });
  });
});

app.post('/api/admin/login', (req, res) => {
  const ip = clientIp(req);
  if (loginThrottle.isBlocked(ip)) {
    res.set('Retry-After', String(loginThrottle.retryAfterSeconds(ip)));
    return res.status(429).json({ error: 'Too many attempts. Try again later.' });
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!auth.checkPassword(password)) {
    loginThrottle.fail(ip);
    return res.status(401).json({ error: 'Wrong password' });
  }
  loginThrottle.succeed(ip);
  res.set('Set-Cookie', auth.createSessionCookie());
  res.json({ ok: true });
});

app.post('/api/admin/logout', (req, res) => {
  res.set('Set-Cookie', auth.clearSessionCookie());
  res.json({ ok: true });
});

app.get('/api/admin/me', (req, res) => {
  res.json({ authenticated: auth.isAuthenticated(req) });
});

app.get('/api/admin/photos', auth.requireAdmin, (req, res) => {
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
  const { rows, total } = db.listPhotos({ offset, limit, includeHidden: true });
  res.json({
    photos: rows.map((row) => ({
      ...publicPhoto(row),
      filename: row.filename,
      originalName: row.original_name,
      bytes: row.bytes,
      ip: row.ip,
    })),
    total,
    offset,
    limit,
  });
});

app.patch('/api/admin/photos/:id', auth.requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Bad id' });
  const patch = {};
  if (typeof req.body?.title === 'string') patch.title = req.body.title.trim().slice(0, 120) || null;
  if (typeof req.body?.visible === 'boolean') patch.visible = req.body.visible;
  if (Object.keys(patch).length === 0) return res.status(400).json({ error: 'Nothing to update' });
  if (!db.updatePhoto(id, patch)) return res.status(404).json({ error: 'Photo not found' });
  res.json({ ok: true, photo: publicPhoto(db.getPhoto(id)) });
});

app.delete('/api/admin/photos/:id', auth.requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Bad id' });
  const row = db.getPhoto(id);
  if (!row) return res.status(404).json({ error: 'Photo not found' });
  db.deletePhoto(id);
  fs.promises.unlink(path.join(UPLOAD_DIR, row.filename)).catch(() => {});
  fs.promises.unlink(path.join(THUMB_DIR, row.filename)).catch(() => {});
  fs.promises.unlink(path.join(FRAME_DIR, row.filename)).catch(() => {});
  res.json({ ok: true });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Server error' });
});

app.listen(PORT, HOST, () => {
  console.log(`PhotoFrame server running at http://localhost:${PORT} (bind ${HOST})`);
  console.log(`Data directory: ${DATA_DIR}`);
});
