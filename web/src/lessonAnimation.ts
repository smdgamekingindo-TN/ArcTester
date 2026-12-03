export type MorphShape = "square" | "rounded" | "pill";
export type SceneTransition = "fade" | "slide_left" | "slide_right" | "slide_up" | "slide_down" | "zoom_in" | "zoom_out";
export type TimelineAction = {
  atMs: number;
  action: "reveal_item" | "highlight_item" | "reveal_step" | "highlight_step" | "reveal_connection" | "highlight_connection" | "emphasize_text" | "move_item" | "scale_item" | "rotate_item" | "fade_item" | "morph_item" | "pulse_item" | "camera_transform" | "draw_connection" | "scene_transition";
  targetIndex?: number;
  durationMs?: number;
  easing?: "linear" | "ease_in" | "ease_out" | "ease_in_out";
  x?: number;
  y?: number;
  scale?: number;
  rotationDeg?: number;
  opacity?: number;
  shape?: MorphShape;
  transition?: SceneTransition;
};

export type AnimatedScene = {
  durationMs: number;
  timeline?: TimelineAction[];
  visual: { items: string[]; steps: string[]; connections?: { from: string; to: string; label?: string }[] };
};


export type LessonTimelineScene = { durationMs: number };
export type LessonTimelinePosition = { sceneIndex: number; sceneTimeMs: number };

/** Resolve a lesson-wide timestamp to a scene-local clock without drifting at scene boundaries. */
export function getLessonPositionAtTime(scenes: LessonTimelineScene[], timeMs: number): LessonTimelinePosition {
  if (scenes.length === 0) return { sceneIndex: 0, sceneTimeMs: 0 };
  const durations = scenes.map((scene) => Number.isFinite(scene.durationMs) ? Math.max(0, scene.durationMs) : 0);
  const total = durations.reduce((sum, duration) => sum + duration, 0);
  let remaining = Number.isFinite(timeMs) ? Math.max(0, Math.min(total, timeMs)) : 0;
  for (let index = 0; index < durations.length; index += 1) {
    const duration = durations[index];
    if (remaining < duration || index === durations.length - 1) {
      return { sceneIndex: index, sceneTimeMs: Math.min(duration, remaining) };
    }
    remaining -= duration;
  }
  return { sceneIndex: durations.length - 1, sceneTimeMs: durations[durations.length - 1] };
}


export type CheckpointSeekScene = LessonTimelineScene & { interaction?: unknown };

/** Prevent timeline seeking from jumping over an unanswered interactive checkpoint. */
export function getLessonPositionRespectingCheckpoints(
  scenes: CheckpointSeekScene[],
  timeMs: number,
  currentSceneIndex: number,
  completedCheckpointIndices: ReadonlySet<number>,
): LessonTimelinePosition {
  const requested = getLessonPositionAtTime(scenes, timeMs);
  if (requested.sceneIndex <= currentSceneIndex) return requested;
  for (let index = Math.max(0, currentSceneIndex); index <= requested.sceneIndex; index += 1) {
    if (scenes[index]?.interaction && !completedCheckpointIndices.has(index)) {
      return { sceneIndex: index, sceneTimeMs: 0 };
    }
  }
  return requested;
}

export type ItemMotion = { x: number; y: number; scale: number; rotationDeg: number; opacity: number; borderRadius: number; pulseScale: number };
export type SceneAnimationState = {
  visibleItems: Set<number>;
  highlightedItems: Set<number>;
  visibleSteps: Set<number>;
  highlightedSteps: Set<number>;
  visibleConnections: Set<number>;
  highlightedConnections: Set<number>;
  connectionDrawProgress: number[];
  emphasizeText: boolean;
  itemMotion: ItemMotion[];
  camera: { x: number; y: number; scale: number };
  sceneTransition: { opacity: number; x: number; y: number; scale: number };
};

function easeProgress(progress: number, easing: TimelineAction["easing"] = "linear"): number {
  const t = Math.max(0, Math.min(1, progress));
  if (easing === "ease_in") return t * t;
  if (easing === "ease_out") return 1 - (1 - t) * (1 - t);
  if (easing === "ease_in_out") return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  return t;
}

