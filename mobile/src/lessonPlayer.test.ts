import { describe, expect, it } from "vitest";
import { canAdvanceLessonScene, clampSceneIndex, formatLessonTime, getElapsedBeforeScene, getLessonDurationMs, getSceneAnimationState, type LessonScene, type LessonStoryboard } from "./lessonPlayer";

const storyboard: LessonStoryboard = {
  scenes: [
    { sceneType: "title_card", title: "Start", narration: "Welcome to this lesson.", onScreenText: "", durationMs: 3000, visual: { label: "", items: [], connections: [], equation: "", steps: [] } },
    { sceneType: "text_reveal", title: "Core idea", narration: "This explains the central idea.", onScreenText: "Core idea", durationMs: 4500, visual: { label: "", items: [], connections: [], equation: "", steps: [] } },
    { sceneType: "checkpoint", title: "Check", narration: "Recall what you learned here.", onScreenText: "", durationMs: 2500, visual: { label: "", items: [], connections: [], equation: "", steps: [] } },
  ],
};

describe("lesson player timeline helpers", () => {
  it("clamps indexes into the available scene range", () => {
    expect(clampSceneIndex(-2, 3)).toBe(0);
    expect(clampSceneIndex(1.8, 3)).toBe(1);
    expect(clampSceneIndex(99, 3)).toBe(2);
    expect(clampSceneIndex(1, 0)).toBe(0);
  });

  it("calculates total and preceding scene time", () => {
    expect(getLessonDurationMs(storyboard)).toBe(10000);
    expect(getElapsedBeforeScene(storyboard, 2)).toBe(7500);
    expect(getElapsedBeforeScene(storyboard, 100)).toBe(7500);
  });

  it("formats time as minutes and seconds", () => {
    expect(formatLessonTime(0)).toBe("0:00");
    expect(formatLessonTime(65000)).toBe("1:05");
    expect(formatLessonTime(-5000)).toBe("0:00");
  });
  it("interpolates item motion deterministically and settles to final values for reduced motion", () => {
    const animated: LessonScene = {
      sceneType: "diagram", title: "Motion", narration: "Watch this node move across the diagram.",
      onScreenText: "", durationMs: 5000,
      visual: { label: "", items: ["A", "B"], connections: [], equation: "", steps: [] },
      timeline: [
        { atMs: 1000, action: "move_item", targetIndex: 1, x: 100, y: 40, durationMs: 1000 },
        { atMs: 1000, action: "scale_item", targetIndex: 1, scale: 2, durationMs: 1000 },
        { atMs: 1000, action: "rotate_item", targetIndex: 1, rotationDeg: 90, durationMs: 1000 },
        { atMs: 1000, action: "fade_item", targetIndex: 1, opacity: 0.5, durationMs: 1000 },
      ],
    };
    expect(getSceneAnimationState(animated, 1500).itemMotion[1]).toEqual({ x: 50, y: 20, scale: 1.5, rotationDeg: 45, opacity: 0.75 });
    expect(getSceneAnimationState(animated, 0, true).itemMotion[1]).toEqual({ x: 100, y: 40, scale: 2, rotationDeg: 90, opacity: 1 });
  });

});

describe("lesson checkpoint navigation", () => {
  it("allows navigation without a checkpoint interaction", () => {
    expect(canAdvanceLessonScene(false, null)).toBe(true);
  });

  it("blocks navigation before an answer and while a retry remains", () => {
    expect(canAdvanceLessonScene(true, null)).toBe(false);
    expect(canAdvanceLessonScene(true, { correct: false, canRetry: true })).toBe(false);
  });

  it("allows navigation after a correct answer or exhausted retries", () => {
    expect(canAdvanceLessonScene(true, { correct: true, canRetry: false })).toBe(true);
    expect(canAdvanceLessonScene(true, { correct: false, canRetry: false })).toBe(true);
  });
});
