import { useState } from "react";
import {
  Film,
  Folder,
  FolderPlus,
  Monitor,
  Plus,
  RefreshCw,
  Smartphone,
  Star,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import type {
  Category,
  LibraryStats,
  Orientation,
  TagCount,
  WatchedFolder,
} from "../types";
import { CATEGORY_COLOR_SWATCHES, formatTotalDuration } from "../utils";

export type QuickFilter = "all" | "untagged" | "favorites" | "landscape" | "portrait";

interface SidebarProps {
  stats: LibraryStats | null;
  folders: WatchedFolder[];
  categories: Category[];
  tags: TagCount[];
  activeFolderId?: number;
  activeCategoryId?: number;
  activeTags: string[];
  activeOrientation?: Orientation;
  untaggedOnly: boolean;
  minRating?: number;
  scanningFolderId: number | null;
  onSelectQuickFilter: (filter: QuickFilter) => void;
  onSelectFolder: (folderId?: number) => void;
  onScanFolder: (folderId: number) => void;
  onDeleteFolder: (folder: WatchedFolder) => void;
  onOpenAddFolder: () => void;
  onSelectCategory: (categoryId?: number) => void;
  onCreateCategory: (name: string, color: string) => Promise<void>;
  onToggleTag: (tag: string) => void;
}

export function Sidebar({
  stats,
  folders,
  categories,
  tags,
  activeFolderId,
  activeCategoryId,
  activeTags,
  activeOrientation,
  untaggedOnly,
  minRating,
  scanningFolderId,
  onSelectQuickFilter,
  onSelectFolder,
  onScanFolder,
  onDeleteFolder,
  onOpenAddFolder,
  onSelectCategory,
  onCreateCategory,
  onToggleTag,
}: SidebarProps) {
  const [showNewCategory, setShowNewCategory] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [newCatColor, setNewCatColor] = useState(CATEGORY_COLOR_SWATCHES[0]);
  const [creatingCat, setCreatingCat] = useState(false);

  const isAllActive =
    !activeFolderId &&
    !activeCategoryId &&
    activeTags.length === 0 &&
    !activeOrientation &&
    !untaggedOnly &&
    !minRating;

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCatName.trim();
    if (!trimmed || creatingCat) return;
    setCreatingCat(true);
    try {
      await onCreateCategory(trimmed, newCatColor);
      setNewCatName("");
      setShowNewCategory(false);
    } finally {
      setCreatingCat(false);
    }
  };

  return (
    <aside className="w-64 shrink-0 border-r border-border bg-surface-200 flex flex-col h-full select-none">
      {/* Masthead + Flush Data Ledger */}
      <div className="border-b border-border bg-secondary-background">
        <div className="px-4 py-3.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 bg-accent shrink-0" />
              <h1 className="text-sm font-extrabold tracking-tight uppercase text-foreground leading-none">
                B-Roll Manager
              </h1>
            </div>
            <p className="sw-label text-muted-foreground mt-1.5">
              Archive // Media Index
            </p>
          </div>
        </div>

        {/* 3-Column Flush Data Ledger */}
        <div className="grid grid-cols-3 divide-x divide-border border-t border-border bg-background">
          <div className="px-3 py-2">
            <div className="font-mono text-sm font-bold text-foreground tabular-nums leading-none">
              {stats?.total_clips ?? 0}
            </div>
            <div className="sw-label text-muted-foreground mt-1">Clips</div>
          </div>
          <div className="px-3 py-2">
            <div
              className={`font-mono text-sm font-bold tabular-nums leading-none ${
                (stats?.untagged_clips ?? 0) > 0 ? "text-accent" : "text-foreground"
              }`}
            >
              {stats?.untagged_clips ?? 0}
            </div>
            <div className="sw-label text-muted-foreground mt-1">Untagged</div>
          </div>
          <div className="px-3 py-2">
            <div className="font-mono text-sm font-bold text-foreground tabular-nums truncate leading-none">
              {formatTotalDuration(stats?.total_duration_sec ?? 0)}
            </div>
            <div className="sw-label text-muted-foreground mt-1">Runtime</div>
          </div>
        </div>
      </div>

      {/* Scrollable Editorial Index */}
      <div className="flex-1 overflow-y-auto divide-y divide-border-subtle">
        {/* 01 / Library */}
        <section className="py-3">
          <div className="px-4 mb-2 sw-label text-muted-foreground">
            01 / Library
          </div>
          <div>
            <QuickFilterButton
              active={isAllActive}
              icon={<Film className="w-3.5 h-3.5" />}
              label="All Clips"
              count={stats?.total_clips}
              onClick={() => onSelectQuickFilter("all")}
            />
            <QuickFilterButton
              active={untaggedOnly}
              icon={<Tag className="w-3.5 h-3.5" />}
              label="Untagged"
              count={stats?.untagged_clips}
              onClick={() => onSelectQuickFilter("untagged")}
            />
            <QuickFilterButton
              active={minRating === 4}
              icon={<Star className="w-3.5 h-3.5" />}
              label="Favorites (4+)"
              onClick={() => onSelectQuickFilter("favorites")}
            />
            <QuickFilterButton
              active={activeOrientation === "landscape"}
              icon={<Monitor className="w-3.5 h-3.5" />}
              label="Landscape 16:9"
              onClick={() => onSelectQuickFilter("landscape")}
            />
            <QuickFilterButton
              active={activeOrientation === "portrait"}
              icon={<Smartphone className="w-3.5 h-3.5" />}
              label="Portrait 9:16"
              onClick={() => onSelectQuickFilter("portrait")}
            />
          </div>
        </section>

        {/* 02 / Watched Folders */}
        <section className="py-3">
          <div className="px-4 mb-2 flex items-center justify-between">
            <span className="sw-label text-muted-foreground">
              02 / Folders
            </span>
            <button
              type="button"
              onClick={onOpenAddFolder}
              className="font-mono text-[10px] font-semibold uppercase tracking-wider text-accent hover:underline underline-offset-2 flex items-center gap-1 cursor-pointer"
              title="Add watched folder"
            >
              <FolderPlus className="w-3 h-3" />
              <span>Add</span>
            </button>
          </div>

          {folders.length === 0 ? (
            <div className="px-4">
              <button
                type="button"
                onClick={onOpenAddFolder}
                className="sw-btn sw-btn-surface w-full py-2 text-[11px] flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Folder</span>
              </button>
            </div>
          ) : (
            <div>
              {folders.map((folder) => {
                const active = activeFolderId === folder.id;
                const isScanning = scanningFolderId === folder.id;
                const available = folder.exists_on_disk !== false;
                return (
                  <div
                    key={folder.id}
                    className={`group flex items-center gap-1.5 px-4 py-1.5 text-xs transition-colors border-l-2 ${
                      active
                        ? "bg-foreground text-background border-l-accent font-semibold"
                        : "border-l-transparent text-foreground hover:bg-secondary-background"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onSelectFolder(active ? undefined : folder.id)
                      }
                      className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                      title={folder.path}
                    >
                      <span
                        className={`w-1.5 h-1.5 shrink-0 ${
                          available ? "bg-success" : "bg-danger"
                        }`}
                        title={available ? "Folder available" : "Folder offline"}
                      />
                      <Folder className="w-3.5 h-3.5 shrink-0 opacity-60" />
                      <span className="truncate">{folder.label}</span>
                    </button>
                    <span
                      className={`font-mono text-[11px] tabular-nums shrink-0 group-hover:hidden ${
                        active ? "text-background/70" : "text-muted-foreground"
                      }`}
                    >
                      {folder.clip_count ?? 0}
                    </span>
                    <div className="hidden group-hover:flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onScanFolder(folder.id)}
                        disabled={isScanning}
                        className="p-1 opacity-75 hover:opacity-100 hover:text-accent transition-colors cursor-pointer disabled:opacity-40"
                        title="Scan folder"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${isScanning ? "animate-spin" : ""}`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteFolder(folder)}
                        className="p-1 opacity-75 hover:opacity-100 hover:text-danger transition-colors cursor-pointer"
                        title="Remove folder"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 03 / Categories */}
        <section className="py-3">
          <div className="px-4 mb-2 flex items-center justify-between">
            <span className="sw-label text-muted-foreground">
              03 / Categories
            </span>
            <button
              type="button"
              onClick={() => setShowNewCategory((v) => !v)}
              className="font-mono text-[10px] font-semibold uppercase tracking-wider text-accent hover:underline underline-offset-2 flex items-center gap-1 cursor-pointer"
            >
              {showNewCategory ? (
                <>
                  <X className="w-3 h-3" />
                  <span>Close</span>
                </>
              ) : (
                <>
                  <Plus className="w-3 h-3" />
                  <span>New</span>
                </>
              )}
            </button>
          </div>

          {showNewCategory && (
            <form
              onSubmit={handleCreateCategory}
              className="mx-4 mb-2.5 p-2.5 bg-secondary-background border border-border space-y-2"
            >
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Category name..."
                autoFocus
                className="sw-input w-full px-2 py-1 text-xs"
              />
              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setNewCatColor(swatch)}
                    className={`w-4 h-4 border transition-transform cursor-pointer ${
                      newCatColor === swatch
                        ? "border-foreground scale-110 outline-1 outline-foreground outline-offset-1"
                        : "border-transparent opacity-75 hover:opacity-100"
                    }`}
                    style={{ backgroundColor: swatch }}
                    title={swatch}
                  />
                ))}
              </div>
              <button
                type="submit"
                disabled={!newCatName.trim() || creatingCat}
                className="sw-btn sw-btn-primary w-full text-[10px] py-1.5"
              >
                {creatingCat ? "Creating..." : "Create"}
              </button>
            </form>
          )}

          {categories.length === 0 ? (
            <p className="px-4 text-xs text-muted-foreground">No categories</p>
          ) : (
            <div>
              {categories.map((cat) => {
                const active = activeCategoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => onSelectCategory(active ? undefined : cat.id)}
                    className={`w-full flex items-center justify-between gap-2 px-4 py-1.5 text-xs transition-colors border-l-2 cursor-pointer ${
                      active
                        ? "bg-foreground text-background border-l-accent font-semibold"
                        : "border-l-transparent text-foreground hover:bg-secondary-background"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 shrink-0"
                        style={{ backgroundColor: cat.color || "#ff3b00" }}
                      />
                      <span className="truncate">{cat.name}</span>
                    </span>
                    <span
                      className={`font-mono text-[11px] tabular-nums shrink-0 ${
                        active ? "text-background/70" : "text-muted-foreground"
                      }`}
                    >
                      {cat.clip_count ?? 0}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* 04 / Tags */}
        <section className="py-3">
          <div className="px-4 mb-2 sw-label text-muted-foreground">
            04 / Tags
          </div>
          {tags.length === 0 ? (
            <p className="px-4 text-xs text-muted-foreground">No tags</p>
          ) : (
            <div className="px-4 flex flex-wrap gap-1">
              {tags.slice(0, 24).map((t) => {
                const active = activeTags.includes(t.name);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onToggleTag(t.name)}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] border transition-colors cursor-pointer ${
                      active
                        ? "bg-accent border-accent text-accent-foreground font-semibold"
                        : "bg-secondary-background border-border-subtle text-foreground hover:border-border"
                    }`}
                  >
                    <span>#{t.name}</span>
                    <span className="opacity-60 tabular-nums">{t.count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}

function QuickFilterButton({
  active,
  icon,
  label,
  count,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  count?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`w-full flex items-center justify-between gap-2 px-4 py-1.5 text-xs border-l-2 transition-colors cursor-pointer ${
        active
          ? "bg-foreground text-background border-l-accent font-semibold"
          : "border-l-transparent text-foreground hover:bg-secondary-background"
      }`}
    >
      <span className="flex items-center gap-2 min-w-0">
        <span className={active ? "text-accent" : "text-muted-foreground"}>
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </span>
      {count != null && (
        <span
          className={`font-mono text-[11px] tabular-nums ${
            active ? "text-background/70" : "text-muted-foreground"
          }`}
        >
          {count}
        </span>
      )}
    </button>
  );
}
