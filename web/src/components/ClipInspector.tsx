import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FolderOpen,
  Loader2,
  RotateCcw,
  Save,
  Sparkles,
  Star,
  WifiOff,
  X,
} from "lucide-react";
import {
  aiDescribeClip,
  getStreamUrl,
  getThumbnailUrl,
  prepareClipPlayback,
  revealClip,
  updateClip,
} from "../api";
import {
  SHOT_TYPES,
  type Category,
  type Clip,
  type ClipPatch,
  type ServerConfig,
  type TagCount,
} from "../types";
import { formatDuration, formatFileSize, formatShotType } from "../utils";

interface ClipInspectorProps {
  clip: Clip;
  categories: Category[];
  allTags: TagCount[];
  aiConfigured: boolean;
  serverConfig: ServerConfig | null;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onSaved: (updated: Clip) => void;
  onNotify: (message: string, type?: "info" | "error") => void;
}

export function ClipInspector({
  clip,
  categories,
  allTags,
  aiConfigured,
  serverConfig,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onSaved,
  onNotify,
}: ClipInspectorProps) {
  const [title, setTitle] = useState(clip.title);
  const [description, setDescription] = useState(clip.description);
  const [categoryId, setCategoryId] = useState<number | null>(clip.category_id);
  const [shotType, setShotType] = useState<string>(clip.shot_type ?? "");
  const [mood, setMood] = useState<string>(clip.mood ?? "");
  const [rating, setRating] = useState<number>(clip.rating);
  const [tags, setTags] = useState<string[]>(clip.tags);
  const [aiDescribedAt, setAiDescribedAt] = useState<string | null>(
    clip.ai_described_at
  );

  const [tagInput, setTagInput] = useState("");
  const [showTagSuggestions, setShowTagSuggestions] = useState(false);

  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);
  const [playerState, setPlayerState] = useState<"preparing" | "ready" | "error">("preparing");
  const [playerError, setPlayerError] = useState<string | null>(null);

  useEffect(() => {
    if (!clip.is_available) {
      setPlayerState("error");
      setPlayerError(null);
      return;
    }
    let cancelled = false;
    setPlayerState("preparing");
    setPlayerError(null);
    prepareClipPlayback(clip.id)
      .then(() => {
        if (!cancelled) setPlayerState("ready");
      })
      .catch((err) => {
        if (!cancelled) {
          setPlayerState("error");
          setPlayerError(
            err instanceof Error ? err.message : "Failed to prepare video preview"
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [clip.id, clip.is_available]);

  const resetFormFromClip = useCallback((c: Clip) => {
    setTitle(c.title);
    setDescription(c.description);
    setCategoryId(c.category_id);
    setShotType(c.shot_type ?? "");
    setMood(c.mood ?? "");
    setRating(c.rating);
    setTags(c.tags);
    setAiDescribedAt(c.ai_described_at);
    setTagInput("");
    setJustSaved(false);
  }, []);

  useEffect(() => {
    resetFormFromClip(clip);
  }, [clip, resetFormFromClip]);

  const isDirty = useMemo(() => {
    const sameTags =
      tags.length === clip.tags.length &&
      tags.every((t, i) => t === clip.tags[i]);
    return (
      title !== clip.title ||
      description !== clip.description ||
      categoryId !== clip.category_id ||
      (shotType || null) !== (clip.shot_type ?? null) ||
      (mood.trim() || null) !== (clip.mood ?? null) ||
      rating !== clip.rating ||
      !sameTags
    );
  }, [title, description, categoryId, shotType, mood, rating, tags, clip]);

  const handleSave = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      const patch: ClipPatch = {
        title: title.trim() || clip.file_name,
        description,
        category_id: categoryId,
        shot_type: shotType || null,
        mood: mood.trim() || null,
        rating,
        tags,
        ...(aiDescribedAt !== clip.ai_described_at
          ? { ai_described_at: aiDescribedAt }
          : {}),
      };
      const updated = await updateClip(clip.id, patch);
      onSaved(updated);
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 2000);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to save clip",
        "error"
      );
    } finally {
      setSaving(false);
    }
  }, [
    saving,
    title,
    clip.file_name,
    clip.id,
    clip.ai_described_at,
    description,
    categoryId,
    shotType,
    mood,
    rating,
    tags,
    aiDescribedAt,
    onSaved,
    onNotify,
  ]);

  // Keyboard shortcuts: Esc to close, Left/Right for prev/next (outside inputs), Cmd/Ctrl+S to save
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSave();
        return;
      }

      if (e.key === "Escape") {
        onClose();
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (isTyping) return;

      if (e.key === "ArrowLeft" && hasPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === "ArrowRight" && hasNext) {
        e.preventDefault();
        onNext();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave, hasPrev, hasNext, onPrev, onNext, onClose]);

  const handleAiDescribe = async () => {
    if (!aiConfigured || aiLoading) return;
    setAiLoading(true);
    try {
      const selectedCategory =
        categoryId !== null
          ? categories.find((c) => c.id === categoryId)?.name ?? null
          : null;
      const { draft } = await aiDescribeClip(clip.id, false, {
        title,
        description,
        tags,
        category: selectedCategory,
        shotType: shotType || null,
        mood: mood || null,
      });
      if (draft.title) setTitle(draft.title);
      if (draft.description) setDescription(draft.description);
      if (draft.shot_type) setShotType(draft.shot_type);
      if (draft.mood) setMood(draft.mood);
      if (Array.isArray(draft.tags) && draft.tags.length > 0) {
        const normalized = Array.from(
          new Set(
            draft.tags
              .map((t) => t.trim().toLowerCase())
              .filter(Boolean)
          )
        );
        setTags(normalized);
      }
      if (draft.suggested_category) {
        const match = categories.find(
          (c) =>
            c.name.toLowerCase() === draft.suggested_category!.toLowerCase()
        );
        if (match) {
          setCategoryId(match.id);
        }
      }
      setAiDescribedAt(new Date().toISOString());
      onNotify("AI draft loaded — review and click Save to keep changes.");
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "AI auto-describe failed",
        "error"
      );
    } finally {
      setAiLoading(false);
    }
  };

  const addTagsFromString = (raw: string) => {
    const incoming = raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (incoming.length === 0) return;
    setTags((prev) => Array.from(new Set([...prev, ...incoming])));
    setTagInput("");
  };

  const removeTag = (tagToRemove: string) => {
    setTags((prev) => prev.filter((t) => t !== tagToRemove));
  };

  const tagSuggestions = useMemo(() => {
    const q = tagInput.trim().toLowerCase();
    return allTags
      .map((t) => t.name)
      .filter((name) => !tags.includes(name))
      .filter((name) => (q ? name.toLowerCase().includes(q) : true))
      .slice(0, 6);
  }, [allTags, tags, tagInput]);

  const displayPath = useMemo(() => {
    const mediaRoot = serverConfig?.mediaRoot?.replace(/\/+$/, "");
    const hostPrefix = serverConfig?.hostPathPrefix?.replace(/\/+$/, "");
    if (
      mediaRoot &&
      hostPrefix &&
      (clip.file_path === mediaRoot || clip.file_path.startsWith(`${mediaRoot}/`))
    ) {
      return `${hostPrefix}${clip.file_path.slice(mediaRoot.length)}`;
    }
    return clip.file_path;
  }, [clip.file_path, serverConfig]);

  const canRevealInFinder = serverConfig?.canRevealInFinder ?? true;

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(displayPath);
      setCopiedPath(true);
      window.setTimeout(() => setCopiedPath(false), 1800);
    } catch {
      onNotify("Could not copy path to clipboard", "error");
    }
  };

  const handleReveal = async () => {
    try {
      await revealClip(clip.id);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : "Failed to reveal file in Finder",
        "error"
      );
    }
  };

  return (
    <aside className="w-full max-w-[430px] shrink-0 border-l border-border bg-surface-200 flex flex-col h-full">
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-border bg-secondary-background flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={onPrev}
            disabled={!hasPrev}
            className="sw-btn sw-btn-surface p-1"
            title="Previous clip (←)"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={!hasNext}
            className="sw-btn sw-btn-surface p-1"
            title="Next clip (→)"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <span className="ml-2 font-mono text-[11px] font-medium text-foreground truncate max-w-[220px]">
            {clip.file_name}
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="sw-btn sw-btn-surface p-1"
          title="Close inspector (Esc)"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable Dossier Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Video Player */}
        <div className="relative overflow-hidden bg-[#0b0b0b] border border-border aspect-video flex items-center justify-center">
          {!clip.is_available ? (
            <div className="flex flex-col items-center gap-2 p-6 text-center">
              <WifiOff className="w-6 h-6 text-danger" />
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-danger">
                Source File Offline
              </div>
              <div className="text-[11px] text-[#8f8e88]">
                Reconnect the drive or Samba share and rescan to play this clip.
              </div>
            </div>
          ) : playerState === "preparing" ? (
            <div className="relative w-full h-full flex items-center justify-center">
              {clip.thumbnail_path && (
                <img
                  src={getThumbnailUrl(clip.id)}
                  alt={clip.title || clip.file_name}
                  className="w-full h-full object-contain opacity-35"
                />
              )}
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0b0b0b]/75">
                <Loader2 className="w-5 h-5 text-accent animate-spin" />
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#f4f3ef]">
                  Preparing Preview
                </span>
                <span className="text-[11px] text-[#8f8e88]">
                  Caching browser-compatible proxy
                </span>
              </div>
            </div>
          ) : playerState === "error" ? (
            <div className="flex flex-col items-center gap-1.5 p-6 text-center">
              <div className="font-mono text-[11px] font-semibold uppercase text-danger">
                Playback Unavailable
              </div>
              <div className="text-[11px] text-[#8f8e88]">
                {playerError || "Could not decode this clip for browser playback."}
              </div>
            </div>
          ) : (
            <video
              key={clip.id}
              controls
              preload="auto"
              poster={clip.thumbnail_path ? getThumbnailUrl(clip.id) : undefined}
              src={getStreamUrl(clip.id)}
              onError={() => {
                setPlayerState("error");
                setPlayerError("Browser could not play this video stream.");
              }}
              className="w-full h-full object-contain bg-[#0b0b0b]"
            />
          )}
        </div>

        {/* AI Auto-Describe Action */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleAiDescribe}
            disabled={!aiConfigured || aiLoading || !clip.is_available}
            title={
              !aiConfigured
                ? "Add GEMINI_API_KEY in .env"
                : !clip.is_available
                  ? "Clip file is offline"
                  : "Generate title, description, tags, shot type, and mood with AI"
            }
            className="sw-btn sw-btn-surface flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 text-[11px]"
          >
            {aiLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-accent" />
            )}
            <span>
              {aiLoading ? "Analyzing Shot..." : "AI Auto-Describe"}
            </span>
          </button>
          {!aiConfigured && (
            <span className="font-mono text-[10px] text-muted-foreground shrink-0 uppercase">
              No API Key
            </span>
          )}
        </div>

        {/* Editable Metadata Fields */}
        <div className="space-y-3">
          {/* Title */}
          <div>
            <label className="sw-label block text-muted-foreground mb-1">
              Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="sw-input w-full px-2.5 py-1.5 text-xs font-semibold"
            />
          </div>

          {/* Description */}
          <div>
            <label className="sw-label block text-muted-foreground mb-1">
              Description
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what happens in this shot..."
              className="sw-input w-full px-2.5 py-1.5 text-xs resize-y leading-relaxed"
            />
          </div>

          {/* Category + Shot Type */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="sw-label block text-muted-foreground mb-1">
                Category
              </label>
              <select
                value={categoryId ?? ""}
                onChange={(e) =>
                  setCategoryId(e.target.value ? Number(e.target.value) : null)
                }
                className="sw-input w-full px-2 py-1.5 text-xs cursor-pointer"
              >
                <option value="">Uncategorized</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="sw-label block text-muted-foreground mb-1">
                Shot Type
              </label>
              <select
                value={shotType}
                onChange={(e) => setShotType(e.target.value)}
                className="sw-input w-full px-2 py-1.5 text-xs cursor-pointer"
              >
                <option value="">None</option>
                {SHOT_TYPES.map((st) => (
                  <option key={st} value={st}>
                    {formatShotType(st)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Mood + Rating */}
          <div className="grid grid-cols-2 gap-2.5 items-end">
            <div>
              <label className="sw-label block text-muted-foreground mb-1">
                Mood
              </label>
              <input
                type="text"
                value={mood}
                onChange={(e) => setMood(e.target.value)}
                placeholder="e.g. calm, kinetic..."
                className="sw-input w-full px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="sw-label block text-muted-foreground mb-1">
                Rating
              </label>
              <div className="flex items-center gap-1 h-[30px] px-2 bg-secondary-background border border-border">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(rating === star ? 0 : star)}
                    className="p-0.5 cursor-pointer"
                    title={
                      rating === star
                        ? "Clear rating"
                        : `Rate ${star} star${star > 1 ? "s" : ""}`
                    }
                  >
                    <Star
                      className={`w-3.5 h-3.5 ${
                        star <= rating
                          ? "fill-accent text-accent"
                          : "text-border-subtle hover:text-muted-foreground"
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Interactive Tag Editor */}
          <div className="relative">
            <label className="sw-label block text-muted-foreground mb-1">
              Tags
            </label>
            <div className="bg-secondary-background border border-border focus-within:border-accent p-1.5 flex flex-wrap gap-1 transition-colors">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 bg-foreground text-background px-1.5 py-0.5 font-mono text-[10px]"
                >
                  <span>#{tag}</span>
                  <button
                    type="button"
                    onClick={() => removeTag(tag)}
                    className="opacity-70 hover:opacity-100 hover:text-accent cursor-pointer"
                    aria-label={`Remove tag ${tag}`}
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              ))}
              <input
                type="text"
                value={tagInput}
                onFocus={() => setShowTagSuggestions(true)}
                onBlur={() => {
                  window.setTimeout(() => setShowTagSuggestions(false), 150);
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.includes(",")) {
                    addTagsFromString(val);
                  } else {
                    setTagInput(val);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addTagsFromString(tagInput);
                  } else if (
                    e.key === "Backspace" &&
                    !tagInput &&
                    tags.length > 0
                  ) {
                    removeTag(tags[tags.length - 1]);
                  }
                }}
                placeholder={
                  tags.length === 0 ? "Add tags (Enter or comma)..." : "Add..."
                }
                className="flex-1 min-w-[100px] bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none py-0.5 px-1"
              />
            </div>

            {showTagSuggestions && tagSuggestions.length > 0 && (
              <div className="mt-1 bg-secondary-background border border-border p-1.5 flex flex-wrap gap-1">
                {tagSuggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      addTagsFromString(suggestion);
                    }}
                    className="bg-surface-200 hover:bg-accent hover:text-accent-foreground border border-border-subtle hover:border-accent px-1.5 py-0.5 font-mono text-[10px] text-foreground transition-colors cursor-pointer"
                  >
                    + #{suggestion}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Save / Revert Bar */}
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || (!isDirty && !justSaved)}
            className={`sw-btn flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] ${
              justSaved
                ? "bg-success border-success text-white"
                : "sw-btn-accent"
            }`}
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : justSaved ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>
              {saving ? "Saving..." : justSaved ? "Saved" : "Save Changes (⌘S)"}
            </span>
          </button>

          {isDirty && (
            <button
              type="button"
              onClick={() => resetFormFromClip(clip)}
              className="sw-btn sw-btn-surface inline-flex items-center gap-1 px-3 py-2 text-[11px]"
              title="Revert unsaved changes"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Revert</span>
            </button>
          )}
        </div>

        {/* Technical Specification Ledger */}
        <div className="bg-secondary-background border border-border">
          <div className="px-3 py-1.5 border-b border-border bg-background sw-label text-muted-foreground">
            Technical Specifications
          </div>

          <div className="divide-y divide-border-subtle text-xs">
            <div className="px-3 py-1.5 flex items-center justify-between">
              <span className="sw-label text-muted-foreground">Resolution</span>
              <span className="text-foreground font-mono text-[11px] font-medium">
                {clip.width && clip.height ? `${clip.width}×${clip.height}` : "—"}
              </span>
            </div>

            <div className="px-3 py-1.5 flex items-center justify-between">
              <span className="sw-label text-muted-foreground">Duration</span>
              <span className="text-foreground font-mono text-[11px] font-medium tabular-nums">
                {formatDuration(clip.duration_sec)}
              </span>
            </div>

            <div className="px-3 py-1.5 flex items-center justify-between">
              <span className="sw-label text-muted-foreground">Frame Rate</span>
              <span className="text-foreground font-mono text-[11px] font-medium tabular-nums">
                {clip.fps ? `${clip.fps.toFixed(2)} fps` : "—"}
              </span>
            </div>

            <div className="px-3 py-1.5 flex items-center justify-between">
              <span className="sw-label text-muted-foreground">Codec</span>
              <span className="text-foreground font-mono text-[11px] font-medium uppercase">
                {clip.codec ?? "—"}
              </span>
            </div>

            <div className="px-3 py-1.5 flex items-center justify-between">
              <span className="sw-label text-muted-foreground">File Size</span>
              <span className="text-foreground font-mono text-[11px] font-medium tabular-nums">
                {formatFileSize(clip.file_size)}
              </span>
            </div>
          </div>

          <div className="p-3 border-t border-border space-y-2.5 bg-background">
            <div
              className="bg-secondary-background border border-border-subtle px-2 py-1.5 text-[10px] font-mono text-muted-foreground break-all"
              title={displayPath}
            >
              {displayPath}
            </div>

            <div className={canRevealInFinder ? "grid grid-cols-2 gap-2" : "grid grid-cols-1"}>
              <button
                type="button"
                onClick={handleCopyPath}
                className={`sw-btn inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[10px] ${
                  copiedPath
                    ? "bg-success border-success text-white"
                    : "sw-btn-surface"
                }`}
              >
                {copiedPath ? (
                  <Check className="w-3 h-3" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedPath ? "Copied" : "Copy Path"}</span>
              </button>

              {canRevealInFinder && (
                <button
                  type="button"
                  onClick={handleReveal}
                  disabled={!clip.is_available}
                  className="sw-btn sw-btn-surface inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[10px]"
                >
                  <FolderOpen className="w-3 h-3" />
                  <span>Reveal</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
