import { describe, expect, it } from "vitest";
import {
  addLessonScene,
  duplicateLessonScene,
  moveLessonScene,
  removeLessonScene,
  MAX_LESSON_SCENES,
} from "./lessonSceneEditor";

type TestScene = { sceneType: string; title: string; narration: string; onScreenText: string; durationMs: number; visual?: { items?: string[]; steps?: string[] } };
const scenes: TestScene[] = [
  { sceneType: "title_card", title: "Intro", narration: "Start", onScreenText: "Intro", durationMs: 3000 },
  { sceneType: "diagram", title: "Visual", narration: "Explain", onScreenText: "Diagram", durationMs: 4000, visual: { items: ["A"] } },
  { sceneType: "step_sequence", title: "Steps", narration: "Trace", onScreenText: "Steps", durationMs: 5000, visual: { steps: ["One", "Two"] } },
  { sceneType: "checkpoint", title: "Review", narration: "Answer", onScreenText: "Question", durationMs: 4000 },
];

describe("lesson scene authoring operations", () => {
  it("inserts a new diagram before the required final checkpoint", () => {
    const added = addLessonScene(scenes, { sceneType: "diagram", title: "New", narration: "", onScreenText: "New", durationMs: 5000 });
    expect(added.map(scene => scene.title)).toEqual(["Intro", "Visual", "Steps", "New", "Review"]);
    expect(added[added.length - 1]?.sceneType).toBe("checkpoint");
  });

  it("duplicates nested scene data without mutating the original", () => {
    const duplicated = duplicateLessonScene(scenes, 1);
    expect(duplicated[2]).toEqual(scenes[1]);
    expect(duplicated[2]).not.toBe(scenes[1]);
    expect(duplicated[2].visual).not.toBe(scenes[1].visual);
    duplicated[2].visual!.items![0] = "Changed";
    expect(scenes[1].visual?.items?.[0]).toBe("A");
  });

  it("reorders scenes while keeping the final checkpoint pinned", () => {
    const moved = moveLessonScene(scenes, 0, 1);
    expect(moved.map(scene => scene.title)).toEqual(["Visual", "Intro", "Steps", "Review"]);
    expect(moveLessonScene(scenes, 3, -1)).toBe(scenes);
    expect(moveLessonScene(scenes, 0, -1)).toBe(scenes);
  });

  it("duplicates the final checkpoint before the pinned final checkpoint", () => {
    const duplicated = duplicateLessonScene(scenes, scenes.length - 1);
    expect(duplicated[duplicated.length - 1].title).toBe("Review");
    expect(duplicated[duplicated.length - 2].title).toBe("Review");
  });

  it("refuses to remove the final checkpoint", () => {
    expect(() => removeLessonScene(scenes, 3)).toThrow(/final checkpoint/i);
  });

  it("refuses to remove the only diagram or step-sequence scene", () => {
    const onlyVisual = [scenes[0], scenes[0], scenes[0], scenes[1], scenes[3]];
    expect(() => removeLessonScene(onlyVisual, 3)).toThrow(/at least one diagram/i);
  });

  it("enforces the minimum scene count and maximum scene count", () => {
    expect(() => removeLessonScene(scenes.slice(0, 3), 0)).toThrow(/at least 3 scenes/i);
    const maxed = Array.from({ length: MAX_LESSON_SCENES }, (_, index) => ({ ...scenes[index % scenes.length], title: String(index) }));
    expect(() => addLessonScene(maxed, scenes[1])).toThrow(/at most 24/i);
    expect(() => duplicateLessonScene(maxed, 0)).toThrow(/at most 24/i);
  });

  it("rejects invalid duplicate and remove indexes", () => {
    expect(() => duplicateLessonScene(scenes, 99)).toThrow(/out of range/i);
    expect(() => removeLessonScene(scenes, -1)).toThrow(/out of range/i);
  });
});
