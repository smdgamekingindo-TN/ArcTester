import { describe, expect, it } from "vitest";
import { getLessonPositionAtTime, getLessonPositionRespectingCheckpoints, getSceneAnimationState, type AnimatedScene } from "./lessonAnimation";

const scene: AnimatedScene = {
  durationMs: 8000,
  visual: { items: ["A", "B"], steps: ["Push A", "Push B"] },
  timeline: [
    { atMs: 1000, action: "reveal_item", targetIndex: 1 },
    { atMs: 2000, action: "highlight_item", targetIndex: 1, durationMs: 1200 },
    { atMs: 3000, action: "reveal_step", targetIndex: 0 },
    { atMs: 4000, action: "highlight_step", targetIndex: 1, durationMs: 900 },
    { atMs: 5000, action: "emphasize_text", durationMs: 800 },
    { atMs: 6000, action: "pulse_item", targetIndex: 0, durationMs: 1200 },
  ],
};

describe("deterministic lesson scene timeline", () => {
  it("reveals authored items and steps at their exact cue time", () => {
    expect(getSceneAnimationState(scene, 999).visibleItems.has(1)).toBe(false);
    expect(getSceneAnimationState(scene, 1000).visibleItems.has(1)).toBe(true);
    expect(getSceneAnimationState(scene, 2999).visibleSteps.has(0)).toBe(false);
    expect(getSceneAnimationState(scene, 3000).visibleSteps.has(0)).toBe(true);
    expect(getSceneAnimationState(scene, 3999).highlightedSteps.has(1)).toBe(false);
    expect(getSceneAnimationState(scene, 4000).highlightedSteps.has(1)).toBe(true);
    expect(getSceneAnimationState(scene, 4900).highlightedSteps.has(1)).toBe(false);
  });

  it("pulses diagram items deterministically and stops at the cue boundary", () => {
    expect(getSceneAnimationState(scene, 5999).itemMotion[0].pulseScale).toBe(1);
    expect(getSceneAnimationState(scene, 6300).itemMotion[0].pulseScale).toBeCloseTo(1.12);
    expect(getSceneAnimationState(scene, 6600).itemMotion[0].pulseScale).toBeCloseTo(1);
    expect(getSceneAnimationState(scene, 6900).itemMotion[0].pulseScale).toBeCloseTo(0.88);
    expect(getSceneAnimationState(scene, 7200).itemMotion[0].pulseScale).toBe(1);
  });

  it("holds highlights and text emphasis only for their cue duration", () => {
    expect(getSceneAnimationState(scene, 2500).highlightedItems.has(1)).toBe(true);
    expect(getSceneAnimationState(scene, 3200).highlightedItems.has(1)).toBe(false);
    expect(getSceneAnimationState(scene, 5500).emphasizeText).toBe(true);
    expect(getSceneAnimationState(scene, 5800).emphasizeText).toBe(false);
  });

  it("keeps all content visible when reduced motion is enabled", () => {
    const state = getSceneAnimationState(scene, 0, true);
    expect(state.visibleItems.size).toBe(2);
    expect(state.visibleSteps.size).toBe(2);
    expect(state.highlightedSteps.size).toBe(0);
    expect(state.highlightedItems.size).toBe(0);
    expect(state.itemMotion[0].pulseScale).toBe(1);
    expect(state.emphasizeText).toBe(false);
  });

  it("applies easing curves and chains successive keyframes from the prior target", () => {
    const eased: AnimatedScene = {
      durationMs: 6000,
      visual: { items: ["A"], steps: [] },
      timeline: [
        { atMs: 0, action: "move_item", targetIndex: 0, x: 100, durationMs: 1000, easing: "ease_in" },
        { atMs: 1000, action: "move_item", targetIndex: 0, x: 200, durationMs: 1000, easing: "ease_out" },
      ],
    };
    expect(getSceneAnimationState(eased, 500).itemMotion[0].x).toBe(25);
    expect(getSceneAnimationState(eased, 1500).itemMotion[0].x).toBe(175);
    expect(getSceneAnimationState(eased, 2500).itemMotion[0].x).toBe(200);
  });

  it("preserves legacy scenes without a timeline", () => {
    const state = getSceneAnimationState({ ...scene, timeline: [] }, 0);
    expect(state.visibleItems.size).toBe(2);
    expect(state.visibleSteps.size).toBe(2);
  });
  it("interpolates diagram motion and applies final state with reduced motion", () => {
    const motionScene: AnimatedScene = {
      durationMs: 5000,
      visual: { items: ["A", "B"], steps: [] },
      timeline: [
        { atMs: 1000, action: "move_item", targetIndex: 1, x: 80, y: 20, durationMs: 800 },
        { atMs: 1000, action: "scale_item", targetIndex: 1, scale: 1.6, durationMs: 800 },
        { atMs: 1000, action: "rotate_item", targetIndex: 1, rotationDeg: 60, durationMs: 800 },
        { atMs: 1000, action: "fade_item", targetIndex: 1, opacity: 0.2, durationMs: 800 },
      ],
    };
    expect(getSceneAnimationState(motionScene, 1400).itemMotion[1]).toEqual({ x: 40, y: 10, scale: 1.3, rotationDeg: 30, opacity: 0.6, borderRadius: 12, pulseScale: 1 });
    expect(getSceneAnimationState(motionScene, 0, true).itemMotion[1]).toEqual({ x: 80, y: 20, scale: 1.6, rotationDeg: 60, opacity: 1, borderRadius: 12, pulseScale: 1 });
  });

});


