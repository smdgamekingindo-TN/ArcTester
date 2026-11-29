export type OfflineLessonCatalogEntry = {
  lesson: { id: string; title: string; subject: string; topic: string };
  versionId: string | null;
  downloadedAt: string;
};

export type LessonCatalogEntry = {
  id: string;
  title: string;
  subject: string;
  topic: string;
  updatedAt: string;
  package: { versionId: string; version: number; schemaVersion: number; manifestSha256: string } | null;
};

/** Keep locally downloaded lessons discoverable while online catalog requests succeed. */
export function mergeLessonCatalogWithOffline(
  remote: LessonCatalogEntry[],
  offline: OfflineLessonCatalogEntry[],
): LessonCatalogEntry[] {
  const remoteIds = new Set(remote.map((lesson) => lesson.id));
  const offlineOnly = offline
    .filter(({ lesson }) => !remoteIds.has(lesson.id))
    .map(({ lesson, versionId, downloadedAt }) => ({
      id: lesson.id,
      title: lesson.title,
      subject: lesson.subject,
      topic: lesson.topic,
      updatedAt: downloadedAt,
      package: versionId
        ? { versionId, version: 1, schemaVersion: 1, manifestSha256: "" }
        : null,
    }));
  return [...remote, ...offlineOnly];
}
