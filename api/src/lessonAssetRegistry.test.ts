import { describe, expect, it } from "vitest";
import { searchLessonAssetRegistry, type LessonAssetRegistryRecord } from "./lessonAssetRegistry.js";

const assets: LessonAssetRegistryRecord[] = [
  {
    assetId: "diagram_01", sceneId: "scene_1", role: "VECTOR", mimeType: "image/svg+xml",
    name: "Queue diagram", description: "Animated first in first out illustration",
    tags: ["queue", "fifo"], creator: "ArcTester", source: "Original artwork",
    license: "CC BY 4.0", licenseUrl: "https://example.org/cc-by",
    renderer: "SVG", supportedActions: ["reveal_step"], altText: "Queue data structure",
    objectKey: "lessons/a/v1/assets/diagram.svg",
  },
  {
    assetId: "audio_01", sceneId: "scene_2", role: "AUDIO", mimeType: "audio/mpeg",
    name: "Stack narration", description: "Spoken explanation", voice: "Aria",
    model: "Magpie", locale: "en-IN", objectKey: "lessons/a/v1/assets/audio.mp3",
  },
  {
    assetId: "image_legacy", role: "IMAGE", mimeType: "image/png",
    objectKey: "lessons/a/v1/assets/legacy.png",
  },
];

describe("lesson asset registry search", () => {
  it("matches all whitespace-separated terms across metadata without requiring phrase order", () => {
    expect(searchLessonAssetRegistry(assets, { query: "fifo example.org" }).map((asset) => asset.assetId))
      .toEqual(["diagram_01"]);
    expect(searchLessonAssetRegistry(assets, { query: "queue animated" }).map((asset) => asset.assetId))
      .toEqual(["diagram_01"]);
  });

  it("searches accessibility, creator, voice and model metadata", () => {
    expect(searchLessonAssetRegistry(assets, { query: "data structure original" }).map((asset) => asset.assetId))
      .toEqual(["diagram_01"]);
    expect(searchLessonAssetRegistry(assets, { query: "aria magpie" }).map((asset) => asset.assetId))
      .toEqual(["audio_01"]);
  });

  it("combines role, renderer and licensed-only filters", () => {
    expect(searchLessonAssetRegistry(assets, { role: "VECTOR", renderer: "SVG", licensedOnly: true }))
      .toEqual([assets[0]]);
    expect(searchLessonAssetRegistry(assets, { role: "AUDIO", licensedOnly: true })).toEqual([]);
  });

  it("keeps legacy records searchable and sorts by display name with a stable fallback", () => {
    expect(searchLessonAssetRegistry(assets, { query: "image/png" }).map((asset) => asset.assetId))
      .toEqual(["image_legacy"]);
    expect(searchLessonAssetRegistry(assets).map((asset) => asset.assetId))
      .toEqual(["image_legacy", "diagram_01", "audio_01"]);
  });
});