describe("declarative shape morphing", () => {
  it("interpolates shape radius at the cue clock and holds the final shape", () => {
    const morphScene: AnimatedScene = {
      durationMs: 3000, visual: { items: ["Node"], steps: [] },
      timeline: [{ atMs: 500, action: "morph_item", targetIndex: 0, shape: "pill", durationMs: 1000, easing: "linear" }],
    };
    expect(getSceneAnimationState(morphScene, 499).itemMotion[0].borderRadius).toBe(12);
    expect(getSceneAnimationState(morphScene, 1000).itemMotion[0].borderRadius).toBe(505.5);
    expect(getSceneAnimationState(morphScene, 1800).itemMotion[0].borderRadius).toBe(999);
    expect(getSceneAnimationState(morphScene, 0, true).itemMotion[0].borderRadius).toBe(999);
  });
  it("chains morph cues from the previous target shape", () => {
    const morphScene: AnimatedScene = {
      durationMs: 3000, visual: { items: ["Node"], steps: [] },
      timeline: [
        { atMs: 0, action: "morph_item", targetIndex: 0, shape: "rounded", durationMs: 500 },
        { atMs: 1000, action: "morph_item", targetIndex: 0, shape: "pill", durationMs: 500 },
      ],
    };
    expect(getSceneAnimationState(morphScene, 1250).itemMotion[0].borderRadius).toBe(513.5);
  });
});


describe("diagram connection timeline actions", () => {
  const connectionScene: AnimatedScene = {
    durationMs: 4000,
    visual: { items: ["A", "B"], steps: [], connections: [{ from: "A", to: "B" }] },
    timeline: [
      { atMs: 800, action: "reveal_connection", targetIndex: 0 },
      { atMs: 1800, action: "highlight_connection", targetIndex: 0, durationMs: 1000 },
    ],
  };
  it("hides, reveals and temporarily highlights connections at exact cue times", () => {
    expect(getSceneAnimationState(connectionScene, 799).visibleConnections.has(0)).toBe(false);
    expect(getSceneAnimationState(connectionScene, 800).visibleConnections.has(0)).toBe(true);
    expect(getSceneAnimationState(connectionScene, 2000).highlightedConnections.has(0)).toBe(true);
    expect(getSceneAnimationState(connectionScene, 2800).highlightedConnections.has(0)).toBe(false);
  });
  it("keeps all connections visible when reduced motion is enabled", () => {
    const state = getSceneAnimationState(connectionScene, 0, true);
    expect(state.visibleConnections.has(0)).toBe(true);
    expect(state.highlightedConnections.size).toBe(0);
  });
});


