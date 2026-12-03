import { describe, expect, it } from "vitest";
import { completedLessonCheckpointSceneIds, mergeAnimatedLessonProgress } from "./lessonCatalogRoutes.js";

describe("animated lesson progress", () => {
  const now = new Date("2026-12-02T12:00:00.000Z");

  it("creates version-local progress at the first visited scene", () => {
    expect(mergeAnimatedLessonProgress(null, 0, 4, now)).toEqual({
      currentSceneIndex: 0,
      furthestSceneIndex: 0,
      completedAt: null,
    });
  });

  it("keeps the furthest scene monotonic when a student revisits an earlier scene", () => {
    expect(mergeAnimatedLessonProgress({ furthestSceneIndex: 3, completedAt: null }, 1, 4, now)).toEqual({
      currentSceneIndex: 1,
      furthestSceneIndex: 3,
      completedAt: null,
    });
  });

  it("marks completion only when the final published scene is visited", () => {
    expect(mergeAnimatedLessonProgress({ furthestSceneIndex: 2, completedAt: null }, 3, 4, now).completedAt).toEqual(now);
  });

  it("preserves the original completion timestamp on later visits", () => {
    const completedAt = new Date("2026-12-01T10:00:00.000Z");
    expect(mergeAnimatedLessonProgress({ furthestSceneIndex: 3, completedAt }, 0, 4, now).completedAt).toEqual(completedAt);
  });
});


describe("server-owned lesson checkpoint completion", () => {
  it("returns only distinct scene IDs for resolved attempts, including exhausted retries", () => {
    expect(completedLessonCheckpointSceneIds([
      { sceneId: "scene_2", resolved: true },
      { sceneId: "scene_2", resolved: true },
      { sceneId: "scene_3", resolved: false },
      { sceneId: "scene_4", resolved: true },
    ])).toEqual(["scene_2", "scene_4"]);
  });
});
