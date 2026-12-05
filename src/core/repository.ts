import type { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { syncClipFts } from "./db";
import type {
  BulkClipPatch,
  Category,
  Clip,
  ClipPatch,
  LibraryStats,
  Orientation,
  SearchFilters,
  SearchResult,
  TagCount,
  WatchedFolder,
} from "./types";

interface RawClipRow {
  id: string;
  folder_id: number | null;
  file_path: string;
  file_name: string;
  file_size: number;
  file_mtime: number;
  is_available: number;
  title: string;
  description: string;
  category_id: number | null;
  category_name: string | null;
  category_color: string | null;
  shot_type: string | null;
  mood: string | null;
  duration_sec: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  codec: string | null;
  has_audio: number;
  thumbnail_path: string | null;
  rating: number;
  ai_described_at: string | null;
  created_at: string;
  updated_at: string;
}

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-_]/g, "")
    .slice(0, 48);
}

export function computeOrientation(width: number | null, height: number | null): Orientation | null {
  if (!width || !height) return null;
  if (width > height) return "landscape";
  if (height > width) return "portrait";
  return "square";
}

function hydrateClips(db: Database, rows: RawClipRow[]): Clip[] {
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => "?").join(",");
  const tagRows = db
    .query(
      `
      SELECT ct.clip_id, t.name
      FROM clip_tags ct
      INNER JOIN tags t ON t.id = ct.tag_id
      WHERE ct.clip_id IN (${placeholders})
      ORDER BY t.name ASC
      `
    )
    .all(...ids) as Array<{ clip_id: string; name: string }>;

  const tagMap = new Map<string, string[]>();
  for (const row of tagRows) {
    const list = tagMap.get(row.clip_id);
    if (list) list.push(row.name);
    else tagMap.set(row.clip_id, [row.name]);
  }

  return rows.map((r) => ({
    id: r.id,
    folder_id: r.folder_id,
    file_path: r.file_path,
    file_name: r.file_name,
    file_size: r.file_size,
    file_mtime: r.file_mtime,
    is_available: r.is_available === 1,
    title: r.title,
    description: r.description,
    category_id: r.category_id,
    category_name: r.category_name,
    category_color: r.category_color,
    shot_type: r.shot_type,
    mood: r.mood,
    duration_sec: r.duration_sec,
    width: r.width,
    height: r.height,
    fps: r.fps,
    codec: r.codec,
    has_audio: r.has_audio === 1,
    thumbnail_path: r.thumbnail_path,
    rating: r.rating,
    ai_described_at: r.ai_described_at,
    created_at: r.created_at,
    updated_at: r.updated_at,
    tags: tagMap.get(r.id) ?? [],
    orientation: computeOrientation(r.width, r.height),
  }));
}

/**
 * Converts a user's natural search string into a safe FTS5 MATCH expression
 * with prefix matching on each token (e.g. "desk keyb" -> '"desk"* "keyb"*').
 */
export function buildFtsQuery(raw: string): string | null {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-zA-Z0-9_-]/g, ""))
    .filter((t) => t.length > 0);

  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(" ");
}