describe("lesson-wide timeline seeking", () => {
  const scenes = [{ durationMs: 2500 }, { durationMs: 4000 }, { durationMs: 1500 }];
  it("maps timestamps to the correct scene and local clock", () => {
    expect(getLessonPositionAtTime(scenes, 0)).toEqual({ sceneIndex: 0, sceneTimeMs: 0 });
    expect(getLessonPositionAtTime(scenes, 2499)).toEqual({ sceneIndex: 0, sceneTimeMs: 2499 });
    expect(getLessonPositionAtTime(scenes, 2500)).toEqual({ sceneIndex: 1, sceneTimeMs: 0 });
    expect(getLessonPositionAtTime(scenes, 6500)).toEqual({ sceneIndex: 2, sceneTimeMs: 0 });
    expect(getLessonPositionAtTime(scenes, 8000)).toEqual({ sceneIndex: 2, sceneTimeMs: 1500 });
  });
  it("clamps invalid and out-of-range timestamps", () => {
    expect(getLessonPositionAtTime(scenes, -100)).toEqual({ sceneIndex: 0, sceneTimeMs: 0 });
    expect(getLessonPositionAtTime(scenes, 9000)).toEqual({ sceneIndex: 2, sceneTimeMs: 1500 });
    expect(getLessonPositionAtTime(scenes, Number.NaN)).toEqual({ sceneIndex: 0, sceneTimeMs: 0 });
  });
  it("handles empty and zero-duration scenes deterministically", () => {
    expect(getLessonPositionAtTime([], 100)).toEqual({ sceneIndex: 0, sceneTimeMs: 0 });
    expect(getLessonPositionAtTime([{ durationMs: 0 }, { durationMs: 100 }], 0)).toEqual({ sceneIndex: 1, sceneTimeMs: 0 });
    expect(getLessonPositionAtTime([{ durationMs: -10 }, { durationMs: 0 }], 10)).toEqual({ sceneIndex: 1, sceneTimeMs: 0 });
  });
});


describe("checkpoint-aware lesson seeking", () => {
  const scenes = [
    { durationMs: 2000 },
    { durationMs: 3000, interaction: { type: "single_choice" } },
    { durationMs: 2500 },
    { durationMs: 1500, interaction: { type: "multiple_choice" } },
  ];
  it("stops at the first unanswered checkpoint when seeking forward", () => {
    expect(getLessonPositionRespectingCheckpoints(scenes, 7000, 0, new Set())).toEqual({ sceneIndex: 1, sceneTimeMs: 0 });
    expect(getLessonPositionRespectingCheckpoints(scenes, 9000, 1, new Set())).toEqual({ sceneIndex: 1, sceneTimeMs: 0 });
  });
  it("allows seeking after each crossed checkpoint is completed", () => {
    expect(getLessonPositionRespectingCheckpoints(scenes, 7000, 0, new Set([1]))).toEqual({ sceneIndex: 2, sceneTimeMs: 2000 });
    expect(getLessonPositionRespectingCheckpoints(scenes, 9000, 1, new Set([1, 3]))).toEqual({ sceneIndex: 3, sceneTimeMs: 1500 });
  });
  it("allows backward and same-scene seeking without checkpoint gating", () => {
    expect(getLessonPositionRespectingCheckpoints(scenes, 1000, 2, new Set())).toEqual({ sceneIndex: 0, sceneTimeMs: 1000 });
    expect(getLessonPositionRespectingCheckpoints(scenes, 3500, 1, new Set())).toEqual({ sceneIndex: 1, sceneTimeMs: 1500 });
  });
  it("does not treat non-interactive scenes as checkpoint barriers", () => {
    expect(getLessonPositionRespectingCheckpoints([{ durationMs: 1000 }, { durationMs: 1000 }], 1500, 0, new Set())).toEqual({ sceneIndex: 1, sceneTimeMs: 500 });
  });
});

 
describe("diagram camera timeline transforms", () => {
  const cameraScene: AnimatedScene = {
    durationMs: 4000,
    visual: { items: ["A", "B"], steps: [] },
    timeline: [{ atMs: 1000, action: "camera_transform", x: 120, y: -40, scale: 1.8, durationMs: 1000, easing: "linear" }],
  };
  it("interpolates and holds camera pan and zoom on the scene clock", () => {
    expect(getSceneAnimationState(cameraScene, 1500).camera).toEqual({ x: 60, y: -20, scale: 1.4 });
    expect(getSceneAnimationState(cameraScene, 2200).camera).toEqual({ x: 120, y: -40, scale: 1.8 });
  });
  it("keeps the camera static when reduced motion is enabled", () => {
    expect(getSceneAnimationState(cameraScene, 0, true).camera).toEqual({ x: 0, y: 0, scale: 1 });
  });
});


