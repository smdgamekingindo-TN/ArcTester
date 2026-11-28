export type TimelineDiagnosticScene = { sceneType: string; durationMs: number; visual?: { items?: string[]; steps?: string[] }; timeline?: Array<{ atMs: number; action: string; targetIndex?: number; durationMs?: number }> };

/** Reports authoring-time timeline problems without changing the lesson package. */
export function diagnoseSceneTimeline(scene: TimelineDiagnosticScene): string[] {
  const timeline = scene.timeline ?? []; const items = scene.visual?.items ?? []; const steps = scene.visual?.steps ?? []; const issues: string[] = [];
  for (let index = 0; index < timeline.length; index += 1) {
    const cue = timeline[index]; const label = "Cue " + (index + 1);
    if (cue.atMs < 0 || cue.atMs >= scene.durationMs) issues.push(label + " starts outside the scene duration.");
    if (cue.atMs + (cue.durationMs ?? 600) > scene.durationMs) issues.push(label + " finishes after the scene ends.");
    if (cue.action === "reveal_step" && (cue.targetIndex === undefined || cue.targetIndex < 0 || cue.targetIndex >= steps.length)) issues.push(label + " targets a step that does not exist.");
    else if (["reveal_item", "highlight_item", "move_item", "scale_item", "rotate_item", "fade_item"].includes(cue.action)) {
      if (cue.targetIndex === undefined || cue.targetIndex < 0 || cue.targetIndex >= items.length) issues.push(label + " targets a diagram item that does not exist.");
      if (["move_item", "scale_item", "rotate_item", "fade_item"].includes(cue.action) && scene.sceneType !== "diagram") issues.push(label + " uses item motion outside a diagram scene.");
    }
    if (index > 0 && cue.atMs < timeline[index - 1].atMs) issues.push("Animation cues are not ordered by start time.");
    if (index > 0 && cue.atMs === timeline[index - 1].atMs) issues.push("Two animation cues share the same start time; verify their intended order.");
  }
  return [...new Set(issues)];
}