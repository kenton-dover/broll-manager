import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

export const PROJECT_ROOT = resolve(import.meta.dir, "../..");

export function getDefaultDbPath(): string {
  if (process.env.BROLL_DB_PATH) {
    return resolve(process.env.BROLL_DB_PATH);
  }
  return resolve(PROJECT_ROOT, "data", "broll.db");
}

export function getThumbsDir(dbPath?: string): string {
  const thumbsDir = process.env.BROLL_THUMBS_DIR
    ? resolve(process.env.BROLL_THUMBS_DIR)
    : resolve(dirname(dbPath ?? getDefaultDbPath()), "thumbs");
  mkdirSync(thumbsDir, { recursive: true });
  return thumbsDir;
}

export function getProxiesDir(dbPath?: string): string {
  const proxiesDir = process.env.BROLL_PROXIES_DIR
    ? resolve(process.env.BROLL_PROXIES_DIR)
    : resolve(dirname(dbPath ?? getDefaultDbPath()), "proxies");
  mkdirSync(proxiesDir, { recursive: true });
  return proxiesDir;
}

const DEFAULT_CATEGORIES: Array<{ name: string; color: string; description: string }> = [
  { name: "Desk & Tech", color: "#3b82f6", description: "Computers, keyboards, workspace, gadgets, and coding shots" },
  { name: "Studio & Gear", color: "#f59e0b", description: "Cameras, lighting, microphones, and creator setup" },
  { name: "Lifestyle", color: "#10b981", description: "Everyday scenes, coffee, reading, home, and routines" },
  { name: "Outdoors", color: "#06b6d4", description: "Nature, cityscapes, travel, walking, and establishing shots" },
  { name: "Transitions", color: "#a855f7", description: "Whip pans, timelapses, textures, and visual bridges" },
];

export function openDatabase(dbPath?: string): Database {
  const targetPath = dbPath ?? getDefaultDbPath();
  if (targetPath !== ":memory:") {
    mkdirSync(dirname(targetPath), { recursive: true });
  }

  const db = new Database(targetPath, { create: true });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");

  initSchema(db);
  return db;
}

export function initSchema(db: Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS watched_folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      path TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      last_scanned_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      color TEXT NOT NULL DEFAULT '#71717a',
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS clips (
      id TEXT PRIMARY KEY,
      folder_id INTEGER REFERENCES watched_folders(id) ON DELETE SET NULL,
      file_path TEXT NOT NULL UNIQUE,
      file_name TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      file_mtime INTEGER NOT NULL DEFAULT 0,
      is_available INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      shot_type TEXT,
      mood TEXT,
      duration_sec REAL,
      width INTEGER,
      height INTEGER,
      fps REAL,
      codec TEXT,
      has_audio INTEGER NOT NULL DEFAULT 0,
      thumbnail_path TEXT,
      rating INTEGER NOT NULL DEFAULT 0,
      ai_described_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS clip_tags (
      clip_id TEXT NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
      PRIMARY KEY (clip_id, tag_id)
    );

    CREATE INDEX IF NOT EXISTS idx_clips_folder ON clips(folder_id);
    CREATE INDEX IF NOT EXISTS idx_clips_category ON clips(category_id);
    CREATE INDEX IF NOT EXISTS idx_clips_available ON clips(is_available);
    CREATE INDEX IF NOT EXISTS idx_clip_tags_tag ON clip_tags(tag_id);

    CREATE VIRTUAL TABLE IF NOT EXISTS clips_fts USING fts5(
      clip_id UNINDEXED,
      title,
      description,
      tags_text,
      category_name,
      shot_type,
      mood,
      file_name,
      tokenize = 'porter unicode61'
    );
  `);

  // Seed default categories only if the categories table is empty
  const row = db.query("SELECT COUNT(*) as cnt FROM categories").get() as { cnt: number };
  if (row.cnt === 0) {
    const insert = db.prepare(
      "INSERT OR IGNORE INTO categories (name, color, description) VALUES (?, ?, ?)"
    );
    for (const cat of DEFAULT_CATEGORIES) {
      insert.run(cat.name, cat.color, cat.description);
    }
  }
}

export function syncClipFts(db: Database, clipId: string): void {
  db.prepare("DELETE FROM clips_fts WHERE clip_id = ?").run(clipId);

  const clip = db
    .query(
      `
      SELECT c.id, c.title, c.description, c.shot_type, c.mood, c.file_name,
             cat.name AS category_name
      FROM clips c
      LEFT JOIN categories cat ON cat.id = c.category_id
      WHERE c.id = ?
      `
    )
    .get(clipId) as
    | {
        id: string;
        title: string;
        description: string;
        shot_type: string | null;
        mood: string | null;
        file_name: string;
        category_name: string | null;
      }
    | null;

  if (!clip) return;

  const tagRows = db
    .query(
      `
      SELECT t.name
      FROM tags t
      INNER JOIN clip_tags ct ON ct.tag_id = t.id
      WHERE ct.clip_id = ?
      ORDER BY t.name ASC
      `
    )
    .all(clipId) as Array<{ name: string }>;

  const tagsText = tagRows.map((r) => r.name).join(" ");

  db.prepare(
    `
    INSERT INTO clips_fts (clip_id, title, description, tags_text, category_name, shot_type, mood, file_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `
  ).run(
    clip.id,
    clip.title,
    clip.description,
    tagsText,
    clip.category_name ?? "",
    clip.shot_type ?? "",
    clip.mood ?? "",
    clip.file_name
  );
}

export function rebuildAllFts(db: Database): void {
  db.exec("DELETE FROM clips_fts;");
  const ids = db.query("SELECT id FROM clips").all() as Array<{ id: string }>;
  for (const { id } of ids) {
    syncClipFts(db, id);
  }
}
