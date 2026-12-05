import { useEffect, useRef, useState } from "react";
import { Check, Film, Star, WifiOff } from "lucide-react";
import { getStreamUrl, getThumbnailUrl } from "../api";
import type { Clip } from "../types";
import { formatDuration, formatResolutionBadge } from "../utils";

interface ClipCardProps {
  clip: Clip;
  isActive: boolean;
  isSelected: boolean;
  multiSelectMode: boolean;
  onClick: () => void;
}

export function ClipCard({
  clip,
  isActive,
  isSelected,
  multiSelectMode,
  onClick,
}: ClipCardProps) {
  const [hovered, setHovered] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [thumbError, setThumbError] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setThumbError(false);
    setPreviewReady(false);
  }, [clip.id, clip.thumbnail_path]);

  useEffect(() => {
    if (!hovered) {
      setPreviewReady(false);
    }
    const vid = videoRef.current;
    if (!vid) return;
    if (hovered && clip.is_available) {
      vid.play().catch(() => {
        // Ignore autoplay promise rejections
      });
    } else {
      vid.pause();
    }
  }, [hovered, clip.is_available]);

  const resBadge = formatResolutionBadge(
    clip.width,
    clip.height,
    clip.orientation
  );

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`group relative overflow-hidden border transition-colors cursor-pointer ${
        isSelected
          ? "bg-accent-tint border-accent outline-1 outline-accent"
          : isActive
            ? "bg-secondary-background border-foreground outline-1 outline-foreground"
            : "bg-secondary-background border-border-subtle hover:border-foreground"
      }`}
    >
      {/* 16:9 Contact Sheet Frame */}
      <div className="relative aspect-video bg-[#0b0b0b] border-b border-border-subtle overflow-hidden">
        {!thumbError ? (
          <img
            src={getThumbnailUrl(clip.id)}
            alt={clip.title || clip.file_name}
            loading="lazy"
            onError={() => setThumbError(true)}
            className={`w-full h-full ${
              clip.orientation === "portrait" ? "object-contain" : "object-cover"
            }`}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-muted-foreground">
            <Film className="w-7 h-7" />
          </div>
        )}

        {/* Hover muted preview video — stays hidden until first frame is ready */}
        {hovered && clip.is_available && (
          <video
            ref={videoRef}
            src={getStreamUrl(clip.id)}
            muted
            loop
            playsInline
            autoPlay
            preload="metadata"
            onPlaying={() => setPreviewReady(true)}
            onError={() => setPreviewReady(false)}
            className={`absolute inset-0 w-full h-full bg-[#0b0b0b] transition-opacity duration-150 ${
              previewReady ? "opacity-100" : "opacity-0"
            } ${
              clip.orientation === "portrait" ? "object-contain" : "object-cover"
            }`}
          />
        )}

        {/* Top-left: Multi-select checkbox or Offline badge */}
        <div className="absolute top-0 left-0 flex items-center z-10">
          {multiSelectMode && (
            <div
              className={`w-6 h-6 border-r border-b flex items-center justify-center transition-colors ${
                isSelected
                  ? "bg-accent border-accent text-accent-foreground"
                  : "bg-[#0e0e0e]/90 border-[#3a3a37] text-transparent"
              }`}
            >
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
            </div>
          )}
          {!clip.is_available && (
            <span className="inline-flex items-center gap-1 bg-danger px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-white">
              <WifiOff className="w-2.5 h-2.5" />
              Offline
            </span>
          )}
        </div>

        {/* Top-right: Resolution / Orientation block */}
        {resBadge && (
          <span className="absolute top-0 right-0 z-10 bg-[#0e0e0e] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#f4f3ef]">
            {resBadge}
          </span>
        )}

        {/* Bottom-right: Duration timecode block */}
        <span className="absolute bottom-0 right-0 z-10 bg-[#0e0e0e] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#f4f3ef] tabular-nums">
          {formatDuration(clip.duration_sec)}
        </span>
      </div>

      {/* Metadata Ledger */}
      <div className="p-2.5 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <h3
            className="text-[13px] font-semibold text-foreground truncate leading-snug tracking-tight"
            title={clip.title || clip.file_name}
          >
            {clip.title || clip.file_name}
          </h3>
          {clip.rating > 0 && (
            <div
              className="flex items-center gap-0.5 shrink-0 pt-0.5"
              title={`Rated ${clip.rating} / 5`}
            >
              {Array.from({ length: clip.rating }).map((_, idx) => (
                <Star
                  key={idx}
                  className="w-3 h-3 fill-accent text-accent"
                />
              ))}
            </div>
          )}
        </div>

        {/* Category + Tags row */}
        <div className="flex flex-wrap items-center gap-1 min-h-[20px]">
          {clip.category_name && (
            <span className="inline-flex items-center gap-1.5 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider border border-border bg-background text-foreground">
              <span
                className="w-1.5 h-1.5 shrink-0"
                style={{ backgroundColor: clip.category_color || "#ff3b00" }}
              />
              {clip.category_name}
            </span>
          )}

          {clip.tags.slice(0, 4).map((tag) => (
            <span
              key={tag}
              className="bg-surface-200 border border-border-subtle px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
            >
              #{tag}
            </span>
          ))}
          {clip.tags.length > 4 && (
            <span className="font-mono text-[10px] text-muted-foreground">
              +{clip.tags.length - 4}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
