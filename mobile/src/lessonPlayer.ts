export type LessonSceneType = "title_card" | "text_reveal" | "diagram" | "equation" | "step_sequence" | "checkpoint";

export type LessonScene = {
  sceneType: LessonSceneType;
  title: string;
  narration: string;
  onScreenText: string;
  durationMs: number;
  visual: {
    label: string;
    items: string[];
    connections: { from: string; to: string; label: string }[];
    equation: string;
    steps: string[];
  };
  timeline?: LessonTimelineAction[];
  captions?: { startMs: number; endMs: number; text: string }[];
  interaction?: { type: "single_choice" | "multiple_choice" | "true_false" | "ordering" | "predict_next_state" | "trace" | "parameter_change" | "matching"; prompt: string; options: string[]; matchingPrompts?: string[]; parameterControl?: { name: string; min: number; max: number; step: number; initialValue: number; tolerance?: number; unit?: string }; traceControl?: { variables: string[]; initialState: string[] }; explanation: string; hint?: string; allowRetry?: boolean; maxAttempts?: number };
};

export type LessonTimelineAction = {
  atMs: number;
  action: "reveal_item" | "highlight_item" | "reveal_step" | "highlight_step" | "reveal_connection" | "highlight_connection" | "emphasize_text" | "move_item" | "scale_item" | "rotate_item" | "fade_item" | "morph_item" | "pulse_item" | "camera_transform";
  targetIndex?: number;
  durationMs?: number;
  easing?: "linear" | "ease_in" | "ease_out" | "ease_in_out";
  x?: number;
  y?: number;
  scale?: number;
  rotationDeg?: number;
  opacity?: number;
  shape?: "square" | "rounded" | "pill";
};

export type LessonStoryboard = { scenes: LessonScene[] };

export type PublishedLessonAudioAsset = { assetId: string; sceneId: string; mimeType: string; sha256: string; localUri?: string };

export type PublishedLesson = {
  id: string;
  title: string;
  subject: string;
  topic: string;
  script: { title: string; learningObjectives: string[]; sections: { heading: string; explanation: string; example: string; teacherCue: string }[]; keyTakeaways: string[]; groundingNotes: string[] };
  storyboard: LessonStoryboard;
  package?: { versionId: string; audioAssets: PublishedLessonAudioAsset[] };
  offlineCached?: boolean;
};

export function getLessonNarrationPath(lesson: PublishedLesson, sceneIndex: number): string {
  const asset = lesson.package?.audioAssets.find((item) => item.sceneId === `scene_${sceneIndex + 1}`);
  if (asset && lesson.package) {
    return `/lessons/${encodeURIComponent(lesson.id)}/versions/${encodeURIComponent(lesson.package.versionId)}/objects/${encodeURIComponent(asset.assetId)}`;
  }
  return `/lessons/${encodeURIComponent(lesson.id)}/scenes/${sceneIndex}/audio`;
}

export function clampSceneIndex(index: number, sceneCount: number): number {
  if (!Number.isFinite(index) || sceneCount <= 0) return 0;
  return Math.max(0, Math.min(Math.floor(index), sceneCount - 1));
}

export function getLessonDurationMs(storyboard: LessonStoryboard): number {
  return storyboard.scenes.reduce((total, scene) => total + Math.max(0, scene.durationMs), 0);
}

export function getElapsedBeforeScene(storyboard: LessonStoryboard, sceneIndex: number): number {
  const safeIndex = clampSceneIndex(sceneIndex, storyboard.scenes.length);
  return storyboard.scenes.slice(0, safeIndex).reduce((total, scene) => total + Math.max(0, scene.durationMs), 0);
}

export type LessonScenePosition = { sceneIndex: number; sceneTimeMs: number };

export function getLessonPositionAtTime(storyboard: LessonStoryboard, timeMs: number): LessonScenePosition {
  const scenes = storyboard.scenes;
  if (scenes.length === 0) return { sceneIndex: 0, sceneTimeMs: 0 };
  const total = getLessonDurationMs(storyboard);
  let remaining = Math.max(0, Math.min(total, Number.isFinite(timeMs) ? timeMs : 0));
  for (let index = 0; index < scenes.length; index += 1) {
    const duration = Math.max(0, scenes[index].durationMs);
    if (remaining < duration || index === scenes.length - 1) {
      return { sceneIndex: index, sceneTimeMs: Math.min(duration, remaining) };
    }
    remaining -= duration;
  }
  return { sceneIndex: scenes.length - 1, sceneTimeMs: Math.max(0, scenes[scenes.length - 1].durationMs) };
}


