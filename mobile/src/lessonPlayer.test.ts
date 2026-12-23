import { describe, expect, it } from "vitest";
import { resumeLessonIndex, canAdvanceLessonScene, clampSceneIndex, clampSceneTime, formatLessonTime, getElapsedBeforeScene, getLessonDurationMs, getLessonNarrationPath, getLessonPositionAtTime, getLessonPositionRespectingCheckpoints, getSceneAnimationState, getActiveLessonCaption, getNextLessonPlaybackRate, getNarrationTimelineMs, shouldUseNarrationClock, type LessonScene, type LessonStoryboard, type PublishedLesson } from "./lessonPlayer";

const storyboard: LessonStoryboard = {
  scenes: [
    { sceneType: "title_card", title: "Start", narration: "Welcome to this lesson.", onScreenText: "", durationMs: 3000, visual: { label: "", items: [], connections: [], equation: "", steps: [] } },
    { sceneType: "text_reveal", title: "Core idea", narration: "This explains the central idea.", onScreenText: "Core idea", durationMs: 4500, visual: { label: "", items: [], connections: [], equation: "", steps: [] } },
    { sceneType: "checkpoint", title: "Check", narration: "Recall what you learned here.", onScreenText: "", durationMs: 2500, visual: { label: "", items: [], connections: [], equation: "", steps: [] } },
  ],
};

describe("lesson player timeline helpers", () => {
  it("uses the loaded narration clock while paused or buffering and clamps it to the scene", () => {
    expect(getNarrationTimelineMs(true, true, 2.25, 900, 5000)).toBe(2250);
    expect(getNarrationTimelineMs(true, true, 9, 900, 5000)).toBe(5000);
    expect(getNarrationTimelineMs(true, true, Number.NaN, 900, 5000)).toBe(900);
    expect(getNarrationTimelineMs(false, true, 2.25, 900, 5000)).toBe(900);
    expect(getNarrationTimelineMs(true, false, 2.25, 900, 5000)).toBe(900);
  });

  it("keeps the narration clock authoritative while loaded audio is paused or buffering", () => {
    expect(shouldUseNarrationClock(true, true)).toBe(true);
    expect(shouldUseNarrationClock(false, true)).toBe(false);
    expect(shouldUseNarrationClock(true, false)).toBe(false);
    expect(shouldUseNarrationClock(false, false)).toBe(false);
  });
  it("selects timed caption cues and preserves narration fallback for legacy scenes", () => {
    const scene = { ...storyboard.scenes[0], captions: [
      { startMs: 0, endMs: 1200, text: "First cue" },
      { startMs: 1200, endMs: 2400, text: "Second cue" },
    ] };
    expect(getActiveLessonCaption(scene, 0)).toBe("First cue");
    expect(getActiveLessonCaption(scene, 1199)).toBe("First cue");
    expect(getActiveLessonCaption(scene, 1200)).toBe("Second cue");
    expect(getActiveLessonCaption(scene, 2400)).toBe("");
    expect(getActiveLessonCaption({ ...storyboard.scenes[0], captions: undefined }, 500)).toBe("Welcome to this lesson.");
  });

  it("cycles supported narration playback rates and recovers from an unknown rate", () => {
    expect(getNextLessonPlaybackRate(1)).toBe(1.25);
    expect(getNextLessonPlaybackRate(1.25)).toBe(1.5);
    expect(getNextLessonPlaybackRate(1.5)).toBe(0.75);
    expect(getNextLessonPlaybackRate(0.75)).toBe(1);
    expect(getNextLessonPlaybackRate(2)).toBe(0.75);
  });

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

  it("maps lesson-wide seek positions to the correct scene and local time", () => {
    expect(getLessonPositionAtTime(storyboard, 0)).toEqual({ sceneIndex: 0, sceneTimeMs: 0 });
    expect(getLessonPositionAtTime(storyboard, 4200)).toEqual({ sceneIndex: 1, sceneTimeMs: 1200 });
    expect(getLessonPositionAtTime(storyboard, 7500)).toEqual({ sceneIndex: 2, sceneTimeMs: 0 });
    expect(getLessonPositionAtTime(storyboard, 20000)).toEqual({ sceneIndex: 2, sceneTimeMs: 2500 });
    expect(getLessonPositionAtTime(storyboard, Number.NaN)).toEqual({ sceneIndex: 0, sceneTimeMs: 0 });
  });

  it("clamps seek positions to the current scene and handles invalid values", () => {
    expect(clampSceneTime(12000, 10000)).toBe(10000);
    expect(clampSceneTime(-500, 10000)).toBe(0);
    expect(clampSceneTime(4200, 10000)).toBe(4200);
    expect(clampSceneTime(Number.NaN, 10000)).toBe(0);
    expect(clampSceneTime(1000, -10)).toBe(0);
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
    expect(getSceneAnimationState(animated, 1500).itemMotion[1]).toEqual({ x: 50, y: 20, scale: 1.5, rotationDeg: 45, opacity: 0.75, borderRadius: 12, pulseScale: 1 });
    expect(getSceneAnimationState(animated, 0, true).itemMotion[1]).toEqual({ x: 100, y: 40, scale: 2, rotationDeg: 90, opacity: 1, borderRadius: 12, pulseScale: 1 });
  });

});

