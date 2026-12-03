import { Router } from "express";
import { z } from "zod";
import type { PrismaClient } from "@prisma/client";
import { requireAdmin, requireAuth, type AuthedRequest } from "./auth.js";
import { LessonStoryboardSchema } from "./lessonGeneration.js";
import {
  assertLessonPackageObjectKey,
  canonicalLessonPackageJson,
  lessonAssetObjectKey,
  lessonSceneObjectKey,
  LessonPackageManifestSchema,
  getLessonAssetMetadataWarnings,
  sha256Hex,
  type LessonPackageManifest,
} from "./lessonPackage.js";
import { publishImmutableLessonPackage, type LessonPackageObjectStore } from "./lessonPackagePublisher.js";
import { GoogleDriveObjectStorage, GoogleDriveStorageError, getDriveConnection } from "./googleDriveStorage.js";
import { searchLessonAssetRegistry } from "./lessonAssetRegistry.js";
import { splitLessonInteraction } from "./lessonInteractions.js";

type LessonAudioForPackage = { sceneIndex: number; storagePath: string; mimeType: string; sizeBytes: number; narrationHash: string; voice: string; model: string };
type LessonAudioLoader = (lessonId: string) => Promise<LessonAudioForPackage[]>;

async function loadLessonAudioAssets(db: PrismaClient, lessonId: string): Promise<LessonAudioForPackage[]> {
  return db.lessonAudioAsset.findMany({ where: { lessonDraftId: lessonId }, select: { sceneIndex: true, storagePath: true, mimeType: true, sizeBytes: true, narrationHash: true, voice: true, model: true }, orderBy: { sceneIndex: 'asc' } });
}

async function readStoredLessonAudio(lessonId: string, sceneIndex: number, storagePath: string, expectedSize: number): Promise<Uint8Array> {
  if (!storagePath.startsWith('lesson-audio/' + lessonId + '/' + sceneIndex + '-') || !/^lesson-audio\/[A-Za-z0-9_-]{1,64}\/[0-9]+-[a-f0-9]{20}\.(mp3|ogg|wav)$/.test(storagePath)) throw new Error("LESSON_AUDIO_ASSET_INTEGRITY_FAILED");
  const baseUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const bucket = process.env.SUPABASE_AUDIO_BUCKET?.trim() || 'arctester-lesson-audio';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!baseUrl || !serviceKey) throw new Error('LESSON_AUDIO_STORAGE_NOT_CONFIGURED');
  const encodedPath = storagePath.split('/').map(encodeURIComponent).join('/');
  const url = baseUrl + '/storage/v1/object/' + encodeURIComponent(bucket) + '/' + encodedPath;
  const response = await fetch(url, { headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey } });
  if (!response.ok) throw new Error('LESSON_AUDIO_ASSET_UNAVAILABLE');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== expectedSize || bytes.byteLength < 44 || bytes.byteLength > 12 * 1024 * 1024) throw new Error('LESSON_AUDIO_ASSET_INTEGRITY_FAILED');
  return bytes;
}

