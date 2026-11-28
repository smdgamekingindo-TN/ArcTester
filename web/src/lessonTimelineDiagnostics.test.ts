import { describe, expect, it } from "vitest";
import { diagnoseSceneTimeline } from "./lessonTimelineDiagnostics";

describe("diagnoseSceneTimeline", () => {
  it("reports invalid targets and cues that extend beyond the scene", () => {
    expect(diagnoseSceneTimeline({ sceneType: "diagram", durationMs: 3000, visual: { items: ["A", "B"], steps: [] }, timeline: [{ atMs: 2600, durationMs: 600, action: "move_item", targetIndex: 4 }] })).toEqual(["Cue 1 finishes after the scene ends.", "Cue 1 targets a diagram item that does not exist."]);
  });
  it("reports unsorted and duplicate cue start times", () => {
    expect(diagnoseSceneTimeline({ sceneType: "step_sequence", durationMs: 5000, visual: { items: [], steps: ["One", "Two"] }, timeline: [{ atMs: 1200, action: "reveal_step", targetIndex: 0 }, { atMs: 1200, action: "reveal_step", targetIndex: 1 }, { atMs: 500, action: "reveal_step", targetIndex: 1 }] })).toEqual(["Two animation cues share the same start time; verify their intended order.", "Animation cues are not ordered by start time."]);
  });
  it("accepts a valid ordered timeline", () => {
    expect(diagnoseSceneTimeline({ sceneType: "step_sequence", durationMs: 5000, visual: { items: [], steps: ["One", "Two"] }, timeline: [{ atMs: 500, durationMs: 600, action: "reveal_step", targetIndex: 0 }] })).toEqual([]);
  });
});