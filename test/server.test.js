import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomFillSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { openDatabase } from '../src/db.js';
import { clientIp } from '../src/client-ip.js';

const PORT = 18090;
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN_PASSWORD = 'test-password';
const DAY_LIMIT = 3;

let child;
let dataDir;
let cookie = '';

async function waitForServer(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/healthz`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server did not start');
}

async function makeImage(width, height, format = 'jpeg') {
  const img = sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 120, b: 80 } },
  });
  return format === 'png' ? img.png().toBuffer() : img.jpeg().toBuffer();
}

async function makeNoiseImage(width, height) {
  const raw = Buffer.alloc(width * height * 3);
  randomFillSync(raw);
  return sharp(raw, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 100, chromaSubsampling: '4:4:4' })
    .toBuffer();
}

async function upload(buffer, name = 'photo.jpg', type = 'image/jpeg', ip = '', temporary = false) {
  const form = new FormData();
  form.append('photos', new Blob([buffer], { type }), name);
  if (temporary) form.append('temporary', 'true');
  const headers = ip ? { 'x-forwarded-for': ip } : undefined;
  return fetch(`${BASE}/api/photos`, { method: 'POST', body: form, headers });
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'photoframe-test-'));
  child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/server.js'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      ADMIN_PASSWORD,
      SESSION_SECRET: 'test-secret',
      MAX_UPLOADS_PER_IP_PER_DAY: String(DAY_LIMIT),
    },
    stdio: 'ignore',
  });
  await waitForServer();
});

after(async () => {
  if (child) {
    const exited = new Promise((r) => child.once('exit', r));
    child.kill();
    await exited;
  }
  if (dataDir) {
    for (let i = 0; i < 10; i++) {
      try {
        fs.rmSync(dataDir, { recursive: true, force: true });
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
  }
});

test('existing photo databases gain the temp expiry column', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'photoframe-migrate-'));
  try {
    const old = new DatabaseSync(path.join(dir, 'photoframe.db'));
    old.exec(`
      CREATE TABLE photos (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        filename      TEXT    NOT NULL UNIQUE,
        original_name TEXT,
        title         TEXT,
        uploader      TEXT,
        mime          TEXT    NOT NULL,
        width         INTEGER,
        height        INTEGER,
        bytes         INTEGER,
        ip            TEXT,
        visible       INTEGER NOT NULL DEFAULT 1,
        created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      );
      INSERT INTO photos (filename, mime) VALUES ('old.jpg', 'image/jpeg');
    `);
    old.close();

    const db = openDatabase(dir);
    try {
      const columns = db.raw.prepare('PRAGMA table_info(photos)').all().map((column) => column.name);
      assert.ok(columns.includes('expires_at'));
      assert.equal(db.getPhoto(1).expires_at, null);
    } finally {
      db.raw.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('client IP trusts forwarded headers from Docker gateways only', () => {
  const fakeReq = (remoteAddress, headers = {}) => ({
    socket: { remoteAddress },
    get(name) { return headers[name.toLowerCase()]; },
  });

  assert.equal(
    clientIp(fakeReq('172.22.0.1', { 'cf-connecting-ip': '203.0.113.10' }), []),
    '203.0.113.10',
  );
  assert.equal(
    clientIp(fakeReq('::ffff:172.22.0.1', { 'x-forwarded-for': '198.51.100.7, 172.22.0.1' }), []),
    '198.51.100.7',
  );
  assert.equal(
    clientIp(fakeReq('203.0.113.99', { 'cf-connecting-ip': '198.51.100.7' }), []),
    '203.0.113.99',
  );
  assert.equal(
    clientIp(fakeReq('192.168.50.44', { 'cf-connecting-ip': '198.51.100.7' }), ['192.168.50.0/24']),
    '198.51.100.7',
  );
});

test('gallery page is served', async () => {
  const res = await fetch(`${BASE}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Family Frame/i);
});

test('image over 5 MB is downscaled to fit 1280x800 without cropping', async () => {
  const big = await makeNoiseImage(3000, 2000);
  assert.ok(big.length > 5 * 1024 * 1024, 'fixture should be over 5 MB');
  const res = await upload(big);
  assert.equal(res.status, 201);
  const data = await res.json();
  assert.equal(data.saved.length, 1);
  assert.ok(data.saved[0].width <= 1280);
  assert.ok(data.saved[0].height <= 800);
  assert.ok(Math.abs(data.saved[0].width / data.saved[0].height - 1.5) < 0.01);

  const photos = await (await fetch(`${BASE}/api/photos`)).json();
  const photo = photos.photos[0];
  const img = await fetch(`${BASE}${photo.url}`);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');

  const thumb = await fetch(`${BASE}${photo.thumbUrl}`);
  assert.equal(thumb.status, 200);
  assert.equal(thumb.headers.get('content-type'), 'image/jpeg');
  const thumbMeta = await sharp(Buffer.from(await thumb.arrayBuffer())).metadata();
  assert.ok(thumbMeta.width <= 640);
  assert.ok(thumbMeta.height <= 640);
});

