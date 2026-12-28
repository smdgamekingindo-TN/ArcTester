import { summarizeCheckpoints, describeEvidence, lessonEvidence } from "./lessonEvidence.js";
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
import { z } from "zod";
import { evaluateLessonInteraction, evaluateParameterChange, evaluateTraceState, LessonInteractionSchema, LessonPublicInteractionSchema, restoreLessonInteraction, splitLessonInteraction } from "./lessonInteractions.js";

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
      subject: true, topic: true,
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
    const rawScene = z.record(z.string(), z.unknown()).parse(JSON.parse(new TextDecoder().decode(object.bytes)) as unknown);
    const rawInteraction = rawScene.interaction;
    const sceneBase = LessonSceneSchema.parse({ ...rawScene, interaction: undefined });
    let interaction: ReturnType<typeof LessonPublicInteractionSchema.parse> | undefined;
    if (rawInteraction !== undefined) {
      const legacyInteraction = LessonInteractionSchema.safeParse(rawInteraction);
      interaction = legacyInteraction.success
        ? splitLessonInteraction(legacyInteraction.data).publicInteraction as ReturnType<typeof LessonPublicInteractionSchema.parse>
        : LessonPublicInteractionSchema.parse(rawInteraction);
    }
    const scene = { ...sceneBase, ...(interaction ? { interaction } : {}) };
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

