import type {
  AiDescribeResult,
  BrowseResult,
  BulkClipPatch,
  Category,
  Clip,
  ClipPatch,
  LibraryStats,
  ScanResult,
  SearchFilters,
  SearchResult,
  ServerConfig,
  TagCount,
  WatchedFolder,
} from "./types";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string; message?: string };
      if (data.error) message = data.error;
      else if (data.message) message = data.message;
    } catch {
      // ignore non-json error bodies
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export function getStats(): Promise<LibraryStats> {
  return request<LibraryStats>("/api/stats");
}

export function getServerConfig(): Promise<ServerConfig> {
  return request<ServerConfig>("/api/config");
}

export function browseDirectory(path?: string): Promise<BrowseResult> {
  const qs = path ? `?path=${encodeURIComponent(path)}` : "";
  return request<BrowseResult>(`/api/fs/browse${qs}`);
}

export function searchClips(filters: SearchFilters = {}): Promise<SearchResult> {
  const params = new URLSearchParams();
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  if (filters.folderId != null) params.set("folderId", String(filters.folderId));
  if (filters.categoryId != null) params.set("categoryId", String(filters.categoryId));
  if (filters.tags && filters.tags.length > 0) params.set("tags", filters.tags.join(","));
  if (filters.shotType) params.set("shotType", filters.shotType);
  if (filters.mood) params.set("mood", filters.mood);
  if (filters.orientation) params.set("orientation", filters.orientation);
  if (filters.minDuration != null) params.set("minDuration", String(filters.minDuration));
  if (filters.maxDuration != null) params.set("maxDuration", String(filters.maxDuration));
  if (filters.minRating != null) params.set("minRating", String(filters.minRating));
  if (filters.untaggedOnly) params.set("untaggedOnly", "1");
  if (filters.availableOnly) params.set("availableOnly", "1");
  if (filters.sort) params.set("sort", filters.sort);
  if (filters.limit != null) params.set("limit", String(filters.limit));
  if (filters.offset != null) params.set("offset", String(filters.offset));

  const qs = params.toString();
  return request<SearchResult>(`/api/clips${qs ? `?${qs}` : ""}`);
}

export function getClip(id: string): Promise<Clip> {
  return request<Clip>(`/api/clips/${encodeURIComponent(id)}`);
}

export function updateClip(id: string, patch: ClipPatch): Promise<Clip> {
  return request<Clip>(`/api/clips/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function deleteClip(id: string): Promise<{ ok: true }> {
  return request<{ ok: true }>(`/api/clips/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function bulkUpdateClips(
  ids: string[],
  patch: BulkClipPatch
): Promise<{ updated: number }> {
  return request<{ updated: number }>("/api/clips/bulk", {
    method: "POST",
    body: JSON.stringify({ ids, patch }),
  });
}

export interface AiDescribeContext {
  title?: string;
  description?: string;
  tags?: string[];
  category?: string | null;
  shotType?: string | null;
  mood?: string | null;
}

export function aiDescribeClip(
  id: string,
  apply = false,
  context?: AiDescribeContext
): Promise<{ draft: AiDescribeResult; clip?: Clip }> {
  return request<{ draft: AiDescribeResult; clip?: Clip }>(
    `/api/clips/${encodeURIComponent(id)}/ai-describe`,
    {
      method: "POST",
      body: JSON.stringify(context ? { apply, context } : { apply }),
    }
  );
}

export function getThumbnailUrl(id: string): string {
  return `/api/clips/${encodeURIComponent(id)}/thumbnail`;
}

export function getStreamUrl(id: string): string {
  return `/api/clips/${encodeURIComponent(id)}/stream`;
}

export function prepareClipPlayback(
  id: string
): Promise<{ ready: boolean; proxied: boolean }> {
  return request<{ ready: boolean; proxied: boolean }>(
    `/api/clips/${encodeURIComponent(id)}/prepare`,
    { method: "POST" }
  );
}

export function revealClip(id: string): Promise<{ ok: true }> {
  return request<{ ok: true }>(`/api/clips/${encodeURIComponent(id)}/reveal`, {
    method: "POST",
  });
}

export function getFolders(): Promise<WatchedFolder[]> {
  return request<WatchedFolder[]>("/api/folders");
}

export function pickFolder(): Promise<{ path?: string; cancelled?: boolean }> {
  return request<{ path?: string; cancelled?: boolean }>("/api/folders/pick", {
    method: "POST",
  });
}

export function addFolder(body: {
  path: string;
  label?: string;
  scan?: boolean;
}): Promise<{ folder: WatchedFolder; scanResult?: ScanResult }> {
  return request<{ folder: WatchedFolder; scanResult?: ScanResult }>("/api/folders", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function deleteFolder(
  id: number,
  deleteClips = false
): Promise<{ ok: true }> {
  const qs = deleteClips ? "?deleteClips=1" : "";
  return request<{ ok: true }>(`/api/folders/${id}${qs}`, {
    method: "DELETE",
  });
}

export function scanFolder(id: number): Promise<ScanResult> {
  return request<ScanResult>(`/api/folders/${id}/scan`, {
    method: "POST",
  });
}

export function scanAllFolders(): Promise<ScanResult[]> {
  return request<ScanResult[]>("/api/folders/scan-all", {
    method: "POST",
  });
}

export function getCategories(): Promise<Category[]> {
  return request<Category[]>("/api/categories");
}

export function createCategory(body: {
  name: string;
  color?: string;
  description?: string;
}): Promise<Category> {
  return request<Category>("/api/categories", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateCategory(
  id: number,
  body: { name?: string; color?: string; description?: string }
): Promise<Category> {
  return request<Category>(`/api/categories/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteCategory(id: number): Promise<{ ok: true }> {
  return request<{ ok: true }>(`/api/categories/${id}`, {
    method: "DELETE",
  });
}

export function getTags(): Promise<TagCount[]> {
  return request<TagCount[]>("/api/tags");
}
