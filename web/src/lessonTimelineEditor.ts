import type { TimelineAction } from "./lessonAnimation";

export const TIMELINE_SNAP_MS = 50;
const MIN_CUE_DURATION_MS = 100;
const MAX_CUE_DURATION_MS = 10000;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

/** Keep cue order deterministic while preserving the original order of simultaneous cues. */
export function sortTimelineCues(timeline: TimelineAction[]): TimelineAction[] {
  return timeline.map((cue, index) => ({ cue, index }))
    .sort((a, b) => a.cue.atMs - b.cue.atMs || a.index - b.index)
    .map(({ cue }) => cue);
}

/** Move a cue on a snapped scene clock without mutating the source timeline. */
export function moveTimelineCue(
  timeline: TimelineAction[],
  cueIndex: number,
  atMs: number,
  sceneDurationMs: number,
  snapMs = TIMELINE_SNAP_MS,
): TimelineAction[] {
  if (!timeline[cueIndex]) return timeline;
  const step = Math.max(1, Math.round(snapMs));
  const snapped = Math.round(clamp(atMs, 0, Math.max(0, sceneDurationMs - 1)) / step) * step;
  const nextAt = clamp(snapped, 0, Math.max(0, sceneDurationMs - 1));
  return sortTimelineCues(timeline.map((cue, index) => index === cueIndex ? { ...cue, atMs: nextAt } : cue));
}

/** Duplicate a cue with an independent object and a nearby, snapped start time. */
export function duplicateTimelineCue(
  timeline: TimelineAction[],
  cueIndex: number,
  sceneDurationMs: number,
  offsetMs = TIMELINE_SNAP_MS,
): TimelineAction[] {
  const source = timeline[cueIndex];
  if (!source) return timeline;
  const lastStart = Math.max(0, sceneDurationMs - 1);
  const preferred = source.atMs + Math.max(TIMELINE_SNAP_MS, Math.round(offsetMs));
  const atMs = clamp(preferred > lastStart ? source.atMs - TIMELINE_SNAP_MS : preferred, 0, lastStart);
  const copy: TimelineAction = { ...source, atMs };
  return sortTimelineCues([...timeline, copy]);
}

/** Update one cue immutably; callers remain responsible for scene-specific validation. */
export function updateTimelineCue(
  timeline: TimelineAction[],
  cueIndex: number,
  patch: Partial<Pick<TimelineAction, "durationMs" | "easing">>,
): TimelineAction[] {
  if (!timeline[cueIndex]) return timeline;
  const durationMs = patch.durationMs === undefined
    ? timeline[cueIndex].durationMs
    : clamp(Math.round(patch.durationMs), MIN_CUE_DURATION_MS, MAX_CUE_DURATION_MS);
  return timeline.map((cue, index) => index === cueIndex
    ? { ...cue, ...patch, ...(durationMs === undefined ? {} : { durationMs }) }
    : cue);
}

/** Remove exactly one cue while preserving the remaining authored order. */
export function removeTimelineCue(timeline: TimelineAction[], cueIndex: number): TimelineAction[] {
  if (!timeline[cueIndex]) return timeline;
  return timeline.filter((_, index) => index !== cueIndex);
}
