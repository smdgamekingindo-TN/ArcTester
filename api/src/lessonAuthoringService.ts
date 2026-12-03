import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { LessonScriptSchema, LessonStoryboardSchema } from "./lessonGeneration.js";

/** Canonical server-side lesson validation shared by visual admin and Admin MCP. */
export function validateLessonAuthoringContent(scriptValue: unknown, storyboardValue: unknown) {
  const script = LessonScriptSchema.parse(scriptValue);
  const storyboard = LessonStoryboardSchema.parse(storyboardValue);
  return {
    script,
    storyboard,
    metrics: {
      sceneCount: storyboard.scenes.length,
      timelineActionCount: storyboard.scenes.reduce((count, scene) => count + scene.timeline.length, 0),
      durationMs: storyboard.scenes.reduce((sum, scene) => sum + scene.durationMs, 0),
      interactiveCheckpointCount: storyboard.scenes.filter((scene) => scene.sceneType === "checkpoint" && !!scene.interaction).length,
    },
  };
}

export function validateLessonAuthoringJson(scriptJson: string, storyboardJson: string) {
  return validateLessonAuthoringContent(
    JSON.parse(scriptJson) as unknown,
    JSON.parse(storyboardJson) as unknown,
  );
}


export type LessonPublishResult =
  | { status: "NOT_FOUND" }
  | { status: "NOT_DRAFT" }
  | { status: "STALE"; updatedAt: Date }
  | { status: "INVALID"; error: "SCHEMA" }
  | { status: "CONFLICT" }
  | { status: "PUBLISHED"; draft: { id: string; title: string; status: string; updatedAt: Date }; metrics: ReturnType<typeof validateLessonAuthoringContent>["metrics"] };

/**
 * The single publish transition used by visual admin and Admin MCP.
 * Validation and the status transition are tied to the exact content snapshot,
 * so concurrent edits cannot publish content that was not reviewed.
 */
export async function publishLessonDraft(
  db: PrismaClient,
  lessonId: string,
  expectedUpdatedAt?: Date,
): Promise<LessonPublishResult> {
  const existing = await db.lessonDraft.findUnique({
    where: { id: lessonId },
    select: { id: true, title: true, status: true, scriptJson: true, storyboardJson: true, updatedAt: true },
  });
  if (!existing) return { status: "NOT_FOUND" };
  if (existing.status !== "DRAFT") return { status: "NOT_DRAFT" };
  if (expectedUpdatedAt && existing.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
    return { status: "STALE", updatedAt: existing.updatedAt };
  }

  let validated: ReturnType<typeof validateLessonAuthoringContent>;
  try {
    validated = validateLessonAuthoringJson(existing.scriptJson, existing.storyboardJson);
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError) return { status: "INVALID", error: "SCHEMA" };
    throw error;
  }
  if (validated.script.title !== existing.title) return { status: "INVALID", error: "SCHEMA" };

  const published = await db.lessonDraft.updateMany({
    where: {
      id: lessonId,
      status: "DRAFT",
      updatedAt: existing.updatedAt,
      scriptJson: existing.scriptJson,
      storyboardJson: existing.storyboardJson,
    },
    data: { status: "PUBLISHED" },
  });
  if (published.count !== 1) return { status: "CONFLICT" };
  const draft = await db.lessonDraft.findUnique({
    where: { id: lessonId },
    select: { id: true, title: true, status: true, updatedAt: true },
  });
  if (!draft) return { status: "CONFLICT" };
  return { status: "PUBLISHED", draft, metrics: validated.metrics };
}
