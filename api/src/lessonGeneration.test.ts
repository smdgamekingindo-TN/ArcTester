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
  });
});
