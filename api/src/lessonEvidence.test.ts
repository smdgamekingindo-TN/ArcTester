import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { recommendLesson, describeEvidence, lessonEvidence, summarizeCheckpoints } from "./lessonEvidence.js";

describe("lesson guidance from graded evidence", () => {
  it("omits guidance when optional evidence is unavailable", () => expect(describeEvidence(null)).toBe(""));
  const attempts = [
    { sceneId: "scene_2", correct: false, resolved: false, attemptNumber: 1 },
    { sceneId: "scene_2", correct: true, resolved: true, attemptNumber: 2 },
    { sceneId: "scene_4", correct: false, resolved: true, attemptNumber: 1 },
  ];
  it("separates exhaustion from correct answers and counts retries once", () => {
    expect(summarizeCheckpoints(["scene_2", "scene_4"], attempts)).toMatchObject({
      firstTry: 0, correct: 1, resolved: 2, total: 2, retries: 1, targetScene: "scene_4",
    });
  });
  it("prioritizes an unfinished checkpoint over review", () => {
    expect(summarizeCheckpoints(["scene_2","scene_3"], attempts).targetScene).toBe("scene_3");
    expect(summarizeCheckpoints([], attempts).correct).toBe(0);
  });
  it("uses completed practice for this student and topic on each side of the first visit", async () => {
    const groupBy = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([
      { isCorrect: true, _count: { _all: 2 } }, { isCorrect: false, _count: { _all: 4 } },
    ]);
    const db = { lessonCheckpointKey: {findMany: async () => [{sceneId: "scene_1"}]}, attemptAnswer: {groupBy} };
    const start = new Date("2026-01-01T00:00:00Z");
    const evidence = await lessonEvidence(db as unknown as PrismaClient, 17, "v1",
      { subject: "DBMS", topic: "Keys" }, start,
      [{ sceneId: "scene_1", correct: true, resolved: true, attemptNumber: 1 }]);
    expect(groupBy.mock.calls[0][0].where.attempt.finishedAt.lt).toEqual(start);
    expect(groupBy.mock.calls[1][0].where).toMatchObject({topicSnapshot: {equals: "Keys"},
      subjectSnapshot: {equals: "DBMS"}, attempt: { userId: 17, mode: "practice", startedAt: {gte: start} }});
    expect(describeEvidence(evidence)).toContain("before no answers, after 2/6");
    expect(evidence.recommendation).toContain("Review");
  });
});

it("recommends visible lessons using the latest result per checkpoint", () => {
  const visits = [{lessonVersionId: "a", completedAt: new Date()}];
  const first = {lessonVersionId: "a", sceneId: "scene_2", correct: false, resolved: false, attemptNumber: 1};
  const passed = {...first, correct: true, resolved: true, attemptNumber: 2};
  expect(recommendLesson(["a", "b"], visits, [first])?.reason).toContain("Retry");
  expect(recommendLesson(["a", "b"], visits, [passed, first])?.id).toBe("b");
  expect(recommendLesson(["a", "b"], visits, [{...passed, correct:false}, first])?.reason).toContain("Review");
  expect(recommendLesson(["b"], [], [first])).toBeNull();
});
