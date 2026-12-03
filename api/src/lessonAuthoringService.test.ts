import { describe, expect, it } from "vitest";
import { validateLessonAuthoringContent, validateLessonAuthoringJson } from "./lessonAuthoringService.js";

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
const storyboard = {
  scenes: [
    { sceneType: "title_card", title: "Stack", narration: "Learn about stacks.", onScreenText: "", durationMs: 3000, visual: { label: "", items: [], connections: [], equation: "", steps: [] } },
    { sceneType: "step_sequence", title: "Push and pop", narration: "Push adds an item to the top, and pop removes the top item.", onScreenText: "Push then pop", durationMs: 4000, visual: { label: "Stack operations", items: [], connections: [], equation: "", steps: ["Push item onto the top", "Pop item from the top"] } },
    { sceneType: "checkpoint", title: "Recall", narration: "What does LIFO mean?", onScreenText: "", durationMs: 3000, visual: { label: "", items: [], connections: [], equation: "", steps: [] } },
  ],
};

describe("shared lesson authoring validation", () => {
  it("returns the same normalized content and metrics for visual-admin and MCP inputs", () => {
    const fromObjects = validateLessonAuthoringContent(script, storyboard);
    const fromJson = validateLessonAuthoringJson(JSON.stringify(script), JSON.stringify(storyboard));
    expect(fromJson).toEqual(fromObjects);
    expect(fromObjects.metrics).toEqual({ sceneCount: 3, timelineActionCount: 0, durationMs: 10000, interactiveCheckpointCount: 0 });
  });

  it("rejects invalid scene structures consistently", () => {
    const invalid = { scenes: [{ sceneType: "javascript", title: "Unsafe", narration: "No scripts.", onScreenText: "", durationMs: 1000, visual: {} }] };
    expect(() => validateLessonAuthoringContent(script, invalid)).toThrow();
    expect(() => validateLessonAuthoringJson(JSON.stringify(script), JSON.stringify(invalid))).toThrow();
  });
});
