import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { serveStatic } from "hono/bun";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer } from "../mcp/server";
import { describeClipWithAi, isAiConfigured, type AiClipContext } from "../core/ai";
import { getDefaultDbPath, getProxiesDir, getThumbsDir, openDatabase, PROJECT_ROOT } from "../core/db";
import { ensureBrowserPlayableFile } from "../core/media";
import {
  addFolder,
  bulkUpdateClips,
  createCategory,
  deleteCategory,
  deleteClip,
  getClipById,
  getLibraryStats,
  listCategories,
  listFolders,
  listTags,
  removeFolder,
  searchClips,
  updateCategory,
  updateClip,
} from "../core/repository";
import { IGNORED_DIR_NAMES, scanAllFolders, scanFolder } from "../core/scanner";
import type { BulkClipPatch, ClipPatch, Orientation, SearchFilters } from "../core/types";

const VIDEO_MIME_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".mts": "video/mp2t",
  ".m2ts": "video/mp2t",
};

export function createApp(dbPath?: string) {
  const resolvedDbPath = dbPath ?? getDefaultDbPath();
  const db = openDatabase(resolvedDbPath);
  const thumbsDir = getThumbsDir(resolvedDbPath);
  const proxiesDir = getProxiesDir(resolvedDbPath);
  const app = new Hono();

  app.use("/api/*", cors());

  // Optionally auto-register watched folders from AUTO_WATCH_PATHS (e.g. "/media" in Docker)
  const autoWatchRaw = process.env.AUTO_WATCH_PATHS?.trim();
  if (autoWatchRaw) {
    const existingPaths = new Set(listFolders(db).map((f) => resolve(f.path)));
    for (const rawPath of autoWatchRaw.split(",").map((p) => p.trim()).filter(Boolean)) {
      const normalized = resolve(rawPath);
      if (!existingPaths.has(normalized) && existsSync(normalized)) {
        try {
          addFolder(db, normalized);
          existingPaths.add(normalized);
        } catch {
          // Ignore duplicate or invalid auto-watch paths
        }
      }
    }
  }

  // --- Health & Runtime Config ---
  app.get("/api/health", (c) => {
    return c.json({ status: "ok", platform: process.platform });
  });

  app.get("/api/config", (c) => {
    const mediaRoot = process.env.MEDIA_ROOT?.trim()
      ? resolve(process.env.MEDIA_ROOT.trim())
      : null;
    const hostPathPrefix = process.env.HOST_PATH_PREFIX?.trim() || null;
    return c.json({
      platform: process.platform,
      canPickFolderNative: process.platform === "darwin",
      canRevealInFinder: process.platform === "darwin",
      mediaRoot,
      hostPathPrefix,
    });
  });

  app.get("/api/fs/browse", (c) => {
    const mediaRoot = process.env.MEDIA_ROOT?.trim()
      ? resolve(process.env.MEDIA_ROOT.trim())
      : null;
    const requested = c.req.query("path")?.trim();
    const targetPath = requested
      ? resolve(requested)
      : mediaRoot && existsSync(mediaRoot)
        ? mediaRoot
        : homedir();

    if (!existsSync(targetPath)) {
      return c.json({ error: `Directory does not exist: ${targetPath}` }, 404);
    }

    let targetStat;
    try {
      targetStat = statSync(targetPath);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Cannot access directory" },
        400
      );
    }

    if (!targetStat.isDirectory()) {
      return c.json({ error: `Not a directory: ${targetPath}` }, 400);
    }

    let entries;
    try {
      entries = readdirSync(targetPath, { withFileTypes: true });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Cannot read directory" },
        403
      );
    }

    const directories: Array<{ name: string; path: string }> = [];
    for (const entry of entries) {
      if (entry.name.startsWith(".") || IGNORED_DIR_NAMES.has(entry.name)) {
        continue;
      }
      const fullPath = join(targetPath, entry.name);
      let isDir = entry.isDirectory();
      if (!isDir && !entry.isFile()) {
        try {
          isDir = statSync(fullPath).isDirectory();
        } catch {
          isDir = false;
        }
      }
      if (isDir) {
        directories.push({ name: entry.name, path: fullPath });
      }
    }

    directories.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    const parent = dirname(targetPath);
    const parentPath = parent !== targetPath ? parent : null;

    return c.json({
      currentPath: targetPath,
      parentPath,
      mediaRoot,
      directories,
    });
  });

  // --- Stats ---
  app.get("/api/stats", (c) => {
    return c.json(getLibraryStats(db, isAiConfigured()));
  });

  // --- Clips ---
  app.get("/api/clips", (c) => {
    const q = c.req.query("q");
    const folderId = c.req.query("folderId");
    const categoryId = c.req.query("categoryId");
    const categoryName = c.req.query("categoryName");
    const tagsParam = c.req.query("tags");
    const shotType = c.req.query("shotType");
    const mood = c.req.query("mood");
    const orientation = c.req.query("orientation") as Orientation | undefined;
    const minDuration = c.req.query("minDuration");
    const maxDuration = c.req.query("maxDuration");
    const minRating = c.req.query("minRating");
    const untaggedOnly = c.req.query("untaggedOnly");
    const availableOnly = c.req.query("availableOnly");
    const sort = c.req.query("sort") as SearchFilters["sort"];
    const limit = c.req.query("limit");
    const offset = c.req.query("offset");

    const filters: SearchFilters = {
      q: q || undefined,
      folderId: folderId ? Number(folderId) : undefined,
      categoryId: categoryId ? Number(categoryId) : undefined,
      categoryName: categoryName || undefined,
      tags: tagsParam
        ? tagsParam
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean)
        : undefined,
      shotType: shotType || undefined,
      mood: mood || undefined,
      orientation:
        orientation === "landscape" || orientation === "portrait" || orientation === "square"
          ? orientation
          : undefined,
      minDuration: minDuration ? Number(minDuration) : undefined,
      maxDuration: maxDuration ? Number(maxDuration) : undefined,
      minRating: minRating ? Number(minRating) : undefined,
      untaggedOnly: untaggedOnly === "1" || untaggedOnly === "true",
      availableOnly: availableOnly === "1" || availableOnly === "true",
      sort: sort || undefined,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    };

    return c.json(searchClips(db, filters));
  });

  app.get("/api/clips/:id", (c) => {
    const clip = getClipById(db, c.req.param("id"));
    if (!clip) return c.json({ error: "Clip not found" }, 404);
    return c.json(clip);
  });

  app.patch("/api/clips/:id", async (c) => {
    const patch = (await c.req.json()) as ClipPatch;
    const updated = updateClip(db, c.req.param("id"), patch);
    if (!updated) return c.json({ error: "Clip not found" }, 404);
    return c.json(updated);
  });

  app.delete("/api/clips/:id", (c) => {
    const ok = deleteClip(db, c.req.param("id"));
    if (!ok) return c.json({ error: "Clip not found" }, 404);
    return c.json({ ok: true });
  });

  app.post("/api/clips/bulk", async (c) => {
    const body = (await c.req.json()) as { ids?: string[]; patch?: BulkClipPatch };
    if (!Array.isArray(body.ids) || !body.patch) {
      return c.json({ error: "ids array and patch object are required" }, 400);
    }
    const updated = bulkUpdateClips(db, body.ids, body.patch);
    return c.json({ updated });
  });

  app.post("/api/clips/:id/ai-describe", async (c) => {
    const clip = getClipById(db, c.req.param("id"));
    if (!clip) return c.json({ error: "Clip not found" }, 404);

    const cachedProxyPath = resolve(proxiesDir, `${clip.id}.mp4`);
    let sourceForAi: string;
    if (existsSync(cachedProxyPath)) {
      sourceForAi = cachedProxyPath;
    } else if (existsSync(clip.file_path)) {
      sourceForAi = await ensureBrowserPlayableFile(clip.file_path, clip.id, proxiesDir);
    } else {
      return c.json({ error: "Video file and proxy are currently unavailable on disk" }, 400);
    }

    let apply = false;
    let clientContext: AiClipContext | undefined;
    try {
      const body = (await c.req.json()) as { apply?: boolean; context?: AiClipContext };
      apply = Boolean(body?.apply);
      clientContext = body?.context;
    } catch {
      // Optional body
    }

    try {
      const categories = listCategories(db);
      const context: AiClipContext = {
        fileName: clip.file_name,
        folderPath: dirname(clip.file_path),
        title: clientContext?.title ?? clip.title,
        description: clientContext?.description ?? clip.description,
        tags: clientContext?.tags ?? clip.tags,
        category: clientContext?.category !== undefined ? clientContext.category : clip.category_name,
        shotType: clientContext?.shotType !== undefined ? clientContext.shotType : clip.shot_type,
        mood: clientContext?.mood !== undefined ? clientContext.mood : clip.mood,
      };
      const draft = await describeClipWithAi(
        sourceForAi,
        clip.duration_sec,
        categories.map((cat) => cat.name),
        context
      );

      if (apply) {
        const matchedCat = draft.suggested_category
          ? categories.find(
              (cat) => cat.name.toLowerCase() === draft.suggested_category!.toLowerCase()
            )
          : undefined;

        const updated = updateClip(db, clip.id, {
          title: draft.title,
          description: draft.description,
          tags: Array.from(new Set([...clip.tags, ...draft.tags])),
          shot_type: draft.shot_type,
          mood: draft.mood,
          category_id: matchedCat ? matchedCat.id : clip.category_id,
          ai_described_at: new Date().toISOString(),
        });
        return c.json({ draft, clip: updated });
      }

      return c.json({ draft });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "AI description failed" },
        500
      );
    }
  });

  app.get("/api/clips/:id/thumbnail", async (c) => {
    const clip = getClipById(db, c.req.param("id"));
    if (!clip || !clip.thumbnail_path) {
      return c.json({ error: "Thumbnail not found" }, 404);
    }
    const thumbFile = resolve(thumbsDir, clip.thumbnail_path);
    if (!existsSync(thumbFile)) {
      return c.json({ error: "Thumbnail file missing" }, 404);
    }
    const file = Bun.file(thumbFile);
    return new Response(file, {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "public, max-age=86400",
      },
    });
  });

  app.post("/api/clips/:id/prepare", async (c) => {
    const clip = getClipById(db, c.req.param("id"));
    if (!clip) return c.json({ error: "Clip not found" }, 404);
    if (!existsSync(clip.file_path)) {
      return c.json({ error: "Video file unavailable on disk" }, 404);
    }

    try {
      const playablePath = await ensureBrowserPlayableFile(clip.file_path, clip.id, proxiesDir);
      return c.json({
        ready: true,
        proxied: playablePath !== clip.file_path,
      });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to prepare video preview" },
        500
      );
    }
  });

  app.get("/api/clips/:id/stream", async (c) => {
    const clip = getClipById(db, c.req.param("id"));
    if (!clip) return c.json({ error: "Clip not found" }, 404);
    if (!existsSync(clip.file_path)) {
      return c.json({ error: "Video file unavailable on disk" }, 404);
    }

    const playablePath = await ensureBrowserPlayableFile(clip.file_path, clip.id, proxiesDir);
    const stat = statSync(playablePath);
    const fileSize = stat.size;
    const ext = extname(playablePath).toLowerCase();
    const contentType = VIDEO_MIME_TYPES[ext] ?? "video/mp4";
    const range = c.req.header("range");

    if (range) {
      const match = /bytes=(\d*)-(\d*)/.exec(range);
      if (!match) {
        return new Response("Invalid Range", { status: 416 });
      }
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? parseInt(match[2], 10) : fileSize - 1;
      if (start >= fileSize || end >= fileSize || start > end) {
        return new Response("Range Not Satisfiable", {
          status: 416,
          headers: { "Content-Range": `bytes */${fileSize}` },
        });
      }

      const chunkSize = end - start + 1;
      const webStream = Readable.toWeb(
        createReadStream(playablePath, { start, end })
      ) as unknown as ReadableStream;
      return new Response(webStream, {
        status: 206,
        headers: {
          "Content-Range": `bytes ${start}-${end}/${fileSize}`,
          "Accept-Ranges": "bytes",
          "Content-Length": String(chunkSize),
          "Content-Type": contentType,
        },
      });
    }

    const webStream = Readable.toWeb(createReadStream(playablePath)) as unknown as ReadableStream;
    return new Response(webStream, {
      status: 200,
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Length": String(fileSize),
        "Content-Type": contentType,
      },
    });
  });

  app.post("/api/clips/:id/reveal", async (c) => {
    if (process.platform !== "darwin") {
      return c.json(
        { error: "Reveal in Finder is only supported when running natively on macOS" },
        501
      );
    }
    const clip = getClipById(db, c.req.param("id"));
    if (!clip) return c.json({ error: "Clip not found" }, 404);
    if (!existsSync(clip.file_path)) {
      return c.json({ error: "Video file unavailable on disk" }, 404);
    }
    Bun.spawn(["open", "-R", clip.file_path]);
    return c.json({ ok: true });
  });

  // --- Watched Folders ---
  app.post("/api/folders/pick", async (c) => {
    if (process.platform !== "darwin") {
      return c.json({ error: "Native folder picker is only supported on macOS" }, 501);
    }

    const proc = Bun.spawn(
      [
        "osascript",
        "-e",
        'POSIX path of (choose folder with prompt "Select B-Roll Folder")',
      ],
      { stdout: "pipe", stderr: "pipe" }
    );

    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);

    if (exitCode !== 0) {
      if (stderr.includes("User canceled") || stderr.includes("-128")) {
        return c.json({ cancelled: true });
      }
      return c.json({ error: stderr.trim() || "Failed to open folder picker" }, 500);
    }

    const picked = stdout.trim().replace(/\/+$/, "") || "/";
    return c.json({ path: picked, cancelled: false });
  });

  app.get("/api/folders", (c) => {
    return c.json(listFolders(db));
  });

  app.post("/api/folders", async (c) => {
    const body = (await c.req.json()) as { path?: string; label?: string; scan?: boolean };
    if (!body.path || !body.path.trim()) {
      return c.json({ error: "Folder path is required" }, 400);
    }
    try {
      const folder = addFolder(db, body.path, body.label);
      const scanResult = body.scan
        ? await scanFolder(db, folder.id, { thumbsDir })
        : undefined;
      return c.json({ folder, scanResult }, 201);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to add folder" },
        400
      );
    }
  });

  app.delete("/api/folders/:id", (c) => {
    const id = Number(c.req.param("id"));
    const deleteClips = c.req.query("deleteClips") === "1" || c.req.query("deleteClips") === "true";
    const ok = removeFolder(db, id, deleteClips);
    if (!ok) return c.json({ error: "Folder not found" }, 404);
    return c.json({ ok: true });
  });

  app.post("/api/folders/scan-all", async (c) => {
    const results = await scanAllFolders(db, { thumbsDir });
    return c.json(results);
  });

  app.post("/api/folders/:id/scan", async (c) => {
    const id = Number(c.req.param("id"));
    try {
      const result = await scanFolder(db, id, { thumbsDir });
      return c.json(result);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Scan failed" },
        404
      );
    }
  });

  // --- Categories ---
  app.get("/api/categories", (c) => {
    return c.json(listCategories(db));
  });

  app.post("/api/categories", async (c) => {
    const body = (await c.req.json()) as { name?: string; color?: string; description?: string };
    if (!body.name || !body.name.trim()) {
      return c.json({ error: "Category name is required" }, 400);
    }
    try {
      const cat = createCategory(db, body.name, body.color, body.description);
      return c.json(cat, 201);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to create category" },
        400
      );
    }
  });

  app.patch("/api/categories/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const body = (await c.req.json()) as { name?: string; color?: string; description?: string };
    try {
      const cat = updateCategory(db, id, body);
      if (!cat) return c.json({ error: "Category not found" }, 404);
      return c.json(cat);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : "Failed to update category" },
        400
      );
    }
  });

  app.delete("/api/categories/:id", (c) => {
    const id = Number(c.req.param("id"));
    const ok = deleteCategory(db, id);
    if (!ok) return c.json({ error: "Category not found" }, 404);
    return c.json({ ok: true });
  });

  // --- Tags ---
  app.get("/api/tags", (c) => {
    return c.json(listTags(db));
  });

  // --- Remote MCP (Streamable HTTP) ---
  app.use("/mcp", cors());
  app.all("/mcp", async (c) => {
    const { server } = createMcpServer(db);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    await server.connect(transport);
    return transport.handleRequest(c.req.raw);
  });

  // --- Static Frontend (Production) ---
  const distDir = resolve(PROJECT_ROOT, "web", "dist");
  if (existsSync(distDir)) {
    app.use("/*", serveStatic({ root: "./web/dist" }));
    app.get("*", serveStatic({ path: "./web/dist/index.html" }));
  }

  return { app, db };
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3847);
  const hostname = process.env.HOST ?? "0.0.0.0";
  const { app } = createApp();
  console.log(`B-Roll Manager API listening on http://${hostname}:${port}`);
  Bun.serve({
    hostname,
    port,
    fetch: app.fetch,
  });
}
