import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { publishLessonDraftVersion } from "./lessonPackageAdminRoutes.js";
import { R2StorageError, type R2ObjectMetadata } from "./r2ObjectStorage.js";
import { sha256Hex } from "./lessonPackage.js";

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

const draft = {
  id: "lesson_1",
  title: "Stack basics",
  subject: "Computer Science",
  topic: "Stacks",
  status: "DRAFT",
  storyboardJson: JSON.stringify({
    scenes: [
      { sceneType: "title_card", title: "Stack", narration: "Learn stack.", onScreenText: "Stack", durationMs: 3000, visual: {} },
      { sceneType: "step_sequence", title: "Push pop", narration: "Push and pop.", onScreenText: "LIFO", durationMs: 5000, visual: { steps: ["Push A", "Pop A"] } },
      { sceneType: "checkpoint", title: "Recall", narration: "What is LIFO?", onScreenText: "Recall", durationMs: 3000, visual: {} },
    ],
  }),
};

describe("admin immutable lesson version publishing", () => {
  afterEach(() => {
  });
  it("uploads scene objects and manifest before atomically activating a READY version", async () => {
    const store = new MemoryStore();
    let createdVersion: { id: string; version: number } | null = null;
    let versionUpdate: Record<string, unknown> | null = null;
    let assetRows: unknown[] = [];
    let draftUpdate: Record<string, unknown> | null = null;
    const tx = {
      lessonVersion: {
        update: async (args: { data: Record<string, unknown> }) => { versionUpdate = args.data; return {}; },
      },
      lessonVersionAsset: {
        createMany: async (args: { data: unknown[] }) => { assetRows = args.data; return { count: assetRows.length }; },
      },
      lessonDraft: {
        updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => { draftUpdate = args.data; return { count: 1 }; },
      },
    };
    const db = {
      lessonDraft: { findUnique: async () => draft },
      lessonVersion: {
        findFirst: async () => ({ version: 2 }),
        create: async (args: { data: { version: number } }) => {
          createdVersion = { id: "version_3", version: args.data.version };
          return { id: createdVersion.id };
        },
        updateMany: async () => ({ count: 1 }),
      },
      $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    } as unknown as PrismaClient;

    const result = await publishLessonDraftVersion(db, draft.id, 42, store, async () => []);

    expect(result).toMatchObject({ versionId: "version_3", version: 3, sceneCount: 3, uploadedObjectCount: 4 });
    expect(createdVersion).toEqual({ id: "version_3", version: 3 });
    expect(versionUpdate).toMatchObject({ status: "READY", manifestKey: expect.stringContaining("/manifest.json") });
    expect(assetRows).toHaveLength(3);
    expect(draftUpdate).toEqual({ status: "PUBLISHED", activeVersionId: "version_3" });
    expect([...store.objects.keys()].some((key) => key.endsWith("/manifest.json"))).toBe(true);
  });

  it("persists private answer keys and publishes only redacted checkpoint data", async () => {
    const store = new MemoryStore();
    const checkpointDraft = {
      ...draft,
      storyboardJson: JSON.stringify({
        scenes: [
          { sceneType: "title_card", title: "Stack", narration: "Learn stack.", onScreenText: "Stack", durationMs: 3000, visual: {} },
          { sceneType: "step_sequence", title: "Push pop", narration: "Push and pop.", onScreenText: "LIFO", durationMs: 5000, visual: { steps: ["Push A", "Pop A"] } },
          {
            sceneType: "checkpoint", title: "Recall", narration: "What is LIFO?", onScreenText: "Recall", durationMs: 3000, visual: {},
            interaction: {
              type: "single_choice", prompt: "Which item is on top?", options: ["A", "B"],
              correctOptionIndices: [1], explanation: "The last pushed item is on top.",
            },
          },
        ],
      }),
    };
    let privateRows: unknown[] = [];
    const tx = {
      lessonVersion: { update: async () => ({}) },
      lessonCheckpointKey: { createMany: async (args: { data: unknown[] }) => { privateRows = args.data; return { count: args.data.length }; } },
      lessonVersionAsset: { createMany: async () => ({ count: 3 }) },
      lessonDraft: { updateMany: async () => ({ count: 1 }) },
    };
    const db = {
      lessonDraft: { findUnique: async () => checkpointDraft },
      lessonVersion: { findFirst: async () => null, create: async () => ({ id: "version_private" }), updateMany: async () => ({ count: 1 }) },
      $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    } as unknown as PrismaClient;

    await publishLessonDraftVersion(db, draft.id, 42, store, async () => []);

    expect(privateRows).toEqual([{
      lessonVersionId: "version_private",
      sceneId: "scene_3",
      answerKeyJson: JSON.stringify({ correctOptionIndices: [1] }),
    }]);
    const sceneEntry = [...store.objects.entries()].find(([, item]) => item.contentType === "application/json" && JSON.parse(new TextDecoder().decode(item.bytes)).title === "Recall");
    expect(sceneEntry).toBeTruthy();
    const publishedScene = JSON.parse(new TextDecoder().decode(sceneEntry![1].bytes));
    expect(publishedScene.interaction).toMatchObject({
      prompt: "Which item is on top?",
      options: ["A", "B"],
      explanation: "The last pushed item is on top.",
    });
    expect(publishedScene.interaction).not.toHaveProperty("correctOptionIndices");
    expect(JSON.stringify(publishedScene)).not.toContain("correctOptionIndices");
    expect(JSON.stringify(publishedScene)).not.toContain("targetValue");
    expect(JSON.stringify(publishedScene)).not.toContain("expectedState");
  });

  it("copies only narration matching the current scene into the immutable package manifest", async () => {
    vi.stubEnv("SUPABASE_URL", "https://storage.example");
    vi.stubEnv("SUPABASE_AUDIO_BUCKET", "lesson-audio");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    const audioBytes = new Uint8Array(64);
    audioBytes.set([82, 73, 70, 70], 0);
    audioBytes.set([87, 65, 86, 69], 8);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(audioBytes, { status: 200 })));
    const store = new MemoryStore();
    let versionAssetRows: unknown[] = [];
    let persistedValidationJson = "";
    const tx = {
      lessonVersion: { update: async (args: { data: { validationJson: string } }) => { persistedValidationJson = args.data.validationJson; return {}; } },
      lessonVersionAsset: { createMany: async (args: { data: unknown[] }) => { versionAssetRows = args.data; return { count: args.data.length }; } },
      lessonDraft: { updateMany: async () => ({ count: 1 }) },
    };
    const db = {
      lessonDraft: { findUnique: async () => draft },
      lessonVersion: { findFirst: async () => null, create: async () => ({ id: "version_audio" }), updateMany: async () => ({ count: 1 }) },
      $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    } as unknown as PrismaClient;
    const currentNarrationHash = sha256Hex("Learn stack.");
    const result = await publishLessonDraftVersion(db, draft.id, 42, store, async () => [
      { sceneIndex: 0, storagePath: "lesson-audio/lesson_1/0-" + currentNarrationHash.slice(0, 20) + ".wav", mimeType: "audio/wav", sizeBytes: audioBytes.byteLength, narrationHash: currentNarrationHash, voice: "test-voice", model: "test-model" },
      { sceneIndex: 1, storagePath: "lesson-audio/lesson_1/1-" + "f".repeat(20) + ".wav", mimeType: "audio/wav", sizeBytes: audioBytes.byteLength, narrationHash: "f".repeat(64), voice: "test-voice", model: "test-model" },
    ]);
    expect(result).toMatchObject({ audioAssetCount: 1, sceneCount: 3, uploadedObjectCount: 5 });
    expect(result.metadataWarnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ assetId: "audio_scene_1", code: "missing-license" }),
      expect.objectContaining({ assetId: "audio_scene_1", code: "missing-source" }),
    ]));
    expect(JSON.parse(persistedValidationJson).metadataWarnings).toEqual(result.metadataWarnings);
    expect(versionAssetRows).toHaveLength(4);
    expect(versionAssetRows).toEqual(expect.arrayContaining([
      expect.objectContaining({
        role: "AUDIO",
        assetId: "audio_scene_1",
        name: "Scene 1 narration",
        description: "Narration audio for this lesson scene.",
        renderer: "AUDIO",
        locale: "en-IN",
        voice: "test-voice",
        model: "test-model",
      }),
    ]));
    const manifestEntry = [...store.objects.entries()].find(([key]) => key.endsWith("/manifest.json"));
    expect(manifestEntry).toBeTruthy();
    const manifest = JSON.parse(new TextDecoder().decode(manifestEntry![1].bytes)) as { assets: { role: string; sceneId: string; sha256: string }[] };
    expect(manifest.assets).toHaveLength(1);
    expect(manifest.assets[0]).toMatchObject({ role: "AUDIO", sceneId: "scene_1", sha256: sha256Hex(audioBytes) });
    expect([...store.objects.keys()].some((key) => key.endsWith(".wav"))).toBe(true);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it("does not activate a version when the draft changed during upload", async () => {
    const store = new MemoryStore();
    const tx = {
      lessonVersion: { update: async () => ({}) },
      lessonVersionAsset: { createMany: async () => ({ count: 3 }) },
      lessonDraft: { updateMany: async () => ({ count: 0 }) },
    };
    const db = {
      lessonDraft: { findUnique: async () => draft },
      lessonVersion: {
        findFirst: async () => null,
        create: async () => ({ id: "version_1" }),
        updateMany: async () => ({ count: 1 }),
      },
      $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    } as unknown as PrismaClient;

    await expect(publishLessonDraftVersion(db, draft.id, 42, store, async () => [])).rejects.toThrow(/LESSON_DRAFT_CHANGED_DURING_PUBLISH/i);
  });
});