export function searchClips(db: Database, filters: SearchFilters = {}): SearchResult {
  const joins: string[] = ["LEFT JOIN categories cat ON cat.id = c.category_id"];
  const where: string[] = [];
  const params: Array<string | number> = [];

  const ftsQuery = filters.q ? buildFtsQuery(filters.q) : null;
  if (ftsQuery) {
    joins.push("INNER JOIN clips_fts fts ON fts.clip_id = c.id");
    where.push("clips_fts MATCH ?");
    params.push(ftsQuery);
  }

  if (filters.folderId !== undefined) {
    where.push("c.folder_id = ?");
    params.push(filters.folderId);
  }

  if (filters.categoryId !== undefined) {
    where.push("c.category_id = ?");
    params.push(filters.categoryId);
  }

  if (filters.categoryName) {
    where.push("LOWER(cat.name) = LOWER(?)");
    params.push(filters.categoryName.trim());
  }

  if (filters.shotType) {
    where.push("LOWER(c.shot_type) = LOWER(?)");
    params.push(filters.shotType.trim());
  }

  if (filters.mood) {
    where.push("LOWER(c.mood) LIKE LOWER(?)");
    params.push(`%${filters.mood.trim()}%`);
  }

  if (filters.orientation === "landscape") {
    where.push("c.width IS NOT NULL AND c.height IS NOT NULL AND c.width > c.height");
  } else if (filters.orientation === "portrait") {
    where.push("c.width IS NOT NULL AND c.height IS NOT NULL AND c.height > c.width");
  } else if (filters.orientation === "square") {
    where.push("c.width IS NOT NULL AND c.height IS NOT NULL AND c.width = c.height");
  }

  if (filters.minDuration !== undefined) {
    where.push("c.duration_sec >= ?");
    params.push(filters.minDuration);
  }

  if (filters.maxDuration !== undefined) {
    where.push("c.duration_sec <= ?");
    params.push(filters.maxDuration);
  }

  if (filters.minRating !== undefined && filters.minRating > 0) {
    where.push("c.rating >= ?");
    params.push(filters.minRating);
  }

  if (filters.availableOnly) {
    where.push("c.is_available = 1");
  }

  if (filters.untaggedOnly) {
    where.push(
      "(c.description = '' AND NOT EXISTS (SELECT 1 FROM clip_tags ct WHERE ct.clip_id = c.id))"
    );
  }

  if (filters.tags && filters.tags.length > 0) {
    const cleanTags = filters.tags.map(normalizeTag).filter(Boolean);
    for (const tag of cleanTags) {
      where.push(
        `EXISTS (
          SELECT 1 FROM clip_tags ct
          INNER JOIN tags t ON t.id = ct.tag_id
          WHERE ct.clip_id = c.id AND t.name = ?
        )`
      );
      params.push(tag);
    }
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const joinSql = joins.join("\n");

  const countRow = db
    .query(`SELECT COUNT(*) AS cnt FROM clips c ${joinSql} ${whereSql}`)
    .get(...params) as { cnt: number };

  let orderBy = "c.created_at DESC";
  const sort = filters.sort ?? (ftsQuery ? "relevance" : "newest");
  switch (sort) {
    case "relevance":
      orderBy = ftsQuery ? "bm25(clips_fts, 3.0, 2.0, 2.5, 1.5, 1.0, 1.0, 0.5) ASC, c.rating DESC" : "c.created_at DESC";
      break;
    case "oldest":
      orderBy = "c.created_at ASC";
      break;
    case "title":
      orderBy = "LOWER(c.title) ASC";
      break;
    case "duration_desc":
      orderBy = "c.duration_sec DESC NULLS LAST";
      break;
    case "duration_asc":
      orderBy = "c.duration_sec ASC NULLS LAST";
      break;
    case "rating":
      orderBy = "c.rating DESC, c.created_at DESC";
      break;
    case "newest":
    default:
      orderBy = "c.created_at DESC";
      break;
  }

  const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);
  const offset = Math.max(filters.offset ?? 0, 0);

  const rows = db
    .query(
      `
      SELECT c.*, cat.name AS category_name, cat.color AS category_color
      FROM clips c
      ${joinSql}
      ${whereSql}
      ORDER BY ${orderBy}
      LIMIT ? OFFSET ?
      `
    )
    .all(...params, limit, offset) as RawClipRow[];

  return {
    clips: hydrateClips(db, rows),
    total: countRow.cnt,
  };
}

export function getClipById(db: Database, id: string): Clip | null {
  const row = db
    .query(
      `
      SELECT c.*, cat.name AS category_name, cat.color AS category_color
      FROM clips c
      LEFT JOIN categories cat ON cat.id = c.category_id
      WHERE c.id = ?
      `
    )
    .get(id) as RawClipRow | null;

  if (!row) return null;
  return hydrateClips(db, [row])[0] ?? null;
}

function setClipTags(db: Database, clipId: string, tags: string[]): void {
  const clean = Array.from(new Set(tags.map(normalizeTag).filter(Boolean)));
  db.prepare("DELETE FROM clip_tags WHERE clip_id = ?").run(clipId);
  const insertTag = db.prepare("INSERT OR IGNORE INTO tags (name) VALUES (?)");
  const getTag = db.prepare("SELECT id FROM tags WHERE name = ?");
  const linkTag = db.prepare("INSERT OR IGNORE INTO clip_tags (clip_id, tag_id) VALUES (?, ?)");

  for (const name of clean) {
    insertTag.run(name);
    const tagRow = getTag.get(name) as { id: number };
    linkTag.run(clipId, tagRow.id);
  }
}

export function updateClip(db: Database, id: string, patch: ClipPatch): Clip | null {
  const existing = getClipById(db, id);
  if (!existing) return null;

  const sets: string[] = [];
  const params: Array<string | number | null> = [];

  if (patch.title !== undefined) {
    sets.push("title = ?");
    params.push(patch.title.trim() || existing.file_name);
  }
  if (patch.description !== undefined) {
    sets.push("description = ?");
    params.push(patch.description);
  }
  if (patch.category_id !== undefined) {
    sets.push("category_id = ?");
    params.push(patch.category_id);
  }
  if (patch.shot_type !== undefined) {
    sets.push("shot_type = ?");
    params.push(patch.shot_type || null);
  }
  if (patch.mood !== undefined) {
    sets.push("mood = ?");
    params.push(patch.mood?.trim() || null);
  }
  if (patch.rating !== undefined) {
    sets.push("rating = ?");
    params.push(Math.min(Math.max(Math.round(patch.rating), 0), 5));
  }
  if (patch.ai_described_at !== undefined) {
    sets.push("ai_described_at = ?");
    params.push(patch.ai_described_at);
  }

  db.transaction(() => {
    if (sets.length > 0) {
      sets.push("updated_at = datetime('now')");
      db.prepare(`UPDATE clips SET ${sets.join(", ")} WHERE id = ?`).run(...params, id);
    }
    if (patch.tags !== undefined) {
      setClipTags(db, id, patch.tags);
    }
    syncClipFts(db, id);
  })();

  return getClipById(db, id);
}

