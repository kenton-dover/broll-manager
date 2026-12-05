import { useEffect, useState } from "react";
import {
  CheckSquare,
  Moon,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { SHOT_TYPES, type SortOption } from "../types";
import { formatShotType } from "../utils";

interface TopBarProps {
  query: string;
  onQueryChange: (q: string) => void;
  shotType: string;
  onShotTypeChange: (shotType: string) => void;
  sort: SortOption;
  onSortChange: (sort: SortOption) => void;
  multiSelectMode: boolean;
  onToggleMultiSelect: () => void;
  scanningAll: boolean;
  onScanAll: () => void;
  totalClips: number;
  activeFilterCount: number;
  onClearAllFilters: () => void;
  darkMode: boolean;
  onToggleTheme: () => void;
}

export function TopBar({
  query,
  onQueryChange,
  shotType,
  onShotTypeChange,
  sort,
  onSortChange,
  multiSelectMode,
  onToggleMultiSelect,
  scanningAll,
  onScanAll,
  totalClips,
  activeFilterCount,
  onClearAllFilters,
  darkMode,
  onToggleTheme,
}: TopBarProps) {
  const [localQuery, setLocalQuery] = useState(query);

  useEffect(() => {
    setLocalQuery(query);
  }, [query]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (localQuery !== query) {
        onQueryChange(localQuery);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [localQuery, query, onQueryChange]);

  return (
    <header className="shrink-0 border-b border-border bg-secondary-background px-4 py-2.5 flex flex-wrap items-center gap-2.5">
      {/* Search Input */}
      <div className="relative flex-1 min-w-[220px] max-w-xl">
        <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={localQuery}
          onChange={(e) => setLocalQuery(e.target.value)}
          placeholder="Search index: title, description, tags, mood..."
          className="sw-input w-full pl-9 pr-8 py-1.5 text-xs font-medium"
        />
        {localQuery && (
          <button
            type="button"
            onClick={() => {
              setLocalQuery("");
              onQueryChange("");
            }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            title="Clear search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Shot Type Filter */}
      <div className="flex items-center gap-1.5">
        <SlidersHorizontal className="w-3.5 h-3.5 text-muted-foreground hidden sm:block" />
        <select
          value={shotType}
          onChange={(e) => onShotTypeChange(e.target.value)}
          aria-label="Filter by shot type"
          className="sw-input px-2.5 py-1.5 font-mono text-[11px] uppercase cursor-pointer"
        >
          <option value="">Shot: All</option>
          {SHOT_TYPES.map((st) => (
            <option key={st} value={st}>
              {formatShotType(st)}
            </option>
          ))}
        </select>
      </div>

      {/* Sort Dropdown */}
      <select
        value={sort}
        onChange={(e) => onSortChange(e.target.value as SortOption)}
        aria-label="Sort clips"
        className="sw-input px-2.5 py-1.5 font-mono text-[11px] uppercase cursor-pointer"
      >
        <option value="newest">Sort: Newest</option>
        <option value="relevance">Sort: Relevance</option>
        <option value="rating">Sort: Rating</option>
        <option value="duration_desc">Sort: Longest</option>
        <option value="duration_asc">Sort: Shortest</option>
        <option value="title">Sort: Title</option>
      </select>

      {/* Active filter count + clear */}
      {activeFilterCount > 0 && (
        <button
          type="button"
          onClick={onClearAllFilters}
          className="sw-btn sw-btn-accent text-[10px] flex items-center gap-1 px-2.5 py-1.5"
        >
          <span>Reset ({activeFilterCount})</span>
          <X className="w-3 h-3" />
        </button>
      )}

      <div className="ml-auto flex items-center gap-2">
        <span className="font-mono text-[11px] text-muted-foreground uppercase tabular-nums hidden md:inline pr-2 border-r border-border-subtle">
          {String(totalClips).padStart(3, "0")} {totalClips === 1 ? "Clip" : "Clips"}
        </span>

        {/* Theme Switcher */}
        <button
          type="button"
          onClick={onToggleTheme}
          className="sw-btn sw-btn-surface p-1.5"
          title={darkMode ? "Switch to Editorial Paper (Light)" : "Switch to Darkroom (Dark)"}
          aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
        >
          {darkMode ? (
            <Sun className="w-3.5 h-3.5" />
          ) : (
            <Moon className="w-3.5 h-3.5" />
          )}
        </button>

        {/* Multi-select toggle */}
        <button
          type="button"
          onClick={onToggleMultiSelect}
          className={`sw-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] ${
            multiSelectMode ? "sw-btn-primary" : "sw-btn-surface"
          }`}
          title="Toggle multi-select mode"
        >
          <CheckSquare className="w-3.5 h-3.5" />
          <span>Select</span>
        </button>

        {/* Scan All */}
        <button
          type="button"
          onClick={onScanAll}
          disabled={scanningAll}
          className="sw-btn sw-btn-accent inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px]"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${scanningAll ? "animate-spin" : ""}`}
          />
          <span>{scanningAll ? "Scanning" : "Scan All"}</span>
        </button>
      </div>
    </header>
  );
}
