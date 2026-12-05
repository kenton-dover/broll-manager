import { useCallback, useEffect, useState } from "react";
import {
  ChevronUp,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  X,
} from "lucide-react";
import { browseDirectory, pickFolder } from "../api";
import type { BrowseResult, ServerConfig } from "../types";

interface AddFolderModalProps {
  open: boolean;
  serverConfig: ServerConfig | null;
  onClose: () => void;
  onSubmit: (path: string, label?: string) => Promise<void>;
}

export function AddFolderModal({
  open,
  serverConfig,
  onClose,
  onSubmit,
}: AddFolderModalProps) {
  const [folderPath, setFolderPath] = useState("");
  const [label, setLabel] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [browserOpen, setBrowserOpen] = useState(false);
  const [browserLoading, setBrowserLoading] = useState(false);
  const [browseData, setBrowseData] = useState<BrowseResult | null>(null);

  const canPickNative = serverConfig?.canPickFolderNative ?? true;
  const mediaRoot = serverConfig?.mediaRoot ?? null;

  useEffect(() => {
    if (!open) {
      setFolderPath("");
      setLabel("");
      setError(null);
      setSubmitting(false);
      setPicking(false);
      setBrowserOpen(false);
      setBrowseData(null);
    }
  }, [open]);

  const loadDirectory = useCallback(async (targetPath?: string) => {
    setBrowserLoading(true);
    setError(null);
    try {
      const res = await browseDirectory(targetPath);
      setBrowseData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not browse directory");
    } finally {
      setBrowserLoading(false);
    }
  }, []);

  const selectPath = (selected: string) => {
    setFolderPath(selected);
    if (!label.trim()) {
      const folderName = selected.split("/").filter(Boolean).pop();
      if (folderName) setLabel(folderName);
    }
  };

  const handleBrowse = async () => {
    if (picking || submitting) return;
    if (!canPickNative) {
      const nextOpen = !browserOpen;
      setBrowserOpen(nextOpen);
      if (nextOpen && !browseData) {
        await loadDirectory(folderPath.trim() || mediaRoot || undefined);
      }
      return;
    }

    setPicking(true);
    setError(null);
    try {
      const res = await pickFolder();
      if (!res.cancelled && res.path) {
        selectPath(res.path);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open folder picker");
    } finally {
      setPicking(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPath = folderPath.trim();
    if (!trimmedPath || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(trimmedPath, label.trim() || undefined);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add folder");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-overlay flex items-center justify-center p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-md bg-secondary-background border border-border overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-border bg-foreground text-background flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-accent" />
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider">
              Add Watched Folder
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-0.5 text-background/75 hover:text-background cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          <div>
            <label className="sw-label block text-muted-foreground mb-1.5">
              Folder Path <span className="text-accent">*</span>
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={folderPath}
                onChange={(e) => setFolderPath(e.target.value)}
                placeholder={mediaRoot ?? "/path/to/Movies/B-Roll"}
                autoFocus
                required
                className="sw-input flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono"
              />
              <button
                type="button"
                onClick={handleBrowse}
                disabled={picking || submitting}
                className="sw-btn sw-btn-surface inline-flex items-center gap-1.5 shrink-0 px-2.5 py-1.5 text-[11px]"
              >
                {picking || browserLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FolderOpen className="w-3.5 h-3.5 text-accent" />
                )}
                <span>
                  {picking
                    ? "Choosing..."
                    : browserOpen
                      ? "Hide"
                      : "Browse"}
                </span>
              </button>
            </div>
            <p className="mt-1.5 font-mono text-[10px] text-muted-foreground">
              {mediaRoot
                ? `Mounted media root: ${mediaRoot} (local bind or Samba share)`
                : "Absolute path to a local folder, external drive, or mounted share"}
            </p>
          </div>

          {browserOpen && (
            <div className="bg-background border border-border overflow-hidden">
              <div className="px-2.5 py-1.5 border-b border-border flex items-center justify-between gap-2 bg-surface-200">
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    disabled={!browseData?.parentPath || browserLoading}
                    onClick={() => {
                      if (browseData?.parentPath) {
                        loadDirectory(browseData.parentPath);
                      }
                    }}
                    className="sw-btn sw-btn-surface p-1"
                    title="Parent directory"
                  >
                    <ChevronUp className="w-3 h-3" />
                  </button>
                  <span
                    className="text-[11px] font-mono text-foreground truncate"
                    title={browseData?.currentPath ?? ""}
                  >
                    {browseData?.currentPath ?? "Loading..."}
                  </span>
                </div>
                {browseData && (
                  <button
                    type="button"
                    onClick={() => {
                      selectPath(browseData.currentPath);
                      setBrowserOpen(false);
                    }}
                    className="sw-btn sw-btn-accent shrink-0 px-2 py-0.5 text-[10px]"
                  >
                    Select
                  </button>
                )}
              </div>

              <div className="max-h-44 overflow-y-auto divide-y divide-border-subtle">
                {browserLoading ? (
                  <div className="p-4 flex items-center justify-center gap-2 font-mono text-[11px] text-muted-foreground">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Reading directory...</span>
                  </div>
                ) : !browseData || browseData.directories.length === 0 ? (
                  <div className="p-3 text-center font-mono text-[10px] text-muted-foreground">
                    No subdirectories. Click &ldquo;Select&rdquo; to watch this folder.
                  </div>
                ) : (
                  browseData.directories.map((dir) => (
                    <button
                      key={dir.path}
                      type="button"
                      onClick={() => loadDirectory(dir.path)}
                      className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-surface-200 text-xs font-mono text-foreground transition-colors cursor-pointer"
                    >
                      <Folder className="w-3.5 h-3.5 text-accent shrink-0" />
                      <span className="truncate">{dir.name}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          <div>
            <label className="sw-label block text-muted-foreground mb-1.5">
              Friendly Label <span className="opacity-60">(Optional)</span>
            </label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. NAS B-Roll Share"
              className="sw-input w-full px-2.5 py-1.5 text-xs"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="bg-danger px-3 py-2 font-mono text-[11px] text-white"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-subtle">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="sw-btn sw-btn-surface px-3.5 py-1.5 text-[11px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!folderPath.trim() || submitting}
              className="sw-btn sw-btn-accent inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[11px]"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{submitting ? "Scanning..." : "Add & Scan"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