/** Keep forward seeking from bypassing any unanswered interactive scene. */
export function getLessonPositionRespectingCheckpoints(
  storyboard: LessonStoryboard,
  timeMs: number,
  currentSceneIndex: number,
  completedCheckpointIndices: ReadonlySet<number>,
): LessonScenePosition {
  const requested = getLessonPositionAtTime(storyboard, timeMs);
  if (requested.sceneIndex <= currentSceneIndex) return requested;
  for (let index = Math.max(0, currentSceneIndex); index <= requested.sceneIndex; index += 1) {
    if (storyboard.scenes[index]?.interaction && !completedCheckpointIndices.has(index)) {
      return { sceneIndex: index, sceneTimeMs: 0 };
    }
  }
  return requested;
}

export function getActiveLessonCaption(scene: LessonScene, timeMs: number): string {
  if (!Array.isArray(scene.captions) || scene.captions.length === 0) return scene.narration;
  const safeTime = Number.isFinite(timeMs) ? Math.max(0, Math.min(scene.durationMs, timeMs)) : 0;
  return scene.captions.find((caption) => safeTime >= caption.startMs && safeTime < caption.endMs)?.text ?? "";
}

export function clampSceneTime(timeMs: number, durationMs: number): number {
  if (!Number.isFinite(timeMs) || !Number.isFinite(durationMs)) return 0;
  return Math.max(0, Math.min(Math.max(0, durationMs), timeMs));
}

export function formatLessonTime(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}
export type ItemMotion = { x: number; y: number; scale: number; rotationDeg: number; opacity: number; borderRadius: number; pulseScale: number };
export type SceneAnimationState = {
  visibleItems: Set<number>;
  highlightedItems: Set<number>;
  visibleSteps: Set<number>;
  highlightedSteps: Set<number>;
  visibleConnections: Set<number>;
  highlightedConnections: Set<number>;
  emphasizeText: boolean;
  itemMotion: ItemMotion[];
  camera: { x: number; y: number; scale: number };
};

function easeProgress(progress: number, easing: LessonTimelineAction["easing"] = "linear"): number {
  const t = Math.max(0, Math.min(1, progress));
  if (easing === "ease_in") return t * t;
  if (easing === "ease_out") return 1 - (1 - t) * (1 - t);
  if (easing === "ease_in_out") return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  return t;
}

function morphRadius(actions: LessonTimelineAction[], now: number): number {
  const radiusFor: Record<NonNullable<LessonTimelineAction["shape"]>, number> = { square: 12, rounded: 28, pill: 999 };
  const keyframes = actions.filter((action) => action.action === "morph_item" && action.shape).sort((a, b) => a.atMs - b.atMs);
  let from = radiusFor.square;
  for (const action of keyframes) {
    if (now < action.atMs) return from;
    const target = radiusFor[action.shape as keyof typeof radiusFor];
    const progress = Math.max(0, Math.min(1, (now - action.atMs) / Math.max(1, action.durationMs ?? 600)));
    if (progress < 1) return from + (target - from) * easeProgress(progress, action.easing);
    from = target;
  }
  return from;
}
function pulseScale(actions: LessonTimelineAction[], now: number): number {
  const action = actions.filter((cue) => cue.action === "pulse_item").sort((a, b) => a.atMs - b.atMs).find((cue) => now >= cue.atMs && now < cue.atMs + (cue.durationMs ?? 600));
  if (!action) return 1;
  const progress = (now - action.atMs) / Math.max(1, action.durationMs ?? 600);
  return 1 + Math.sin(progress * Math.PI * 2) * 0.12;
}

function keyframedValue(actions: LessonTimelineAction[], now: number, actionName: LessonTimelineAction["action"], key: "x" | "y" | "scale" | "rotationDeg" | "opacity", initial: number): number {
  const keyframes = actions.filter((action) => action.action === actionName && typeof action[key] === "number").sort((a, b) => a.atMs - b.atMs);
  let from = initial;
  for (const action of keyframes) {
    if (now < action.atMs) return from;
    const target = action[key] as number;
    const duration = Math.max(1, action.durationMs ?? 600);
    const progress = Math.max(0, Math.min(1, (now - action.atMs) / duration));
    if (progress < 1) return from + (target - from) * easeProgress(progress, action.easing);
    from = target;
  }
  return from;
}

