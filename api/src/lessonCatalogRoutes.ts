import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { requireAuth, type AuthedRequest } from "./auth.js";
import {
  assertLessonPackageObjectKey,
  lessonManifestObjectKey,
  LessonPackageManifestSchema,
  sha256Hex,
} from "./lessonPackage.js";
import { GoogleDriveObjectStorage, GoogleDriveStorageError, getDriveConnection } from "./googleDriveStorage.js";
import { LessonSceneSchema } from "./lessonGeneration.js";
import { isContentAudienceVisible, type ContentAudience } from "./contentAudience.js";

const Identifier = /^[A-Za-z0-9_-]{1,64}$/;

async function getActiveLessonVersion(db: PrismaClient, lessonId: string, versionId: string) {
  return db.lessonDraft.findFirst({
    where: {
      id: lessonId,
      status: "PUBLISHED",
      activeVersionId: versionId,
      activeVersion: { is: { id: versionId, status: "READY" } },
    },
    select: {
      id: true,
      audienceScope: true,
      targetCollegeCode: true,
      targetCollegeName: true,
      targetBranchCode: true,
      targetBranchName: true, targetStudentIdsJson: true,
      activeVersion: {
        select: {
          id: true,
          packageSchemaVersion: true,
          manifestKey: true,
          manifestSha256: true,
          manifestSizeBytes: true,
        },
      },
    },
  });
}

export interface LessonPackageReadStorage {
  getObject(key: string): Promise<{ bytes: Uint8Array; metadata: { key: string; sizeBytes: number; sha256: string | null } }>;
}

export function findLessonPackageObject(
  manifest: import("./lessonPackage.js").LessonPackageManifest,
  assetId: string,
): { assetId: string; objectKey: string; mimeType: string; sizeBytes: number; sha256: string } | null {
  const asset = manifest.assets.find((item) => item.assetId === assetId);
  if (asset) return { assetId: asset.assetId, objectKey: asset.objectKey, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes, sha256: asset.sha256 };
  const scene = manifest.scenes.find((item) => item.sceneId === assetId);
  if (scene) return { assetId: scene.sceneId, objectKey: scene.objectKey, mimeType: "application/json", sizeBytes: scene.sizeBytes, sha256: scene.sha256 };
  return null;
}

export async function loadVerifiedManifest(
  db: PrismaClient,
  lessonId: string,
  versionId: string,
  storage: LessonPackageReadStorage,
) {
  const lesson = await getActiveLessonVersion(db, lessonId, versionId);
  const version = lesson?.activeVersion;
  if (!version?.manifestKey || !version.manifestSha256 || !version.manifestSizeBytes) return null;

  const expectedKey = lessonManifestObjectKey(lessonId, versionId);
  if (version.manifestKey !== expectedKey) throw new Error("Published lesson manifest key is invalid.");
  assertLessonPackageObjectKey(lessonId, versionId, version.manifestKey);

  const object = await storage.getObject(version.manifestKey);
  if (object.bytes.byteLength !== version.manifestSizeBytes || sha256Hex(object.bytes) !== version.manifestSha256) {
    throw new Error("Published lesson manifest failed its integrity check.");
  }
  const manifest = LessonPackageManifestSchema.parse(JSON.parse(new TextDecoder().decode(object.bytes)) as unknown);
  if (manifest.lessonId !== lessonId || manifest.versionId !== versionId || manifest.packageSchemaVersion !== version.packageSchemaVersion) {
    throw new Error("Published lesson manifest does not match its catalog version.");
  }
  return { version, manifest, bytes: object.bytes };
}

