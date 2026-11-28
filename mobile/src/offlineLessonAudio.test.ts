import { afterEach, describe, expect, it, vi } from "vitest";

const files = vi.hoisted(() => ({
  documentDirectory: "file:///documents/",
  makeDirectoryAsync: vi.fn(async () => undefined),
  writeAsStringAsync: vi.fn(async () => undefined),
  deleteAsync: vi.fn(async () => undefined),
}));

vi.mock("expo-file-system/legacy", () => ({
  documentDirectory: files.documentDirectory,
  makeDirectoryAsync: files.makeDirectoryAsync,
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
  files.writeAsStringAsync.mockClear();
  files.deleteAsync.mockClear();
});

describe("offline lesson narration cache", () => {
  it("verifies downloaded bytes before persisting a local audio file", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => "2" },
      arrayBuffer: async () => new Uint8Array([1, 2]).buffer,
    })));

    const cached = await cacheLessonAudioAssets(lesson, "https://api.example.test/", "token");
    expect(cached[0].localUri).toContain("offline-audio-lesson-scene_1");
    expect(files.writeAsStringAsync).toHaveBeenCalledWith(
      expect.stringContaining(".audio"),
      "AQI=",
      { encoding: "base64" },
    );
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
    }, "https://api.example.test", "token")).rejects.toThrow("integrity check failed");
    expect(files.writeAsStringAsync).not.toHaveBeenCalled();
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
