import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { importImmutableLessonBackup } from "./lessonPackageAdminRoutes.js";
import { lessonAssetObjectKey, lessonSceneObjectKey, sha256Hex } from "./lessonPackage.js";
import { R2StorageError, type R2ObjectMetadata } from "./r2ObjectStorage.js";

class MemoryStore {
  objects = new Map<string, { bytes: Uint8Array; contentType: string; sha256: string }>();
  async putObject(key: string, bytes: Uint8Array, contentType: string): Promise<R2ObjectMetadata> {
    const sha256 = sha256Hex(bytes);
    this.objects.set(key, { bytes: new Uint8Array(bytes), contentType, sha256 });
    return { key, sizeBytes: bytes.byteLength, etag: null, contentType, sha256 };
  }
  async headObject(key: string): Promise<R2ObjectMetadata> {
    const item = this.objects.get(key);
    if (!item) throw new R2StorageError("missing", 404, "head");
    return { key, sizeBytes: item.bytes.byteLength, etag: null, contentType: item.contentType, sha256: item.sha256 };
  }
}

function backupFixture() {
  const sceneBytes = new TextEncoder().encode(JSON.stringify({ title: "Stack lesson", narration: "LIFO" }));
  const audioBytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const sceneHash = sha256Hex(sceneBytes);
  const audioHash = sha256Hex(audioBytes);
  const sceneKey = lessonSceneObjectKey("lesson_1", "version_old", "scene_1", sceneHash);
  const audioKey = lessonAssetObjectKey("lesson_1", "version_old", "audio_1", audioHash, "mp3");
  return {
    packageFormat: "arctester-immutable-lesson-v1" as const,
    manifest: {
      packageSchemaVersion: 1, lessonId: "lesson_1", versionId: "version_old", createdAt: "2026-12-01T00:00:00.000Z",
      title: "Stacks", subject: "Computer Science", topic: "LIFO", locale: "en-IN", durationMs: 3000,
      scenes: [{ sceneId: "scene_1", position: 0, objectKey: sceneKey, sizeBytes: sceneBytes.byteLength, sha256: sceneHash, durationMs: 3000 }],
      assets: [{ assetId: "audio_1", sceneId: "scene_1", role: "AUDIO", objectKey: audioKey, mimeType: "audio/mpeg", sizeBytes: audioBytes.byteLength, sha256: audioHash }],
    },
    objects: [
      { key: sceneKey, contentType: "application/json", sizeBytes: sceneBytes.byteLength, sha256: sceneHash, dataBase64: Buffer.from(sceneBytes).toString("base64") },
      { key: audioKey, contentType: "audio/mpeg", sizeBytes: audioBytes.byteLength, sha256: audioHash, dataBase64: Buffer.from(audioBytes).toString("base64") },
    ],
    checkpointKeys: [{ sceneId: "scene_1", answerKeyJson: JSON.stringify({ correctOptionIndices: [1] }) }],
  };
}

function mockDb() {
  const store: { versionUpdate?: Record<string, unknown>; checkpointRows?: unknown[]; assetRows?: unknown[]; draftUpdate?: { where: Record<string, unknown>; data: Record<string, unknown> } } = {};
  const tx = {
    lessonVersion: { update: async (args: { data: Record<string, unknown> }) => { store.versionUpdate = args.data; return {}; } },
    lessonCheckpointKey: { createMany: async (args: { data: unknown[] }) => { store.checkpointRows = args.data; return { count: args.data.length }; } },
    lessonVersionAsset: { createMany: async (args: { data: unknown[] }) => { store.assetRows = args.data; return { count: args.data.length }; } },
    lessonDraft: { updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => { store.draftUpdate = args; return { count: 1 }; } },
  };
  const db = {
    lessonDraft: { findUnique: async () => ({ id: "lesson_1", status: "PUBLISHED", activeVersionId: "version_old" }) },
    lessonVersion: {
      findFirst: async () => ({ version: 4 }),
      create: async () => ({ id: "version_new" }),
      updateMany: async () => ({ count: 1 }),
    },
    $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
  } as unknown as PrismaClient;
  return { db, store };
}

describe("importImmutableLessonBackup", () => {
  it("verifies and republishes objects under a fresh version while preserving private checkpoint keys", async () => {
    const { db, store } = mockDb();
    const objectStore = new MemoryStore();
    const result = await importImmutableLessonBackup(db, "lesson_1", 42, objectStore, backupFixture());
    expect(result).toMatchObject({ versionId: "version_new", version: 5, sceneCount: 1, assetCount: 1, uploadedObjectCount: 3 });
    expect([...objectStore.objects.keys()].every((key) => key.includes("/versions/version_new/"))).toBe(true);
    expect(store.checkpointRows).toEqual([{ lessonVersionId: "version_new", sceneId: "scene_1", answerKeyJson: JSON.stringify({ correctOptionIndices: [1] }) }]);
    expect(store.assetRows).toHaveLength(2);
    expect(store.draftUpdate).toEqual({
      where: { id: "lesson_1", status: "PUBLISHED", activeVersionId: "version_old" },
      data: { status: "PUBLISHED", activeVersionId: "version_new" },
    });
    expect(store.versionUpdate).toMatchObject({ status: "READY", publishedAt: expect.any(Date) });
  });

  it("rejects tampered bytes before creating a new version", async () => {
    const { db } = mockDb();
    const backup = backupFixture();
    backup.objects[0].dataBase64 = Buffer.from("tampered").toString("base64");
    await expect(importImmutableLessonBackup(db, "lesson_1", 42, new MemoryStore(), backup)).rejects.toThrow("LESSON_BACKUP_OBJECT_INTEGRITY_FAILED");
  });

  it("rejects a backup belonging to another lesson", async () => {
    const { db } = mockDb();
    await expect(importImmutableLessonBackup(db, "lesson_other", 42, new MemoryStore(), backupFixture())).rejects.toThrow("LESSON_BACKUP_WRONG_LESSON");
  });

  it("rejects duplicate or unrelated checkpoint answer keys", async () => {
    const { db } = mockDb();
    const backup = backupFixture();
    backup.checkpointKeys.push({ sceneId: "scene_1", answerKeyJson: "{}" });
    await expect(importImmutableLessonBackup(db, "lesson_1", 42, new MemoryStore(), backup)).rejects.toThrow("LESSON_BACKUP_CHECKPOINT_KEYS_INVALID");
  });
});