test('large-dimension image under 5 MB is not resized', async () => {
  const large = await makeImage(2000, 1200);
  assert.ok(large.length < 5 * 1024 * 1024, 'fixture should be under 5 MB');
  const res = await upload(large);
  assert.equal(res.status, 201);
  const data = await res.json();
  assert.equal(data.saved[0].width, 2000);
  assert.equal(data.saved[0].height, 1200);
});

test('non-image payload is rejected and does not consume quota', async () => {
  const res = await upload(Buffer.from('hello world'), 'note.txt', 'text/plain');
  assert.equal(res.status, 415);
});

test('daily per-IP limit is enforced', async () => {
  const img = await makeImage(640, 480);
  const third = await upload(img);
  assert.equal(third.status, 201, 'third upload should still be allowed');
  const fourth = await upload(img);
  assert.equal(fourth.status, 429);
  const body = await fourth.json();
  assert.match(body.error, /limit/i);
});

test('admin login rejects wrong password', async () => {
  const res = await fetch(`${BASE}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'nope' }),
  });
  assert.equal(res.status, 401);
});

test('admin can log in, rename, hide and delete', async () => {
  const login = await fetch(`${BASE}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: ADMIN_PASSWORD }),
  });
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie').split(';')[0];

  const list = await (await fetch(`${BASE}/api/admin/photos`, { headers: { cookie } })).json();
  assert.ok(list.total >= 3);
  const id = list.photos[0].id;
  const thumbUrl = list.photos[0].thumbUrl;

  const patch = await fetch(`${BASE}/api/admin/photos/${id}`, {
    method: 'PATCH',
    headers: { cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Beach day', visible: false }),
  });
  assert.equal(patch.status, 200);

  const publicList = await (await fetch(`${BASE}/api/photos`)).json();
  assert.ok(!publicList.photos.some((p) => p.id === id), 'hidden photo must not appear publicly');

  const del = await fetch(`${BASE}/api/admin/photos/${id}`, { method: 'DELETE', headers: { cookie } });
  assert.equal(del.status, 200);
  assert.equal((await fetch(`${BASE}${thumbUrl}`)).status, 404);

  const after = await (await fetch(`${BASE}/api/admin/photos`, { headers: { cookie } })).json();
  assert.ok(!after.photos.some((p) => p.id === id));
});

test('temp uploads expire from public views but remain in the admin library', async () => {
  const img = await makeImage(640, 480);
  const res = await upload(img, 'meme.jpg', 'image/jpeg', '203.0.113.9', true);
  assert.equal(res.status, 201);
  const data = await res.json();
  const saved = data.saved[0];
  assert.equal(saved.temporary, true);
  assert.ok(saved.expiresAt);

  const publicBefore = await (await fetch(`${BASE}/api/photos`)).json();
  assert.ok(publicBefore.photos.some((p) => p.id === saved.id));
  const showBefore = await (await fetch(`${BASE}/api/slideshow`)).json();
  assert.ok(showBefore.photos.some((p) => p.id === saved.id));
  const adminBefore = await (await fetch(`${BASE}/api/admin/photos`, { headers: { cookie } })).json();
  const adminPhoto = adminBefore.photos.find((p) => p.id === saved.id);
  assert.equal(adminPhoto.temporary, true);
  assert.equal(adminPhoto.expired, false);

  let tempDb;
  try {
    tempDb = new DatabaseSync(path.join(dataDir, 'photoframe.db'));
    tempDb.prepare('UPDATE photos SET expires_at = ? WHERE id = ?')
      .run('2000-01-01T00:00:00.000Z', saved.id);
  } finally {
    tempDb?.close();
  }

  const publicAfter = await (await fetch(`${BASE}/api/photos`)).json();
  assert.ok(!publicAfter.photos.some((p) => p.id === saved.id), 'expired temp must leave the public wall');
  const showAfter = await (await fetch(`${BASE}/api/slideshow`)).json();
  assert.ok(!showAfter.photos.some((p) => p.id === saved.id), 'expired temp must leave the frame');

  const adminAfter = await (await fetch(`${BASE}/api/admin/photos`, { headers: { cookie } })).json();
  const expired = adminAfter.photos.find((p) => p.id === saved.id);
  assert.ok(expired, 'admin must still see expired temp photos');
  assert.equal(expired.expired, true);
  assert.equal(expired.visible, true);
  const file = await fetch(`${BASE}${expired.url}`);
  assert.equal(file.status, 200, 'admin-visible file should still be served');
});