function audioExtension(mimeType: string): 'mp3' | 'ogg' | 'wav' {
  if (mimeType === 'audio/mpeg') return 'mp3';
  if (mimeType === 'audio/ogg') return 'ogg';
  if (mimeType === 'audio/wav') return 'wav';
  throw new Error('LESSON_AUDIO_MIME_UNSUPPORTED');
}
export async function publishLessonDraftVersion(
  db: PrismaClient,
  lessonId: string,
  adminId: number,
  store: LessonPackageObjectStore,
  audioLoader: LessonAudioLoader = (id) => loadLessonAudioAssets(db, id),
) {
  const draft = await db.lessonDraft.findUnique({
    where: { id: lessonId },
    select: { id: true, title: true, subject: true, topic: true, storyboardJson: true, status: true },
  });
  if (!draft) throw new Error("LESSON_DRAFT_NOT_FOUND");
  if (draft.status !== "DRAFT" && draft.status !== "PUBLISHED") throw new Error("LESSON_DRAFT_NOT_PUBLISHABLE");

  const storyboard = LessonStoryboardSchema.parse(JSON.parse(draft.storyboardJson) as unknown);
  const latest = await db.lessonVersion.findFirst({
    where: { lessonDraftId: lessonId },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  const versionNumber = (latest?.version ?? 0) + 1;
  const version = await db.lessonVersion.create({
    data: {
      lessonDraftId: lessonId,
      version: versionNumber,
      packageSchemaVersion: 1,
      status: "UPLOADING",
      createdById: adminId,
    },
    select: { id: true },
  });
  const createdAt = new Date().toISOString();
  const scenes: LessonPackageManifest["scenes"] = [];
  const objects: { key: string; bytes: Uint8Array; contentType: string }[] = [];
  const checkpointKeys: { lessonVersionId: string; sceneId: string; answerKeyJson: string }[] = [];
  storyboard.scenes.forEach((scene, index) => {
    const sceneId = `scene_${index + 1}`;
    let publishedScene = scene;
    if (scene.interaction) {
      const { publicInteraction, answerKey } = splitLessonInteraction(scene.interaction);
      checkpointKeys.push({ lessonVersionId: version.id, sceneId, answerKeyJson: JSON.stringify(answerKey) });
      publishedScene = { ...scene, interaction: publicInteraction as unknown as typeof scene.interaction };
    }
    // Only student-visible presentation fields enter the immutable package.
    const bytes = new TextEncoder().encode(canonicalLessonPackageJson(publishedScene));
    const hash = sha256Hex(bytes);
    const objectKey = lessonSceneObjectKey(lessonId, version.id, sceneId, hash);
    scenes.push({ sceneId, position: index, objectKey, sizeBytes: bytes.byteLength, sha256: hash, durationMs: scene.durationMs });
    objects.push({ key: objectKey, bytes, contentType: "application/json" });
  });
  const audioAssets: LessonPackageManifest['assets'] = [];
  for (const audio of await audioLoader(lessonId)) {
    const scene = storyboard.scenes[audio.sceneIndex];
    if (!scene || audio.narrationHash !== sha256Hex(scene.narration.trim())) continue;
    const mimeType = audio.mimeType as 'audio/mpeg' | 'audio/ogg' | 'audio/wav';
    const bytes = await readStoredLessonAudio(lessonId, audio.sceneIndex, audio.storagePath, audio.sizeBytes);
    const validAudio = mimeType === "audio/wav"
      ? Buffer.from(bytes).toString("ascii", 0, 4) === "RIFF" && Buffer.from(bytes).toString("ascii", 8, 12) === "WAVE"
      : mimeType === "audio/ogg"
        ? Buffer.from(bytes).toString("ascii", 0, 4) === "OggS"
        : Buffer.from(bytes).toString("ascii", 0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
    if (!validAudio) throw new Error("LESSON_AUDIO_ASSET_INTEGRITY_FAILED");
    const digest = sha256Hex(bytes);
    const assetId = 'audio_scene_' + (audio.sceneIndex + 1);
    const objectKey = lessonAssetObjectKey(lessonId, version.id, assetId, digest, audioExtension(mimeType));
    audioAssets.push({
      assetId,
      sceneId: 'scene_' + (audio.sceneIndex + 1),
      role: 'AUDIO',
      objectKey,
      mimeType,
      sizeBytes: bytes.byteLength,
      sha256: digest,
      narrationHash: audio.narrationHash,
      locale: 'en-IN',
      name: 'Scene ' + (audio.sceneIndex + 1) + ' narration',
      description: 'Narration audio for this lesson scene.',
      renderer: 'AUDIO',
      voice: audio.voice,
      model: audio.model,
    });
    objects.push({ key: objectKey, bytes, contentType: mimeType });
  }
  const manifest = LessonPackageManifestSchema.parse({
    packageSchemaVersion: 1,
    lessonId,
    versionId: version.id,
    createdAt,
    title: draft.title,
    subject: draft.subject,
    topic: draft.topic,
    locale: "en-IN",
    durationMs: storyboard.scenes.reduce((sum, scene) => sum + scene.durationMs, 0),
    scenes,
    assets: audioAssets,
  });
  const metadataWarnings = getLessonAssetMetadataWarnings(manifest.assets);
  try {
    const published = await publishImmutableLessonPackage(store, manifest, objects);
    const verifiedAt = new Date();
    await db.$transaction(async (tx) => {
      await tx.lessonVersion.update({
        where: { id: version.id },
        data: {
          status: "READY",
          manifestKey: published.manifestKey,
          manifestSha256: published.manifestSha256,
          manifestSizeBytes: published.manifestSizeBytes,
          validationJson: JSON.stringify({ sceneCount: scenes.length, audioAssetCount: audioAssets.length, uploadedObjectCount: published.uploadedObjectCount, reusedObjectCount: published.reusedObjectCount, metadataWarnings }),
          verifiedAt,
        },
      });
      if (checkpointKeys.length > 0) {
        await tx.lessonCheckpointKey.createMany({ data: checkpointKeys });
      }
      await tx.lessonVersionAsset.createMany({
        data: [
          ...scenes.map((scene) => ({
            lessonVersionId: version.id,
            assetId: scene.sceneId,
            sceneId: scene.sceneId,
            role: "SCENE",
            objectKey: scene.objectKey,
            mimeType: "application/json",
            sizeBytes: scene.sizeBytes,
            sha256: scene.sha256,
            durationMs: scene.durationMs,
          })),
          ...audioAssets.map((asset) => ({
            lessonVersionId: version.id,
            assetId: asset.assetId,
            sceneId: asset.sceneId,
            role: asset.role,
            objectKey: asset.objectKey,
            mimeType: asset.mimeType,
            sizeBytes: asset.sizeBytes,
            sha256: asset.sha256,
            locale: asset.locale,
            narrationHash: asset.narrationHash,
            name: asset.name,
            description: asset.description,
            tags: asset.tags ?? [],
            creator: asset.creator,
            source: asset.source,
            license: asset.license,
            licenseUrl: asset.licenseUrl,
            acquiredAt: asset.acquiredAt ? new Date(asset.acquiredAt) : null,
            versionLabel: asset.version,
            renderer: asset.renderer,
            supportedActions: asset.supportedActions ?? [],
            altText: asset.altText,
            voice: asset.voice,
            model: asset.model,
          })),
        ],
      });
      const updated = await tx.lessonDraft.updateMany({
        where: { id: lessonId, status: { in: ["DRAFT", "PUBLISHED"] }, storyboardJson: draft.storyboardJson },
        data: { status: "PUBLISHED", activeVersionId: version.id },
      });
      if (updated.count !== 1) throw new Error("LESSON_DRAFT_CHANGED_DURING_PUBLISH");
    });
    return {
      versionId: version.id,
      version: versionNumber,
      manifestKey: published.manifestKey,
      manifestSha256: published.manifestSha256,
      sceneCount: scenes.length,
      audioAssetCount: audioAssets.length,
      uploadedObjectCount: published.uploadedObjectCount,
      reusedObjectCount: published.reusedObjectCount,
      metadataWarnings,
    };
  } catch (error) {
    await db.lessonVersion.updateMany({ where: { id: version.id, status: "UPLOADING" }, data: { status: "FAILED" } }).catch(() => undefined);
    throw error;
  }
}


type ImmutableLessonBackup = {
  packageFormat: "arctester-immutable-lesson-v1";
  manifest: unknown;
  objects: { key: string; contentType: string; sizeBytes: number; sha256: string; dataBase64: string }[];
  checkpointKeys: { sceneId: string; answerKeyJson: string }[];
};

const ImmutableLessonBackupSchema = z.object({
  packageFormat: z.literal("arctester-immutable-lesson-v1"),
  exportedAt: z.string().datetime().optional(),
  lesson: z.object({ title: z.string().max(180), subject: z.string().max(100), topic: z.string().max(160) }).strict().optional(),
  version: z.object({ id: z.string().max(64), number: z.number().int().positive() }).strict().optional(),
  manifest: z.unknown(),
  objects: z.array(z.object({
    key: z.string().min(1).max(512),
    contentType: z.string().min(1).max(120),
    sizeBytes: z.number().int().positive().max(25 * 1024 * 1024),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    dataBase64: z.string().min(1).max(36 * 1024 * 1024),
  }).strict()).max(2500),
  checkpointKeys: z.array(z.object({
    sceneId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    answerKeyJson: z.string().min(2).max(100_000),
  }).strict()).max(500),
}).strict();

function importedAssetExtension(mimeType: string): string {
  const extensions: Record<string, string> = {
    "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav",
    "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp",
    "image/svg+xml": "svg", "text/vtt": "vtt",
  };
  const extension = extensions[mimeType];
  if (!extension) throw new Error("LESSON_BACKUP_MIME_UNSUPPORTED");
  return extension;
}

/** Re-publishes a verified portable backup under a fresh immutable version namespace. */
export async function importImmutableLessonBackup(
  db: PrismaClient,
  lessonId: string,
  adminId: number,
  store: LessonPackageObjectStore,
  rawBackup: unknown,
) {
  const backup = ImmutableLessonBackupSchema.parse(rawBackup) as ImmutableLessonBackup;
  const sourceManifest = LessonPackageManifestSchema.parse(backup.manifest);
  if (sourceManifest.lessonId !== lessonId) throw new Error("LESSON_BACKUP_WRONG_LESSON");
  const draft = await db.lessonDraft.findUnique({
    where: { id: lessonId },
    select: { id: true, status: true, activeVersionId: true },
  });
  if (!draft) throw new Error("LESSON_DRAFT_NOT_FOUND");
  if (draft.status !== "DRAFT" && draft.status !== "PUBLISHED") throw new Error("LESSON_DRAFT_NOT_IMPORTABLE");

  const expected = new Map<string, { sha256: string; sizeBytes: number; contentType: string }>();
  for (const scene of sourceManifest.scenes) expected.set(scene.objectKey, { sha256: scene.sha256, sizeBytes: scene.sizeBytes, contentType: "application/json" });
  for (const asset of sourceManifest.assets) expected.set(asset.objectKey, { sha256: asset.sha256, sizeBytes: asset.sizeBytes, contentType: asset.mimeType });
  if (backup.objects.length !== expected.size) throw new Error("LESSON_BACKUP_OBJECT_SET_INVALID");
  const sourceObjects = new Map<string, Uint8Array>();
  let totalBytes = 0;
  for (const object of backup.objects) {
    if (sourceObjects.has(object.key) || !expected.has(object.key)) throw new Error("LESSON_BACKUP_OBJECT_SET_INVALID");
    const descriptor = expected.get(object.key)!;
    const bytes = Buffer.from(object.dataBase64, "base64");
    if (bytes.toString("base64") !== object.dataBase64 || bytes.byteLength !== object.sizeBytes ||
        object.sizeBytes !== descriptor.sizeBytes || object.sha256 !== descriptor.sha256 ||
        object.contentType !== descriptor.contentType || sha256Hex(bytes) !== descriptor.sha256) {
      throw new Error("LESSON_BACKUP_OBJECT_INTEGRITY_FAILED");
    }
    totalBytes += bytes.byteLength;
    if (totalBytes > 25 * 1024 * 1024) throw new Error("LESSON_BACKUP_TOO_LARGE");
    sourceObjects.set(object.key, bytes);
  }
  const sceneIds = new Set(sourceManifest.scenes.map((scene) => scene.sceneId));
  const checkpointSceneIds = new Set<string>();
  for (const item of backup.checkpointKeys) {
    if (!sceneIds.has(item.sceneId) || checkpointSceneIds.has(item.sceneId)) throw new Error("LESSON_BACKUP_CHECKPOINT_KEYS_INVALID");
    JSON.parse(item.answerKeyJson);
    checkpointSceneIds.add(item.sceneId);
  }

  const latest = await db.lessonVersion.findFirst({ where: { lessonDraftId: lessonId }, orderBy: { version: "desc" }, select: { version: true } });
  const versionNumber = (latest?.version ?? 0) + 1;
  const version = await db.lessonVersion.create({
    data: { lessonDraftId: lessonId, version: versionNumber, packageSchemaVersion: 1, status: "UPLOADING", createdById: adminId },
    select: { id: true },
  });
  const keyMap = new Map<string, string>();
  const scenes = sourceManifest.scenes.map((scene) => {
    const bytes = sourceObjects.get(scene.objectKey)!;
    const objectKey = lessonSceneObjectKey(lessonId, version.id, scene.sceneId, scene.sha256);
    keyMap.set(scene.objectKey, objectKey);
    return { ...scene, objectKey, sizeBytes: bytes.byteLength };
  });
  const assets = sourceManifest.assets.map((asset) => {
    const bytes = sourceObjects.get(asset.objectKey)!;
    const objectKey = lessonAssetObjectKey(lessonId, version.id, asset.assetId, asset.sha256, importedAssetExtension(asset.mimeType));
    keyMap.set(asset.objectKey, objectKey);
    return { ...asset, objectKey, sizeBytes: bytes.byteLength };
  });
  const manifest = LessonPackageManifestSchema.parse({
    ...sourceManifest, versionId: version.id, createdAt: new Date().toISOString(), scenes, assets,
  });
  const objects = [
    ...sourceManifest.scenes.map((scene) => ({ key: keyMap.get(scene.objectKey)!, bytes: sourceObjects.get(scene.objectKey)!, contentType: "application/json" })),
    ...sourceManifest.assets.map((asset) => ({ key: keyMap.get(asset.objectKey)!, bytes: sourceObjects.get(asset.objectKey)!, contentType: asset.mimeType })),
  ];
  try {
    const published = await publishImmutableLessonPackage(store, manifest, objects);
    const verifiedAt = new Date();
    await db.$transaction(async (tx) => {
      await tx.lessonVersion.update({
        where: { id: version.id },
        data: {
          status: "READY", manifestKey: published.manifestKey, manifestSha256: published.manifestSha256,
          manifestSizeBytes: published.manifestSizeBytes, verifiedAt, publishedAt: verifiedAt,
          validationJson: JSON.stringify({ importedFromVersion: sourceManifest.versionId, sceneCount: scenes.length, assetCount: assets.length, uploadedObjectCount: published.uploadedObjectCount, reusedObjectCount: published.reusedObjectCount }),
        },
      });
      if (backup.checkpointKeys.length) {
        await tx.lessonCheckpointKey.createMany({ data: backup.checkpointKeys.map((item) => ({ lessonVersionId: version.id, ...item })) });
      }
      await tx.lessonVersionAsset.createMany({
        data: [
          ...scenes.map((scene) => ({
            lessonVersionId: version.id, assetId: scene.sceneId, sceneId: scene.sceneId, role: "SCENE",
            objectKey: scene.objectKey, mimeType: "application/json", sizeBytes: scene.sizeBytes,
            sha256: scene.sha256, durationMs: scene.durationMs,
          })),
          ...assets.map((asset) => ({
            lessonVersionId: version.id, assetId: asset.assetId, sceneId: asset.sceneId ?? null,
            role: asset.role, objectKey: asset.objectKey, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes,
            sha256: asset.sha256, durationMs: asset.durationMs ?? null, locale: asset.locale ?? null,
            narrationHash: asset.narrationHash ?? null, name: asset.name ?? null, description: asset.description ?? null,
            tags: asset.tags ?? [], creator: asset.creator ?? null, source: asset.source ?? null,
            license: asset.license ?? null, licenseUrl: asset.licenseUrl ?? null,
            acquiredAt: asset.acquiredAt ? new Date(asset.acquiredAt) : null, versionLabel: asset.version ?? null,
            renderer: asset.renderer ?? null, supportedActions: asset.supportedActions ?? [],
            altText: asset.altText ?? null, voice: asset.voice ?? null, model: asset.model ?? null,
          })),
        ],
      });
      const updated = await tx.lessonDraft.updateMany({
        where: { id: lessonId, status: draft.status, activeVersionId: draft.activeVersionId },
        data: { status: "PUBLISHED", activeVersionId: version.id },
      });
      if (updated.count !== 1) throw new Error("LESSON_DRAFT_CHANGED_DURING_IMPORT");
    });
    return { versionId: version.id, version: versionNumber, sceneCount: scenes.length, assetCount: assets.length, uploadedObjectCount: published.uploadedObjectCount, reusedObjectCount: published.reusedObjectCount, manifestSha256: published.manifestSha256 };
  } catch (error) {
    await db.lessonVersion.updateMany({ where: { id: version.id, status: "UPLOADING" }, data: { status: "FAILED" } }).catch(() => undefined);
    throw error;
  }
}


export async function rollbackLessonDraftVersion(db: PrismaClient, lessonId: string, targetVersionId: string) {
  const draft = await db.lessonDraft.findUnique({ where: { id: lessonId }, select: { id: true, status: true, activeVersionId: true } });
  if (!draft) throw new Error("LESSON_DRAFT_NOT_FOUND");
  if (draft.status !== "PUBLISHED" || !draft.activeVersionId) throw new Error("LESSON_DRAFT_NOT_PUBLISHED");
  const target = await db.lessonVersion.findFirst({
    where: { id: targetVersionId, lessonDraftId: lessonId, status: "READY" },
    select: { id: true, version: true },
  });
  if (!target) throw new Error("LESSON_VERSION_NOT_RESTORABLE");
  if (target.id === draft.activeVersionId) throw new Error("LESSON_VERSION_ALREADY_ACTIVE");
  const changed = await db.lessonDraft.updateMany({
    where: { id: lessonId, status: "PUBLISHED", activeVersionId: draft.activeVersionId },
    data: { activeVersionId: target.id },
  });
  if (changed.count !== 1) throw new Error("LESSON_DRAFT_CHANGED_DURING_ROLLBACK");
  return { versionId: target.id, version: target.version };
}

export function lessonPackageAdminRouter(db: PrismaClient): Router {
  const router = Router();
  router.get("/admin/lesson-assets", requireAuth, requireAdmin(db), async (req, res, next) => {
    try {
      const query = typeof req.query.query === "string" ? req.query.query.trim() : "";
      const role = typeof req.query.role === "string" ? req.query.role : undefined;
      const renderer = typeof req.query.renderer === "string" ? req.query.renderer : undefined;
      const licensedOnlyValue = typeof req.query.licensedOnly === "string" ? req.query.licensedOnly : "false";
      const limitValue = typeof req.query.limit === "string" ? Number(req.query.limit) : 50;
      const offsetValue = typeof req.query.offset === "string" ? Number(req.query.offset) : 0;
      const roles = new Set(["SCENE", "AUDIO", "IMAGE", "VECTOR", "CAPTION", "PACKAGE"]);
      const renderers = new Set(["SVG", "CSS", "IMAGE", "AUDIO", "CAPTION", "NATIVE"]);
      if (query.length > 120) return res.status(400).json({ error: "Asset search query must be 120 characters or fewer." });
      if (role && !roles.has(role)) return res.status(400).json({ error: "Asset role filter is invalid." });
      if (renderer && !renderers.has(renderer)) return res.status(400).json({ error: "Asset renderer filter is invalid." });
      if (licensedOnlyValue !== "true" && licensedOnlyValue !== "false") return res.status(400).json({ error: "licensedOnly must be true or false." });
      if (!Number.isSafeInteger(limitValue) || limitValue < 1 || limitValue > 100) return res.status(400).json({ error: "Asset page limit must be between 1 and 100." });
      if (!Number.isSafeInteger(offsetValue) || offsetValue < 0 || offsetValue > 10000) return res.status(400).json({ error: "Asset page offset is invalid." });
      const records = await db.lessonVersionAsset.findMany({
        where: { lessonVersion: { status: "READY" } },
        include: { lessonVersion: { select: { version: true, lessonDraft: { select: { id: true, title: true, subject: true, topic: true } } } } },
        orderBy: [{ createdAt: "desc" }, { assetId: "asc" }],
        take: 5000,
      });
      const matches = searchLessonAssetRegistry(records, {
        query,
        role,
        renderer,
        licensedOnly: licensedOnlyValue === "true",
      });
      return res.json({
        assets: matches.slice(offsetValue, offsetValue + limitValue),
        total: matches.length,
        limit: limitValue,
        offset: offsetValue,
        hasMore: matches.length > offsetValue + limitValue,
        truncated: records.length === 5000,
      });
    } catch (error) {
      next(error);
    }
  });
  router.get("/admin/lesson-drafts/:id/versions", requireAuth, requireAdmin(db), async (req, res, next) => {
    try {
      const lessonId = req.params.id;
      if (!lessonId || !/^[A-Za-z0-9_-]{1,64}$/.test(lessonId)) return res.status(400).json({ error: "Lesson ID is invalid." });
      const draft = await db.lessonDraft.findUnique({ where: { id: lessonId }, select: { id: true, status: true, activeVersionId: true } });
      if (!draft) return res.status(404).json({ error: "Lesson draft was not found." });
      const versions = await db.lessonVersion.findMany({
        where: { lessonDraftId: lessonId },
        select: { id: true, version: true, status: true, createdAt: true, verifiedAt: true, publishedAt: true, manifestSha256: true },
        orderBy: { version: "desc" },
      });
      return res.json({ versions: versions.map((version) => ({ ...version, isActive: version.id === draft.activeVersionId })) });
    } catch (error) { return next(error); }
  });
  router.get("/admin/lesson-drafts/:id/versions/:versionId/export", requireAuth, requireAdmin(db), async (req, res, next) => {
    try {
      const lessonId = req.params.id;
      const versionId = req.params.versionId;
      if (!lessonId || !/^[A-Za-z0-9_-]{1,64}$/.test(lessonId) || !versionId || !/^[A-Za-z0-9_-]{1,64}$/.test(versionId)) {
        return res.status(400).json({ error: "Lesson or version ID is invalid." });
      }
      const version = await db.lessonVersion.findFirst({
        where: { id: versionId, lessonDraftId: lessonId, status: "READY" },
        select: {
          id: true, version: true, manifestKey: true, manifestSha256: true, manifestSizeBytes: true,
          lessonDraft: { select: { title: true, subject: true, topic: true } },
        },
      });
      if (!version || !version.manifestKey || !version.manifestSha256) return res.status(404).json({ error: "A verified published version was not found." });
      if (!(await getDriveConnection(db))) return res.status(503).json({ error: "Google Drive is not connected. Connect it in Admin → Server monitor." });
      let storage: GoogleDriveObjectStorage;
      try { storage = new GoogleDriveObjectStorage(db); }
      catch { return res.status(503).json({ error: "Google Drive lesson storage is not connected." }); }
      const manifestObject = await storage.getObject(version.manifestKey);
      if (manifestObject.bytes.byteLength !== version.manifestSizeBytes || manifestObject.metadata.sha256 !== version.manifestSha256) {
        return res.status(409).json({ error: "The stored lesson manifest failed its database integrity check." });
      }
      const manifest = LessonPackageManifestSchema.parse(JSON.parse(new TextDecoder().decode(manifestObject.bytes)));
      if (manifest.lessonId !== lessonId || manifest.versionId !== versionId || manifest.versionId !== version.id) {
        return res.status(409).json({ error: "The stored lesson manifest does not match the requested version." });
      }
      const descriptors = [
        ...manifest.scenes.map((item) => ({ key: item.objectKey, sha256: item.sha256, sizeBytes: item.sizeBytes, contentType: "application/json" })),
        ...manifest.assets.map((item) => ({ key: item.objectKey, sha256: item.sha256, sizeBytes: item.sizeBytes, contentType: item.mimeType })),
      ];
      const checkpointKeys = await db.lessonCheckpointKey.findMany({
        where: { lessonVersionId: version.id },
        select: { sceneId: true, answerKeyJson: true },
        orderBy: { sceneId: "asc" },
      });
      const MAX_EXPORT_BYTES = 25 * 1024 * 1024;
      const totalBytes = descriptors.reduce((sum, item) => sum + item.sizeBytes, 0);
      if (totalBytes > MAX_EXPORT_BYTES) return res.status(413).json({ error: "This lesson package exceeds the 25 MB export limit. Use the storage backup workflow for larger packages." });
      const objects = [];
      for (const descriptor of descriptors) {
        assertLessonPackageObjectKey(lessonId, versionId, descriptor.key);
        const stored = await storage.getObject(descriptor.key);
        if (stored.bytes.byteLength !== descriptor.sizeBytes || stored.metadata.sha256 !== descriptor.sha256 || stored.metadata.contentType !== descriptor.contentType) {
          return res.status(409).json({ error: "A lesson package asset failed its manifest integrity check." });
        }
        objects.push({ key: descriptor.key, contentType: descriptor.contentType, sizeBytes: descriptor.sizeBytes, sha256: descriptor.sha256, dataBase64: Buffer.from(stored.bytes).toString("base64") });
      }
      return res.json({
        packageFormat: "arctester-immutable-lesson-v1",
        exportedAt: new Date().toISOString(),
        lesson: version.lessonDraft,
        version: { id: version.id, number: version.version },
        manifest,
        objects,
        checkpointKeys,
      });
    } catch (error) {
      if (error instanceof GoogleDriveStorageError) return res.status(error.statusCode === 401 ? 503 : error.statusCode).json({ error: error.statusCode === 401 ? "Google Drive authorization expired. Reconnect the account in Server monitor." : "Google Drive could not export this lesson package." });
      if (error instanceof z.ZodError || error instanceof SyntaxError) return res.status(409).json({ error: "The stored lesson package manifest is invalid and cannot be exported." });
      return next(error);
    }
  });
  router.post("/admin/lesson-drafts/:id/package/import", requireAuth, requireAdmin(db), async (req: AuthedRequest, res, next) => {
    try {
      const lessonId = req.params.id;
      if (!lessonId || !/^[A-Za-z0-9_-]{1,64}$/.test(lessonId)) return res.status(400).json({ error: "Lesson ID is invalid." });
      if (!(await getDriveConnection(db))) return res.status(503).json({ error: "Google Drive is not connected. Connect it in Admin → Server monitor." });
      let storage: GoogleDriveObjectStorage;
      try { storage = new GoogleDriveObjectStorage(db); }
      catch { return res.status(503).json({ error: "Google Drive lesson storage is not connected." }); }
      const result = await importImmutableLessonBackup(db, lessonId, req.user!.id, storage, req.body);
      return res.status(201).json({ ok: true, importedVersion: result });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: "The backup file does not match the ArcTester immutable lesson package format." });
      if (error instanceof SyntaxError) return res.status(400).json({ error: "A checkpoint answer key in the backup is invalid JSON." });
      if (error instanceof Error && error.message === "LESSON_DRAFT_NOT_FOUND") return res.status(404).json({ error: "Lesson draft was not found." });
      if (error instanceof Error && error.message === "LESSON_DRAFT_NOT_IMPORTABLE") return res.status(409).json({ error: "This lesson cannot receive an imported version in its current state." });
      if (error instanceof Error && error.message === "LESSON_BACKUP_WRONG_LESSON") return res.status(400).json({ error: "This backup belongs to a different lesson." });
      if (error instanceof Error && error.message === "LESSON_BACKUP_OBJECT_SET_INVALID") return res.status(400).json({ error: "The backup contains missing, duplicate or unreferenced objects." });
      if (error instanceof Error && error.message === "LESSON_BACKUP_OBJECT_INTEGRITY_FAILED") return res.status(400).json({ error: "A backup object failed its size, MIME type or SHA-256 integrity check." });
      if (error instanceof Error && error.message === "LESSON_BACKUP_CHECKPOINT_KEYS_INVALID") return res.status(400).json({ error: "The backup contains invalid or duplicate checkpoint answer keys." });
      if (error instanceof Error && error.message === "LESSON_BACKUP_MIME_UNSUPPORTED") return res.status(400).json({ error: "The backup contains an unsupported media type." });
      if (error instanceof Error && error.message === "LESSON_BACKUP_TOO_LARGE") return res.status(413).json({ error: "The decoded backup exceeds the 25 MB import limit." });
      if (error instanceof Error && error.message === "LESSON_DRAFT_CHANGED_DURING_IMPORT") return res.status(409).json({ error: "The lesson changed during import. Refresh and retry with the backup." });
      if (error instanceof GoogleDriveStorageError) return res.status(error.statusCode === 401 ? 503 : error.statusCode).json({ error: error.statusCode === 401 ? "Google Drive authorization expired. Reconnect the account in Server monitor." : "Google Drive could not import this lesson package." });
      return next(error);
    }
  });
  router.post("/admin/lesson-drafts/:id/package/rollback", requireAuth, requireAdmin(db), async (req, res, next) => {
    try {
      const lessonId = req.params.id;
      if (!lessonId || !/^[A-Za-z0-9_-]{1,64}$/.test(lessonId)) return res.status(400).json({ error: "Lesson ID is invalid." });
      const body = z.object({ versionId: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/) }).strict().safeParse(req.body);
      if (!body.success) return res.status(400).json({ error: "A valid versionId is required." });
      const version = await rollbackLessonDraftVersion(db, lessonId, body.data.versionId);
      return res.json({ ok: true, activeVersion: version });
    } catch (error) {
      if (error instanceof Error && error.message === "LESSON_DRAFT_NOT_FOUND") return res.status(404).json({ error: "Lesson draft was not found." });
      if (error instanceof Error && error.message === "LESSON_VERSION_NOT_RESTORABLE") return res.status(404).json({ error: "A READY version for this lesson was not found." });
      if (error instanceof Error && error.message === "LESSON_DRAFT_NOT_PUBLISHED") return res.status(409).json({ error: "Only a published lesson can restore a previous version." });
      if (error instanceof Error && error.message === "LESSON_VERSION_ALREADY_ACTIVE") return res.status(409).json({ error: "This version is already active." });
      if (error instanceof Error && error.message === "LESSON_DRAFT_CHANGED_DURING_ROLLBACK") return res.status(409).json({ error: "The active lesson changed during rollback. Refresh the version history and retry." });
      return next(error);
    }
  });
  router.post("/admin/lesson-drafts/:id/package/publish", requireAuth, requireAdmin(db), async (req: AuthedRequest, res, next) => {
    try {
      const lessonId = req.params.id;
      if (!lessonId || !/^[A-Za-z0-9_-]{1,64}$/.test(lessonId)) return res.status(400).json({ error: "Lesson ID is invalid." });
      if (!(await getDriveConnection(db))) return res.status(503).json({ error: "Google Drive is not connected. Connect it in Admin → Server monitor." });
      let storage: GoogleDriveObjectStorage;
      try {
        storage = new GoogleDriveObjectStorage(db);
      } catch {
        return res.status(503).json({ error: "Google Drive lesson storage is not connected. Connect Google Drive in Admin → Server monitor before publishing." });
      }
      const result = await publishLessonDraftVersion(db, lessonId, req.user!.id, storage);
      return res.status(201).json({ ok: true, version: result });
    } catch (error) {
      if (error instanceof Error && error.message === "LESSON_DRAFT_NOT_FOUND") return res.status(404).json({ error: "Lesson draft was not found." });
      if (error instanceof Error && error.message === "LESSON_DRAFT_NOT_PUBLISHABLE") return res.status(409).json({ error: "This lesson draft cannot be published in its current state." });
      if (error instanceof Error && error.message === "LESSON_DRAFT_CHANGED_DURING_PUBLISH") return res.status(409).json({ error: "The lesson changed while publishing. Refresh and publish again." });
      if (error instanceof Error && error.message === "LESSON_AUDIO_STORAGE_NOT_CONFIGURED") return res.status(503).json({ error: "Lesson audio storage is not configured." });
      if (error instanceof Error && ["LESSON_AUDIO_ASSET_UNAVAILABLE", "LESSON_AUDIO_ASSET_INTEGRITY_FAILED", "LESSON_AUDIO_MIME_UNSUPPORTED"].includes(error.message)) return res.status(502).json({ error: "A lesson audio asset could not be verified. Re-upload the narration and retry." });
      if (error instanceof GoogleDriveStorageError) return res.status(error.statusCode === 401 ? 503 : error.statusCode).json({ error: error.statusCode === 401 ? "Google Drive authorization expired. Reconnect the account in Server monitor." : "Google Drive could not publish this lesson package. Check storage status and retry." });
      next(error);
    }
  });
  return router;
}
