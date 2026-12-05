import { useState } from "react";
import { Check, Loader2, Sparkles, Square, Tag, X } from "lucide-react";
import type { BulkClipPatch, Category } from "../types";

interface BulkActionBarProps {
  selectedCount: number;
  totalVisible: number;
  categories: Category[];
  aiConfigured: boolean;
  aiProgress: { current: number; total: number } | null;
  onApply: (patch: BulkClipPatch) => Promise<void>;
  onAiDescribe: () => void;
  onCancelAi: () => void;
  onSelectAll: () => void;
  onClear: () => void;
}

export function BulkActionBar({
  selectedCount,
  totalVisible,
  categories,
  aiConfigured,
  aiProgress,
  onApply,
  onAiDescribe,
  onCancelAi,
  onSelectAll,
  onClear,
}: BulkActionBarProps) {
  const [categoryValue, setCategoryValue] = useState<string>("__unchanged__");
  const [tagsInput, setTagsInput] = useState("");
  const [applying, setApplying] = useState(false);

  if (selectedCount === 0) return null;

  const canApply =
    categoryValue !== "__unchanged__" || tagsInput.trim().length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canApply || applying) return;

    const patch: BulkClipPatch = {};
    if (categoryValue !== "__unchanged__") {
      patch.category_id =
        categoryValue === "__none__" ? null : Number(categoryValue);
    }
    const parsedTags = tagsInput
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (parsedTags.length > 0) {
      patch.add_tags = parsedTags;
    }

    setApplying(true);
    try {
      await onApply(patch);
      setCategoryValue("__unchanged__");
      setTagsInput("");
    } finally {
      setApplying(false);
    }
  };

  const isAiRunning = aiProgress !== null;

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-4xl">
      <form
        onSubmit={handleSubmit}
        className="bg-secondary-background border border-border px-3.5 py-2.5 flex flex-wrap items-center gap-2.5"
      >
        <div className="flex items-center gap-2 pr-3 border-r border-border">
          <span className="inline-flex items-center justify-center bg-accent text-accent-foreground font-mono font-bold text-[11px] px-2 py-0.5 tabular-nums">
            {selectedCount}
          </span>
          <span className="sw-label text-foreground">Selected</span>
          {selectedCount < totalVisible && !isAiRunning && (
            <button
              type="button"
              onClick={onSelectAll}
              className="font-mono text-[10px] font-semibold uppercase text-accent hover:underline underline-offset-2 cursor-pointer"
            >
              All ({totalVisible})
            </button>
          )}
        </div>

        {/* Batch AI Auto-Describe */}
        {isAiRunning ? (
          <div className="inline-flex items-center gap-2 bg-foreground text-background px-2.5 py-1.5 text-xs">
            <Loader2 className="w-3.5 h-3.5 text-accent animate-spin" />
            <span className="font-mono text-[11px] tabular-nums uppercase">
              AI {aiProgress.current}/{aiProgress.total}
            </span>
            <button
              type="button"
              onClick={onCancelAi}
              className="sw-btn sw-btn-danger inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px]"
              title="Stop after current clip"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              <span>Stop</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onAiDescribe}
            disabled={!aiConfigured || applying}
            title={
              aiConfigured
                ? "Auto-describe and tag all selected clips with Gemini AI"
                : "Add GEMINI_API_KEY in .env to enable AI Auto-Describe"
            }
            className="sw-btn sw-btn-surface inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px]"
          >
            <Sparkles className="w-3.5 h-3.5 text-accent" />
            <span>AI Describe</span>
          </button>
        )}

        {/* Category Select */}
        <select
          value={categoryValue}
          onChange={(e) => setCategoryValue(e.target.value)}
          disabled={isAiRunning}
          className="sw-input px-2.5 py-1.5 font-mono text-[11px] uppercase cursor-pointer disabled:opacity-40"
        >
          <option value="__unchanged__">Category...</option>
          <option value="__none__">Clear Category</option>
          {categories.map((cat) => (
            <option key={cat.id} value={String(cat.id)}>
              {cat.name}
            </option>
          ))}
        </select>

        {/* Add Tags Input */}
        <div className="relative flex-1 min-w-[150px]">
          <Tag className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            disabled={isAiRunning}
            placeholder="Add tags (comma-separated)..."
            className="sw-input w-full pl-8 pr-2.5 py-1.5 text-xs disabled:opacity-40"
          />
        </div>

        <button
          type="submit"
          disabled={!canApply || applying || isAiRunning}
          className="sw-btn sw-btn-accent inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px]"
        >
          {applying ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Check className="w-3.5 h-3.5" />
          )}
          <span>Apply</span>
        </button>

        <button
          type="button"
          onClick={onClear}
          disabled={isAiRunning}
          className="sw-btn sw-btn-surface p-1.5"
          title="Clear selection"
          aria-label="Clear selection"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}