export function parsePublishedLessonScene(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return LessonSceneSchema.parse(value);
  const source = value as Record<string, unknown>;
  const interaction = source.interaction;
  if (!interaction || typeof interaction !== "object" || Array.isArray(interaction)) {
    return LessonSceneSchema.parse(value);
  }
  const publicInteraction = interaction as Record<string, unknown>;
  // Published scenes intentionally omit answer material. Validate their public
  // shape with temporary, non-persisted placeholders, then return the original
  // redacted interaction unchanged.
  if ("correctOptionIndices" in publicInteraction) {
    throw new Error("Published lesson checkpoint contains answer material.");
  }
  const options = Array.isArray(publicInteraction.options) ? publicInteraction.options : [];
  const type = publicInteraction.type;
  const matchingPrompts = Array.isArray(publicInteraction.matchingPrompts) ? publicInteraction.matchingPrompts : [];
  const placeholderAnswers = type === "ordering"
    ? options.map((_, index) => index)
    : type === "matching"
      ? matchingPrompts.map((_, index) => index)
      : [0];
  const parameterControl = publicInteraction.parameterControl && typeof publicInteraction.parameterControl === "object"
    ? publicInteraction.parameterControl as Record<string, unknown>
    : undefined;
  const traceControl = publicInteraction.traceControl && typeof publicInteraction.traceControl === "object"
    ? publicInteraction.traceControl as Record<string, unknown>
    : undefined;
  const parameterTarget = parameterControl
    ? (Number(parameterControl.initialValue) + Number(parameterControl.step) <= Number(parameterControl.max)
        ? Number(parameterControl.initialValue) + Number(parameterControl.step)
        : Number(parameterControl.initialValue) - Number(parameterControl.step))
    : undefined;
  const validationInteraction = {
    ...publicInteraction,
    correctOptionIndices: placeholderAnswers,
    ...(parameterControl ? { parameterControl: { ...parameterControl, targetValue: parameterTarget } } : {}),
    ...(traceControl ? { traceControl: { ...traceControl, expectedState: traceControl.initialState } } : {}),
  };
  const parsed = LessonSceneSchema.parse({ ...source, interaction: validationInteraction });
  return { ...parsed, interaction: publicInteraction } as unknown as ReturnType<typeof LessonSceneSchema.parse>;
}

export async function loadVerifiedLessonScenes(
  db: PrismaClient,
  lessonId: string,
  versionId: string,
  storage: LessonPackageReadStorage,
) {
  const loaded = await loadVerifiedManifest(db, lessonId, versionId, storage);
  if (!loaded) return null;
  const scenes = await Promise.all(loaded.manifest.scenes.map(async (descriptor) => {
    const record = await db.lessonVersionAsset.findUnique({
      where: { lessonVersionId_assetId: { lessonVersionId: loaded.version.id, assetId: descriptor.sceneId } },
      select: { objectKey: true, mimeType: true, sizeBytes: true, sha256: true },
    });
    if (!record || record.objectKey !== descriptor.objectKey || record.mimeType !== "application/json" ||
      record.sizeBytes !== descriptor.sizeBytes || record.sha256 !== descriptor.sha256) {
      throw new Error("Published lesson scene is missing from its active version.");
    }
    assertLessonPackageObjectKey(lessonId, versionId, descriptor.objectKey);
    const object = await storage.getObject(descriptor.objectKey);
    if (object.bytes.byteLength !== descriptor.sizeBytes || sha256Hex(object.bytes) !== descriptor.sha256) {
      throw new Error("Published lesson scene failed its integrity check.");
    }
    const scene = parsePublishedLessonScene(JSON.parse(new TextDecoder().decode(object.bytes)) as unknown);
    if (scene.durationMs !== descriptor.durationMs) throw new Error("Published lesson scene duration does not match its manifest.");
    return { sceneId: descriptor.sceneId, position: descriptor.position, scene };
  }));
  return { manifest: loaded.manifest, scenes };
}

export function mergeAnimatedLessonProgress(
  existing: { furthestSceneIndex: number; completedAt: Date | null } | null,
  sceneIndex: number,
  sceneCount: number,
  now: Date,
) {
  return {
    currentSceneIndex: sceneIndex,
    furthestSceneIndex: Math.max(existing?.furthestSceneIndex ?? 0, sceneIndex),
    completedAt: existing?.completedAt ?? (sceneIndex === sceneCount - 1 ? now : null),
  };
}

