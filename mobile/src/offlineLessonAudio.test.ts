import { afterEach, describe, expect, it, vi } from "vitest";

const files = vi.hoisted(() => ({
  documentDirectory: "file:///documents/",
  makeDirectoryAsync: vi.fn(async () => undefined),
  getInfoAsync: vi.fn(async () => ({ exists: false, size: 0 })),
  readAsStringAsync: vi.fn(async () => ""),
  writeAsStringAsync: vi.fn(async () => undefined),
  deleteAsync: vi.fn(async () => undefined),
}));

vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: files.documentDirectory,
  makeDirectoryAsync: files.makeDirectoryAsync,
  getInfoAsync: files.getInfoAsync,
  readAsStringAsync: files.readAsStringAsync,
  writeAsStringAsync: files.writeAsStringAsync,
  deleteAsync: files.deleteAsync,
  EncodingType: { Base64: "base64" },
}));

vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  digest: vi.fn(async () => new Uint8Array([0xab, 0xcd, ...new Array(30).fill(0)]).buffer),
}));

import { cacheLessonAudioAssets, removeLessonAudioAssets } from "./offlineLessonAudio";

const lesson = {
  id: "offline-audio-lesson",
  title: "Stacks",
  subject: "CSE",
  topic: "Data Structures",
  script: { title: "Stacks", learningObjectives: [], sections: [], keyTakeaways: [], groundingNotes: [] },
  storyboard: { scenes: [] },
  package: {
    versionId: "version-1",
    audioAssets: [{ assetId: "asset-1", sceneId: "scene_1", mimeType: "audio/mpeg", sha256: "abcd" + "0".repeat(60) }],
  },
};

afterEach(() => {
  vi.restoreAllMocks();
  files.makeDirectoryAsync.mockClear();
  files.getInfoAsync.mockReset();
  files.getInfoAsync.mockResolvedValue({ exists: false, size: 0 });
  files.readAsStringAsync.mockReset();
  files.readAsStringAsync.mockResolvedValue("");
  files.writeAsStringAsync.mockClear();
  files.deleteAsync.mockClear();
});

