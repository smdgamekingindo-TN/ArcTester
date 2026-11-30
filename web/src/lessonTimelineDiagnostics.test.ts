import { describe, expect, it } from "vitest";
import { diagnoseSceneTimeline } from "./lessonTimelineDiagnostics";

describe("diagnoseSceneTimeline", () => {
  it("reports invalid targets and cues that extend beyond the scene", () => {
    expect(diagnoseSceneTimeline({ sceneType: "diagram", durationMs: 3000, visual: { items: ["A", "B"], steps: [] }, timeline: [{ atMs: 2600, durationMs: 600, action: "move_item", targetIndex: 4, x: 20 }] })).toEqual(["Cue 1 finishes after the scene ends.", "Cue 1 targets a diagram item that does not exist."]);
  });

  it("reports unsorted cue start times without flagging valid simultaneous cues", () => {
    expect(diagnoseSceneTimeline({ sceneType: "step_sequence", durationMs: 5000, visual: { items: [], steps: ["One", "Two"] }, timeline: [{ atMs: 1200, action: "reveal_step", targetIndex: 0 }, { atMs: 1200, action: "reveal_step", targetIndex: 1 }, { atMs: 500, action: "reveal_step", targetIndex: 1 }] })).toEqual(["Animation cues are not ordered by start time."]);
  });

  it("accepts simultaneous cues that target independent diagram items", () => {
    expect(diagnoseSceneTimeline({ sceneType: "diagram", durationMs: 5000, visual: { items: ["A", "B"], steps: [] }, timeline: [
      { atMs: 500, action: "reveal_item", targetIndex: 0 },
      { atMs: 500, action: "reveal_item", targetIndex: 1 },
    ] })).toEqual([]);
  });

  it("accepts valid step highlights and reports missing step targets", () => {
    expect(diagnoseSceneTimeline({ sceneType: "step_sequence", durationMs: 5000, visual: { items: [], steps: ["One", "Two"] }, timeline: [{ atMs: 700, action: "highlight_step", targetIndex: 1, durationMs: 800 }] })).toEqual([]);
    expect(diagnoseSceneTimeline({ sceneType: "step_sequence", durationMs: 5000, visual: { items: [], steps: ["One"] }, timeline: [{ atMs: 700, action: "highlight_step", targetIndex: 1 }] })).toEqual(["Cue 1 targets a step that does not exist."]);
  });

  it("accepts item pulse cues and rejects invalid targets or scene types", () => {
    expect(diagnoseSceneTimeline({ sceneType: "diagram", durationMs: 5000, visual: { items: ["A", "B"], steps: [] }, timeline: [{ atMs: 700, action: "pulse_item", targetIndex: 1, durationMs: 900 }] })).toEqual([]);
    expect(diagnoseSceneTimeline({ sceneType: "text_reveal", durationMs: 5000, visual: { items: ["A"], steps: [] }, timeline: [{ atMs: 700, action: "pulse_item", targetIndex: 0 }] })).toEqual(["Cue 1 uses item motion outside a diagram scene."]);
    expect(diagnoseSceneTimeline({ sceneType: "diagram", durationMs: 5000, visual: { items: ["A"], steps: [] }, timeline: [{ atMs: 700, action: "pulse_item", targetIndex: 1 }] })).toEqual(["Cue 1 targets a diagram item that does not exist."]);
  });

  it("reports overlapping motion cues for the same property but permits independent properties", () => {
    const scene = { sceneType: "diagram", durationMs: 5000, visual: { items: ["A", "B"], steps: [] }, timeline: [
      { atMs: 500, action: "move_item", targetIndex: 1, x: 100, durationMs: 1200 },
      { atMs: 1000, action: "move_item", targetIndex: 1, x: 200, durationMs: 600 },
    ] };
    expect(diagnoseSceneTimeline(scene)).toEqual(["Cue 2 overlaps another cue for the same animated property."]);
    expect(diagnoseSceneTimeline({ ...scene, timeline: [
      { atMs: 500, action: "move_item", targetIndex: 1, x: 100, durationMs: 1200 },
      { atMs: 1000, action: "move_item", targetIndex: 1, y: 80, durationMs: 600 },
    ] })).toEqual([]);
  });

  it("accepts a valid ordered timeline", () => {
    expect(diagnoseSceneTimeline({ sceneType: "step_sequence", durationMs: 5000, visual: { items: [], steps: ["One", "Two"] }, timeline: [{ atMs: 500, durationMs: 600, action: "reveal_step", targetIndex: 0 }] })).toEqual([]);
  });

  it("checks morph targets and rejects item motion in non-diagram scenes", () => {
    expect(diagnoseSceneTimeline({ sceneType: "text_reveal", durationMs: 5000, visual: { items: ["A"], steps: [] }, timeline: [{ atMs: 100, action: "morph_item", targetIndex: 2, shape: "star" }] })).toEqual([
      "Cue 1 targets a diagram item that does not exist.",
      "Cue 1 uses item motion outside a diagram scene.",
      "Cue 1 needs a supported target shape.",
    ]);
  });

  it("reports missing motion values and out-of-range values before publish", () => {
    expect(diagnoseSceneTimeline({ sceneType: "diagram", durationMs: 5000, visual: { items: ["A"], steps: [] }, timeline: [
      { atMs: 100, action: "move_item", targetIndex: 0 },
      { atMs: 800, action: "scale_item", targetIndex: 0, scale: 8 },
      { atMs: 1500, action: "fade_item", targetIndex: 0, opacity: -0.2 },
      { atMs: 2200, action: "rotate_item", targetIndex: 0 },
    ] })).toEqual([
      "Cue 1 needs an X or Y offset.",
      "Cue 2 has a scale outside the supported 0.1–4 range.",
      "Cue 3 has an opacity outside the supported 0–1 range.",
      "Cue 4 needs a rotation value.",
    ]);
  });


  it("reports properties that are not supported by the selected action", () => {
    expect(diagnoseSceneTimeline({ sceneType: "diagram", durationMs: 5000, visual: { items: ["A"], steps: [] }, timeline: [
      { atMs: 500, action: "reveal_item", targetIndex: 0, x: 20 },
      { atMs: 1200, action: "move_item", targetIndex: 0, x: 40, opacity: 0.5 },
      { atMs: 2000, action: "pulse_item", targetIndex: 0, scale: 1.5 },
    ] })).toEqual([
      "Cue 1 uses x which is not supported by reveal_item.",
      "Cue 2 uses opacity which is not supported by move_item.",
      "Cue 3 uses scale which is not supported by pulse_item.",
    ]);
  });

  it("allows the properties supported by camera and morph actions", () => {
    expect(diagnoseSceneTimeline({ sceneType: "diagram", durationMs: 5000, visual: { items: ["A"], steps: [] }, timeline: [
      { atMs: 500, action: "camera_transform", x: 20, y: -10, scale: 1.5 },
      { atMs: 1800, action: "morph_item", targetIndex: 0, shape: "pill" },
    ] })).toEqual([]);
  });

  it("reports unsupported cue durations", () => {
    expect(diagnoseSceneTimeline({ sceneType: "diagram", durationMs: 5000, visual: { items: ["A"], steps: [] }, timeline: [{ atMs: 100, action: "highlight_item", targetIndex: 0, durationMs: 0 }] })).toEqual(["Cue 1 has a duration outside the supported 100–10000 ms range."]);
  });
});

