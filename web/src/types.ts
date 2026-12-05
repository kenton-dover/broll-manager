export const SHOT_TYPES = [
  "wide",
  "medium",
  "close-up",
  "macro",
  "overhead",
  "drone",
  "timelapse",
  "slow-mo",
  "screen-recording",
  "other",
] as const;

export type ShotType = (typeof SHOT_TYPES)[number];

export type Orientation = "landscape" | "portrait" | "square";

export interface WatchedFolder {
  id: number;
  path: string;
  label: string;
  last_scanned_at: string | null;
  created_at: string;
  clip_count?: number;
  available_count?: number;
  exists_on_disk?: boolean;
}

export interface Category {
  id: number;
  name: string;
  color: string;
  description: string;
  created_at: string;
  clip_count?: number;
}

export interface Clip {
  id: string;
  folder_id: number | null;
  file_path: string;
  file_name: string;
  file_size: number;
  file_mtime: number;
  is_available: boolean;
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
  has_audio: boolean;
  thumbnail_path: string | null;
  rating: number;
  ai_described_at: string | null;
  created_at: string;
  updated_at: string;
  tags: string[];
  orientation: Orientation | null;
}

export interface TagCount {
  id: number;
  name: string;
  count: number;
}

export type SortOption =
  | "newest"
  | "oldest"
  | "title"
  | "duration_desc"
  | "duration_asc"
  | "rating"
  | "relevance";

export interface SearchFilters {
  q?: string;
  folderId?: number;
  categoryId?: number;
  categoryName?: string;
  tags?: string[];
  shotType?: string;
  mood?: string;
  orientation?: Orientation;
  minDuration?: number;
  maxDuration?: number;
  minRating?: number;
  untaggedOnly?: boolean;
  availableOnly?: boolean;
  sort?: SortOption;
  limit?: number;
  offset?: number;
}

export interface SearchResult {
  clips: Clip[];
  total: number;
}

export interface ClipPatch {
  title?: string;
  description?: string;
  category_id?: number | null;
  shot_type?: string | null;
  mood?: string | null;
  rating?: number;
  tags?: string[];
  ai_described_at?: string | null;
}

export interface BulkClipPatch {
  category_id?: number | null;
  add_tags?: string[];
  remove_tags?: string[];
  shot_type?: string | null;
  mood?: string | null;
}

export interface ScanResult {
  folder_id: number;
  folder_path: string;
  folder_exists: boolean;
  added: number;
  updated: number;
  unchanged: number;
  missing: number;
  errors: Array<{ file_path: string; error: string }>;
}

export interface LibraryStats {
  total_clips: number;
  available_clips: number;
  untagged_clips: number;
  described_clips: number;
  total_duration_sec: number;
  total_folders: number;
  total_categories: number;
  total_tags: number;
  ai_configured: boolean;
}

export interface AiDescribeResult {
  title: string;
  description: string;
  tags: string[];
  shot_type: ShotType;
  mood: string;
  suggested_category: string | null;
}

export interface ServerConfig {
  platform: string;
  canPickFolderNative: boolean;
  canRevealInFinder: boolean;
  mediaRoot: string | null;
  hostPathPrefix: string | null;
}

export interface DirectoryEntry {
  name: string;
  path: string;
}

export interface BrowseResult {
  currentPath: string;
  parentPath: string | null;
  mediaRoot: string | null;
  directories: DirectoryEntry[];
}
