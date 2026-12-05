import { Film, FolderPlus, SearchX } from "lucide-react";
import type { Clip } from "../types";
import { ClipCard } from "./ClipCard";

interface ClipGridProps {
  clips: Clip[];
  loading: boolean;
  hasFolders: boolean;
  activeClipId: string | null;
  selectedIds: Set<string>;
  multiSelectMode: boolean;
  onClipClick: (clip: Clip) => void;
  onOpenAddFolder: () => void;
  onClearFilters: () => void;
}

export function ClipGrid({
  clips,
  loading,
  hasFolders,
  activeClipId,
  selectedIds,
  multiSelectMode,
  onClipClick,
  onOpenAddFolder,
  onClearFilters,
}: ClipGridProps) {
  if (loading && clips.length === 0) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 p-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="bg-secondary-background border border-border-subtle overflow-hidden animate-pulse"
          >
            <div className="aspect-video bg-surface-200 border-b border-border-subtle" />
            <div className="p-3 space-y-2">
              <div className="h-3.5 w-2/3 bg-surface-200" />
              <div className="h-3 w-1/2 bg-surface-200" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (!hasFolders && clips.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="max-w-md w-full bg-secondary-background border border-border p-7 space-y-5">
          <div className="flex items-center justify-between border-b border-border-subtle pb-3">
            <span className="sw-label text-muted-foreground">00 / Empty Index</span>
            <Film className="w-4 h-4 text-accent" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold tracking-tight text-foreground uppercase">
              No Watched Folders
            </h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Add a local directory or mounted Samba share containing your video
              footage to index clips, extract technical specs, and generate
              contact-sheet thumbnails.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAddFolder}
            className="sw-btn sw-btn-accent inline-flex items-center gap-2 px-4 py-2 text-xs"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>Add First Folder</span>
          </button>
        </div>
      </div>
    );
  }

  if (clips.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="max-w-sm w-full bg-secondary-background border border-border p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-border-subtle pb-2.5">
            <span className="sw-label text-muted-foreground">Query // 0 Matches</span>
            <SearchX className="w-4 h-4 text-muted-foreground" />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-bold uppercase tracking-tight text-foreground">
              No Matching Clips
            </h2>
            <p className="text-xs text-muted-foreground">
              Adjust your search terms, shot type, or sidebar index filters.
            </p>
          </div>
          <button
            type="button"
            onClick={onClearFilters}
            className="sw-btn sw-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[11px]"
          >
            Reset Filters
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 p-4 pb-24">
      {clips.map((clip) => (
        <ClipCard
          key={clip.id}
          clip={clip}
          isActive={activeClipId === clip.id}
          isSelected={selectedIds.has(clip.id)}
          multiSelectMode={multiSelectMode}
          onClick={() => onClipClick(clip)}
        />
      ))}
    </div>
  );
}
