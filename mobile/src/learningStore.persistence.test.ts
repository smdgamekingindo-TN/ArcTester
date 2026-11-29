import { describe, expect, it, vi } from "vitest";

const sqlite = vi.hoisted(() => {
  type Db = { questionPayload: string | null; lessons: Map<string, { version_id: string | null; payload_json: string; downloaded_at: string }> };
  const dbs = new Map<string, Db>();
  const openDatabaseAsync = vi.fn(async (name: string) => {
    if (!dbs.has(name)) dbs.set(name, { questionPayload: null, lessons: new Map() });
    const db = dbs.get(name)!;
    return {
      execAsync: async () => undefined,
      runAsync: async (sql: string, ...params: unknown[]) => {
        if (/INSERT INTO offline_learning_package/i.test(sql)) db.questionPayload = String(params[0]);
        if (/DELETE FROM offline_learning_package/i.test(sql)) db.questionPayload = null;
        if (/INSERT INTO offline_lesson_package/i.test(sql)) {
          db.lessons.set(String(params[0]), {
            version_id: params[1] === null ? null : String(params[1]),
            payload_json: String(params[2]),
            downloaded_at: String(params[3]),
          });
        }
        if (/DELETE FROM offline_lesson_package/i.test(sql)) db.lessons.delete(String(params[0]));
        return { changes: 1, lastInsertRowId: 1 };
      },
      getFirstAsync: async (sql: string, ...params: unknown[]) => {
        if (/FROM offline_learning_package/i.test(sql)) return db.questionPayload ? { payload_json: db.questionPayload } : null;
        if (/FROM offline_lesson_package/i.test(sql)) {
          const row = db.lessons.get(String(params[0]));
          return row ? { payload_json: row.payload_json } : null;
        }
        return null;
      },
      getAllAsync: async (sql: string) => {
        if (/FROM offline_lesson_package/i.test(sql)) {
          return [...db.lessons.entries()].map(([lesson_id, row]) => ({ lesson_id, payload_json: row.payload_json }));
        }
        return [];
      },
    };
  });
  return { openDatabaseAsync };
});

vi.mock("expo-sqlite", () => ({ openDatabaseAsync: sqlite.openDatabaseAsync }));

import {
  clearOfflineLearningPackage,
  getOfflineLearningPackage,
  saveOfflineLearningPackage,
  getOfflinePublishedLesson,
  listOfflinePublishedLessonIds,
  listOfflinePublishedLessons,
  removeOfflinePublishedLesson,
  saveOfflinePublishedLesson,
} from "./learningStore";

const questionPack = {
  schemaVersion: 3 as const,
  practiceOnly: true as const,
  exportedAt: "2026-11-19T08:00:00.000Z",
  total: 1,
  subjects: ["Computer Science"],
  questions: [{ id: 1, subject: "Computer Science", topic: "Data Structures", text: "What is FIFO?", options: ["Queue", "Stack"], difficulty: "easy" }],
};

const lesson = {
  id: "lesson-offline-1",
  title: "Stacks",
  subject: "CSE",
  topic: "Data Structures",
  script: { title: "Stacks", learningObjectives: [], sections: [], keyTakeaways: [], groundingNotes: [] },
  storyboard: {
    scenes: [{
      sceneType: "title_card" as const,
      title: "Stacks",
      narration: "A stack is a last in, first out data structure.",
      onScreenText: "LIFO",
      durationMs: 3000,
      visual: { label: "", items: [], connections: [], equation: "", steps: [] },
    }],
  },
};

describe("offline learning persistence", () => {
  it("saves and reloads a practice-only question bank", async () => {
    await saveOfflineLearningPackage("question-student-1", questionPack);
    expect(await getOfflineLearningPackage("question-student-1")).toMatchObject(questionPack);
  });

  it("isolates accounts and clears a saved question bank", async () => {
    await saveOfflineLearningPackage("question-student-2", questionPack);
    expect(await getOfflineLearningPackage("question-student-3")).toBeNull();
    await clearOfflineLearningPackage("question-student-2");
    expect(await getOfflineLearningPackage("question-student-2")).toBeNull();
  });

  it("stores a published lesson and lists its offline availability", async () => {
    await saveOfflinePublishedLesson("lesson-student-1", lesson);
    expect(await getOfflinePublishedLesson("lesson-student-1", lesson.id)).toMatchObject({
      lesson,
      versionId: null,
    });
    expect(await listOfflinePublishedLessonIds("lesson-student-1")).toContain(lesson.id);
    expect(await listOfflinePublishedLessons("lesson-student-1")).toHaveLength(1);
  });

  it("persists verified local narration paths with the lesson package", async () => {
    const withAudio = {
      ...lesson,
      package: { versionId: "v1", audioAssets: [{ assetId: "asset-1", sceneId: "scene_1", mimeType: "audio/mpeg", sha256: "a".repeat(64), localUri: "file:///offline/scene-1.audio" }] },
    };
    await saveOfflinePublishedLesson("lesson-audio-student", withAudio);
    expect((await getOfflinePublishedLesson("lesson-audio-student", lesson.id))?.lesson.package?.audioAssets[0].localUri).toBe("file:///offline/scene-1.audio");
  });

  it("rejects narration metadata with an invalid checksum or a non-local cached path", async () => {
    const invalidChecksum = {
      ...lesson,
      package: { versionId: "v2", audioAssets: [{ assetId: "asset-2", sceneId: "scene_1", mimeType: "audio/mpeg", sha256: "not-a-sha256", localUri: "file:///offline/audio.mp3" }] },
    };
    await expect(saveOfflinePublishedLesson("lesson-invalid-hash", invalidChecksum)).rejects.toThrow("unsupported or incomplete format");

    const remoteCachePath = {
      ...lesson,
      package: { versionId: "v2", audioAssets: [{ assetId: "asset-3", sceneId: "scene_1", mimeType: "audio/mpeg", sha256: "b".repeat(64), localUri: "https://example.com/audio.mp3" }] },
    };
    await expect(saveOfflinePublishedLesson("lesson-remote-cache", remoteCachePath)).rejects.toThrow("unsupported or incomplete format");
  });

  it("rejects duplicate narration asset IDs and scene references", async () => {
    const duplicateAssets = {
      ...lesson,
      package: { versionId: "v3", audioAssets: [
        { assetId: "asset-4", sceneId: "scene_1", mimeType: "audio/mpeg", sha256: "c".repeat(64) },
        { assetId: "asset-4", sceneId: "scene_1", mimeType: "audio/mpeg", sha256: "d".repeat(64) },
      ] },
    };
    await expect(saveOfflinePublishedLesson("lesson-duplicate-assets", duplicateAssets)).rejects.toThrow("unsupported or incomplete format");
  });

  it("isolates lesson downloads by account and removes selected downloads", async () => {
    await saveOfflinePublishedLesson("lesson-student-2", lesson);
    expect(await getOfflinePublishedLesson("lesson-student-3", lesson.id)).toBeNull();
    await removeOfflinePublishedLesson("lesson-student-2", lesson.id);
    expect(await getOfflinePublishedLesson("lesson-student-2", lesson.id)).toBeNull();
    expect(await listOfflinePublishedLessonIds("lesson-student-2")).toEqual([]);
  });
});
