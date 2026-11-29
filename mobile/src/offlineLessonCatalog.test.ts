import { describe, expect, it } from "vitest";
import { mergeLessonCatalogWithOffline, type LessonCatalogEntry, type OfflineLessonCatalogEntry } from "./offlineLessonCatalog";

const remote: LessonCatalogEntry[] = [{
  id: "remote-lesson",
  title: "Remote",
  subject: "CSE",
  topic: "Stacks",
  updatedAt: "2026-11-29T00:00:00.000Z",
  package: { versionId: "v2", version: 2, schemaVersion: 2, manifestSha256: "abc" },
}];

const offline: OfflineLessonCatalogEntry[] = [
  {
    lesson: { id: "remote-lesson", title: "Stale local copy", subject: "CSE", topic: "Stacks" },
    versionId: "v1",
    downloadedAt: "2026-11-28T00:00:00.000Z",
  },
  {
    lesson: { id: "offline-only", title: "Downloaded lesson", subject: "CSE", topic: "Queues" },
    versionId: "v3",
    downloadedAt: "2026-11-27T00:00:00.000Z",
  },
];

describe("mergeLessonCatalogWithOffline", () => {
  it("keeps the server catalog first and appends locally downloaded lessons missing from it", () => {
    expect(mergeLessonCatalogWithOffline(remote, offline)).toEqual([
      remote[0],
      {
        id: "offline-only",
        title: "Downloaded lesson",
        subject: "CSE",
        topic: "Queues",
        updatedAt: "2026-11-27T00:00:00.000Z",
        package: { versionId: "v3", version: 1, schemaVersion: 1, manifestSha256: "" },
      },
    ]);
  });

  it("does not duplicate remote lessons or mutate either input", () => {
    const remoteBefore = structuredClone(remote);
    const offlineBefore = structuredClone(offline);
    const merged = mergeLessonCatalogWithOffline(remote, offline);
    expect(merged.filter((item) => item.id === "remote-lesson")).toHaveLength(1);
    expect(remote).toEqual(remoteBefore);
    expect(offline).toEqual(offlineBefore);
  });

  it("returns remote lessons unchanged when there are no offline downloads", () => {
    expect(mergeLessonCatalogWithOffline(remote, [])).toEqual(remote);
  });
});
