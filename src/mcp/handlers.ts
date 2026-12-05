import type { Database } from "bun:sqlite";
import { isAiConfigured } from "../core/ai";
import {
  getClipById,
  getLibraryStats,
  listCategories,
  listFolders,
  listTags,
  searchClips,
  updateClip,
} from "../core/repository";
import { SHOT_TYPES, type Clip, type ClipPatch, type Orientation } from "../core/types";

export interface McpClipSummary {
  id: string;
  title: string;
  description: string;
  tags: string[];
  category: string | null;
  shot_type: string | null;
  mood: string | null;
  duration_sec: number | null;
  resolution: string | null;
  orientation: Orientation | null;
  fps: number | null;
  rating: number;
  is_available: boolean;
  file_path: string;
}

export interface McpClipDetail extends McpClipSummary {
  folder_id: number | null;
  file_name: string;
  file_size: number;
  file_mtime: number;
  category_id: number | null;
  category_color: string | null;
  width: number | null;
  height: number | null;
  codec: string | null;
  has_audio: boolean;
  thumbnail_path: string | null;
  ai_described_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SearchBrollArgs {
  query?: string;
  category?: string;
  tags?: string[];
  shot_type?: string;
  mood?: string;
  orientation?: Orientation;
  min_duration?: number;
  max_duration?: number;
  only_available?: boolean;
  limit?: number;
}

export interface SearchBrollResult {
  total: number;
  count: number;
  clips: McpClipSummary[];
}

export interface ScriptSceneInput {
  scene: string;
  query: string;
  tags?: string[];
  category?: string;
  orientation?: Orientation;
  min_duration?: number;
  max_duration?: number;
}

export interface FindBrollForScriptArgs {
  scenes: ScriptSceneInput[];
  limit_per_scene?: number;
  only_available?: boolean;
}

export type MatchQuality = "exact" | "fallback" | "none";

export interface ScriptSceneMatch {
  scene: string;
  query: string;
  match_quality: MatchQuality;
  match_count: number;
  clips: McpClipSummary[];
}

export interface FindBrollForScriptResult {
  scenes: ScriptSceneMatch[];
  missing_scenes: string[];
}

export interface GetBrollClipArgs {
  clip_id: string;
}

export interface UpdateBrollMetadataArgs {
  clip_id: string;
  title?: string;
  description?: string;
  tags?: string[];
  category?: string | null;
  shot_type?: string | null;
  mood?: string | null;
  rating?: number;
}

function formatResolution(width: number | null, height: number | null): string | null {
  if (!width || !height) return null;
  return `${width}x${height}`;
}

export function formatHostPath(filePath: string): string {
  const mediaRoot = process.env.MEDIA_ROOT?.trim().replace(/\/+$/, "");
  const hostPathPrefix = process.env.HOST_PATH_PREFIX?.trim().replace(/\/+$/, "");
  if (!mediaRoot || !hostPathPrefix) return filePath;
  if (filePath === mediaRoot) return hostPathPrefix;
  if (filePath.startsWith(`${mediaRoot}/`)) {
    return `${hostPathPrefix}${filePath.slice(mediaRoot.length)}`;
  }
  return filePath;
}

export function formatClipSummary(clip: Clip): McpClipSummary {
  return {
    id: clip.id,
    title: clip.title,
    description: clip.description,
    tags: clip.tags,
    category: clip.category_name,
    shot_type: clip.shot_type,
    mood: clip.mood,
    duration_sec: clip.duration_sec,
    resolution: formatResolution(clip.width, clip.height),
    orientation: clip.orientation,
    fps: clip.fps,
    rating: clip.rating,
    is_available: clip.is_available,
    file_path: formatHostPath(clip.file_path),
  };
}

export function formatClipDetail(clip: Clip): McpClipDetail {
  return {
    ...formatClipSummary(clip),
    folder_id: clip.folder_id,
    file_name: clip.file_name,
    file_size: clip.file_size,
    file_mtime: clip.file_mtime,
    category_id: clip.category_id,
    category_color: clip.category_color,
    width: clip.width,
    height: clip.height,
    codec: clip.codec,
    has_audio: clip.has_audio,
    thumbnail_path: clip.thumbnail_path,
    ai_described_at: clip.ai_described_at,
    created_at: clip.created_at,
    updated_at: clip.updated_at,
  };
}

export function handleSearchBroll(db: Database, args: SearchBrollArgs = {}): SearchBrollResult {
  const limit = Math.min(Math.max(args.limit ?? 15, 1), 50);
  const onlyAvailable = args.only_available ?? true;

  const result = searchClips(db, {
    q: args.query,
    categoryName: args.category,
    tags: args.tags,
    shotType: args.shot_type,
    mood: args.mood,
    orientation: args.orientation,
    minDuration: args.min_duration,
    maxDuration: args.max_duration,
    availableOnly: onlyAvailable,
    limit,
  });

  const clips = result.clips.map(formatClipSummary);
  return {
    total: result.total,
    count: clips.length,
    clips,
  };
}

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "into",
  "onto",
  "that",
  "this",
  "shot",
  "clip",
  "video",
  "broll",
  "footage",
  "showing",
  "scene",
]);

