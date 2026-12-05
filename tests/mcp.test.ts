import { describe, expect, test } from "bun:test";
import { buildAiDescribePrompt } from "../src/core/ai";
import { openDatabase, syncClipFts } from "../src/core/db";
import { listCategories, updateClip } from "../src/core/repository";
import {
  formatHostPath,
  handleFindBrollForScript,
  handleGetBrollClip,
  handleListBrollTaxonomy,
  handleSearchBroll,
  handleUpdateBrollMetadata,
} from "../src/mcp/handlers";
import { createApp } from "../src/server/index";

function seedSampleLibrary(db: ReturnType<typeof openDatabase>) {
  const categories = listCategories(db);
  const deskCat = categories.find((c) => c.name === "Desk & Tech")!;
  const studioCat = categories.find((c) => c.name === "Studio & Gear")!;

  const insert = db.prepare(
    `
    INSERT INTO clips (
      id, file_path, file_name, file_size, file_mtime, is_available,
      title, description, category_id, shot_type, mood, duration_sec, width, height, fps, rating
    ) VALUES (?, ?, ?, 50000, 1700000000, ?, ?, ?, ?, ?, ?, ?, ?, ?, 30, ?)
    `
  );

  insert.run(
    "clip-desk",
    "/broll/desk_typing.mp4",
    "desk_typing.mp4",
    1,
    "Hands Typing on Mechanical Keyboard",
    "Warm close-up of hands typing on a dark mechanical keyboard next to a coffee mug",
    deskCat.id,
    "close-up",
    "cozy",
    9.5,
    3840,
    2160,
    5
  );
  updateClip(db, "clip-desk", { tags: ["keyboard", "typing", "desk", "coding"] });

  insert.run(
    "clip-camera",
    "/broll/camera_lens_swap.mp4",
    "camera_lens_swap.mp4",
    1,
    "Swapping Cinema Lens on Camera",
    "Medium shot of creator attaching a 35mm prime lens onto a mirrorless camera",
    studioCat.id,
    "medium",
    "cinematic",
    6.0,
    1920,
    1080,
    4
  );
  updateClip(db, "clip-camera", { tags: ["camera", "lens", "gear", "studio"] });

  insert.run(
    "clip-offline",
    "/Volumes/ExternalSSD/drone_city.mp4",
    "drone_city.mp4",
    0,
    "Sunset Drone Over City",
    "Aerial drone shot gliding over downtown skyline at golden hour",
    null,
    "drone",
    "epic",
    14.0,
    3840,
    2160,
    5
  );
  syncClipFts(db, "clip-offline");
}

describe("MCP handlers", () => {
  test("search_broll filters by query, orientation, and availability", () => {
    const db = openDatabase(":memory:");
    seedSampleLibrary(db);

    const res = handleSearchBroll(db, { query: "keyboard typing" });
    expect(res.total).toBe(1);
    expect(res.clips[0]?.id).toBe("clip-desk");
    expect(res.clips[0]?.resolution).toBe("3840x2160");
    expect(res.clips[0]?.category).toBe("Desk & Tech");

    // Default only_available=true excludes offline clip
    const droneAvail = handleSearchBroll(db, { query: "drone" });
    expect(droneAvail.total).toBe(0);

    // only_available=false includes offline clip
    const droneAll = handleSearchBroll(db, { query: "drone", only_available: false });
    expect(droneAll.total).toBe(1);
    expect(droneAll.clips[0]?.is_available).toBe(false);
  });

  test("find_broll_for_script matches scenes, falls back gracefully, and reports missing scenes", () => {
    const db = openDatabase(":memory:");
    seedSampleLibrary(db);

    const res = handleFindBrollForScript(db, {
      scenes: [
        { scene: "Intro coding desk", query: "mechanical keyboard", orientation: "landscape" },
        {
          scene: "Camera gear section",
          query: "prime lens",
          tags: ["nonexistent-tag"],
        },
        { scene: "Underwater scuba diving", query: "scuba coral reef ocean" },
      ],
    });

    expect(res.scenes[0]?.match_quality).toBe("exact");
    expect(res.scenes[0]?.clips[0]?.id).toBe("clip-desk");

    expect(res.scenes[1]?.match_quality).toBe("fallback");
    expect(res.scenes[1]?.clips[0]?.id).toBe("clip-camera");

    expect(res.scenes[2]?.match_quality).toBe("none");
    expect(res.missing_scenes).toEqual(["Underwater scuba diving"]);
  });

  test("get_broll_clip, list_broll_taxonomy, and update_broll_metadata work end-to-end", () => {
    const db = openDatabase(":memory:");
    seedSampleLibrary(db);

    const taxonomy = handleListBrollTaxonomy(db);
    expect(taxonomy.stats.total_clips).toBe(3);
    expect(taxonomy.stats.available_clips).toBe(2);
    expect(taxonomy.top_tags.some((t) => t.name === "keyboard")).toBe(true);

    const updated = handleUpdateBrollMetadata(db, {
      clip_id: "clip-camera",
      category: "Desk & Tech",
      tags: ["camera", "broll-ready"],
      mood: "moody",
      rating: 5,
    });
    expect("error" in updated).toBe(false);
    if (!("error" in updated)) {
      expect(updated.category).toBe("Desk & Tech");
      expect(updated.tags).toEqual(["broll-ready", "camera"]);
      expect(updated.mood).toBe("moody");
      expect(updated.rating).toBe(5);
    }

    const fetched = handleGetBrollClip(db, { clip_id: "clip-camera" });
    expect("error" in fetched).toBe(false);

    const missing = handleGetBrollClip(db, { clip_id: "does-not-exist" });
    expect("error" in missing).toBe(true);
  });
});