export function completedLessonCheckpointSceneIds(attempts: Array<{ sceneId: string; resolved: boolean }>): string[] {
  return [...new Set(attempts.filter((attempt) => attempt.resolved).map((attempt) => attempt.sceneId))];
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
      const [progress, completedAttempts] = await Promise.all([
        db.animatedLessonProgress.findUnique({
          where: { userId_lessonVersionId: { userId: account.id, lessonVersionId: versionId } },
          select: { currentSceneIndex: true, furthestSceneIndex: true, startedAt: true, lastViewedAt: true, completedAt: true },
        }),
        db.lessonCheckpointAttempt.findMany({
          where: { userId: account.id, lessonVersionId: versionId },
          select: { sceneId: true, resolved: true, correct: true, attemptNumber: true },
        }),
      ]);
      const evidence = await lessonEvidence(db, account.id, versionId, lesson, progress?.startedAt, completedAttempts)
        .catch(() => null); // Optional insights must never prevent restoring a checkpoint.
      return res.json({ progress, evidence, guidance: describeEvidence(evidence), completedCheckpointSceneIds: completedLessonCheckpointSceneIds(completedAttempts) });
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

  router.post("/lessons/:id/versions/:versionId/checkpoints/:sceneId/attempts", requireAuth, async (req: AuthedRequest, res, next) => {
    try {
      const account = await db.user.findUnique({ where: { id: req.user!.id }, select: { id: true, role: true, collegeCode: true, collegeName: true, branchCode: true, branchName: true } });
      if (account?.role !== "STUDENT") return res.status(403).json({ error: "Checkpoint attempts are available to student accounts." });
      const { id: lessonId, versionId, sceneId } = req.params;
      if (!lessonId || !Identifier.test(lessonId) || !versionId || !Identifier.test(versionId) || !sceneId || !Identifier.test(sceneId)) {
        return res.status(400).json({ error: "Lesson, version or scene ID is invalid." });
      }
      const bodySchema = z.object({
        requestId: z.string().uuid(),
        selectedOptionIndices: z.array(z.number().int().min(0).max(7)).max(8).optional(),
        submittedValue: z.number().finite().optional(),
        submittedState: z.array(z.string().max(120)).max(8).optional(),
      }).strict();
      const body = bodySchema.safeParse(req.body);
      if (!body.success) return res.status(400).json({ error: "Checkpoint submission is invalid." });
      const lesson = await getActiveLessonVersion(db, lessonId, versionId);
      if (!lesson || !isContentAudienceVisible(lesson as ContentAudience, account)) return res.status(404).json({ error: "Published lesson version was not found." });
      const existingRequest = await db.lessonCheckpointAttempt.findUnique({
        where: { userId_lessonVersionId_sceneId_requestId: { userId: account.id, lessonVersionId: versionId, sceneId, requestId: body.data.requestId } },
        select: { correct: true, attemptNumber: true, resolved: true },
      });
      if (existingRequest) {
        return res.json({ correct: existingRequest.correct, attemptNumber: existingRequest.attemptNumber, canRetry: !existingRequest.resolved, replayed: true });
      }
      if (!(await getDriveConnection(db))) return res.status(503).json({ error: "Versioned lesson package delivery is not connected to Google Drive." });
      const loaded = await loadVerifiedLessonScenes(db, lessonId, versionId, new GoogleDriveObjectStorage(db));
      const scene = loaded?.scenes.find((item) => item.sceneId === sceneId)?.scene;
      if (!scene?.interaction) return res.status(404).json({ error: "Checkpoint was not found in the published lesson." });
      const keyRecord = await db.lessonCheckpointKey.findUnique({
        where: { lessonVersionId_sceneId: { lessonVersionId: versionId, sceneId } },
        select: { answerKeyJson: true },
      });
      if (!keyRecord) return res.status(409).json({ error: "Checkpoint grading is not configured for this lesson version." });
      const restored = restoreLessonInteraction(scene.interaction, JSON.parse(keyRecord.answerKeyJson) as unknown);
      const history = await db.lessonCheckpointAttempt.findMany({
        where: { userId: account.id, lessonVersionId: versionId },
        select: { attemptNumber: true, correct: true, sceneId: true, resolved: true },
        orderBy: { attemptNumber: "asc" },
      });
      const attempts = history.filter(item => item.sceneId === sceneId);
      if (attempts.some((attempt) => attempt.correct)) return res.status(409).json({ error: "This checkpoint has already been completed." });
      const attemptNumber = attempts.length + 1;
      if (attemptNumber > restored.maxAttempts || (!restored.allowRetry && attemptNumber > 1)) {
        return res.status(429).json({ error: "No checkpoint attempts remain." });
      }
      let result;
      if (restored.type === "parameter_change") {
        if (body.data.submittedValue === undefined || body.data.selectedOptionIndices !== undefined || body.data.submittedState !== undefined) return res.status(400).json({ error: "A numeric parameter value is required." });
        result = evaluateParameterChange(
          restored as typeof restored & { type: "parameter_change"; parameterControl: NonNullable<typeof restored.parameterControl> },
          body.data.submittedValue,
          attemptNumber,
        );
      } else if (restored.type === "trace" && restored.traceControl) {
        if (!body.data.submittedState || body.data.selectedOptionIndices !== undefined || body.data.submittedValue !== undefined) return res.status(400).json({ error: "A complete trace state is required." });
        result = evaluateTraceState(
          restored as typeof restored & { type: "trace"; traceControl: NonNullable<typeof restored.traceControl> },
          body.data.submittedState,
          attemptNumber,
        );
      } else {
        if (!body.data.selectedOptionIndices || body.data.submittedValue !== undefined || body.data.submittedState !== undefined) return res.status(400).json({ error: "Selected answer options are required." });
        if (body.data.selectedOptionIndices.some((index) => index >= restored.options.length)) return res.status(400).json({ error: "A selected option is outside the checkpoint." });
        result = evaluateLessonInteraction(restored, body.data.selectedOptionIndices, attemptNumber);
      }
      try {
        await db.lessonCheckpointAttempt.create({
          data: { userId: account.id, lessonVersionId: versionId, sceneId, requestId: body.data.requestId, attemptNumber, correct: result.correct, resolved: result.correct || !result.canRetry },
        });
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "P2002") return res.status(409).json({ error: "A checkpoint attempt was submitted concurrently. Refresh the checkpoint and try again." });
        throw error;
      }
      const ids = loaded?.scenes.filter(item => item.scene.interaction).map(item => item.sceneId) ?? [];
      const summary = summarizeCheckpoints(ids, [...history, {
        sceneId, attemptNumber, correct: result.correct, resolved: result.correct || !result.canRetry,
      }]);
      const guidance = describeEvidence({ ...summary, practice: null });
      return res.json({ ...result, guidance, attemptNumber, replayed: false, ...(result.correct || !result.canRetry ? { explanation: restored.explanation } : {}) });
    } catch (error) {
      if (error instanceof GoogleDriveStorageError) return res.status(error.statusCode === 404 ? 502 : 503).json({ error: "Published lesson checkpoint is temporarily unavailable." });
      return next(error);
    }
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
