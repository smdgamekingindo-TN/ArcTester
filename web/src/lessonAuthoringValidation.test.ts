import { describe, expect, it } from "vitest";
import { validateLessonForPublishing } from "./lessonAuthoringValidation";

const validScenes = [
  { sceneType: "title_card", title: "Intro", narration: "Welcome", durationMs: 3000 },
  { sceneType: "diagram", title: "Example", narration: "See this", durationMs: 5000, captions: [{ startMs: 0, endMs: 2000, text: "Look here" }] },
  { sceneType: "checkpoint", title: "Check", narration: "Answer", durationMs: 4000, interaction: {
    type: "single_choice", prompt: "Which is correct?", options: ["A", "B"], correctOptionIndices: [0], explanation: "A is correct.",
  } },
];

describe("validateLessonForPublishing", () => {
  it("accepts a complete lesson without issues", () => {
    expect(validateLessonForPublishing(validScenes)).toEqual([]);
  });

  it("blocks incomplete scene, caption and checkpoint data", () => {
    const issues = validateLessonForPublishing([
      { sceneType: "title_card", title: "", narration: "", durationMs: 0 },
      { sceneType: "diagram", title: "Diagram", narration: "Explain", durationMs: 3000, captions: [{ startMs: 2500, endMs: 4000, text: "" }] },
      { sceneType: "checkpoint", title: "Check", narration: "Answer", durationMs: 4000, interaction: { type: "single_choice", prompt: "", options: ["A", ""], correctOptionIndices: [3], explanation: "" } },
    ]);
    expect(issues.filter(issue => issue.severity === "error").length).toBeGreaterThanOrEqual(7);
    expect(issues.some(issue => issue.message.includes("caption 1"))).toBe(true);
    expect(issues.some(issue => issue.message.includes("correct option indexes"))).toBe(true);
    expect(issues.some(issue => issue.message.includes("checkpoint prompt"))).toBe(true);
  });

  it("validates aligned trace state and bounded numeric parameters", () => {
    const trace = { ...validScenes[2], interaction: { type: "trace", prompt: "Trace", options: [], explanation: "Explain", traceControl: { variables: ["x", "y"], initialState: ["0"], expectedState: ["1", "2"] } } };
    const numeric = { ...validScenes[2], interaction: { type: "parameter_change", prompt: "Adjust", options: [], explanation: "Explain", parameterControl: { min: 0, max: 10, step: 0, initialValue: 2, targetValue: 12 } } };
    expect(validateLessonForPublishing([validScenes[0], validScenes[1], trace]).some(issue => issue.message.includes("trace variables"))).toBe(true);
    expect(validateLessonForPublishing([validScenes[0], validScenes[1], numeric]).some(issue => issue.message.includes("parameter range"))).toBe(true);
  });

  it("warns when the last scene is not a checkpoint", () => {
    const issues = validateLessonForPublishing(validScenes.slice(0, 2).concat({ ...validScenes[2], sceneType: "diagram" }));
    expect(issues.some(issue => issue.severity === "warning" && issue.message.includes("final scene"))).toBe(true);
  });
});
