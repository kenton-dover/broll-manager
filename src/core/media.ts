import { existsSync, mkdirSync, renameSync, unlinkSync } from "node:fs";
import { extname, resolve } from "node:path";

export interface ProbeMetadata {
  duration_sec: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  codec: string | null;
  has_audio: boolean;
}

function parseFrameRate(rateStr?: string): number | null {
  if (!rateStr || rateStr === "0/0") return null;
  const parts = rateStr.split("/");
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Math.round((num / den) * 100) / 100;
    }
  }
  const parsed = Number(rateStr);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : null;
}

export async function probeVideo(filePath: string): Promise<ProbeMetadata> {
  const proc = Bun.spawn(
    [
      "ffprobe",
      "-v",
      "quiet",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      filePath,
    ],
    { stdout: "pipe", stderr: "pipe" }
  );

  const [stdout, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    proc.exited,
  ]);

  if (exitCode !== 0 || !stdout.trim()) {
    throw new Error(`ffprobe failed (exit ${exitCode}) for ${filePath}`);
  }

  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      r_frame_rate?: string;
      duration?: string;
      tags?: { rotate?: string };
      side_data_list?: Array<{ rotation?: number }>;
    }>;
  };

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === "video");
  const audioStream = streams.find((s) => s.codec_type === "audio");

  const rawDuration = parsed.format?.duration ?? videoStream?.duration;
  const durationNum = rawDuration ? Number(rawDuration) : NaN;
  const duration_sec = Number.isFinite(durationNum) ? Math.round(durationNum * 100) / 100 : null;

  let width = videoStream?.width ?? null;
  let height = videoStream?.height ?? null;

  // Handle portrait videos stored with 90 / -90 / 270 rotation metadata
  const rotateTag = videoStream?.tags?.rotate ? Number(videoStream.tags.rotate) : 0;
  const sideRotation = videoStream?.side_data_list?.find((d) => typeof d.rotation === "number")?.rotation ?? 0;
  const rotation = Math.abs(rotateTag || sideRotation) % 180;
  if (rotation === 90 && width && height) {
    [width, height] = [height, width];
  }

  const fps =
    parseFrameRate(videoStream?.avg_frame_rate) ?? parseFrameRate(videoStream?.r_frame_rate);

  return {
    duration_sec,
    width,
    height,
    fps,
    codec: videoStream?.codec_name ?? null,
    has_audio: Boolean(audioStream),
  };
}

export async function generateThumbnail(
  filePath: string,
  clipId: string,
  thumbsDir: string,
  durationSec: number | null
): Promise<string | null> {
  mkdirSync(thumbsDir, { recursive: true });
  const fileName = `${clipId}.jpg`;
  const outPath = resolve(thumbsDir, fileName);

  const seekSec = durationSec && durationSec > 1 ? Math.min(durationSec * 0.2, 10) : 0;

  const proc = Bun.spawn(
    [
      "ffmpeg",
      "-y",
      "-ss",
      seekSec.toFixed(2),
      "-i",
      filePath,
      "-frames:v",
      "1",
      "-vf",
      "scale=640:-2:force_original_aspect_ratio=decrease",
      "-q:v",
      "3",
      outPath,
    ],
    { stdout: "pipe", stderr: "pipe" }
  );

  const exitCode = await proc.exited;
  if (exitCode !== 0 || !existsSync(outPath)) {
    // Fallback: try grabbing the very first frame (for ultra-short clips)
    const retry = Bun.spawn(
      [
        "ffmpeg",
        "-y",
        "-i",
        filePath,
        "-frames:v",
        "1",
        "-vf",
        "scale=640:-2:force_original_aspect_ratio=decrease",
        "-q:v",
        "3",
        outPath,
      ],
      { stdout: "pipe", stderr: "pipe" }
    );
    const retryCode = await retry.exited;
    if (retryCode !== 0 || !existsSync(outPath)) {
      return null;
    }
  }

  return fileName;
}

/**
 * Extracts `count` evenly spaced JPEG keyframes from a video as Buffers
 * for multimodal AI description.
 */
export async function extractKeyframes(
  filePath: string,
  durationSec: number | null,
  count = 4
): Promise<Buffer[]> {
  const duration = durationSec && durationSec > 0 ? durationSec : 2;
  const fractions =
    count === 1
      ? [0.25]
      : Array.from({ length: count }, (_, i) => 0.12 + (i * 0.76) / (count - 1));

  const buffers: Buffer[] = [];
  for (const frac of fractions) {
    const seekSec = Math.max(0, duration * frac);
    const proc = Bun.spawn(
      [
        "ffmpeg",
        "-ss",
        seekSec.toFixed(2),
        "-i",
        filePath,
        "-frames:v",
        "1",
        "-vf",
        "scale=768:-2:force_original_aspect_ratio=decrease",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "-q:v",
        "5",
        "pipe:1",
      ],
      { stdout: "pipe", stderr: "pipe" }
    );

    const [arrayBuf, exitCode] = await Promise.all([
      new Response(proc.stdout).arrayBuffer(),
      proc.exited,
    ]);

    if (exitCode === 0 && arrayBuf.byteLength > 0) {
      buffers.push(Buffer.from(arrayBuf));
    }
  }

  return buffers;
}

