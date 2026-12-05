import type { Orientation } from "./types";

export const CATEGORY_COLOR_SWATCHES = [
  "#ff3b00", // signal vermilion
  "#0e0e0e", // carbon black
  "#0055ff", // cobalt blue
  "#00875a", // technical green
  "#d97706", // ochre
  "#6d28d9", // editorial violet
  "#be123c", // crimson
  "#52525b", // slate
];

export function formatDuration(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return "--:--";
  const rounded = Math.round(sec);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function formatTotalDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0m";
  const totalSec = Math.round(sec);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[idx]}`;
}

export function formatResolutionBadge(
  width: number | null,
  height: number | null,
  orientation: Orientation | null
): string | null {
  if (orientation === "portrait") {
    return "9:16";
  }
  if (orientation === "square") {
    return "1:1";
  }
  if (!width || !height) return null;
  const maxDim = Math.max(width, height);
  const minDim = Math.min(width, height);
  if (maxDim >= 3800 || minDim >= 2100) return "4K";
  if (maxDim >= 2500 || minDim >= 1400) return "2.7K";
  if (minDim >= 1050) return "1080p";
  if (minDim >= 700) return "720p";
  return `${width}×${height}`;
}

export function formatShotType(shotType: string): string {
  return shotType
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("-");
}