describe("published lesson narration paths", () => {
  const lesson: PublishedLesson = {
    id: "lesson_abc",
    title: "Stacks",
    subject: "CSE",
    topic: "Data Structures",
    script: { title: "Stacks", learningObjectives: [], sections: [], keyTakeaways: [], groundingNotes: [] },
    storyboard,
    package: {
      versionId: "version_2",
      audioAssets: [{ assetId: "audio_scene_2", sceneId: "scene_2", mimeType: "audio/wav", sha256: "a".repeat(64) }],
    },
  };

  it("resolves narration to the immutable object for the matching scene", () => {
    expect(getLessonNarrationPath(lesson, 1)).toBe("/lessons/lesson_abc/versions/version_2/objects/audio_scene_2");
  });

  it("keeps legacy narration delivery when a package has no matching audio asset", () => {
    expect(getLessonNarrationPath(lesson, 0)).toBe("/lessons/lesson_abc/scenes/0/audio");
    expect(getLessonNarrationPath({ ...lesson, package: undefined }, 1)).toBe("/lessons/lesson_abc/scenes/1/audio");
  });
});

describe("lesson checkpoint navigation", () => {
  it("allows navigation without a checkpoint interaction", () => {
    expect(canAdvanceLessonScene(true, null, true)).toBe(true);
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


describe("mobile checkpoint-aware lesson seeking", () => {
  const interactiveStoryboard: LessonStoryboard = {
    scenes: [
      storyboard.scenes[0],
      { ...storyboard.scenes[1], interaction: { type: "single_choice", prompt: "Choose", options: ["A", "B"], explanation: "A" } },
      { ...storyboard.scenes[2], sceneType: "text_reveal" },
      { ...storyboard.scenes[2], interaction: { type: "multiple_choice", prompt: "Choose", options: ["A", "B"], explanation: "B" } },
    ],
  };

  it("blocks forward seeking at the first unanswered interaction even when its scene type is not checkpoint", () => {
    expect(resumeLessonIndex(interactiveStoryboard, 3, new Set())).toBe(1);
    expect(resumeLessonIndex(interactiveStoryboard, 3, new Set([1]))).toBe(3);
    expect(getLessonPositionRespectingCheckpoints(interactiveStoryboard, 9000, 0, new Set()))
      .toEqual({ sceneIndex: 1, sceneTimeMs: 0 });
  });

  it("continues to the next unanswered interaction after earlier checkpoints are completed", () => {
    expect(getLessonPositionRespectingCheckpoints(interactiveStoryboard, 12000, 0, new Set([1])))
      .toEqual({ sceneIndex: 3, sceneTimeMs: 0 });
  });

  it("allows seeking beyond all completed interactions and seeking backward", () => {
    expect(getLessonPositionRespectingCheckpoints(interactiveStoryboard, 12000, 0, new Set([1, 3])))
      .toEqual({ sceneIndex: 3, sceneTimeMs: 2000 });
    expect(getLessonPositionRespectingCheckpoints(interactiveStoryboard, 1000, 2, new Set()))
      .toEqual({ sceneIndex: 0, sceneTimeMs: 1000 });
  });
});