const BROWSER_NATIVE_AUDIO = new Set(["aac", "mp3", "opus", "vorbis"]);
const inFlightProxies = new Map<string, Promise<string>>();

interface StreamCompatInfo {
  canDirectPlay: boolean;
  canCopyVideo: boolean;
  hasAudio: boolean;
}

async function inspectBrowserCompat(filePath: string): Promise<StreamCompatInfo> {
  const proc = Bun.spawn(
    [
      "ffprobe",
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type,codec_name,pix_fmt",
      "-of",
      "json",
      filePath,
    ],
    { stdout: "pipe", stderr: "pipe" }
  );

  const [stdout, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    proc.exited,
  ]);

  if (exitCode !== 0 || !stdout.trim()) {
    return { canDirectPlay: true, canCopyVideo: false, hasAudio: false };
  }

  const parsed = JSON.parse(stdout) as {
    streams?: Array<{ codec_type?: string; codec_name?: string; pix_fmt?: string }>;
  };

  const streams = parsed.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.find((s) => s.codec_type === "audio");
  const ext = extname(filePath).toLowerCase();

  const isH264_8bit420 =
    video?.codec_name === "h264" &&
    (!video.pix_fmt || video.pix_fmt === "yuv420p" || video.pix_fmt === "yuvj420p");

  const isWebmVideo =
    ext === ".webm" &&
    (video?.codec_name === "vp8" || video?.codec_name === "vp9" || video?.codec_name === "av1");

  const audioCompatible = !audio || BROWSER_NATIVE_AUDIO.has(audio.codec_name ?? "");
  const containerCompatible = ext === ".mp4" || ext === ".m4v" || ext === ".webm";

  const canDirectPlay =
    containerCompatible && (isH264_8bit420 || isWebmVideo) && audioCompatible;

  return {
    canDirectPlay,
    canCopyVideo: isH264_8bit420,
    hasAudio: Boolean(audio),
  };
}

/**
 * Returns a file path guaranteed to play in HTML5 <video>.
 * - If the original file is already browser-compatible, returns `filePath` directly.
 * - Otherwise builds & caches a browser-compatible MP4 proxy in `proxiesDir`:
 *   - Fast remux (-c:v copy -c:a aac) for Sony XAVC S 8-bit H.264 + PCM audio (~0.2s)
 *   - Hardware/fast H.264 8-bit 4:2:0 transcode for 10-bit 4:2:2, ProRes, HEVC, etc.
 */
export async function ensureBrowserPlayableFile(
  filePath: string,
  clipId: string,
  proxiesDir: string
): Promise<string> {
  const proxyPath = resolve(proxiesDir, `${clipId}.mp4`);
  if (existsSync(proxyPath)) {
    return proxyPath;
  }

  const existingJob = inFlightProxies.get(clipId);
  if (existingJob) {
    return existingJob;
  }

  const job = (async () => {
    const compat = await inspectBrowserCompat(filePath);
    if (compat.canDirectPlay) {
      return filePath;
    }

    mkdirSync(proxiesDir, { recursive: true });
    const tmpPath = resolve(proxiesDir, `${clipId}.tmp.mp4`);

    const audioArgs = compat.hasAudio ? ["-map", "0:a:0?", "-c:a", "aac", "-b:a", "128k"] : ["-an"];

    // 1) Fast path: copy H.264 8-bit 4:2:0 video, transcode PCM audio to AAC
    if (compat.canCopyVideo) {
      const remux = Bun.spawn(
        [
          "ffmpeg",
          "-y",
          "-i",
          filePath,
          "-map",
          "0:v:0",
          ...audioArgs,
          "-c:v",
          "copy",
          "-movflags",
          "+faststart",
          tmpPath,
        ],
        { stdout: "pipe", stderr: "pipe" }
      );
      const code = await remux.exited;
      if (code === 0 && existsSync(tmpPath)) {
        renameSync(tmpPath, proxyPath);
        return proxyPath;
      }
      if (existsSync(tmpPath)) unlinkSync(tmpPath);
    }

    // 2) Transcode path: 10-bit 4:2:2, ProRes, HEVC, etc. -> 8-bit yuv420p H.264 proxy
    const encoders: string[][] =
      process.platform === "darwin"
        ? [
            ["-c:v", "h264_videotoolbox", "-b:v", "6M"],
            ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23"],
          ]
        : [["-c:v", "libx264", "-preset", "veryfast", "-crf", "23"]];

    for (const encArgs of encoders) {
      const transcode = Bun.spawn(
        [
          "ffmpeg",
          "-y",
          "-i",
          filePath,
          "-map",
          "0:v:0",
          ...audioArgs,
          "-vf",
          "scale='min(1280,iw)':-2:force_original_aspect_ratio=decrease",
          "-pix_fmt",
          "yuv420p",
          ...encArgs,
          "-movflags",
          "+faststart",
          tmpPath,
        ],
        { stdout: "pipe", stderr: "pipe" }
      );
      const code = await transcode.exited;
      if (code === 0 && existsSync(tmpPath)) {
        renameSync(tmpPath, proxyPath);
        return proxyPath;
      }
      if (existsSync(tmpPath)) unlinkSync(tmpPath);
    }

    // Last-resort fallback to original file
    return filePath;
  })();

  inFlightProxies.set(clipId, job);
  try {
    return await job;
  } finally {
    inFlightProxies.delete(clipId);
  }
}
