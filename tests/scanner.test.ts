import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../src/core/db";
import { addFolder, searchClips } from "../src/core/repository";
import { scanFolder } from "../src/core/scanner";

const tempRoot = mkdtempSync(join(tmpdir(), "broll-scanner-test-"));

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

async function createSyntheticMp4(outPath: string, width = 640, height = 360, duration = 2) {
  const proc = Bun.spawn(
    [
      "ffmpeg",
      "-y",
      "-f",
      "lavfi",
      "-i",
      `testsrc=duration=${duration}:size=${width}x${height}:rate=30`,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      outPath,
    ],
    { stdout: "pipe", stderr: "pipe" }
  );
  const code = await proc.exited;
  if (code !== 0) {
    throw new Error(`ffmpeg failed to generate synthetic clip at ${outPath}`);
  }
}

describe("scanner & ffprobe/ffmpeg pipeline", () => {
  test("indexes synthetic video clips, extracts metadata & thumbnails, and handles missing files", async () => {
    const videosDir = join(tempRoot, "videos");
    const thumbsDir = join(tempRoot, "thumbs");
    const dbPath = join(tempRoot, "test.db");

    Bun.spawnSync(["mkdir", "-p", videosDir, thumbsDir]);

    const clip1Path = join(videosDir, "desk_typing_shot.mp4");
    const clip2Path = join(videosDir, "vertical_reel.mp4");
    const nasMetaDir = join(videosDir, "@eaDir");
    const nasRecycleDir = join(videosDir, "#recycle");
    Bun.spawnSync(["mkdir", "-p", nasMetaDir, nasRecycleDir]);
    await createSyntheticMp4(clip1Path, 640, 360, 2);
    await createSyntheticMp4(clip2Path, 360, 640, 1);
    await createSyntheticMp4(join(nasMetaDir, "ignored_nas_thumb.mp4"), 320, 180, 1);
    await createSyntheticMp4(join(nasRecycleDir, "ignored_recycled.mp4"), 320, 180, 1);

    const db = openDatabase(dbPath);
    const folder = addFolder(db, videosDir, "Test Videos");

    // First scan: adds 2 clips
    const scan1 = await scanFolder(db, folder.id, { thumbsDir });
    expect(scan1.folder_exists).toBe(true);
    expect(scan1.added).toBe(2);
    expect(scan1.errors).toEqual([]);

    const all = searchClips(db);
    expect(all.total).toBe(2);

    const deskClip = all.clips.find((c) => c.file_name === "desk_typing_shot.mp4");
    expect(deskClip).toBeDefined();
    expect(deskClip?.title).toBe("desk typing shot");
    expect(deskClip?.width).toBe(640);
    expect(deskClip?.height).toBe(360);
    expect(deskClip?.orientation).toBe("landscape");
    expect(deskClip?.duration_sec).toBeGreaterThanOrEqual(1.8);
    expect(deskClip?.thumbnail_path).toBeTruthy();
    expect(existsSync(join(thumbsDir, deskClip!.thumbnail_path!))).toBe(true);

    const verticalClip = all.clips.find((c) => c.file_name === "vertical_reel.mp4");
    expect(verticalClip?.orientation).toBe("portrait");

    // Second scan: unchanged
    const scan2 = await scanFolder(db, folder.id, { thumbsDir });
    expect(scan2.added).toBe(0);
    expect(scan2.updated).toBe(0);
    expect(scan2.unchanged).toBe(2);

    // Delete one file and rescan -> marks unavailable without deleting row
    unlinkSync(clip2Path);
    const scan3 = await scanFolder(db, folder.id, { thumbsDir });
    expect(scan3.missing).toBe(1);
    expect(scan3.unchanged).toBe(1);

    const afterDelete = searchClips(db, { availableOnly: true });
    expect(afterDelete.total).toBe(1);
    expect(searchClips(db).total).toBe(2);

    db.close();
  });
});
