import { describe, expect, it } from "vitest";
import { getSceneAnimationState, type LessonScene } from "./lessonPlayer";

const animatedScene: LessonScene = {
  sceneType: "diagram", title: "Queue", narration: "Items enter and leave in order.", onScreenText: "",
  durationMs: 7000,
  visual: { label: "Queue", items: ["front", "rear"], connections: [], equation: "", steps: ["enqueue", "dequeue"] },
  timeline: [
    { atMs: 1000, action: "reveal_item", targetIndex: 1 },
    { atMs: 2000, action: "highlight_item", targetIndex: 1, durationMs: 1000 },
    { atMs: 3000, action: "reveal_step", targetIndex: 0 },
    { atMs: 4000, action: "highlight_step", targetIndex: 1, durationMs: 900 },
    { atMs: 5000, action: "pulse_item", targetIndex: 0, durationMs: 1200 },
  ],
};

describe("mobile scene animation timeline", () => {
  it("matches the declarative reveal and highlight rules", () => {
    expect(getSceneAnimationState(animatedScene, 999).visibleItems.has(1)).toBe(false);
    expect(getSceneAnimationState(animatedScene, 1000).visibleItems.has(1)).toBe(true);
    expect(getSceneAnimationState(animatedScene, 2500).highlightedItems.has(1)).toBe(true);
    expect(getSceneAnimationState(animatedScene, 3200).highlightedItems.has(1)).toBe(false);
    expect(getSceneAnimationState(animatedScene, 3000).visibleSteps.has(0)).toBe(true);
    expect(getSceneAnimationState(animatedScene, 3999).highlightedSteps.has(1)).toBe(false);
    expect(getSceneAnimationState(animatedScene, 4000).highlightedSteps.has(1)).toBe(true);
    expect(getSceneAnimationState(animatedScene, 4900).highlightedSteps.has(1)).toBe(false);
  });

  it("pulses diagram items on the deterministic scene clock", () => {
    expect(getSceneAnimationState(animatedScene, 5000).itemMotion[0].pulseScale).toBe(1);
    expect(getSceneAnimationState(animatedScene, 5300).itemMotion[0].pulseScale).toBeCloseTo(1.12);
    expect(getSceneAnimationState(animatedScene, 5600).itemMotion[0].pulseScale).toBeCloseTo(1);
    expect(getSceneAnimationState(animatedScene, 5900).itemMotion[0].pulseScale).toBeCloseTo(0.88);
    expect(getSceneAnimationState(animatedScene, 6200).itemMotion[0].pulseScale).toBe(1);
  });

  it("uses easing curves and chains keyframes from the previous target", () => {
    const scene: LessonScene = {
      ...animatedScene,
      timeline: [
        { atMs: 0, action: "move_item", targetIndex: 0, x: 100, durationMs: 1000, easing: "ease_in" },
        { atMs: 1000, action: "move_item", targetIndex: 0, x: 200, durationMs: 1000, easing: "ease_out" },
      ],
    };
    expect(getSceneAnimationState(scene, 500).itemMotion[0].x).toBe(25);
    expect(getSceneAnimationState(scene, 1500).itemMotion[0].x).toBe(175);
  });

  it("renders all content in reduced motion and for legacy scenes", () => {
    expect(getSceneAnimationState(animatedScene, 0, true).visibleItems.size).toBe(2);
    expect(getSceneAnimationState(animatedScene, 0, true).highlightedSteps.size).toBe(0);
    expect(getSceneAnimationState({ ...animatedScene, timeline: [] }, 0).visibleSteps.size).toBe(2);
  });
});


describe("mobile diagram connection timeline actions", () => {
  const connectionScene: LessonScene = {
    sceneType: "diagram", title: "Connections", narration: "Follow the directed connection.", onScreenText: "", durationMs: 4000,
    visual: { label: "", items: ["A", "B"], connections: [{ from: "A", to: "B", label: "" }], equation: "", steps: [] },
    timeline: [
      { atMs: 800, action: "reveal_connection", targetIndex: 0 },
      { atMs: 1800, action: "highlight_connection", targetIndex: 0, durationMs: 1000 },
    ],
  };
  it("reveals and highlights diagram connections on the shared scene clock", () => {
    expect(getSceneAnimationState(connectionScene, 799).visibleConnections.has(0)).toBe(false);
    expect(getSceneAnimationState(connectionScene, 800).visibleConnections.has(0)).toBe(true);
    expect(getSceneAnimationState(connectionScene, 2000).highlightedConnections.has(0)).toBe(true);
    expect(getSceneAnimationState(connectionScene, 2800).highlightedConnections.has(0)).toBe(false);
  });
});


describe("lesson diagram shape morphing", () => {
  it("interpolates the target shape using the deterministic scene clock", () => {
    const scene: LessonScene = {
      sceneType: "diagram", title: "Morph", narration: "A node changes shape.", onScreenText: "", durationMs: 3000,
      visual: { label: "", items: ["A", "B"], connections: [], equation: "", steps: [] },
      timeline: [{ atMs: 500, action: "morph_item", targetIndex: 0, shape: "pill", durationMs: 1000 }],
    };
    expect(getSceneAnimationState(scene, 1000).itemMotion[0].borderRadius).toBe(505.5);
    expect(getSceneAnimationState(scene, 1800).itemMotion[0].borderRadius).toBe(999);
    expect(getSceneAnimationState(scene, 0, true).itemMotion[0].borderRadius).toBe(999);
  });
});

 
describe("mobile diagram camera timeline transforms", () => {
  const cameraScene: LessonScene = {
    sceneType: "diagram", title: "Camera", narration: "Follow the data flow across the diagram.", onScreenText: "", durationMs: 4000,
    visual: { label: "Camera", items: ["A", "B"], connections: [], equation: "", steps: [] },
    timeline: [{ atMs: 1000, action: "camera_transform", x: 120, y: -40, scale: 1.8, durationMs: 1000, easing: "linear" }],
  };
  it("interpolates and holds camera transforms deterministically", () => {
    expect(getSceneAnimationState(cameraScene, 1500).camera).toEqual({ x: 60, y: -20, scale: 1.4 });
    expect(getSceneAnimationState(cameraScene, 2200).camera).toEqual({ x: 120, y: -40, scale: 1.8 });
  });
  it("disables camera motion for reduced-motion playback", () => {
    expect(getSceneAnimationState(cameraScene, 0, true).camera).toEqual({ x: 0, y: 0, scale: 1 });
  });
});