export function getSceneAnimationState(scene: LessonScene, timeMs: number, reducedMotion = false): SceneAnimationState {
  const visibleItems = new Set(scene.visual.items.map((_, index) => index));
  const highlightedItems = new Set<number>();
  const visibleSteps = new Set(scene.visual.steps.map((_, index) => index));
  const highlightedSteps = new Set<number>();
  const visibleConnections = new Set(scene.visual.connections.map((_, index) => index));
  const highlightedConnections = new Set<number>();
  const timeline = scene.timeline ?? [];
  const now = reducedMotion ? scene.durationMs : Math.max(0, Math.min(scene.durationMs, Number.isFinite(timeMs) ? timeMs : 0));
  const camera = reducedMotion ? { x: 0, y: 0, scale: 1 } : {
    x: keyframedValue(timeline, now, "camera_transform", "x", 0),
    y: keyframedValue(timeline, now, "camera_transform", "y", 0),
    scale: keyframedValue(timeline, now, "camera_transform", "scale", 1),
  };
  const itemMotion = scene.visual.items.map((_, index): ItemMotion => {
    const actions = timeline.filter((action) => action.targetIndex === index);
    return {
      x: keyframedValue(actions, now, "move_item", "x", 0),
      y: keyframedValue(actions, now, "move_item", "y", 0),
      scale: keyframedValue(actions, now, "scale_item", "scale", 1),
      rotationDeg: keyframedValue(actions, now, "rotate_item", "rotationDeg", 0),
      opacity: reducedMotion ? 1 : keyframedValue(actions, now, "fade_item", "opacity", 1),
      borderRadius: morphRadius(actions, now),
      pulseScale: reducedMotion ? 1 : pulseScale(actions, now),
    };
  });
  if (reducedMotion || timeline.length === 0) {
    return { visibleItems, highlightedItems, visibleSteps, highlightedSteps, visibleConnections, highlightedConnections, emphasizeText: false, itemMotion, camera };
  }

  const revealItems = new Set(timeline.filter((action) => action.action === "reveal_item").map((action) => action.targetIndex));
  const revealSteps = new Set(timeline.filter((action) => action.action === "reveal_step").map((action) => action.targetIndex));
  const revealConnections = new Set(timeline.filter((action) => action.action === "reveal_connection").map((action) => action.targetIndex));
  for (const index of revealConnections) if (index !== undefined) visibleConnections.delete(index);
  for (const index of revealItems) if (index !== undefined) visibleItems.delete(index);
  for (const index of revealSteps) if (index !== undefined) visibleSteps.delete(index);

  let emphasizeText = false;
  for (const action of timeline) {
    const started = action.atMs <= now;
    const active = started && now < action.atMs + (action.durationMs ?? 600);
    if (action.action === "reveal_item" && started && action.targetIndex !== undefined) visibleItems.add(action.targetIndex);
    if (action.action === "reveal_step" && started && action.targetIndex !== undefined) visibleSteps.add(action.targetIndex);
    if (action.action === "highlight_step" && active && action.targetIndex !== undefined) highlightedSteps.add(action.targetIndex);
    if (action.action === "reveal_connection" && started && action.targetIndex !== undefined) visibleConnections.add(action.targetIndex);
    if (action.action === "highlight_connection" && active && action.targetIndex !== undefined) highlightedConnections.add(action.targetIndex);
    if (action.action === "highlight_item" && active && action.targetIndex !== undefined) highlightedItems.add(action.targetIndex);
    if (action.action === "emphasize_text" && active) emphasizeText = true;
  }
  return { visibleItems, highlightedItems, visibleSteps, highlightedSteps, visibleConnections, highlightedConnections, emphasizeText, itemMotion, camera };
}

export type LessonCheckpointFeedback = { correct: boolean; canRetry: boolean } | null;

/** Keep checkpoint navigation consistent between the player controls and handler. */
export function canAdvanceLessonScene(interactionRequired: boolean, feedback: LessonCheckpointFeedback, resolved = false): boolean {
  return resolved || !interactionRequired || feedback?.correct === true || feedback?.canRetry === false;
}

/** Once narration is loaded for this scene, its clock remains authoritative even while paused or buffering. */
export function shouldUseNarrationClock(sceneMatches: boolean, audioLoaded: boolean): boolean {
  return sceneMatches && audioLoaded;
}

/** Use the loaded media clock even when paused or buffering; never fall back to a running timer. */
export function getNarrationTimelineMs(sceneMatches: boolean, audioLoaded: boolean, currentTimeSeconds: number, fallbackMs: number, durationMs: number): number {
  const sourceMs = sceneMatches && audioLoaded && Number.isFinite(currentTimeSeconds)
    ? currentTimeSeconds * 1000
    : fallbackMs;
  return clampSceneTime(sourceMs, durationMs);
}

export const LESSON_PLAYBACK_RATES = [0.75, 1, 1.25, 1.5] as const;

export function getNextLessonPlaybackRate(currentRate: number): (typeof LESSON_PLAYBACK_RATES)[number] {
  const currentIndex = LESSON_PLAYBACK_RATES.indexOf(currentRate as (typeof LESSON_PLAYBACK_RATES)[number]);
  return LESSON_PLAYBACK_RATES[(currentIndex + 1 + LESSON_PLAYBACK_RATES.length) % LESSON_PLAYBACK_RATES.length];
}

/** Resume offline work only as far as the first unresolved interaction. */
export function resumeLessonIndex(storyboard: LessonStoryboard, requested: number, resolved: Set<number>) {
  const index = clampSceneIndex(requested, storyboard.scenes.length);
  const pending = storyboard.scenes.findIndex((scene, i) => i < index && !!scene.interaction && !resolved.has(i));
  return pending < 0 ? index : pending;
}