function getSceneTransition(actions: TimelineAction[], now: number, reducedMotion: boolean): SceneAnimationState["sceneTransition"] {
  const neutral = { opacity: 1, x: 0, y: 0, scale: 1 };
  if (reducedMotion) return neutral;
  const cue = actions.filter((action) => action.action === "scene_transition")
    .sort((a, b) => a.atMs - b.atMs).at(-1);
  if (!cue || now < cue.atMs) return neutral;
  const progress = easeProgress((now - cue.atMs) / Math.max(1, cue.durationMs ?? 600), cue.easing);
  const remaining = 1 - progress;
  switch (cue.transition ?? "fade") {
    case "slide_left": return { opacity: 1, x: 48 * remaining, y: 0, scale: 1 };
    case "slide_right": return { opacity: 1, x: -48 * remaining, y: 0, scale: 1 };
    case "slide_up": return { opacity: 1, x: 0, y: 48 * remaining, scale: 1 };
    case "slide_down": return { opacity: 1, x: 0, y: -48 * remaining, scale: 1 };
    case "zoom_in": return { opacity: 1, x: 0, y: 0, scale: 1 - 0.2 * remaining };
    case "zoom_out": return { opacity: 1, x: 0, y: 0, scale: 1 + 0.2 * remaining };
    case "fade":
    default: return { opacity: progress, x: 0, y: 0, scale: 1 };
  }
}

function morphRadius(actions: TimelineAction[], now: number): number {
  const radiusFor: Record<MorphShape, number> = { square: 12, rounded: 28, pill: 999 };
  const keyframes = actions.filter((action) => action.action === "morph_item" && action.shape).sort((a, b) => a.atMs - b.atMs);
  let from = radiusFor.square;
  for (const action of keyframes) {
    if (now < action.atMs) return from;
    const target = radiusFor[action.shape as MorphShape];
    const progress = Math.max(0, Math.min(1, (now - action.atMs) / Math.max(1, action.durationMs ?? 600)));
    if (progress < 1) return from + (target - from) * easeProgress(progress, action.easing);
    from = target;
  }
  return from;
}
function pulseScale(actions: TimelineAction[], now: number): number {
  const action = actions.filter((cue) => cue.action === "pulse_item").sort((a, b) => a.atMs - b.atMs).find((cue) => now >= cue.atMs && now < cue.atMs + (cue.durationMs ?? 600));
  if (!action) return 1;
  const progress = (now - action.atMs) / Math.max(1, action.durationMs ?? 600);
  return 1 + Math.sin(progress * Math.PI * 2) * 0.12;
}

function keyframedValue(actions: TimelineAction[], now: number, actionName: TimelineAction["action"], key: "x" | "y" | "scale" | "rotationDeg" | "opacity", initial: number): number {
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

export function getSceneAnimationState(scene: AnimatedScene, timeMs: number, reducedMotion = false): SceneAnimationState {
  const visibleItems = new Set(scene.visual.items.map((_, index) => index));
  const highlightedItems = new Set<number>();
  const visibleSteps = new Set(scene.visual.steps.map((_, index) => index));
  const highlightedSteps = new Set<number>();
  const connectionCount = scene.visual.connections?.length ?? 0;
  const visibleConnections = new Set(Array.from({ length: connectionCount }, (_, index) => index));
  const highlightedConnections = new Set<number>();
  const timeline = scene.timeline ?? [];
  const now = reducedMotion ? scene.durationMs : Math.max(0, Math.min(scene.durationMs, Number.isFinite(timeMs) ? timeMs : 0));
  const sceneTransition = getSceneTransition(timeline, now, reducedMotion);
  const connectionDrawProgress = Array.from({ length: connectionCount }, (_, index) => {
    if (reducedMotion) return 1;
    const cue = timeline.filter((action) => action.action === "draw_connection" && action.targetIndex === index).sort((a, b) => a.atMs - b.atMs).at(-1);
    if (!cue) return 1;
    if (now < cue.atMs) return 0;
    return easeProgress((now - cue.atMs) / Math.max(1, cue.durationMs ?? 1000), cue.easing);
  });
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
    return { visibleItems, highlightedItems, visibleSteps, highlightedSteps, visibleConnections, highlightedConnections, connectionDrawProgress, emphasizeText: false, itemMotion, camera, sceneTransition };
  }

  const revealItems = new Set(timeline.filter((action) => action.action === "reveal_item").map((action) => action.targetIndex));
  const revealSteps = new Set(timeline.filter((action) => action.action === "reveal_step").map((action) => action.targetIndex));
  const revealConnections = new Set(timeline.filter((action) => action.action === "reveal_connection" || action.action === "draw_connection").map((action) => action.targetIndex));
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
  return { visibleItems, highlightedItems, visibleSteps, highlightedSteps, visibleConnections, highlightedConnections, connectionDrawProgress, emphasizeText, itemMotion, camera, sceneTransition };
}