describe("declarative connection path drawing", () => {
  const pathScene: AnimatedScene = {
    durationMs: 3000,
    visual: { items: ["A", "B"], steps: [], connections: [{ from: "A", to: "B" }] },
    timeline: [{ atMs: 500, action: "draw_connection", targetIndex: 0, durationMs: 1000, easing: "linear" }],
  };

  it("reveals a connection as its path draws and holds the completed path", () => {
    expect(getSceneAnimationState(pathScene, 499).visibleConnections.has(0)).toBe(false);
    expect(getSceneAnimationState(pathScene, 500).connectionDrawProgress[0]).toBe(0);
    expect(getSceneAnimationState(pathScene, 1000).connectionDrawProgress[0]).toBe(0.5);
    expect(getSceneAnimationState(pathScene, 1500).connectionDrawProgress[0]).toBe(1);
    expect(getSceneAnimationState(pathScene, 2500).connectionDrawProgress[0]).toBe(1);
  });

  it("shows the complete path immediately when reduced motion is enabled", () => {
    const state = getSceneAnimationState(pathScene, 0, true);
    expect(state.visibleConnections.has(0)).toBe(true);
    expect(state.connectionDrawProgress[0]).toBe(1);
  });
});


describe("deterministic scene entrance transitions", () => {
  const transitionScene: AnimatedScene = {
    durationMs: 3000,
    visual: { items: ["A"], steps: [] },
    timeline: [{ atMs: 500, action: "scene_transition", transition: "slide_left", durationMs: 1000, easing: "linear" }],
  };

  it("applies slide offsets at the cue start, interpolates, and settles at the end", () => {
    expect(getSceneAnimationState(transitionScene, 499).sceneTransition).toEqual({ opacity: 1, x: 0, y: 0, scale: 1 });
    expect(getSceneAnimationState(transitionScene, 500).sceneTransition).toEqual({ opacity: 1, x: 48, y: 0, scale: 1 });
    expect(getSceneAnimationState(transitionScene, 1000).sceneTransition).toEqual({ opacity: 1, x: 24, y: 0, scale: 1 });
    expect(getSceneAnimationState(transitionScene, 1500).sceneTransition).toEqual({ opacity: 1, x: 0, y: 0, scale: 1 });
  });

  it("supports fade and zoom transitions", () => {
    const fade = { ...transitionScene, timeline: [{ atMs: 0, action: "scene_transition" as const, transition: "fade" as const, durationMs: 1000 }] };
    const zoom = { ...transitionScene, timeline: [{ atMs: 0, action: "scene_transition" as const, transition: "zoom_in" as const, durationMs: 1000 }] };
    expect(getSceneAnimationState(fade, 500).sceneTransition.opacity).toBe(0.5);
    expect(getSceneAnimationState(zoom, 500).sceneTransition.scale).toBeCloseTo(0.9);
    expect(getSceneAnimationState(zoom, 1000).sceneTransition.scale).toBe(1);
  });

  it("settles immediately when reduced motion is enabled", () => {
    expect(getSceneAnimationState(transitionScene, 500, true).sceneTransition).toEqual({ opacity: 1, x: 0, y: 0, scale: 1 });
  });
});