describe("offline lesson narration cache", () => {
  it("stores identical lesson audio in separate account directories", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "2" },
      arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
    })));

    const first = await cacheLessonAudioAssets(lesson, "https://api.example.test", "token", "user-1");
    const second = await cacheLessonAudioAssets(lesson, "https://api.example.test", "token", "user-2");
    expect(first[0].localUri).toContain("/arctester-offline-audio/75-73-65-72-2d-31/");
    expect(second[0].localUri).toContain("/arctester-offline-audio/75-73-65-72-2d-32/");
    expect(first[0].localUri).not.toBe(second[0].localUri);
  });

  it("rejects duplicate or malformed narration metadata before making requests", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const duplicateScene = {
      ...lesson,
      package: {
        ...lesson.package,
        audioAssets: [
          lesson.package.audioAssets[0],
          { ...lesson.package.audioAssets[0], assetId: "asset-2" },
        ],
      },
    };
    await expect(cacheLessonAudioAssets(duplicateScene, "https://api.example.test", "token", "user-1"))
      .rejects.toThrow(/invalid or duplicate narration metadata/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a response whose declared length does not match the downloaded bytes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "3" },
      arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
    })));
    await expect(cacheLessonAudioAssets(lesson, "https://api.example.test", "token", "user-1"))
      .rejects.toThrow(/download was incomplete/i);
    expect(files.writeAsStringAsync).not.toHaveBeenCalled();
  });

  it("rejects malformed content-length headers", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "unknown" },
      arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
    })));
    await expect(cacheLessonAudioAssets(lesson, "https://api.example.test", "token", "user-1"))
      .rejects.toThrow(/invalid content length/i);
    expect(files.writeAsStringAsync).not.toHaveBeenCalled();
  });

  it("keeps distinct account IDs in separate directories even when their old escaped forms collided", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "2" },
      arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
    })));

    const slashId = await cacheLessonAudioAssets(lesson, "https://api.example.test", "token", "a/b");
    const escapedLookingId = await cacheLessonAudioAssets(lesson, "https://api.example.test", "token", "a_2Fb");
    expect(slashId[0].localUri).toContain("/arctester-offline-audio/61-2f-62/");
    expect(escapedLookingId[0].localUri).toContain("/arctester-offline-audio/61-5f-32-46-62/");
    expect(slashId[0].localUri).not.toBe(escapedLookingId[0].localUri);
  });

  it("verifies downloaded bytes before persisting a local audio file", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "2" },
      arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
    })));

    const cached = await cacheLessonAudioAssets(lesson, "https://api.example.test/", "token", "user-1");
    expect(cached[0].localUri).toContain("offline-audio-lesson-scene_1");
    expect(files.writeAsStringAsync).toHaveBeenCalledWith(
      expect.stringContaining(".mp3"),
      "AQI=",
      { encoding: "base64" },
    );
  });

  it("reuses an existing cache file only when its stored bytes match the verified download", async () => {
    files.getInfoAsync.mockResolvedValue({ exists: true, size: 2 });
    files.readAsStringAsync.mockResolvedValue("AQI=");
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "2" },
      arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
    })));

    const cached = await cacheLessonAudioAssets(lesson, "https://api.example.test", "token", "user-1");
    expect(cached[0].localUri).toContain("offline-audio-lesson-scene_1");
    expect(files.readAsStringAsync).toHaveBeenCalledWith(
      expect.stringContaining(".mp3"),
      { encoding: "base64" },
    );
    expect(files.writeAsStringAsync).not.toHaveBeenCalled();
    expect(files.deleteAsync).not.toHaveBeenCalled();
  });

  it("replaces a same-size corrupted cache file instead of reusing it", async () => {
    files.getInfoAsync.mockResolvedValue({ exists: true, size: 2 });
    files.readAsStringAsync.mockResolvedValue("AgE=");
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "2" },
      arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
    })));

    await cacheLessonAudioAssets(lesson, "https://api.example.test", "token", "user-1");
    expect(files.deleteAsync).toHaveBeenCalledWith(
      expect.stringContaining(".mp3"),
      { idempotent: true },
    );
    expect(files.writeAsStringAsync).toHaveBeenCalledWith(
      expect.stringContaining(".mp3"),
      "AQI=",
      { encoding: "base64" },
    );
  });

  it("preserves an existing verified file when a later asset download fails", async () => {
    files.getInfoAsync.mockResolvedValue({ exists: true, size: 2 });
    files.readAsStringAsync.mockResolvedValue("AQI=");
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => "2" },
        arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
      })
      .mockResolvedValueOnce({ ok: false, status: 503 }));

    const lessonWithTwoAssets = {
      ...lesson,
      package: {
        ...lesson.package,
        audioAssets: [
          lesson.package.audioAssets[0],
          { ...lesson.package.audioAssets[0], assetId: "asset-2", sceneId: "scene_2" },
        ],
      },
    };
    await expect(cacheLessonAudioAssets(lessonWithTwoAssets, "https://api.example.test", "token", "user-1"))
      .rejects.toThrow("Could not download narration audio (503).");
    expect(files.writeAsStringAsync).not.toHaveBeenCalled();
    expect(files.deleteAsync).not.toHaveBeenCalled();
  });

  it("rejects a checksum mismatch and does not leave a partial file", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "2" },
      arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
    })));
    await expect(cacheLessonAudioAssets({
      ...lesson,
      package: { ...lesson.package, audioAssets: [{ ...lesson.package.audioAssets[0], sha256: "0".repeat(64) }] },
    }, "https://api.example.test", "token", "user-1")).rejects.toThrow("integrity check failed");
    expect(files.writeAsStringAsync).not.toHaveBeenCalled();
  });


  it("preserves narration files retained by a replacement lesson version", async () => {
    const retained = "file:///documents/arctester-offline-audio/shared.mp3";
    const obsolete = "file:///documents/arctester-offline-audio/old.mp3";
    await removeLessonAudioAssets({
      ...lesson,
      package: {
        ...lesson.package,
        audioAssets: [
          { ...lesson.package.audioAssets[0], localUri: retained },
          { ...lesson.package.audioAssets[0], assetId: "old", localUri: obsolete },
        ],
      },
    }, new Set([retained]));
    expect(files.deleteAsync).toHaveBeenCalledTimes(1);
    expect(files.deleteAsync).toHaveBeenCalledWith(obsolete, { idempotent: true });
    expect(files.deleteAsync).not.toHaveBeenCalledWith(retained, { idempotent: true });
  });

  it("removes only local audio files inside the app-owned cache directory", async () => {
    await removeLessonAudioAssets({
      ...lesson,
      package: {
        ...lesson.package,
        audioAssets: [
          { ...lesson.package.audioAssets[0], localUri: "file:///documents/arctester-offline-audio/scene.audio" },
          { ...lesson.package.audioAssets[0], assetId: "remote", localUri: "https://example.test/audio.mp3" },
        ],
      },
    });
    expect(files.deleteAsync).toHaveBeenCalledTimes(1);
    expect(files.deleteAsync).toHaveBeenCalledWith(
      "file:///documents/arctester-offline-audio/scene.audio",
      { idempotent: true },
    );
  });
});
