import * as SQLite from "expo-sqlite";
import type { PublishedLesson } from "./lessonPlayer";

export type OfflineLearningQuestion = {
  id: number;
  subject: string;
  topic: string | null;
  text: string;
  options: string[];
  difficulty: string;
};
export type OfflineLearningPackage = {
  schemaVersion: 2 | 3;
  practiceOnly?: true;
  exportedAt: string;
  total: number;
  subjects: string[];
  questions: OfflineLearningQuestion[];
};

const databases = new Map<string, Promise<SQLite.SQLiteDatabase>>();

async function database(userId: string) {
  if (!userId.trim()) throw new Error("A signed-in account is required for offline learning data.");
  let pending = databases.get(userId);
  if (!pending) {
    pending = SQLite.openDatabaseAsync("arctester-learning-" + userId + ".db");
    databases.set(userId, pending);
  }
  const db = await pending;
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS offline_learning_package (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      payload_json TEXT NOT NULL,
      downloaded_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS offline_lesson_package (
      lesson_id TEXT PRIMARY KEY NOT NULL,
      version_id TEXT,
      payload_json TEXT NOT NULL,
      downloaded_at TEXT NOT NULL
    );
  `);
  return db;
}

export function validateOfflineLearningPackage(value: unknown): OfflineLearningPackage {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The offline question bank is invalid.");
  }
  const item = value as Partial<OfflineLearningPackage>;
  if (
    (item.schemaVersion !== 2 && item.schemaVersion !== 3) ||
    (item.schemaVersion === 3 && item.practiceOnly !== true) ||
    typeof item.exportedAt !== "string" || !Number.isFinite(Date.parse(item.exportedAt)) ||
    !Array.isArray(item.subjects) || item.subjects.some((subject) => typeof subject !== "string") ||
    !Array.isArray(item.questions) || item.questions.length > 100000 ||
    item.total !== item.questions.length
  ) throw new Error("The offline question bank has an unsupported or incomplete format.");

  const ids = new Set<number>();
  for (const question of item.questions) {
    if (
      !question || !Number.isSafeInteger(question.id) || question.id <= 0 || ids.has(question.id) ||
      typeof question.subject !== "string" || !question.subject.trim() ||
      !(question.topic === null || typeof question.topic === "string") ||
      typeof question.text !== "string" || !question.text.trim() ||
      Object.prototype.hasOwnProperty.call(question, "correctIndex") ||
      Object.prototype.hasOwnProperty.call(question, "explanation") ||
      !Array.isArray(question.options) || question.options.length < 2 || question.options.length > 4 ||
      question.options.some((option) => typeof option !== "string" || !option.trim()) ||
      typeof question.difficulty !== "string"
    ) throw new Error("The offline question bank contains an invalid question.");
    ids.add(question.id);
  }
  return item as OfflineLearningPackage;
}

export async function saveOfflineLearningPackage(userId: string, value: unknown): Promise<void> {
  const pack = validateOfflineLearningPackage(value);
  const db = await database(userId);
  await db.runAsync(
    "INSERT INTO offline_learning_package (id, payload_json, downloaded_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, downloaded_at = excluded.downloaded_at",
    JSON.stringify(pack),
    new Date().toISOString(),
  );
}

export async function getOfflineLearningPackage(userId: string): Promise<OfflineLearningPackage | null> {
  const db = await database(userId);
  const row = await db.getFirstAsync<{ payload_json: string }>(
    "SELECT payload_json FROM offline_learning_package WHERE id = 1",
  );
  if (!row) return null;
  try { return validateOfflineLearningPackage(JSON.parse(row.payload_json)); }
  catch { throw new Error("The saved offline question bank is damaged. Download it again."); }
}

export async function clearOfflineLearningPackage(userId: string): Promise<void> {
  const db = await database(userId);
  await db.runAsync("DELETE FROM offline_learning_package WHERE id = 1");
}

export type OfflinePublishedLesson = {
  lesson: PublishedLesson;
  versionId: string | null;
  downloadedAt: string;
};

function validateOfflinePublishedLesson(value: unknown): OfflinePublishedLesson {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The saved lesson package is invalid.");
  }
  const item = value as Partial<OfflinePublishedLesson>;
  const lesson = item.lesson;
  const audioAssets = lesson?.package?.audioAssets;
  const assetIds = new Set<string>();
  const audioSceneIds = new Set<string>();
  const audioMetadataInvalid = audioAssets !== undefined && (
    !Array.isArray(audioAssets) || audioAssets.some((asset) => {
      if (
        !asset || typeof asset.assetId !== "string" || !asset.assetId.trim() ||
        typeof asset.sceneId !== "string" || !/^scene_\\d+$/.test(asset.sceneId) ||
        typeof asset.mimeType !== "string" || !asset.mimeType.startsWith("audio/") ||
        typeof asset.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(asset.sha256) ||
        (asset.localUri !== undefined && (typeof asset.localUri !== "string" || !asset.localUri.startsWith("file://")))
      ) return true;
      if (assetIds.has(asset.assetId) || audioSceneIds.has(asset.sceneId)) return true;
      assetIds.add(asset.assetId);
      audioSceneIds.add(asset.sceneId);
      return false;
    })
  );
  if (
    !lesson || typeof lesson !== "object" ||
    typeof lesson.id !== "string" || !lesson.id.trim() ||
    typeof lesson.title !== "string" || !lesson.title.trim() ||
    typeof lesson.subject !== "string" || typeof lesson.topic !== "string" ||
    !lesson.script || typeof lesson.script !== "object" ||
    !Array.isArray(lesson.storyboard?.scenes) || lesson.storyboard.scenes.length === 0 ||
    lesson.storyboard.scenes.length > 500 ||
    lesson.storyboard.scenes.some((scene) =>
      !scene || typeof scene.title !== "string" || typeof scene.narration !== "string" ||
      !Number.isInteger(scene.durationMs) || scene.durationMs <= 0 ||
      !scene.visual || !Array.isArray(scene.visual.items) || !Array.isArray(scene.visual.steps)
    ) ||
    !(item.versionId === null || (typeof item.versionId === "string" && !!item.versionId.trim())) ||
    item.versionId !== (lesson.package?.versionId ?? null) ||
    (lesson.package !== undefined && (
      !lesson.package || typeof lesson.package.versionId !== "string" || !lesson.package.versionId.trim()
    )) ||
    audioMetadataInvalid ||
    typeof item.downloadedAt !== "string" || !Number.isFinite(Date.parse(item.downloadedAt))
  ) {
    throw new Error("The saved lesson package has an unsupported or incomplete format.");
  }
  return item as OfflinePublishedLesson;
}

export async function saveOfflinePublishedLesson(
  userId: string,
  lesson: PublishedLesson,
): Promise<void> {
  const pack: OfflinePublishedLesson = {
    lesson,
    versionId: lesson.package?.versionId ?? null,
    downloadedAt: new Date().toISOString(),
  };
  const validated = validateOfflinePublishedLesson(pack);
  const db = await database(userId);
  await db.runAsync(
    "INSERT INTO offline_lesson_package (lesson_id, version_id, payload_json, downloaded_at) VALUES (?, ?, ?, ?) ON CONFLICT(lesson_id) DO UPDATE SET version_id = excluded.version_id, payload_json = excluded.payload_json, downloaded_at = excluded.downloaded_at",
    validated.lesson.id,
    validated.versionId,
    JSON.stringify(validated),
    validated.downloadedAt,
  );
}

export async function getOfflinePublishedLesson(
  userId: string,
  lessonId: string,
): Promise<OfflinePublishedLesson | null> {
  const db = await database(userId);
  const row = await db.getFirstAsync<{ payload_json: string }>(
    "SELECT payload_json FROM offline_lesson_package WHERE lesson_id = ?",
    lessonId,
  );
  if (!row) return null;
  try {
    const pack = validateOfflinePublishedLesson(JSON.parse(row.payload_json));
    if (pack.lesson.id !== lessonId) throw new Error("Saved lesson identifier mismatch.");
    return pack;
  } catch {
    throw new Error("The saved lesson is damaged. Download it again.");
  }
}

export async function listOfflinePublishedLessonIds(userId: string): Promise<string[]> {
  const db = await database(userId);
  const rows = await db.getAllAsync<{ lesson_id: string }>(
    "SELECT lesson_id FROM offline_lesson_package ORDER BY downloaded_at DESC",
  );
  return rows.map((row) => row.lesson_id);
}

export async function listOfflinePublishedLessons(userId: string): Promise<OfflinePublishedLesson[]> {
  const db = await database(userId);
  const rows = await db.getAllAsync<{ payload_json: string }>(
    "SELECT payload_json FROM offline_lesson_package ORDER BY downloaded_at DESC",
  );
  return rows.map((row) => {
    try { return validateOfflinePublishedLesson(JSON.parse(row.payload_json)); }
    catch { throw new Error("A saved lesson is damaged. Remove it and download it again."); }
  });
}

export async function removeOfflinePublishedLesson(userId: string, lessonId: string): Promise<void> {
  const db = await database(userId);
  await db.runAsync("DELETE FROM offline_lesson_package WHERE lesson_id = ?", lessonId);
}
