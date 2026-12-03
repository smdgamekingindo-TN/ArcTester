import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { rollbackLessonDraftVersion } from "./lessonPackageAdminRoutes.js";

function mockDb(overrides: Record<string, unknown> = {}) {
  const calls: { where?: Record<string, unknown>; data?: Record<string, unknown> }[] = [];
  const db = {
    lessonDraft: {
      findUnique: async () => ({ id: "lesson_1", status: "PUBLISHED", activeVersionId: "version_3" }),
      updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => { calls.push(args); return { count: 1 }; },
    },
    lessonVersion: {
      findFirst: async () => ({ id: "version_2", version: 2 }),
    },
    ...overrides,
  } as unknown as PrismaClient;
  return { db, calls };
}

describe("rollbackLessonDraftVersion", () => {
  it("switches only the active pointer to a READY version from the same lesson", async () => {
    const { db, calls } = mockDb();
    await expect(rollbackLessonDraftVersion(db, "lesson_1", "version_2")).resolves.toEqual({ versionId: "version_2", version: 2 });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({
      where: { id: "lesson_1", status: "PUBLISHED", activeVersionId: "version_3" },
      data: { activeVersionId: "version_2" },
    });
  });

  it("rejects a draft that has no active published version", async () => {
    const { db } = mockDb({ lessonDraft: { findUnique: async () => ({ id: "lesson_1", status: "DRAFT", activeVersionId: null }) } });
    await expect(rollbackLessonDraftVersion(db, "lesson_1", "version_2")).rejects.toThrow("LESSON_DRAFT_NOT_PUBLISHED");
  });

  it("rejects versions that are missing, belong to another lesson, or are not READY", async () => {
    const { db } = mockDb({ lessonVersion: { findFirst: async () => null } });
    await expect(rollbackLessonDraftVersion(db, "lesson_1", "version_bad")).rejects.toThrow("LESSON_VERSION_NOT_RESTORABLE");
  });

  it("does not overwrite a concurrent active-version change", async () => {
    const { db } = mockDb({ lessonDraft: {
      findUnique: async () => ({ id: "lesson_1", status: "PUBLISHED", activeVersionId: "version_3" }),
      updateMany: async () => ({ count: 0 }),
    } });
    await expect(rollbackLessonDraftVersion(db, "lesson_1", "version_2")).rejects.toThrow("LESSON_DRAFT_CHANGED_DURING_ROLLBACK");
  });
});