export function bulkUpdateClips(db: Database, ids: string[], patch: BulkClipPatch): number {
  if (ids.length === 0) return 0;

  let updated = 0;
  db.transaction(() => {
    const insertTag = db.prepare("INSERT OR IGNORE INTO tags (name) VALUES (?)");
    const getTag = db.prepare("SELECT id FROM tags WHERE name = ?");
    const linkTag = db.prepare("INSERT OR IGNORE INTO clip_tags (clip_id, tag_id) VALUES (?, ?)");
    const unlinkTag = db.prepare(
      `DELETE FROM clip_tags WHERE clip_id = ? AND tag_id IN (SELECT id FROM tags WHERE name = ?)`
    );

    const addTags = (patch.add_tags ?? []).map(normalizeTag).filter(Boolean);
    const removeTags = (patch.remove_tags ?? []).map(normalizeTag).filter(Boolean);

    for (const id of ids) {
      const exists = db.query("SELECT id FROM clips WHERE id = ?").get(id);
      if (!exists) continue;

      const sets: string[] = [];
      const params: Array<string | number | null> = [];
      if (patch.category_id !== undefined) {
        sets.push("category_id = ?");
        params.push(patch.category_id);
      }
      if (patch.shot_type !== undefined) {
        sets.push("shot_type = ?");
        params.push(patch.shot_type || null);
      }
      if (patch.mood !== undefined) {
        sets.push("mood = ?");
        params.push(patch.mood?.trim() || null);
      }

      if (sets.length > 0) {
        sets.push("updated_at = datetime('now')");
        db.prepare(`UPDATE clips SET ${sets.join(", ")} WHERE id = ?`).run(...params, id);
      }

      for (const name of addTags) {
        insertTag.run(name);
        const tagRow = getTag.get(name) as { id: number };
        linkTag.run(id, tagRow.id);
      }

      for (const name of removeTags) {
        unlinkTag.run(id, name);
      }

      syncClipFts(db, id);
      updated++;
    }
  })();

  return updated;
}

export function deleteClip(db: Database, id: string): boolean {
  const res = db.prepare("DELETE FROM clips WHERE id = ?").run(id);
  db.prepare("DELETE FROM clips_fts WHERE clip_id = ?").run(id);
  return res.changes > 0;
}

// --- Watched Folders ---

export function listFolders(db: Database): WatchedFolder[] {
  const rows = db
    .query(
      `
      SELECT f.*,
             COUNT(c.id) AS clip_count,
             SUM(CASE WHEN c.is_available = 1 THEN 1 ELSE 0 END) AS available_count
      FROM watched_folders f
      LEFT JOIN clips c ON c.folder_id = f.id
      GROUP BY f.id
      ORDER BY f.created_at DESC
      `
    )
    .all() as Array<WatchedFolder & { available_count: number | null }>;

  return rows.map((r) => ({
    ...r,
    available_count: r.available_count ?? 0,
    exists_on_disk: existsSync(r.path),
  }));
}

export function addFolder(db: Database, rawPath: string, label?: string): WatchedFolder {
  const absPath = resolve(rawPath.trim());
  const folderLabel = label?.trim() || basename(absPath) || absPath;
  const res = db
    .prepare("INSERT INTO watched_folders (path, label) VALUES (?, ?)")
    .run(absPath, folderLabel);

  const row = db
    .query("SELECT * FROM watched_folders WHERE id = ?")
    .get(res.lastInsertRowid) as WatchedFolder;

  return {
    ...row,
    clip_count: 0,
    available_count: 0,
    exists_on_disk: existsSync(row.path),
  };
}

export function removeFolder(db: Database, id: number, deleteClips = false): boolean {
  return db.transaction(() => {
    if (deleteClips) {
      const clipIds = db
        .query("SELECT id FROM clips WHERE folder_id = ?")
        .all(id) as Array<{ id: string }>;
      for (const { id: clipId } of clipIds) {
        db.prepare("DELETE FROM clips_fts WHERE clip_id = ?").run(clipId);
      }
      db.prepare("DELETE FROM clips WHERE folder_id = ?").run(id);
    }
    const res = db.prepare("DELETE FROM watched_folders WHERE id = ?").run(id);
    return res.changes > 0;
  })();
}