function extractFallbackTerms(query: string): string[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9_-]/g, ""))
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  return Array.from(new Set(tokens));
}

export function handleFindBrollForScript(
  db: Database,
  args: FindBrollForScriptArgs
): FindBrollForScriptResult {
  const limitPerScene = Math.min(Math.max(args.limit_per_scene ?? 5, 1), 25);
  const onlyAvailable = args.only_available ?? true;

  const sceneResults: ScriptSceneMatch[] = [];
  const missingScenes: string[] = [];

  for (const s of args.scenes) {
    const baseFilters = {
      orientation: s.orientation,
      minDuration: s.min_duration,
      maxDuration: s.max_duration,
      availableOnly: onlyAvailable,
      limit: limitPerScene,
    };

    const hasQuery = Boolean(s.query && s.query.trim().length > 0);
    const hasTags = Boolean(s.tags && s.tags.length > 0);
    const hasCategory = Boolean(s.category && s.category.trim().length > 0);

    // 1. Strict search with all provided filters
    const strict = searchClips(db, {
      ...baseFilters,
      q: hasQuery ? s.query : undefined,
      tags: hasTags ? s.tags : undefined,
      categoryName: hasCategory ? s.category : undefined,
    });

    if (strict.clips.length > 0) {
      sceneResults.push({
        scene: s.scene,
        query: s.query,
        match_quality: "exact",
        match_count: strict.clips.length,
        clips: strict.clips.map(formatClipSummary),
      });
      continue;
    }

    // 2. Fallback searches (progressively relaxing constraints)
    let fallbackClips: Clip[] = [];

    // 2a. Query-only (drop tags & category)
    if (hasQuery && (hasTags || hasCategory)) {
      const res = searchClips(db, {
        ...baseFilters,
        q: s.query,
      });
      if (res.clips.length > 0) {
        fallbackClips = res.clips;
      }
    }

    // 2b. Tag-only (all requested tags, drop query & category)
    if (fallbackClips.length === 0 && hasTags) {
      const res = searchClips(db, {
        ...baseFilters,
        tags: s.tags,
      });
      if (res.clips.length > 0) {
        fallbackClips = res.clips;
      }
    }

    // 2c. Any single tag from requested tags
    if (fallbackClips.length === 0 && hasTags && s.tags!.length > 1) {
      const seen = new Map<string, Clip>();
      for (const tag of s.tags!) {
        const res = searchClips(db, {
          ...baseFilters,
          tags: [tag],
        });
        for (const clip of res.clips) {
          if (!seen.has(clip.id)) {
            seen.set(clip.id, clip);
          }
          if (seen.size >= limitPerScene) break;
        }
        if (seen.size >= limitPerScene) break;
      }
      if (seen.size > 0) {
        fallbackClips = Array.from(seen.values());
      }
    }

    // 2d. Individual keywords from multi-word query
    if (fallbackClips.length === 0 && hasQuery) {
      const terms = extractFallbackTerms(s.query);
      if (terms.length > 1) {
        const seen = new Map<string, Clip>();
        for (const term of terms) {
          const res = searchClips(db, {
            ...baseFilters,
            q: term,
          });
          for (const clip of res.clips) {
            if (!seen.has(clip.id)) {
              seen.set(clip.id, clip);
            }
            if (seen.size >= limitPerScene) break;
          }
          if (seen.size >= limitPerScene) break;
        }
        if (seen.size > 0) {
          fallbackClips = Array.from(seen.values());
        }
      }
    }

    // 2e. Category-only as last resort
    if (fallbackClips.length === 0 && hasCategory) {
      const res = searchClips(db, {
        ...baseFilters,
        categoryName: s.category,
      });
      if (res.clips.length > 0) {
        fallbackClips = res.clips;
      }
    }

    if (fallbackClips.length > 0) {
      sceneResults.push({
        scene: s.scene,
        query: s.query,
        match_quality: "fallback",
        match_count: fallbackClips.length,
        clips: fallbackClips.slice(0, limitPerScene).map(formatClipSummary),
      });
    } else {
      missingScenes.push(s.scene);
      sceneResults.push({
        scene: s.scene,
        query: s.query,
        match_quality: "none",
        match_count: 0,
        clips: [],
      });
    }
  }

  return {
    scenes: sceneResults,
    missing_scenes: missingScenes,
  };
}

