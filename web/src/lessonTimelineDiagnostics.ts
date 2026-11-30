export type TimelineDiagnosticCue = {
  atMs: number;
  action: string;
  targetIndex?: number;
  durationMs?: number;
  x?: number;
  y?: number;
  scale?: number;
  rotationDeg?: number;
  opacity?: number;
  shape?: string;
};

export type TimelineDiagnosticScene = {
  sceneType: string;
  durationMs: number;
  visual?: { items?: string[]; steps?: string[]; connections?: { from: string; to: string; label?: string }[] };
  timeline?: TimelineDiagnosticCue[];
};

/** Reports authoring-time timeline problems without changing the lesson package. */
export function diagnoseSceneTimeline(scene: TimelineDiagnosticScene): string[] {
  const timeline = scene.timeline ?? [];
  const items = scene.visual?.items ?? [];
  const steps = scene.visual?.steps ?? [];
  const connections = scene.visual?.connections ?? [];
  const issues: string[] = [];
  const itemTargets = new Set(["reveal_item", "highlight_item", "move_item", "scale_item", "rotate_item", "fade_item", "morph_item", "pulse_item"]);
  const connectionTargets = new Set(["reveal_connection", "highlight_connection"]);
  const motionActions = new Set(["move_item", "scale_item", "rotate_item", "fade_item", "morph_item", "pulse_item", "camera_transform"]);

  for (let index = 0; index < timeline.length; index += 1) {
    const cue = timeline[index];
    const label = "Cue " + (index + 1);
    const duration = cue.durationMs ?? 600;

    if (!Number.isFinite(cue.atMs) || cue.atMs < 0 || cue.atMs >= scene.durationMs) {
      issues.push(label + " starts outside the scene duration.");
    }
    if (!Number.isFinite(duration) || duration < 100 || duration > 10000) {
      issues.push(label + " has a duration outside the supported 100–10000 ms range.");
    } else if (Number.isFinite(cue.atMs) && cue.atMs + duration > scene.durationMs) {
      issues.push(label + " finishes after the scene ends.");
    }

    if (connectionTargets.has(cue.action)) {
      if (cue.targetIndex === undefined || !Number.isInteger(cue.targetIndex) || cue.targetIndex < 0 || cue.targetIndex >= connections.length) {
        issues.push(label + " targets a diagram connection that does not exist.");
      }
      if (scene.sceneType !== "diagram") issues.push(label + " uses a connection action outside a diagram scene.");
    }

    if (cue.action === "reveal_step" || cue.action === "highlight_step") {
      if (cue.action === "highlight_step" && scene.sceneType !== "step_sequence") issues.push(label + " uses a step highlight outside a step-sequence scene.");
      if (cue.targetIndex === undefined || !Number.isInteger(cue.targetIndex) || cue.targetIndex < 0 || cue.targetIndex >= steps.length) {
        issues.push(label + " targets a step that does not exist.");
      }
    } else if (itemTargets.has(cue.action)) {
      if (cue.targetIndex === undefined || !Number.isInteger(cue.targetIndex) || cue.targetIndex < 0 || cue.targetIndex >= items.length) {
        issues.push(label + " targets a diagram item that does not exist.");
      }
      if (motionActions.has(cue.action) && scene.sceneType !== "diagram") {
        issues.push(label + " uses item motion outside a diagram scene.");
      }
    }

    if (cue.action === "camera_transform") {
      if (scene.sceneType !== "diagram") issues.push(label + " uses camera motion outside a diagram scene.");
      if (cue.targetIndex !== undefined) issues.push(label + " must not target an individual diagram item.");
      if (cue.x === undefined && cue.y === undefined && cue.scale === undefined) issues.push(label + " needs an X offset, Y offset, or zoom value.");
      if (cue.scale !== undefined && (!Number.isFinite(cue.scale) || cue.scale < 0.5 || cue.scale > 3)) issues.push(label + " has a camera zoom outside the supported 0.5–3 range.");
    }
    if (cue.action === "move_item" && cue.x === undefined && cue.y === undefined) {
      issues.push(label + " needs an X or Y offset.");
    }
    if (cue.action === "scale_item" && cue.scale === undefined) issues.push(label + " needs a scale value.");
    if (cue.action === "rotate_item" && cue.rotationDeg === undefined) issues.push(label + " needs a rotation value.");
    if (cue.action === "fade_item" && cue.opacity === undefined) issues.push(label + " needs an opacity value.");
    if (cue.action === "morph_item" && !["square", "rounded", "pill"].includes(cue.shape ?? "")) {
      issues.push(label + " needs a supported target shape.");
    }

    const allowedProperties: Record<string, string[]> = {
      reveal_item: [], highlight_item: [], reveal_step: [], highlight_step: [],
      reveal_connection: [], highlight_connection: [], emphasize_text: [],
      move_item: ["x", "y"], scale_item: ["scale"], rotate_item: ["rotationDeg"],
      fade_item: ["opacity"], morph_item: ["shape"], pulse_item: [],
      camera_transform: ["x", "y", "scale"],
    };
    for (const property of ["x", "y", "scale", "rotationDeg", "opacity", "shape"]) {
      if (cue[property as keyof TimelineDiagnosticCue] !== undefined && !allowedProperties[cue.action]?.includes(property)) {
        issues.push(label + " uses " + property + " which is not supported by " + cue.action + ".");
      }
    }

    if (cue.x !== undefined && (!Number.isFinite(cue.x) || cue.x < -500 || cue.x > 500)) issues.push(label + " has an X offset outside the supported range.");
    if (cue.y !== undefined && (!Number.isFinite(cue.y) || cue.y < -500 || cue.y > 500)) issues.push(label + " has a Y offset outside the supported range.");
    if (cue.action !== "camera_transform" && cue.scale !== undefined && (!Number.isFinite(cue.scale) || cue.scale < 0.1 || cue.scale > 4)) issues.push(label + " has a scale outside the supported 0.1–4 range.");
    if (cue.rotationDeg !== undefined && (!Number.isFinite(cue.rotationDeg) || cue.rotationDeg < -360 || cue.rotationDeg > 360)) issues.push(label + " has a rotation outside the supported range.");
    if (cue.opacity !== undefined && (!Number.isFinite(cue.opacity) || cue.opacity < 0 || cue.opacity > 1)) issues.push(label + " has an opacity outside the supported 0–1 range.");

    if (index > 0 && cue.atMs < timeline[index - 1].atMs) issues.push("Animation cues are not ordered by start time.");
  }

  const animatedProperties: Record<string, string[]> = {
    move_item: ["x", "y"], scale_item: ["scale"], rotate_item: ["rotationDeg"],
    fade_item: ["opacity"], morph_item: ["shape"], pulse_item: ["pulse"],
    camera_transform: ["x", "y", "scale"],
  };
  for (let currentIndex = 0; currentIndex < timeline.length; currentIndex += 1) {
    const current = timeline[currentIndex];
    const properties = animatedProperties[current.action] ?? [];
    for (let previousIndex = 0; previousIndex < currentIndex; previousIndex += 1) {
      const previous = timeline[previousIndex];
      if (previous.action !== current.action || previous.targetIndex !== current.targetIndex) continue;
      const shared = properties.filter((property) =>
        property === "pulse" || (property === "shape"
          ? previous.shape !== undefined && current.shape !== undefined
          : typeof previous[property as keyof TimelineDiagnosticCue] === "number" && typeof current[property as keyof TimelineDiagnosticCue] === "number"),
      );
      if (shared.length === 0) continue;
      if (current.atMs < previous.atMs + (previous.durationMs ?? 600) && previous.atMs < current.atMs + (current.durationMs ?? 600)) {
        issues.push("Cue " + (currentIndex + 1) + " overlaps another cue for the same animated property.");
        break;
      }
    }
  }

  return [...new Set(issues)];
}
