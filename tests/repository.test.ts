import { describe, expect, test } from "bun:test";
import { openDatabase, syncClipFts } from "../src/core/db";
import {
  addFolder,
  bulkUpdateClips,
  createCategory,
  getClipById,
  getLibraryStats,
  listCategories,
  listTags,
  searchClips,
  updateClip,
} from "../src/core/repository";

function seedClip(
  db: ReturnType<typeof openDatabase>,
  opts: {
    id: string;
    file_path: string;
    title: string;
    description?: string;
    width?: number;
    height?: number;
    duration_sec?: number;
    is_available?: number;
    shot_type?: string | null;
    mood?: string | null;
    rating?: number;
  }
) {
  db.prepare(
    `
    INSERT INTO clips (
      id, file_path, file_name, file_size, file_mtime, is_available,
      title, description, width, height, duration_sec, shot_type, mood, rating
    ) VALUES (?, ?, ?, 1024, 1700000000, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
  ).run(
    opts.id,
    opts.file_path,
    opts.file_path.split("/").pop() ?? "clip.mp4",
    opts.is_available ?? 1,
    opts.title,
    opts.description ?? "",
    opts.width ?? 1920,
    opts.height ?? 1080,
    opts.duration_sec ?? 8.5,
    opts.shot_type ?? null,
    opts.mood ?? null,
    opts.rating ?? 0
  );
  syncClipFts(db, opts.id);
}

describe("repository & FTS5 search", () => {
  test("creates categories, tags, and searches clips via FTS5", () => {
    const db = openDatabase(":memory:");
    const categories = listCategories(db);
    expect(categories.length).toBeGreaterThanOrEqual(5);

    const cooking = createCategory(db, "Cooking", "#ef4444", "Kitchen b-roll");

    seedClip(db, {
      id: "c1",
      file_path: "/videos/coffee_pour.mp4",
      title: "Morning Coffee Pour",
      description: "Slow motion close-up of pouring hot espresso into a ceramic mug",
      duration_sec: 12,
      shot_type: "close-up",
      mood: "cozy",
      rating: 5,
    });
    updateClip(db, "c1", {
      category_id: cooking.id,
      tags: ["coffee", "espresso", "Morning Routine"],
    });

    seedClip(db, {
      id: "c2",
      file_path: "/videos/keyboard_typing.mp4",
      title: "Mechanical Keyboard Typing",
      description: "Overhead shot of hands typing on a custom mechanical keyboard",
      width: 1080,
      height: 1920,
      duration_sec: 5,
      shot_type: "overhead",
      mood: "clean",
      rating: 4,
    });
    updateClip(db, "c2", { tags: ["keyboard", "coding", "desk"] });

    // Full-text search on description & prefix matching
    const res1 = searchClips(db, { q: "espress" });
    expect(res1.total).toBe(1);
    expect(res1.clips[0]?.id).toBe("c1");
    expect(res1.clips[0]?.tags).toEqual(["coffee", "espresso", "morning-routine"]);
    expect(res1.clips[0]?.orientation).toBe("landscape");

    // Orientation filter
    const portraits = searchClips(db, { orientation: "portrait" });
    expect(portraits.total).toBe(1);
    expect(portraits.clips[0]?.id).toBe("c2");

    // Tag filter
    const byTag = searchClips(db, { tags: ["coding"] });
    expect(byTag.total).toBe(1);
    expect(byTag.clips[0]?.id).toBe("c2");

    // Category filter by name
    const byCat = searchClips(db, { categoryName: "cooking" });
    expect(byCat.total).toBe(1);
    expect(byCat.clips[0]?.id).toBe("c1");

    // Duration filter
    const longClips = searchClips(db, { minDuration: 10 });
    expect(longClips.total).toBe(1);
    expect(longClips.clips[0]?.id).toBe("c1");

    // Tag counts
    const tags = listTags(db);
    expect(tags.some((t) => t.name === "espresso" && t.count === 1)).toBe(true);
  });

  test("supports bulk updates, untagged filter, and stats", () => {
    const db = openDatabase(":memory:");
    addFolder(db, "/tmp/demo-broll", "Demo Folder");

    seedClip(db, { id: "a1", file_path: "/tmp/demo-broll/a1.mp4", title: "Clip A1" });
    seedClip(db, {
      id: "a2",
      file_path: "/tmp/demo-broll/a2.mp4",
      title: "Clip A2",
      is_available: 0,
    });

    const untaggedBefore = searchClips(db, { untaggedOnly: true });
    expect(untaggedBefore.total).toBe(2);

    const updatedCount = bulkUpdateClips(db, ["a1", "a2"], {
      add_tags: ["youtube", "b-roll"],
      shot_type: "wide",
    });
    expect(updatedCount).toBe(2);

    const untaggedAfter = searchClips(db, { untaggedOnly: true });
    expect(untaggedAfter.total).toBe(0);

    const a1 = getClipById(db, "a1");
    expect(a1?.tags).toEqual(["b-roll", "youtube"]);
    expect(a1?.shot_type).toBe("wide");

    const availableOnly = searchClips(db, { availableOnly: true });
    expect(availableOnly.total).toBe(1);

    const stats = getLibraryStats(db, false);
    expect(stats.total_clips).toBe(2);
    expect(stats.available_clips).toBe(1);
    expect(stats.total_folders).toBe(1);
    expect(stats.ai_configured).toBe(false);
  });
});