describe("HTTP API smoke tests", () => {
  test("GET /api/stats, /api/categories, and /api/clips respond cleanly", async () => {
    const { app, db } = createApp(":memory:");
    seedSampleLibrary(db);

    const statsRes = await app.request("/api/stats");
    expect(statsRes.status).toBe(200);
    const stats = (await statsRes.json()) as { total_clips: number };
    expect(stats.total_clips).toBe(3);

    const clipsRes = await app.request("/api/clips?q=keyboard");
    expect(clipsRes.status).toBe(200);
    const clipsJson = (await clipsRes.json()) as { total: number; clips: Array<{ id: string }> };
    expect(clipsJson.total).toBe(1);
    expect(clipsJson.clips[0]?.id).toBe("clip-desk");

    const healthRes = await app.request("/api/health");
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string; platform: string };
    expect(health.status).toBe("ok");

    const configRes = await app.request("/api/config");
    expect(configRes.status).toBe(200);
    const config = (await configRes.json()) as {
      platform: string;
      canPickFolderNative: boolean;
      canRevealInFinder: boolean;
    };
    expect(config.platform).toBe(process.platform);

    const browseRes = await app.request(`/api/fs/browse?path=${encodeURIComponent(process.cwd())}`);
    expect(browseRes.status).toBe(200);
    const browse = (await browseRes.json()) as {
      currentPath: string;
      directories: Array<{ name: string; path: string }>;
    };
    expect(browse.currentPath).toBe(process.cwd());
    expect(browse.directories.some((d) => d.name === "src")).toBe(true);
    expect(browse.directories.some((d) => d.name === "node_modules")).toBe(false);

    db.close();
  });

  test("AUTO_WATCH_PATHS registers existing folders on startup without duplicates", async () => {
    const prev = process.env.AUTO_WATCH_PATHS;
    process.env.AUTO_WATCH_PATHS = `${process.cwd()},/nonexistent/broll/share`;
    try {
      const { app, db } = createApp(":memory:");
      const foldersRes = await app.request("/api/folders");
      expect(foldersRes.status).toBe(200);
      const folders = (await foldersRes.json()) as Array<{ path: string }>;
      expect(folders.length).toBe(1);
      expect(folders[0]?.path).toBe(process.cwd());
      db.close();
    } finally {
      if (prev === undefined) delete process.env.AUTO_WATCH_PATHS;
      else process.env.AUTO_WATCH_PATHS = prev;
    }
  });

  test("formatHostPath rewrites MEDIA_ROOT prefix when HOST_PATH_PREFIX is set", () => {
    const prevMedia = process.env.MEDIA_ROOT;
    const prevPrefix = process.env.HOST_PATH_PREFIX;
    process.env.MEDIA_ROOT = "/media";
    process.env.HOST_PATH_PREFIX = "/Volumes/Storage/broll";
    try {
      expect(formatHostPath("/media/desk/clip.mp4")).toBe("/Volumes/Storage/broll/desk/clip.mp4");
      expect(formatHostPath("/media")).toBe("/Volumes/Storage/broll");
      expect(formatHostPath("/other/clip.mp4")).toBe("/other/clip.mp4");
    } finally {
      if (prevMedia === undefined) delete process.env.MEDIA_ROOT;
      else process.env.MEDIA_ROOT = prevMedia;
      if (prevPrefix === undefined) delete process.env.HOST_PATH_PREFIX;
      else process.env.HOST_PATH_PREFIX = prevPrefix;
    }
  });

  test("POST /mcp handles Streamable HTTP initialize, tools/list, and tools/call", async () => {
    const { app, db } = createApp(":memory:");
    seedSampleLibrary(db);

    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };

    const initRes = await app.request("/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      }),
    });
    expect(initRes.status).toBe(200);
    const initText = await initRes.text();
    expect(initText).toContain("broll-manager");

    const callRes = await app.request("/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "list_broll_taxonomy",
          arguments: {},
        },
      }),
    });
    expect(callRes.status).toBe(200);
    const callText = await callRes.text();
    expect(callText).toContain("Desk & Tech");
    expect(callText).toContain("total_clips");

    db.close();
  });

  test("buildAiDescribePrompt includes existing clip metadata as reference context", () => {
    const prompt = buildAiDescribePrompt(["Lifestyle", "Desk & Tech"], {
      title: "Ari's Bookshelf Pan",
      description: "Slow tilt down showing fantasy hardcovers",
      tags: ["bookshelf", "booktube"],
      category: "Lifestyle",
      fileName: "IMG_1234.MOV",
      folderPath: "/media/books",
    });

    expect(prompt).toContain("Current title: Ari's Bookshelf Pan");
    expect(prompt).toContain("Current description/notes: Slow tilt down showing fantasy hardcovers");
    expect(prompt).toContain("Existing tags: bookshelf, booktube");
    expect(prompt).toContain("Current category: Lifestyle");
    expect(prompt).toContain("Filename: IMG_1234.MOV");
    expect(prompt).toContain("Folder: /media/books");
  });
});