export function handleGetBrollClip(
  db: Database,
  args: GetBrollClipArgs
): McpClipDetail | { error: string } {
  const clip = getClipById(db, args.clip_id);
  if (!clip) {
    return { error: "Clip not found" };
  }
  return formatClipDetail(clip);
}

export function handleListBrollTaxonomy(db: Database) {
  const stats = getLibraryStats(db, isAiConfigured());
  const categories = listCategories(db).map((cat) => ({
    id: cat.id,
    name: cat.name,
    description: cat.description,
    color: cat.color,
    clip_count: cat.clip_count ?? 0,
  }));
  const top_tags = listTags(db)
    .slice(0, 50)
    .map((tag) => ({
      name: tag.name,
      count: tag.count,
    }));
  const folders = listFolders(db).map((folder) => ({
    id: folder.id,
    label: folder.label,
    path: folder.path,
    clip_count: folder.clip_count ?? 0,
    available_count: folder.available_count ?? 0,
    exists_on_disk: folder.exists_on_disk ?? false,
    last_scanned_at: folder.last_scanned_at,
  }));

  return {
    stats,
    categories,
    top_tags,
    shot_types: [...SHOT_TYPES],
    folders,
  };
}

export function handleUpdateBrollMetadata(
  db: Database,
  args: UpdateBrollMetadataArgs
): McpClipDetail | { error: string } {
  const existing = getClipById(db, args.clip_id);
  if (!existing) {
    return { error: "Clip not found" };
  }

  const patch: ClipPatch = {};
  if (args.title !== undefined) patch.title = args.title;
  if (args.description !== undefined) patch.description = args.description;
  if (args.tags !== undefined) patch.tags = args.tags;
  if (args.shot_type !== undefined) patch.shot_type = args.shot_type;
  if (args.mood !== undefined) patch.mood = args.mood;
  if (args.rating !== undefined) patch.rating = args.rating;

  if (args.category !== undefined) {
    if (args.category === null || args.category.trim() === "") {
      patch.category_id = null;
    } else {
      const target = args.category.trim().toLowerCase();
      const categories = listCategories(db);
      const matched = categories.find((c) => c.name.toLowerCase() === target);
      if (!matched) {
        const available = categories.map((c) => c.name).join(", ");
        return {
          error: `Category "${args.category}" not found. Available categories: ${available}`,
        };
      }
      patch.category_id = matched.id;
    }
  }

  const updated = updateClip(db, args.clip_id, patch);
  if (!updated) {
    return { error: "Clip not found" };
  }

  return formatClipDetail(updated);
}
