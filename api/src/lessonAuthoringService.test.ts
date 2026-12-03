import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { publishLessonDraft, validateLessonAuthoringContent, validateLessonAuthoringJson } from "./lessonAuthoringService.js";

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


describe("shared lesson publishing", () => {
  const updatedAt = new Date("2026-12-03T12:00:00.000Z");
  const draft = {
    id: "lesson-1",
    title: "Stack basics",
    status: "DRAFT",
    scriptJson: JSON.stringify(script),
    storyboardJson: JSON.stringify({
      scenes: [
        { sceneType: "title_card", title: "Stack", narration: "Learn about stacks.", onScreenText: "", durationMs: 3000, visual: { label: "", items: [], connections: [], equation: "", steps: [] } },
        { sceneType: "step_sequence", title: "Push and pop", narration: "Push adds an item to the top, and pop removes the top item.", onScreenText: "Push then pop", durationMs: 4000, visual: { label: "Stack operations", items: [], connections: [], equation: "", steps: ["Push item onto the top", "Pop item from the top"] } },
        { sceneType: "checkpoint", title: "Recall", narration: "What does LIFO mean?", onScreenText: "", durationMs: 3000, visual: { label: "", items: [], connections: [], equation: "", steps: [] } },
      ],
    }),
    updatedAt,
  };

  function mockDb(existing: typeof draft | null, updateCount = 1) {
    return {
      lessonDraft: {
        findUnique: vi.fn()
          .mockResolvedValueOnce(existing)
          .mockResolvedValueOnce(existing ? { id: existing.id, title: existing.title, status: "PUBLISHED", updatedAt } : null),
        updateMany: vi.fn().mockResolvedValue({ count: updateCount }),
      },
    } as unknown as PrismaClient;
  }

  it("publishes only the exact reviewed draft snapshot", async () => {
    const db = mockDb(draft);
    const result = await publishLessonDraft(db, draft.id, updatedAt);
    expect(result.status).toBe("PUBLISHED");
    expect(db.lessonDraft.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: draft.id, status: "DRAFT", updatedAt }),
      data: { status: "PUBLISHED" },
    }));
  });

  it("rejects a stale review before attempting the status transition", async () => {
    const db = mockDb({ ...draft, updatedAt: new Date("2026-12-03T12:01:00.000Z") });
    const result = await publishLessonDraft(db, draft.id, updatedAt);
    expect(result.status).toBe("STALE");
    expect(db.lessonDraft.updateMany).not.toHaveBeenCalled();
  });

  it("does not publish when another writer wins the compare-and-swap", async () => {
    const db = mockDb(draft, 0);
    const result = await publishLessonDraft(db, draft.id, updatedAt);
    expect(result.status).toBe("CONFLICT");
  });

  it("does not publish invalid content", async () => {
    const db = mockDb({ ...draft, storyboardJson: JSON.stringify({ scenes: [] }) });
    const result = await publishLessonDraft(db, draft.id);
    expect(result.status).toBe("INVALID");
    expect(db.lessonDraft.updateMany).not.toHaveBeenCalled();
  });
});
