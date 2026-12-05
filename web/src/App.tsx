import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import * as api from "./api";
import type {
  BulkClipPatch,
  Category,
  Clip,
  LibraryStats,
  Orientation,
  ScanResult,
  ServerConfig,
  SortOption,
  TagCount,
  WatchedFolder,
} from "./types";
import { AddFolderModal } from "./components/AddFolderModal";
import { BulkActionBar } from "./components/BulkActionBar";
import { ClipGrid } from "./components/ClipGrid";
import { ClipInspector } from "./components/ClipInspector";
import { Sidebar, type QuickFilter } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";

interface Toast {
  id: number;
  message: string;
  type: "info" | "error";
}

function summarizeScanResults(results: ScanResult[]): string {
  const added = results.reduce((acc, r) => acc + r.added, 0);
  const updated = results.reduce((acc, r) => acc + r.updated, 0);
  const missing = results.reduce((acc, r) => acc + r.missing, 0);
  const errors = results.reduce((acc, r) => acc + r.errors.length, 0);
  const parts: string[] = [];
  if (added > 0) parts.push(`${added} added`);
  if (updated > 0) parts.push(`${updated} updated`);
  if (missing > 0) parts.push(`${missing} offline`);
  if (errors > 0) parts.push(`${errors} errors`);
  return parts.length > 0
    ? `Scan complete: ${parts.join(", ")}.`
    : "Scan complete: library is up to date.";
}

