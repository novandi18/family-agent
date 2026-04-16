import { memo, useCallback, useEffect, useRef, useState } from "react";
import { AGENT_META } from "../constants";
import { useLayout } from "./ChatLayout";
import { useT } from "../i18n";

/* ── Event type styling ── */
const EVENT_STYLES = {
  thinking: { dot: "bg-slate-400", label: "thinking" },
  message:  { dot: "bg-sky-400",   label: "message" },
  critique: { dot: "bg-rose-400",  label: "critique" },
  revision: { dot: "bg-emerald-400", label: "revision" },
  decision: { dot: "bg-violet-400",  label: "decision" },
  reply:    { dot: "bg-amber-400",   label: "reply" },
};

function getEventStyle(stage) {
  if (!stage) return EVENT_STYLES.message;
  const key = stage.toLowerCase().replace(/^(agent_|debate_)/, "").replace(/round\d+/, "").replace(/_$/, "");
  if (key.includes("critique") || key.includes("rebuttal")) return EVENT_STYLES.critique;
  if (key.includes("revision")) return EVENT_STYLES.revision;
  if (key.includes("decision")) return EVENT_STYLES.decision;
  if (key.includes("thinking")) return EVENT_STYLES.thinking;
  return EVENT_STYLES.message;
}

/* ── Playback speed options ── */
const SPEEDS = [0.5, 1, 1.5, 2, 3];

