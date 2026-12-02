import { describe, expect, it } from "vitest";
import { LessonSceneSchema, LessonScriptSchema, LessonStoryboardSchema } from "./lessonGeneration.js";

describe("static lesson content contracts", () => {
  it("accepts a script with objectives, sections and takeaways", () => {
    const script = {
      title: "Stack basics",
      learningObjectives: ["Explain LIFO", "Trace push and pop"],
      sections: [
        { heading: "Meaning", explanation: "A stack stores items using last in first out order.", example: "A stack of plates.", teacherCue: "" },
        { heading: "Operations", explanation: "Push adds to the top and pop removes from the top.", example: "Push A then B; pop returns B.", teacherCue: "" },
      ],
      keyTakeaways: ["Stack follows LIFO", "Push and pop operate at the top"],
      groundingNotes: [],
    };
    expect(LessonScriptSchema.parse(script)).toEqual(script);
  });

  it("rejects unsafe or unsupported scene types and malformed diagrams", () => {
    const base = { title: "A diagram", narration: "Explain how these two parts connect.", onScreenText: "", durationMs: 6000, visual: { label: "", items: ["A"], connections: [], equation: "", steps: [] } };
    expect(LessonStoryboardSchema.safeParse({ scenes: [{ ...base, sceneType: "script" }] }).success).toBe(false);
    expect(LessonStoryboardSchema.safeParse({ scenes: Array.from({ length: 3 }, () => ({ ...base, sceneType: "diagram" })) }).success).toBe(false);
  });
  it("rejects timeline actions whose duration extends beyond the scene", () => {
    const scene = {
      sceneType: "diagram",
      title: "Cue boundary",
      narration: "Watch the final animation cue finish before the scene ends.",
      onScreenText: "",
      durationMs: 5000,
      visual: { label: "", items: ["A", "B"], connections: [], equation: "", steps: [] },
      timeline: [{ atMs: 4600, action: "move_item", targetIndex: 1, x: 40, durationMs: 600 }],
    };
    expect(LessonSceneSchema.safeParse(scene).success).toBe(false);
    expect(LessonSceneSchema.safeParse({
      ...scene,
      timeline: [{ atMs: 4400, action: "move_item", targetIndex: 1, x: 40, durationMs: 600 }],
    }).success).toBe(true);
  });

  it("rejects out-of-order cues while allowing simultaneous independent cues", () => {
    const scene = {
      sceneType: "diagram", title: "Cue order", narration: "Follow the diagram changes in timeline order.", onScreenText: "", durationMs: 5000,
      visual: { label: "", items: ["A", "B"], connections: [], equation: "", steps: [] },
      timeline: [
        { atMs: 900, action: "reveal_item", targetIndex: 1 },
        { atMs: 400, action: "reveal_item", targetIndex: 0 },
      ],
    };
    expect(LessonSceneSchema.safeParse(scene).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [
      { atMs: 400, action: "reveal_item", targetIndex: 0 },
      { atMs: 400, action: "reveal_item", targetIndex: 1 },
    ] }).success).toBe(true);
  });

  it("rejects overlapping cues for the same animated property but allows independent properties", () => {
    const scene = {
      sceneType: "diagram", title: "Overlapping motion", narration: "Watch the node move and resize independently.", onScreenText: "", durationMs: 6000,
      visual: { label: "", items: ["A", "B"], connections: [], equation: "", steps: [] },
      timeline: [
        { atMs: 500, action: "move_item", targetIndex: 1, x: 100, durationMs: 1200 },
        { atMs: 1000, action: "move_item", targetIndex: 1, x: 200, durationMs: 600 },
      ],
    };
    expect(LessonSceneSchema.safeParse(scene).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [
      { atMs: 500, action: "move_item", targetIndex: 1, x: 100, durationMs: 1200 },
      { atMs: 1000, action: "move_item", targetIndex: 1, y: 80, durationMs: 600 },
    ] }).success).toBe(true);
  });

  it("validates diagram motion actions and rejects missing motion values", () => {
    const base = {
      sceneType: "diagram",
      title: "Move the node",
      narration: "Watch the node move, resize and rotate in the diagram.",
      onScreenText: "",
      durationMs: 8000,
      visual: { label: "Motion", items: ["A", "B"], connections: [], equation: "", steps: [] },
      timeline: [
        { atMs: 500, action: "move_item", targetIndex: 1, x: 120, y: -24, durationMs: 1000, easing: "ease_out" },
        { atMs: 1800, action: "scale_item", targetIndex: 1, scale: 1.5, durationMs: 700 },
        { atMs: 2800, action: "rotate_item", targetIndex: 1, rotationDeg: 90, durationMs: 700 },
        { atMs: 3800, action: "fade_item", targetIndex: 1, opacity: 0.4, durationMs: 500 },
      ],
    };
    expect(LessonSceneSchema.safeParse(base).success).toBe(true);
    expect(LessonSceneSchema.safeParse({ ...base, timeline: [{ atMs: 500, action: "scale_item", targetIndex: 1 }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...base, timeline: [{ atMs: 500, action: "move_item", targetIndex: 9, x: 10 }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...base, timeline: [{ atMs: 500, action: "move_item", targetIndex: 1, x: 10, easing: "bounce" }] }).success).toBe(false);
  });

  it("rejects animation properties that do not belong to the selected action", () => {
    const scene = {
      sceneType: "diagram", title: "Action properties", narration: "Each timeline action accepts only its own animation properties.", onScreenText: "", durationMs: 5000,
      visual: { items: ["A", "B"], connections: [], equation: "", steps: [] },
    };
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 500, action: "reveal_item", targetIndex: 0, x: 20 }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 500, action: "move_item", targetIndex: 0, opacity: 0.5, x: 20 }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 500, action: "pulse_item", targetIndex: 0, scale: 1.5 }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 500, action: "camera_transform", x: 20, scale: 1.5 }] }).success).toBe(true);
  });

  it("validates connection reveal/highlight timeline targets", () => {
    const scene = {
      sceneType: "diagram", title: "Connections", narration: "Follow the directed connection between the nodes.", onScreenText: "", durationMs: 5000,
      visual: { items: ["A", "B"], connections: [{ from: "A", to: "B", label: "next" }], equation: "", steps: [] },
      timeline: [
        { atMs: 500, action: "reveal_connection", targetIndex: 0 },
        { atMs: 1800, action: "highlight_connection", targetIndex: 0, durationMs: 900 },
      ],
    };
    expect(LessonSceneSchema.safeParse(scene).success).toBe(true);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 500, action: "reveal_connection", targetIndex: 1 }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 500, action: "highlight_connection" }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, sceneType: "text_reveal" }).success).toBe(false);
  });

  it("validates timed item pulse targets and diagram-only usage", () => {
    const scene = {
      sceneType: "diagram", title: "Pulse", narration: "Watch the active node pulse to draw attention.", onScreenText: "", durationMs: 5000,
      visual: { label: "", items: ["A", "B"], connections: [], equation: "", steps: [] },
      timeline: [{ atMs: 700, action: "pulse_item", targetIndex: 1, durationMs: 1200 }],
    };
    expect(LessonSceneSchema.safeParse(scene).success).toBe(true);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 700, action: "pulse_item" }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 700, action: "pulse_item", targetIndex: 2 }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, sceneType: "step_sequence" }).success).toBe(false);
  });

  it("validates step highlight targets and rejects missing or out-of-range targets", () => {
    const scene = {
      sceneType: "step_sequence", title: "Step cues", narration: "Follow the steps and focus on the active one.", onScreenText: "", durationMs: 5000,
      visual: { label: "", items: [], connections: [], equation: "", steps: ["Read", "Apply"] },
      timeline: [{ atMs: 700, action: "highlight_step", targetIndex: 1, durationMs: 800 }],
    };
    expect(LessonSceneSchema.safeParse(scene).success).toBe(true);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 700, action: "highlight_step" }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 700, action: "highlight_step", targetIndex: 2 }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, sceneType: "diagram" }).success).toBe(false);
  });

  it("validates ordered timed captions and rejects overlaps or out-of-scene cues", () => {
    const scene = { sceneType: "title_card", title: "Captions", narration: "Follow the timed words on screen.", onScreenText: "", durationMs: 5000, visual: {}, captions: [
      { startMs: 0, endMs: 1800, text: "A pointer stores an address." },
      { startMs: 1800, endMs: 4200, text: "Dereferencing reads the value." },
    ] };
    expect(LessonSceneSchema.safeParse(scene).success).toBe(true);
    expect(LessonSceneSchema.safeParse({ ...scene, captions: [{ startMs: 0, endMs: 2500, text: "First" }, { startMs: 2000, endMs: 3000, text: "Overlap" }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, captions: [{ startMs: 4500, endMs: 5200, text: "Too late" }] }).success).toBe(false);
  });

  it("accepts interactive checkpoints and rejects interactions on explanatory scenes", () => {
    const interaction = {
      type: "single_choice",
      prompt: "Which item leaves a stack first?",
      options: ["First inserted", "Last inserted", "Smallest item"],
      correctOptionIndices: [1],
      explanation: "A stack follows last in, first out order.",
      hint: "Think about the most recent push.",
    };
    const checkpoint = {
      sceneType: "checkpoint", title: "Quick recall",
      narration: "Answer the question before continuing.",
      onScreenText: "Check your understanding", durationMs: 5000,
      visual: {}, interaction,
    };
    expect(LessonSceneSchema.safeParse(checkpoint).success).toBe(true);
    expect(LessonSceneSchema.safeParse({ ...checkpoint, sceneType: "text_reveal" }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...checkpoint, interaction: { ...interaction, correctOptionIndices: [9] } }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...checkpoint, interaction: {
      ...interaction, type: "matching", matchingPrompts: ["Push", "Pop"],
      options: ["Add item", "Remove top"], correctOptionIndices: [0, 1],
    } }).success).toBe(true);
    expect(LessonSceneSchema.safeParse({ ...checkpoint, interaction: {
      ...interaction, type: "matching", matchingPrompts: ["Push", "Pop"],
      options: ["Add item", "Remove top"], correctOptionIndices: [0, 0],
    } }).success).toBe(false);
  });
  it("validates diagram shape morph actions and requires a supported target shape", () => {
    const scene = {
      sceneType: "diagram", title: "Morph", narration: "Watch the node change shape over time.", onScreenText: "Shape morph", durationMs: 5000,
      visual: { items: ["A", "B"], connections: [], equation: "", steps: [] },
      timeline: [{ atMs: 500, action: "morph_item", targetIndex: 0, shape: "pill", durationMs: 900, easing: "ease_in_out" }],
    };
    expect(LessonSceneSchema.safeParse(scene).success).toBe(true);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 500, action: "morph_item", targetIndex: 0 }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 500, action: "morph_item", targetIndex: 0, shape: "star" }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 500, action: "morph_item", targetIndex: 2, shape: "pill" }] }).success).toBe(false);
  });
  it("validates diagram camera transforms without item targets", () => {
    const scene = {
      sceneType: "diagram", title: "Camera", narration: "Zoom and pan across the diagram to follow the data flow.", onScreenText: "", durationMs: 5000,
      visual: { label: "Camera", items: ["A", "B"], connections: [], equation: "", steps: [] },
      timeline: [{ atMs: 500, action: "camera_transform", x: 120, y: -40, scale: 1.8, durationMs: 1000, easing: "ease_in_out" }],
    };
    expect(LessonSceneSchema.safeParse(scene).success).toBe(true);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 500, action: "camera_transform" }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 500, action: "camera_transform", targetIndex: 0, scale: 1.2 }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, timeline: [{ atMs: 500, action: "camera_transform", scale: 4 }] }).success).toBe(false);
    expect(LessonSceneSchema.safeParse({ ...scene, sceneType: "text_reveal" }).success).toBe(false);
  });

});