export function App() {
  // Library metadata
  const [serverConfig, setServerConfig] = useState<ServerConfig | null>(null);
  const [stats, setStats] = useState<LibraryStats | null>(null);
  const [folders, setFolders] = useState<WatchedFolder[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<TagCount[]>([]);

  // Clips list
  const [clips, setClips] = useState<Clip[]>([]);
  const [totalClips, setTotalClips] = useState(0);
  const [loadingClips, setLoadingClips] = useState(true);

  // Filters
  const [query, setQuery] = useState("");
  const [folderId, setFolderId] = useState<number | undefined>(undefined);
  const [categoryId, setCategoryId] = useState<number | undefined>(undefined);
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [shotType, setShotType] = useState("");
  const [orientation, setOrientation] = useState<Orientation | undefined>(
    undefined
  );
  const [untaggedOnly, setUntaggedOnly] = useState(false);
  const [minRating, setMinRating] = useState<number | undefined>(undefined);
  const [sort, setSort] = useState<SortOption>("newest");

  // UI state
  const [darkMode, setDarkMode] = useState<boolean>(() =>
    document.documentElement.classList.contains("dark")
  );
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [addFolderOpen, setAddFolderOpen] = useState(false);
  const [scanningAll, setScanningAll] = useState(false);
  const [scanningFolderId, setScanningFolderId] = useState<number | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const toggleTheme = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      try {
        localStorage.setItem("broll-theme", next ? "dark" : "light");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const notify = useCallback(
    (message: string, type: "info" | "error" = "info") => {
      const id = Date.now();
      setToast({ id, message, type });
      window.setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, 4500);
    },
    []
  );

  const loadMetadata = useCallback(async () => {
    try {
      const [cfg, s, f, c, t] = await Promise.all([
        api.getServerConfig(),
        api.getStats(),
        api.getFolders(),
        api.getCategories(),
        api.getTags(),
      ]);
      setServerConfig(cfg);
      setStats(s);
      setFolders(f);
      setCategories(c);
      setTags(t);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "Failed to load library metadata",
        "error"
      );
    }
  }, [notify]);

  const loadClips = useCallback(async () => {
    setLoadingClips(true);
    try {
      const result = await api.searchClips({
        q: query || undefined,
        folderId,
        categoryId,
        tags: activeTags.length > 0 ? activeTags : undefined,
        shotType: shotType || undefined,
        orientation,
        untaggedOnly: untaggedOnly || undefined,
        minRating,
        sort,
        limit: 200,
      });
      setClips(result.clips);
      setTotalClips(result.total);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "Failed to load clips",
        "error"
      );
    } finally {
      setLoadingClips(false);
    }
  }, [
    query,
    folderId,
    categoryId,
    activeTags,
    shotType,
    orientation,
    untaggedOnly,
    minRating,
    sort,
    notify,
  ]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    loadClips();
  }, [loadClips]);

  // Clear active clip if no longer in list? Keep if present; otherwise close
  const activeClipIndex = useMemo(
    () => (activeClipId ? clips.findIndex((c) => c.id === activeClipId) : -1),
    [clips, activeClipId]
  );
  const activeClip = activeClipIndex >= 0 ? clips[activeClipIndex] : null;

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (query.trim()) count++;
    if (folderId != null) count++;
    if (categoryId != null) count++;
    if (activeTags.length > 0) count += activeTags.length;
    if (shotType) count++;
    if (orientation) count++;
    if (untaggedOnly) count++;
    if (minRating != null) count++;
    return count;
  }, [
    query,
    folderId,
    categoryId,
    activeTags,
    shotType,
    orientation,
    untaggedOnly,
    minRating,
  ]);

  const clearAllFilters = useCallback(() => {
    setQuery("");
    setFolderId(undefined);
    setCategoryId(undefined);
    setActiveTags([]);
    setShotType("");
    setOrientation(undefined);
    setUntaggedOnly(false);
    setMinRating(undefined);
  }, []);

  const handleSelectQuickFilter = (filter: QuickFilter) => {
    setFolderId(undefined);
    setCategoryId(undefined);
    setActiveTags([]);
    setOrientation(undefined);
    setUntaggedOnly(false);
    setMinRating(undefined);

    if (filter === "untagged") setUntaggedOnly(true);
    else if (filter === "favorites") setMinRating(4);
    else if (filter === "landscape") setOrientation("landscape");
    else if (filter === "portrait") setOrientation("portrait");
  };

  const handleToggleTag = (tag: string) => {
    setActiveTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const handleClipClick = (clip: Clip) => {
    if (multiSelectMode) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(clip.id)) next.delete(clip.id);
        else next.add(clip.id);
        return next;
      });
    } else {
      setActiveClipId(clip.id);
    }
  };

  const handleToggleMultiSelect = () => {
    setMultiSelectMode((prev) => {
      if (prev) setSelectedIds(new Set());
      return !prev;
    });
  };

  const handleAddFolder = async (path: string, label?: string) => {
    const res = await api.addFolder({ path, label, scan: true });
    await Promise.all([loadMetadata(), loadClips()]);
    if (res.scanResult) {
      notify(summarizeScanResults([res.scanResult]));
    } else {
      notify(`Added folder "${res.folder.label}".`);
    }
  };

  const handleScanFolder = async (id: number) => {
    if (scanningFolderId !== null) return;
    setScanningFolderId(id);
    try {
      const result = await api.scanFolder(id);
      await Promise.all([loadMetadata(), loadClips()]);
      notify(summarizeScanResults([result]));
    } catch (err) {
      notify(err instanceof Error ? err.message : "Folder scan failed", "error");
    } finally {
      setScanningFolderId(null);
    }
  };

  const handleScanAll = async () => {
    if (scanningAll) return;
    setScanningAll(true);
    try {
      const results = await api.scanAllFolders();
      await Promise.all([loadMetadata(), loadClips()]);
      notify(summarizeScanResults(results));
    } catch (err) {
      notify(err instanceof Error ? err.message : "Scan all failed", "error");
    } finally {
      setScanningAll(false);
    }
  };

  const handleDeleteFolder = async (folder: WatchedFolder) => {
    const confirmed = window.confirm(
      `Remove "${folder.label}" from watched folders? (Video files on disk will NOT be deleted, and indexed clips from this folder will be removed from the library.)`
    );
    if (!confirmed) return;
    try {
      await api.deleteFolder(folder.id, true);
      if (folderId === folder.id) setFolderId(undefined);
      await Promise.all([loadMetadata(), loadClips()]);
      notify(`Removed folder "${folder.label}".`);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "Failed to remove folder",
        "error"
      );
    }
  };

  const handleCreateCategory = async (name: string, color: string) => {
    try {
      await api.createCategory({ name, color });
      await loadMetadata();
      notify(`Created category "${name}".`);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "Failed to create category",
        "error"
      );
      throw err;
    }
  };

  const handleClipSaved = (updated: Clip) => {
    setClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    loadMetadata();
  };

  const [bulkAiProgress, setBulkAiProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const bulkAiCancelRef = useRef(false);

  const handleBulkApply = async (patch: BulkClipPatch) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    try {
      const res = await api.bulkUpdateClips(ids, patch);
      setSelectedIds(new Set());
      setMultiSelectMode(false);
      await Promise.all([loadMetadata(), loadClips()]);
      notify(`Updated ${res.updated} clip${res.updated === 1 ? "" : "s"}.`);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "Bulk update failed",
        "error"
      );
    }
  };

  const handleBulkAiDescribe = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || bulkAiProgress) return;

    bulkAiCancelRef.current = false;
    setBulkAiProgress({ current: 0, total: ids.length });

    let succeeded = 0;
    let failed = 0;

    for (let i = 0; i < ids.length; i++) {
      if (bulkAiCancelRef.current) break;
      setBulkAiProgress({ current: i + 1, total: ids.length });
      try {
        const res = await api.aiDescribeClip(ids[i], true);
        if (res.clip) {
          const updatedClip = res.clip;
          setClips((prev) =>
            prev.map((c) => (c.id === updatedClip.id ? updatedClip : c))
          );
        }
        succeeded++;
      } catch {
        failed++;
      }
    }

    const wasCancelled = bulkAiCancelRef.current;
    setBulkAiProgress(null);
    await Promise.all([loadMetadata(), loadClips()]);

    if (wasCancelled) {
      notify(
        `Stopped AI Auto-Describe: completed ${succeeded} clip${succeeded === 1 ? "" : "s"}${failed > 0 ? `, ${failed} failed` : ""}.`
      );
    } else if (failed > 0) {
      notify(
        `AI described ${succeeded} clip${succeeded === 1 ? "" : "s"} (${failed} failed).`,
        succeeded === 0 ? "error" : "info"
      );
    } else {
      setSelectedIds(new Set());
      setMultiSelectMode(false);
      notify(`AI described ${succeeded} clip${succeeded === 1 ? "" : "s"}.`);
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden bg-background text-foreground flex">
      {/* Left Sidebar */}
      <Sidebar
        stats={stats}
        folders={folders}
        categories={categories}
        tags={tags}
        activeFolderId={folderId}
        activeCategoryId={categoryId}
        activeTags={activeTags}
        activeOrientation={orientation}
        untaggedOnly={untaggedOnly}
        minRating={minRating}
        scanningFolderId={scanningFolderId}
        onSelectQuickFilter={handleSelectQuickFilter}
        onSelectFolder={(id) => setFolderId(id)}
        onScanFolder={handleScanFolder}
        onDeleteFolder={handleDeleteFolder}
        onOpenAddFolder={() => setAddFolderOpen(true)}
        onSelectCategory={(id) => setCategoryId(id)}
        onCreateCategory={handleCreateCategory}
        onToggleTag={handleToggleTag}
      />

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col h-full">
        <TopBar
          query={query}
          onQueryChange={setQuery}
          shotType={shotType}
          onShotTypeChange={setShotType}
          sort={sort}
          onSortChange={setSort}
          multiSelectMode={multiSelectMode}
          onToggleMultiSelect={handleToggleMultiSelect}
          scanningAll={scanningAll}
          onScanAll={handleScanAll}
          totalClips={totalClips}
          activeFilterCount={activeFilterCount}
          onClearAllFilters={clearAllFilters}
          darkMode={darkMode}
          onToggleTheme={toggleTheme}
        />

        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Clips Grid */}
          <main className="flex-1 min-w-0 overflow-y-auto flex flex-col">
            <ClipGrid
              clips={clips}
              loading={loadingClips}
              hasFolders={folders.length > 0}
              activeClipId={activeClipId}
              selectedIds={selectedIds}
              multiSelectMode={multiSelectMode}
              onClipClick={handleClipClick}
              onOpenAddFolder={() => setAddFolderOpen(true)}
              onClearFilters={clearAllFilters}
            />
          </main>

          {/* Right Slide-Over Inspector */}
          {activeClip && (
            <ClipInspector
              clip={activeClip}
              categories={categories}
              allTags={tags}
              aiConfigured={Boolean(stats?.ai_configured)}
              serverConfig={serverConfig}
              hasPrev={activeClipIndex > 0}
              hasNext={activeClipIndex < clips.length - 1}
              onPrev={() => {
                if (activeClipIndex > 0) {
                  setActiveClipId(clips[activeClipIndex - 1].id);
                }
              }}
              onNext={() => {
                if (activeClipIndex < clips.length - 1) {
                  setActiveClipId(clips[activeClipIndex + 1].id);
                }
              }}
              onClose={() => setActiveClipId(null)}
              onSaved={handleClipSaved}
              onNotify={notify}
            />
          )}
        </div>
      </div>

      {/* Bulk Action Bar */}
      <BulkActionBar
        selectedCount={selectedIds.size}
        totalVisible={clips.length}
        categories={categories}
        aiConfigured={Boolean(stats?.ai_configured)}
        aiProgress={bulkAiProgress}
        onApply={handleBulkApply}
        onAiDescribe={handleBulkAiDescribe}
        onCancelAi={() => {
          bulkAiCancelRef.current = true;
        }}
        onSelectAll={() => setSelectedIds(new Set(clips.map((c) => c.id)))}
        onClear={() => setSelectedIds(new Set())}
      />

      {/* Add Folder Modal */}
      <AddFolderModal
        open={addFolderOpen}
        serverConfig={serverConfig}
        onClose={() => setAddFolderOpen(false)}
        onSubmit={handleAddFolder}
      />

      {/* Toast Notification (Swiss Editorial Banner) */}
      {toast && (
        <div
          className="fixed bottom-4 right-4 z-50 max-w-sm"
          role={toast.type === "error" ? "alert" : "status"}
        >
          <div
            className={`px-3.5 py-2.5 text-xs border flex items-center gap-2.5 ${
              toast.type === "error"
                ? "bg-danger border-danger text-white"
                : "bg-foreground border-foreground text-background"
            }`}
          >
            {toast.type === "error" ? (
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-accent" />
            )}
            <span className="flex-1 font-mono text-[11px] leading-snug">
              {toast.message}
            </span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
