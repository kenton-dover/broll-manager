import type { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { getThumbsDir, syncClipFts } from "./db";
import { generateThumbnail, probeVideo } from "./media";
import type { ScanResult } from "./types";

export const VIDEO_EXTENSIONS = new Set([
  ".mp4",
  ".mov",
  ".mkv",
  ".webm",
  ".m4v",
  ".avi",
  ".mts",
  ".m2ts",
]);

export const IGNORED_DIR_NAMES = new Set([
  "node_modules",
  "$RECYCLE.BIN",
  "System Volume Information",
  "@eaDir",
  "#recycle",
  "@Recycle",
  "lost+found",
]);

function walkVideoFiles(dir: string, out: string[] = []): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }

  for (const entry of entries) {
    // Skip hidden files, macOS AppleDouble (._*), and OS/NAS system folders
    if (entry.name.startsWith(".") || IGNORED_DIR_NAMES.has(entry.name)) {
      continue;
    }

    const fullPath = join(dir, entry.name);
    let isDir = entry.isDirectory();
    let isFile = entry.isFile();

    // Some SMB/CIFS/FUSE mounts return DT_UNKNOWN for dirent types; fall back to statSync
    if (!isDir && !isFile) {
      try {
        const st = statSync(fullPath);
        isDir = st.isDirectory();
        isFile = st.isFile();
      } catch {
        continue;
      }
    }

    if (isDir) {
      walkVideoFiles(fullPath, out);
    } else if (isFile) {
      const ext = extname(entry.name).toLowerCase();
      if (VIDEO_EXTENSIONS.has(ext)) {
        out.push(fullPath);
      }
    }
  }

  return out;
}

function cleanTitleFromFilename(fileName: string): string {
  const stem = fileName.slice(0, fileName.length - extname(fileName).length);
  return stem
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim() || fileName;
}

export async function scanFolder(
  db: Database,
  folderId: number,
  options?: { thumbsDir?: string }
): Promise<ScanResult> {
  const folder = db
    .query("SELECT id, path, label FROM watched_folders WHERE id = ?")
    .get(folderId) as { id: number; path: string; label: string } | null;

  if (!folder) {
    throw new Error(`Watched folder ${folderId} not found`);
  }

  const result: ScanResult = {
    folder_id: folder.id,
    folder_path: folder.path,
    folder_exists: existsSync(folder.path),
    added: 0,
    updated: 0,
    unchanged: 0,
    missing: 0,
    errors: [],
  };

  // If external drive / folder is disconnected, mark its clips unavailable without losing metadata
  if (!result.folder_exists) {
    const res = db
      .prepare("UPDATE clips SET is_available = 0, updated_at = datetime('now') WHERE folder_id = ?")
      .run(folder.id);
    result.missing = res.changes;
    return result;
  }

  const thumbsDir = options?.thumbsDir ?? getThumbsDir();
  const discoveredFiles = walkVideoFiles(folder.path);
  const seenPaths = new Set<string>();

  const existingByPath = new Map<
    string,
    { id: string; file_size: number; file_mtime: number; is_available: number; thumbnail_path: string | null }
  >();

  const existingRows = db
    .query("SELECT id, file_path, file_size, file_mtime, is_available, thumbnail_path FROM clips WHERE folder_id = ?")
    .all(folder.id) as Array<{
    id: string;
    file_path: string;
    file_size: number;
    file_mtime: number;
    is_available: number;
    thumbnail_path: string | null;
  }>;

  for (const row of existingRows) {
    existingByPath.set(row.file_path, row);
  }

  for (const filePath of discoveredFiles) {
    seenPaths.add(filePath);
    try {
      const stat = statSync(filePath);
      const fileSize = stat.size;
      const fileMtime = Math.floor(stat.mtimeMs);
      const fileName = basename(filePath);

      // Check both in this folder and globally (in case file was already indexed under another folder)
      const existing =
        existingByPath.get(filePath) ??
        (db
          .query(
            "SELECT id, file_size, file_mtime, is_available, thumbnail_path FROM clips WHERE file_path = ?"
          )
          .get(filePath) as
          | {
              id: string;
              file_size: number;
              file_mtime: number;
              is_available: number;
              thumbnail_path: string | null;
            }
          | null);

      if (existing) {
        const thumbMissing =
          !existing.thumbnail_path || !existsSync(join(thumbsDir, existing.thumbnail_path));
        const fileChanged =
          existing.file_size !== fileSize || existing.file_mtime !== fileMtime;

        if (!fileChanged && existing.is_available === 1 && !thumbMissing) {
          result.unchanged++;
          continue;
        }

        const meta = fileChanged ? await probeVideo(filePath) : null;
        const thumbPath =
          fileChanged || thumbMissing
            ? await generateThumbnail(
                filePath,
                existing.id,
                thumbsDir,
                meta?.duration_sec ?? null
              )
            : existing.thumbnail_path;

        if (meta) {
          db.prepare(
            `
            UPDATE clips
            SET folder_id = ?, file_size = ?, file_mtime = ?, is_available = 1,
                duration_sec = ?, width = ?, height = ?, fps = ?, codec = ?,
                has_audio = ?, thumbnail_path = ?, updated_at = datetime('now')
            WHERE id = ?
            `
          ).run(
            folder.id,
            fileSize,
            fileMtime,
            meta.duration_sec,
            meta.width,
            meta.height,
            meta.fps,
            meta.codec,
            meta.has_audio ? 1 : 0,
            thumbPath,
            existing.id
          );
        } else {
          db.prepare(
            `
            UPDATE clips
            SET folder_id = ?, is_available = 1, thumbnail_path = ?, updated_at = datetime('now')
            WHERE id = ?
            `
          ).run(folder.id, thumbPath, existing.id);
        }

        syncClipFts(db, existing.id);
        result.updated++;
      } else {
        const clipId = randomUUID();
        const meta = await probeVideo(filePath);
        const thumbPath = await generateThumbnail(filePath, clipId, thumbsDir, meta.duration_sec);
        const title = cleanTitleFromFilename(fileName);

        db.prepare(
          `
          INSERT INTO clips (
            id, folder_id, file_path, file_name, file_size, file_mtime, is_available,
            title, description, duration_sec, width, height, fps, codec, has_audio, thumbnail_path
          ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, '', ?, ?, ?, ?, ?, ?, ?)
          `
        ).run(
          clipId,
          folder.id,
          filePath,
          fileName,
          fileSize,
          fileMtime,
          title,
          meta.duration_sec,
          meta.width,
          meta.height,
          meta.fps,
          meta.codec,
          meta.has_audio ? 1 : 0,
          thumbPath
        );

        syncClipFts(db, clipId);
        result.added++;
      }
    } catch (err) {
      result.errors.push({
        file_path: filePath,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Mark clips in this folder that were not found on disk as unavailable
  for (const [filePath, row] of existingByPath) {
    if (!seenPaths.has(filePath)) {
      if (row.is_available === 1) {
        db.prepare("UPDATE clips SET is_available = 0, updated_at = datetime('now') WHERE id = ?").run(
          row.id
        );
      }
      result.missing++;
    }
  }

  db.prepare("UPDATE watched_folders SET last_scanned_at = datetime('now') WHERE id = ?").run(
    folder.id
  );

  return result;
}

export async function scanAllFolders(
  db: Database,
  options?: { thumbsDir?: string }
): Promise<ScanResult[]> {
  const folders = db.query("SELECT id FROM watched_folders").all() as Array<{ id: number }>;
  const results: ScanResult[] = [];
  for (const f of folders) {
    results.push(await scanFolder(db, f.id, options));
  }
  return results;
}
