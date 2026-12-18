import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'photoframe.db'));

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS photos (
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
      expires_at    TEXT,
      created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE INDEX IF NOT EXISTS idx_photos_visible_created
      ON photos (visible, created_at DESC);

    CREATE TABLE IF NOT EXISTS upload_counts (
      ip    TEXT    NOT NULL,
      day   TEXT    NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (ip, day)
    );

    CREATE TABLE IF NOT EXISTS photo_likes (
      photo_id   INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
      ip         TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      PRIMARY KEY (photo_id, ip)
    );

    CREATE TABLE IF NOT EXISTS photo_comments (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      photo_id   INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
      author     TEXT,
      body       TEXT NOT NULL,
      ip         TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );

    CREATE INDEX IF NOT EXISTS idx_photo_comments_photo
      ON photo_comments (photo_id, created_at);
  `);

  const photoColumns = db.prepare('PRAGMA table_info(photos)').all().map((column) => column.name);
  if (!photoColumns.includes('expires_at')) {
    db.exec('ALTER TABLE photos ADD COLUMN expires_at TEXT;');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_photos_expires ON photos (expires_at);');

  const stmts = {
    insertPhoto: db.prepare(`
      INSERT INTO photos (filename, original_name, title, uploader, mime, width, height, bytes, ip, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    getPhotoById: db.prepare('SELECT * FROM photos WHERE id = ?'),
    getPhotoByFilename: db.prepare('SELECT * FROM photos WHERE filename = ?'),
    listVisible: db.prepare(`
      SELECT * FROM photos
      WHERE visible = 1 AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?
    `),
    listAll: db.prepare(`
      SELECT * FROM photos
      ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?
    `),
    countVisible: db.prepare(`
      SELECT COUNT(*) AS n FROM photos
      WHERE visible = 1 AND (expires_at IS NULL OR expires_at > ?)
    `),
    countAll: db.prepare('SELECT COUNT(*) AS n FROM photos'),
    slideshow: db.prepare(`
      SELECT id, filename, title, uploader, width, height, created_at
      FROM photos
      WHERE visible = 1 AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY created_at ASC, id ASC
    `),
    updatePhoto: db.prepare(`
      UPDATE photos SET title = COALESCE(?, title), visible = COALESCE(?, visible)
      WHERE id = ?
    `),
    deletePhoto: db.prepare('DELETE FROM photos WHERE id = ?'),
    deletePhotoLikes: db.prepare('DELETE FROM photo_likes WHERE photo_id = ?'),
    deletePhotoComments: db.prepare('DELETE FROM photo_comments WHERE photo_id = ?'),
    getLike: db.prepare('SELECT ip FROM photo_likes WHERE photo_id = ? AND ip = ?'),
    insertLike: db.prepare('INSERT INTO photo_likes (photo_id, ip) VALUES (?, ?)'),
    deleteLike: db.prepare('DELETE FROM photo_likes WHERE photo_id = ? AND ip = ?'),
    likeCount: db.prepare('SELECT COUNT(*) AS n FROM photo_likes WHERE photo_id = ?'),
    insertComment: db.prepare(`
      INSERT INTO photo_comments (photo_id, author, body, ip) VALUES (?, ?, ?, ?)
    `),
    getComment: db.prepare('SELECT * FROM photo_comments WHERE id = ?'),
    listComments: db.prepare(`
      SELECT * FROM photo_comments WHERE photo_id = ? ORDER BY created_at ASC, id ASC
    `),
    commentCount: db.prepare('SELECT COUNT(*) AS n FROM photo_comments WHERE photo_id = ?'),
    recentCommentCountByIp: db.prepare(`
      SELECT COUNT(*) AS n FROM photo_comments
      WHERE ip = ? AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day')
    `),
    reserveUpload: db.prepare(`
      INSERT INTO upload_counts (ip, day, count) VALUES (?, ?, 1)
      ON CONFLICT(ip, day) DO UPDATE SET count = count + 1 WHERE count < ?
      RETURNING count
    `),
    releaseUpload: db.prepare(`
      UPDATE upload_counts SET count = count - 1 WHERE ip = ? AND day = ? AND count > 0
    `),
    getUploadCount: db.prepare('SELECT count FROM upload_counts WHERE ip = ? AND day = ?'),
  };

  return {
    raw: db,

    addPhoto({ filename, originalName, title, uploader, mime, width, height, bytes, ip, expiresAt }) {
      const r = stmts.insertPhoto.run(
        filename, originalName ?? null, title ?? null, uploader ?? null,
        mime, width ?? null, height ?? null, bytes ?? null, ip ?? null, expiresAt ?? null,
      );
      return Number(r.lastInsertRowid);
    },
    getPhoto: (id) => stmts.getPhotoById.get(id),
    getPhotoByFilename: (filename) => stmts.getPhotoByFilename.get(filename),
    listPhotos({ offset = 0, limit = 60, includeHidden = false } = {}) {
      const now = new Date().toISOString();
      const rows = includeHidden
        ? stmts.listAll.all(limit, offset)
        : stmts.listVisible.all(now, limit, offset);
      const total = includeHidden ? stmts.countAll.get().n : stmts.countVisible.get(now).n;
      return { rows, total };
    },
    slideshowPhotos: () => stmts.slideshow.all(new Date().toISOString()),
    updatePhoto(id, { title, visible }) {
      const t = title === undefined ? null : title;
      const v = visible === undefined ? null : (visible ? 1 : 0);
      const r = stmts.updatePhoto.run(t, v, id);
      return r.changes > 0;
    },
    deletePhoto: (id) => {
      stmts.deletePhotoLikes.run(id);
      stmts.deletePhotoComments.run(id);
      return stmts.deletePhoto.run(id).changes > 0;
    },

    reserveUploadSlot(ip, day, limit) {
      const row = stmts.reserveUpload.get(ip, day, limit);
      return row ? row.count : null;
    },
    releaseUploadSlot(ip, day) {
      stmts.releaseUpload.run(ip, day);
    },
    getUploadCount(ip, day) {
      const row = stmts.getUploadCount.get(ip, day);
      return row ? row.count : 0;
    },
    getLikeCount(photoId) {
      return stmts.likeCount.get(photoId).n;
    },
    hasLiked(photoId, ip) {
      return Boolean(stmts.getLike.get(photoId, ip));
    },
    toggleLike(photoId, ip) {
      let liked;
      if (stmts.getLike.get(photoId, ip)) {
        stmts.deleteLike.run(photoId, ip);
        liked = false;
      } else {
        stmts.insertLike.run(photoId, ip);
        liked = true;
      }
      return { liked, likeCount: stmts.likeCount.get(photoId).n };
    },
    getCommentCount(photoId) {
      return stmts.commentCount.get(photoId).n;
    },
    listComments(photoId) {
      return stmts.listComments.all(photoId);
    },
    addComment({ photoId, author, body, ip }) {
      const r = stmts.insertComment.run(photoId, author ?? null, body, ip ?? null);
      return stmts.getComment.get(Number(r.lastInsertRowid));
    },
    recentCommentCountByIp(ip) {
      return stmts.recentCommentCountByIp.get(ip).n;
    },
  };
}