/* ── SVG Icons ── */
function PlayIcon() {
  return (
    <svg className="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 24 24">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}
function PauseIcon() {
  return (
    <svg className="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 24 24">
      <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
    </svg>
  );
}
function RewindIcon() {
  return (
    <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 24 24">
      <path d="M11 18V6l-8.5 6 8.5 6zm.5-6l8.5 6V6l-8.5 6z" />
    </svg>
  );
}
function ForwardIcon() {
  return (
    <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 24 24">
      <path d="M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z" />
    </svg>
  );
}

/**
 * DebateTimeline — timeline slider + playback controls for debate replay.
 *
 * Props:
 *   transcript    — full transcript array
 *   status        — "live" | "completed"
 *   onSeek        — callback(index) when user scrubs to a position
 *   playbackIndex — current playback position (controlled externally)
 *   isPlaying     — whether playback is active
 *   onPlayPause   — toggle play/pause
 *   onRewind      — step backward
 *   onForward     — step forward
 *   speed         — current playback speed
 *   onSpeedChange — callback(speed)
 */
function DebateTimeline({
  transcript,
  status,
  onSeek,
  playbackIndex,
  isPlaying,
  onPlayPause,
  onRewind,
  onForward,
  speed,
  onSpeedChange,
}) {
  const { language } = useLayout();
  const t = useT(language);
  const trackRef = useRef(null);

  const total = transcript.length;
  const isLive = status === "live";
  const progress = total > 0 ? ((playbackIndex + 1) / total) * 100 : 0;

  /* ── Click on track to seek ── */
  const handleTrackClick = useCallback(
    (e) => {
      if (!trackRef.current || total === 0) return;
      const rect = trackRef.current.getBoundingClientRect();
      const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
      const ratio = x / rect.width;
      const idx = Math.round(ratio * (total - 1));
      onSeek(idx);
    },
    [total, onSeek]
  );

  /* ── Cycle through speeds ── */
  const cycleSpeed = useCallback(() => {
    const currentIdx = SPEEDS.indexOf(speed);
    const nextIdx = (currentIdx + 1) % SPEEDS.length;
    onSpeedChange(SPEEDS[nextIdx]);
  }, [speed, onSpeedChange]);

  /* ── Current event info ── */
  const currentEvent = transcript[playbackIndex] || null;
  const currentMeta = currentEvent
    ? AGENT_META[currentEvent.agent] || { avatar: "🤖" }
    : null;

  if (total === 0) return null;

  return (
    <div className="timeline-enter rounded-lg border border-sand/30 dark:border-white/[0.06] bg-paper/30 dark:bg-white/[0.02] px-3 py-2 mb-2">
      {/* ── Track ── */}
      <div
        ref={trackRef}
        onClick={handleTrackClick}
        className="relative h-2 w-full cursor-pointer rounded-full bg-slate-200/60 dark:bg-white/[0.08] mb-2 group"
        role="slider"
        aria-valuemin={0}
        aria-valuemax={total - 1}
        aria-valuenow={playbackIndex}
        aria-label={t("timelineLabel") || "Debate timeline"}
        tabIndex={0}
      >
        {/* Progress fill */}
        <div
          className="absolute left-0 top-0 h-full rounded-full bg-coral/60 dark:bg-coral/50 transition-all duration-150"
          style={{ width: `${progress}%` }}
        />

        {/* Event dots */}
        {transcript.map((item, i) => {
          const left = total > 1 ? (i / (total - 1)) * 100 : 50;
          const style = getEventStyle(item.stage);
          const isCurrent = i === playbackIndex;
          return (
            <div
              key={item.id || i}
              className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full transition-all duration-150 ${
                isCurrent
                  ? `h-3 w-3 ring-2 ring-white dark:ring-slate-900 ${style.dot} shadow-sm`
                  : `h-1.5 w-1.5 ${style.dot} opacity-60 group-hover:opacity-90`
              }`}
              style={{ left: `${left}%` }}
              title={`${item.agent}: ${(item.stage || "message").replace(/^agent_/, "")}`}
            />
          );
        })}
      </div>

      {/* ── Controls row ── */}
      <div className="flex items-center gap-2">
        {/* Rewind */}
        <button
          type="button"
          onClick={onRewind}
          disabled={playbackIndex <= 0}
          className="flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:text-ink dark:text-slate-400 dark:hover:text-white disabled:opacity-30 transition"
          aria-label={t("timelineRewind") || "Rewind"}
        >
          <RewindIcon />
        </button>

        {/* Play / Pause */}
        <button
          type="button"
          onClick={onPlayPause}
          disabled={isLive}
          className="flex h-7 w-7 items-center justify-center rounded-full bg-coral/10 text-coral hover:bg-coral/20 disabled:opacity-30 transition"
          aria-label={isPlaying ? (t("timelinePause") || "Pause") : (t("timelinePlay") || "Play")}
        >
          {isPlaying ? <PauseIcon /> : <PlayIcon />}
        </button>

        {/* Forward */}
        <button
          type="button"
          onClick={onForward}
          disabled={playbackIndex >= total - 1}
          className="flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:text-ink dark:text-slate-400 dark:hover:text-white disabled:opacity-30 transition"
          aria-label={t("timelineForward") || "Forward"}
        >
          <ForwardIcon />
        </button>

        {/* Speed */}
        <button
          type="button"
          onClick={cycleSpeed}
          className="ml-1 rounded-md bg-slate-100/60 dark:bg-white/[0.06] px-1.5 py-0.5 text-[9px] font-semibold text-slate-500 dark:text-slate-400 hover:text-ink dark:hover:text-white transition"
          aria-label={t("timelineSpeed") || "Playback speed"}
        >
          {speed}×
        </button>

        {/* Position counter */}
        <span className="ml-auto text-[10px] tabular-nums text-slate-400 dark:text-slate-500">
          {playbackIndex + 1}/{total}
        </span>

        {/* Current event badge */}
        {currentEvent && currentMeta && (
          <div className="flex items-center gap-1 rounded-md bg-slate-100/50 dark:bg-white/[0.04] px-1.5 py-0.5">
            <span className="text-[10px]">{currentMeta.avatar}</span>
            <span className="text-[9px] font-medium text-slate-500 dark:text-slate-400">
              {currentEvent.agent}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(DebateTimeline);

/* ═══════════════════════════════════════
   usePlayback hook — manages playback state
   ═══════════════════════════════════════ */

export function usePlayback(transcript, status) {
  const [playbackIndex, setPlaybackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const intervalRef = useRef(null);

  const total = transcript.length;
  const isLive = status === "live";

  // Keep index at latest during live
  useEffect(() => {
    if (isLive && total > 0) {
      setPlaybackIndex(total - 1);
    }
  }, [isLive, total]);

  // Playback interval
  useEffect(() => {
    if (isPlaying && !isLive && total > 0) {
      intervalRef.current = setInterval(() => {
        setPlaybackIndex((prev) => {
          if (prev >= total - 1) {
            setIsPlaying(false);
            return prev;
          }
          return prev + 1;
        });
      }, 1200 / speed);
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [isPlaying, isLive, total, speed]);

  const onPlayPause = useCallback(() => {
    if (isLive) return;
    if (playbackIndex >= total - 1 && !isPlaying) {
      setPlaybackIndex(0);
    }
    setIsPlaying((v) => !v);
  }, [isLive, playbackIndex, total, isPlaying]);

  const onSeek = useCallback(
    (idx) => {
      setPlaybackIndex(Math.max(0, Math.min(idx, total - 1)));
      setIsPlaying(false);
    },
    [total]
  );

  const onRewind = useCallback(() => {
    setPlaybackIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const onForward = useCallback(() => {
    setPlaybackIndex((prev) => Math.min(total - 1, prev + 1));
  }, [total]);

  // Visible transcript during playback (only show up to current index)
  const visibleTranscript = isLive
    ? transcript
    : transcript.slice(0, playbackIndex + 1);

  return {
    playbackIndex,
    isPlaying,
    speed,
    setSpeed,
    onPlayPause,
    onSeek,
    onRewind,
    onForward,
    visibleTranscript,
  };
}