test('admin endpoints require auth', async () => {
  const res = await fetch(`${BASE}/api/admin/photos`);
  assert.equal(res.status, 401);
});

test('slideshow returns visible photos', async () => {
  const res = await fetch(`${BASE}/api/slideshow`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.ok(Array.isArray(data.photos));
  assert.equal(data.frameWidth, 1280);
  assert.equal(data.frameHeight, 800);
  assert.ok(!Number.isNaN(Date.parse(data.serverTime)), 'slideshow payload should carry server time for the frame clock');
  if (data.photos.length > 0) assert.match(data.photos[0].thumbUrl, /^\/thumbs\//);

  const page = await (await fetch(`${BASE}/slideshow`)).text();
  assert.match(page, /id="prev-btn"/);
  assert.match(page, /id="play-btn"/);
  assert.match(page, /id="next-btn"/);
  assert.match(page, /id="gallery-btn"/);
  assert.match(page, /id="gallery-view"/);

  const all = await (await fetch(`${BASE}/api/photos?limit=100`)).json();
  const bigPhoto = all.photos.find((p) => p.width > 1600);
  if (bigPhoto) {
    const showPhoto = data.photos.find((p) => p.id === bigPhoto.id);
    assert.ok(showPhoto.frameUrl, 'slideshow payload should carry a frame-sized variant URL');
    const frameRes = await fetch(`${BASE}${showPhoto.frameUrl}`);
    assert.equal(frameRes.status, 200);
    const meta = await sharp(Buffer.from(await frameRes.arrayBuffer())).metadata();
    assert.ok(meta.width <= 1600 && meta.height <= 1000, `frame variant should fit 1600x1000, got ${meta.width}x${meta.height}`);
  }
});

test('likes toggle per IP and comments are stored', async () => {
  const img = await makeImage(320, 240);
  const ipA = '203.0.113.77';
  const ipB = '203.0.113.78';
  const up = await upload(img, 'social.jpg', 'image/jpeg', ipA);
  assert.equal(up.status, 201);
  const saved = (await up.json()).saved[0];

  const like = async (ip) => {
    const res = await fetch(`${BASE}/api/photos/${saved.id}/like`, { method: 'POST', headers: { 'x-forwarded-for': ip } });
    assert.equal(res.status, 200);
    return res.json();
  };
  assert.deepEqual(await like(ipA), { liked: true, likeCount: 1, commentCount: 0 });
  assert.deepEqual(await like(ipA), { liked: false, likeCount: 0, commentCount: 0 });
  assert.deepEqual(await like(ipA), { liked: true, likeCount: 1, commentCount: 0 });
  assert.deepEqual(await like(ipB), { liked: true, likeCount: 2, commentCount: 0 });

  const bad = await fetch(`${BASE}/api/photos/${saved.id}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ipA },
    body: JSON.stringify({ author: 'Tester', body: '   ' }),
  });
  assert.equal(bad.status, 400);

  const posted = await fetch(`${BASE}/api/photos/${saved.id}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ipA },
    body: JSON.stringify({ author: 'Tester', body: 'Nice ride!' }),
  });
  assert.equal(posted.status, 201);
  const postedData = await posted.json();
  assert.equal(postedData.comment.body, 'Nice ride!');
  assert.equal(postedData.commentCount, 1);
  assert.equal(postedData.likeCount, 2);
  assert.equal(postedData.likedByMe, true);

  const listA = await (await fetch(`${BASE}/api/photos/${saved.id}/comments`, { headers: { 'x-forwarded-for': ipA } })).json();
  assert.equal(listA.comments.length, 1);
  assert.equal(listA.comments[0].author, 'Tester');
  assert.equal(listA.likeCount, 2);
  assert.equal(listA.likedByMe, true);

  const listB = await (await fetch(`${BASE}/api/photos/${saved.id}/comments`, { headers: { 'x-forwarded-for': ipB } })).json();
  assert.equal(listB.likedByMe, true);

  const photos = await (await fetch(`${BASE}/api/photos`)).json();
  const found = photos.photos.find((p) => p.id === saved.id);
  assert.equal(found.likeCount, 2);
  assert.equal(found.commentCount, 1);

  const show = await (await fetch(`${BASE}/api/slideshow`)).json();
  const showPhoto = show.photos.find((p) => p.id === saved.id);
  assert.equal(showPhoto.likeCount, 2);
  assert.equal(showPhoto.commentCount, 1);
  assert.equal(showPhoto.comments[0].body, 'Nice ride!');

  const missing = await fetch(`${BASE}/api/photos/999999/comments`);
  assert.equal(missing.status, 404);
});