// --- Categories ---

export function listCategories(db: Database): Category[] {
  return db
    .query(
      `
      SELECT cat.*, COUNT(c.id) AS clip_count
      FROM categories cat
      LEFT JOIN clips c ON c.category_id = cat.id
      GROUP BY cat.id
      ORDER BY cat.name ASC
      `
    )
    .all() as Category[];
}

export function createCategory(
  db: Database,
  name: string,
  color = "#71717a",
  description = ""
): Category {
  const res = db
    .prepare("INSERT INTO categories (name, color, description) VALUES (?, ?, ?)")
    .run(name.trim(), color, description.trim());
  return db
    .query("SELECT *, 0 AS clip_count FROM categories WHERE id = ?")
    .get(res.lastInsertRowid) as Category;
}

export function updateCategory(
  db: Database,
  id: number,
  patch: { name?: string; color?: string; description?: string }
): Category | null {
  const existing = db.query("SELECT * FROM categories WHERE id = ?").get(id) as Category | null;
  if (!existing) return null;

  const sets: string[] = [];
  const params: Array<string> = [];
  if (patch.name !== undefined) {
    sets.push("name = ?");
    params.push(patch.name.trim());
  }
  if (patch.color !== undefined) {
    sets.push("color = ?");
    params.push(patch.color);
  }
  if (patch.description !== undefined) {
    sets.push("description = ?");
    params.push(patch.description.trim());
  }

  if (sets.length > 0) {
    db.prepare(`UPDATE categories SET ${sets.join(", ")} WHERE id = ?`).run(...params, id);
    if (patch.name !== undefined) {
      const affected = db
        .query("SELECT id FROM clips WHERE category_id = ?")
        .all(id) as Array<{ id: string }>;
      for (const { id: clipId } of affected) {
        syncClipFts(db, clipId);
      }
    }
  }

  return db
    .query(
      `
      SELECT cat.*, COUNT(c.id) AS clip_count
      FROM categories cat
      LEFT JOIN clips c ON c.category_id = cat.id
      WHERE cat.id = ?
      GROUP BY cat.id
      `
    )
    .get(id) as Category;
}

export function deleteCategory(db: Database, id: number): boolean {
  const affected = db
    .query("SELECT id FROM clips WHERE category_id = ?")
    .all(id) as Array<{ id: string }>;
  const res = db.prepare("DELETE FROM categories WHERE id = ?").run(id);
  for (const { id: clipId } of affected) {
    syncClipFts(db, clipId);
  }
  return res.changes > 0;
}

// --- Tags & Stats ---

export function listTags(db: Database): TagCount[] {
  return db
    .query(
      `
      SELECT t.id, t.name, COUNT(ct.clip_id) AS count
      FROM tags t
      INNER JOIN clip_tags ct ON ct.tag_id = t.id
      GROUP BY t.id
      ORDER BY count DESC, t.name ASC
      `
    )
    .all() as TagCount[];
}

export function getLibraryStats(db: Database, aiConfigured: boolean): LibraryStats {
  const clipStats = db
    .query(
      `
      SELECT
        COUNT(*) AS total_clips,
        SUM(CASE WHEN is_available = 1 THEN 1 ELSE 0 END) AS available_clips,
        SUM(CASE WHEN description = '' AND NOT EXISTS (SELECT 1 FROM clip_tags ct WHERE ct.clip_id = clips.id) THEN 1 ELSE 0 END) AS untagged_clips,
        SUM(CASE WHEN description != '' THEN 1 ELSE 0 END) AS described_clips,
        COALESCE(SUM(duration_sec), 0) AS total_duration_sec
      FROM clips
      `
    )
    .get() as {
    total_clips: number;
    available_clips: number | null;
    untagged_clips: number | null;
    described_clips: number | null;
    total_duration_sec: number;
  };

  const folderCount = (db.query("SELECT COUNT(*) AS cnt FROM watched_folders").get() as { cnt: number }).cnt;
  const catCount = (db.query("SELECT COUNT(*) AS cnt FROM categories").get() as { cnt: number }).cnt;
  const tagCount = (
    db.query("SELECT COUNT(DISTINCT tag_id) AS cnt FROM clip_tags").get() as { cnt: number }
  ).cnt;

  return {
    total_clips: clipStats.total_clips,
    available_clips: clipStats.available_clips ?? 0,
    untagged_clips: clipStats.untagged_clips ?? 0,
    described_clips: clipStats.described_clips ?? 0,
    total_duration_sec: Math.round(clipStats.total_duration_sec * 10) / 10,
    total_folders: folderCount,
    total_categories: catCount,
    total_tags: tagCount,
    ai_configured: aiConfigured,
  };
}