export function lessonCatalogRouter(db: PrismaClient): Router {
  const router = Router();

  // Progress is account-owned and version-scoped. It records navigation only;
  // checkpoint correctness/mastery is deliberately not inferred from client input.
  router.get("/lessons/:id/versions/:versionId/progress", requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const account = await db.user.findUnique({ where: { id: req.user!.id }, select: { id: true, role: true, collegeCode: true, collegeName: true, branchCode: true, branchName: true } });
      if (account?.role !== "STUDENT") return res.status(403).json({ error: "Lesson progress is available to student accounts." });
      const { id: lessonId, versionId } = req.params;
      if (!lessonId || !Identifier.test(lessonId) || !versionId || !Identifier.test(versionId)) return res.status(400).json({ error: "Lesson or version ID is invalid." });
      const lesson = await getActiveLessonVersion(db, lessonId, versionId);
      if (!lesson || !isContentAudienceVisible(lesson as ContentAudience, account)) return res.status(404).json({ error: "Published lesson version was not found." });
      const progress = await db.animatedLessonProgress.findUnique({
        where: { userId_lessonVersionId: { userId: account.id, lessonVersionId: versionId } },
        select: { currentSceneIndex: true, furthestSceneIndex: true, startedAt: true, lastViewedAt: true, completedAt: true },
      });
      return res.json({ progress });
    } catch (error) { return next(error); }
  });

  router.post("/lessons/:id/versions/:versionId/progress", requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const account = await db.user.findUnique({ where: { id: req.user!.id }, select: { id: true, role: true, collegeCode: true, collegeName: true, branchCode: true, branchName: true } });
      if (account?.role !== "STUDENT") return res.status(403).json({ error: "Lesson progress is available to student accounts." });
      const { id: lessonId, versionId } = req.params;
      if (!lessonId || !Identifier.test(lessonId) || !versionId || !Identifier.test(versionId)) return res.status(400).json({ error: "Lesson or version ID is invalid." });
      const sceneIndex = req.body?.sceneIndex;
      if (!Number.isInteger(sceneIndex) || sceneIndex < 0 || sceneIndex > 499) return res.status(400).json({ error: "Scene index must be an integer from 0 to 499." });
      const lesson = await getActiveLessonVersion(db, lessonId, versionId);
      if (!lesson || !isContentAudienceVisible(lesson as ContentAudience, account)) return res.status(404).json({ error: "Published lesson version was not found." });
      const sceneCount = await db.lessonVersionAsset.count({ where: { lessonVersionId: versionId, role: "SCENE" } });
      if (sceneCount < 1 || sceneIndex >= sceneCount) return res.status(400).json({ error: "Scene index is outside the published lesson." });
      const now = new Date();
      const progress = await db.$transaction(async (tx) => {
        const existing = await tx.animatedLessonProgress.findUnique({
          where: { userId_lessonVersionId: { userId: account.id, lessonVersionId: versionId } },
          select: { id: true, furthestSceneIndex: true, completedAt: true },
        });
        if (!existing) {
          return tx.animatedLessonProgress.create({
            data: { userId: account.id, lessonVersionId: versionId, ...mergeAnimatedLessonProgress(null, sceneIndex, sceneCount, now), lastViewedAt: now },
            select: { currentSceneIndex: true, furthestSceneIndex: true, startedAt: true, lastViewedAt: true, completedAt: true },
          });
        }
        return tx.animatedLessonProgress.update({
          where: { id: existing.id },
          data: {
            ...mergeAnimatedLessonProgress(existing, sceneIndex, sceneCount, now),
            lastViewedAt: now,
          },
          select: { currentSceneIndex: true, furthestSceneIndex: true, startedAt: true, lastViewedAt: true, completedAt: true },
        });
      });
      return res.json({ progress });
    } catch (error) { return next(error); }
  });

  router.get("/lessons/:id/versions/:versionId/package", requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const account = await db.user.findUnique({ where: { id: req.user!.id }, select: { id: true, role: true, collegeCode: true, collegeName: true, branchCode: true, branchName: true } });
      if (account?.role !== "STUDENT") return res.status(403).json({ error: "Published lessons are available to student accounts." });
      const { id: lessonId, versionId } = req.params;
      if (!lessonId || !Identifier.test(lessonId) || !versionId || !Identifier.test(versionId)) {
        return res.status(400).json({ error: "Lesson or version ID is invalid." });
      }
      const lesson = await getActiveLessonVersion(db, lessonId, versionId);
      if (!lesson || !isContentAudienceVisible(lesson as ContentAudience, account)) return res.status(404).json({ error: "Published lesson package was not found." });
      if (!(await getDriveConnection(db))) return res.status(503).json({ error: "Versioned lesson package delivery is not connected to Google Drive." });
      const storage = new GoogleDriveObjectStorage(db);
      const result = await loadVerifiedLessonScenes(db, lessonId, versionId, storage);
      if (!result) return res.status(404).json({ error: "Published lesson package was not found." });
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "private, max-age=300");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.json(result);
    } catch (error) {
      if (error instanceof GoogleDriveStorageError) return res.status(error.statusCode === 404 ? 502 : 503).json({ error: "Published lesson package is temporarily unavailable." });
      if (error instanceof Error && /integrity|missing from its active version|duration does not match/i.test(error.message)) {
        return res.status(502).json({ error: "Published lesson package failed integrity validation." });
      }
      return next(error);
    }
  });

  router.get("/lessons/:id/versions/:versionId/manifest", requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const account = await db.user.findUnique({ where: { id: req.user!.id }, select: { id: true, role: true, collegeCode: true, collegeName: true, branchCode: true, branchName: true } });
      if (account?.role !== "STUDENT") return res.status(403).json({ error: "Published lessons are available to student accounts." });

      const lessonId = req.params.id;
      const versionId = req.params.versionId;
      if (!lessonId || !Identifier.test(lessonId) || !versionId || !Identifier.test(versionId)) {
        return res.status(400).json({ error: "Lesson or version ID is invalid." });
      }
      const lesson = await getActiveLessonVersion(db, lessonId, versionId);
      if (!lesson || !isContentAudienceVisible(lesson as ContentAudience, account)) return res.status(404).json({ error: "Published lesson package was not found." });
      if (!lesson.activeVersion?.manifestKey || !lesson.activeVersion.manifestSha256) {
        return res.status(404).json({ error: "Published lesson package was not found." });
      }

      if (!(await getDriveConnection(db))) return res.status(503).json({ error: "Versioned lesson package delivery is not connected to Google Drive." });
      let storage: GoogleDriveObjectStorage;
      try {
        storage = new GoogleDriveObjectStorage(db);
      } catch {
        return res.status(503).json({ error: "Versioned lesson package delivery is not connected to Google Drive." });
      }
      const result = await loadVerifiedManifest(db, lessonId, versionId, storage);
      if (!result) return res.status(404).json({ error: "Published lesson package was not found." });
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Length", String(result.bytes.byteLength));
      res.setHeader("Cache-Control", "private, max-age=300");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.status(200).send(Buffer.from(result.bytes));
    } catch (error) {
      if (error instanceof GoogleDriveStorageError) return res.status(error.statusCode === 404 ? 502 : 503).json({ error: "Published lesson package is temporarily unavailable." });
      return next(error);
    }
  });

  router.get("/lessons/:id/versions/:versionId/objects/:assetId", requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const account = await db.user.findUnique({ where: { id: req.user!.id }, select: { id: true, role: true, collegeCode: true, collegeName: true, branchCode: true, branchName: true } });
      if (account?.role !== "STUDENT") return res.status(403).json({ error: "Published lessons are available to student accounts." });
      const { id: lessonId, versionId, assetId } = req.params;
      if (!lessonId || !Identifier.test(lessonId) || !versionId || !Identifier.test(versionId) || !assetId || !Identifier.test(assetId)) {
        return res.status(400).json({ error: "Lesson, version or asset ID is invalid." });
      }

      const lesson = await getActiveLessonVersion(db, lessonId, versionId);
      if (!lesson?.activeVersion || !isContentAudienceVisible(lesson as ContentAudience, account)) return res.status(404).json({ error: "Published lesson package was not found." });
      if (!(await getDriveConnection(db))) return res.status(503).json({ error: "Versioned lesson package delivery is not connected to Google Drive." });
      const storage = new GoogleDriveObjectStorage(db);
      const loaded = await loadVerifiedManifest(db, lessonId, versionId, storage);
      if (!loaded) return res.status(404).json({ error: "Published lesson package was not found." });
      const descriptor = findLessonPackageObject(loaded.manifest, assetId);
      if (!descriptor) return res.status(404).json({ error: "Lesson asset was not found." });

      const record = await db.lessonVersionAsset.findUnique({
        where: { lessonVersionId_assetId: { lessonVersionId: lesson.activeVersion.id, assetId } },
        select: { objectKey: true, mimeType: true, sizeBytes: true, sha256: true },
      });
      if (!record || record.objectKey !== descriptor.objectKey || record.mimeType !== descriptor.mimeType ||
        record.sizeBytes !== descriptor.sizeBytes || record.sha256 !== descriptor.sha256) {
        return res.status(404).json({ error: "Lesson asset was not found in the published version." });
      }
      assertLessonPackageObjectKey(lessonId, versionId, descriptor.objectKey);
      const object = await storage.getObject(descriptor.objectKey);
      if (object.bytes.byteLength !== descriptor.sizeBytes || sha256Hex(object.bytes) !== descriptor.sha256) {
        return res.status(502).json({ error: "Stored lesson asset failed its integrity check." });
      }

      res.setHeader("Content-Type", descriptor.mimeType);
      res.setHeader("Content-Length", String(object.bytes.byteLength));
      res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.status(200).send(Buffer.from(object.bytes));
    } catch (error) {
      if (error instanceof GoogleDriveStorageError) return res.status(error.statusCode === 404 ? 502 : 503).json({ error: "Published lesson package is temporarily unavailable." });
      return next(error);
    }
  });

  return router;
}