describe("camera timeline diagnostics", () => {
  it("accepts valid diagram camera transforms and reports missing values", () => {
    expect(diagnoseSceneTimeline({ sceneType: "diagram", durationMs: 5000, visual: { items: ["A", "B"], steps: [] }, timeline: [{ atMs: 700, action: "camera_transform", x: 40, scale: 1.4 }] })).toEqual([]);
    expect(diagnoseSceneTimeline({ sceneType: "diagram", durationMs: 5000, visual: { items: ["A", "B"], steps: [] }, timeline: [{ atMs: 700, action: "camera_transform" }] })).toEqual(["Cue 1 needs an X offset, Y offset, or zoom value."]);
  });
  it("rejects camera transforms outside diagrams, item targets and unsafe zoom", () => {
    expect(diagnoseSceneTimeline({ sceneType: "text_reveal", durationMs: 5000, visual: { items: ["A"], steps: [] }, timeline: [{ atMs: 700, action: "camera_transform", scale: 1.2 }] })).toEqual(["Cue 1 uses camera motion outside a diagram scene."]);
    expect(diagnoseSceneTimeline({ sceneType: "diagram", durationMs: 5000, visual: { items: ["A"], steps: [] }, timeline: [{ atMs: 700, action: "camera_transform", targetIndex: 0, scale: 1.2 }] })).toEqual(["Cue 1 must not target an individual diagram item."]);
    expect(diagnoseSceneTimeline({ sceneType: "diagram", durationMs: 5000, visual: { items: ["A"], steps: [] }, timeline: [{ atMs: 700, action: "camera_transform", scale: 3.5 }] })).toEqual(["Cue 1 has a camera zoom outside the supported 0.5–3 range."]);
  });
});
