import type { PrismaClient } from "@prisma/client";

type Attempt = { sceneId: string; correct: boolean; resolved: boolean; attemptNumber: number };

export function summarizeCheckpoints(ids: string[], attempts: Attempt[]) {
  const scenes = ids.map(sceneId => {
    const responses = attempts.filter(item => item.sceneId === sceneId);
    return {
      sceneId,
      correct: responses.some(item => item.correct),
      resolved: responses.some(item => item.resolved),
      firstTry: responses.some(item => item.correct && item.attemptNumber === 1),
      attempts: responses.length,
    };
  });
  const unresolved = scenes.find(scene => !scene.resolved);
  const review = scenes.find(scene => scene.resolved && !scene.correct)
    ?? scenes.find(scene => scene.correct && !scene.firstTry);
  const target = unresolved ?? review;
  const recommendation = unresolved
    ? (unresolved.attempts ? "Retry the unfinished checkpoint" : "Continue to the next checkpoint")
    : review ? (review.correct ? "Revisit the example that took more than one try" : "Review the example before this missed checkpoint")
    : scenes.length ? "Try independent practice on this topic" : "Review the worked examples";
  return {
    total: scenes.length,
    correct: scenes.filter(scene => scene.correct).length,
    firstTry: scenes.filter(scene => scene.firstTry).length,
    resolved: scenes.filter(scene => scene.resolved).length,
    retries: scenes.reduce((sum, scene) => sum + Math.max(0, scene.attempts - 1), 0),
    recommendation,
    targetScene: target?.sceneId ?? null,
  };
}

// Compare only completed practice papers on the same subject and topic.
// Windows exclude papers spanning the first visit. Descriptive, not causal.
export async function lessonEvidence(
  db: PrismaClient, userId: number, versionId: string,
  lesson: { subject: string; topic: string }, startedAt: Date | undefined, attempts: Attempt[],
) {
  const keys = await db.lessonCheckpointKey.findMany({
    where: { lessonVersionId: versionId }, select: { sceneId: true },
  });
  const ids = keys.map(key => key.sceneId).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const summary = summarizeCheckpoints(ids, attempts);
  if (!startedAt) return { ...summary, practice: null };
  const windowMs = 30 * 86400000;
  const count = async (before: boolean) => {
    const rows = await db.attemptAnswer.groupBy({
      by: ["isCorrect"],
      where: {
        subjectSnapshot: { equals: lesson.subject, mode: "insensitive" },
        topicSnapshot: { equals: lesson.topic, mode: "insensitive" },
        attempt: {
          userId, mode: "practice",
          startedAt: { gte: before ? new Date(startedAt.getTime() - windowMs) : startedAt },
          finishedAt: { not: null, lt: before ? startedAt : new Date(startedAt.getTime() + windowMs) },
        },
      },
      _count: { _all: true },
    });
    return { correct: rows.find(row => row.isCorrect)?._count._all ?? 0,
      total: rows.reduce((n, row) => n + row._count._all, 0) };
  };
  const [before, after] = await Promise.all([count(true), count(false)]);
  const practice = { before, after };
  if (summary.total && summary.firstTry === summary.total && after.total >= 5 && after.correct / after.total < 0.7) {
    return { ...summary, practice, recommendation: "Review this topic again. Fewer than 70% of your later practice answers were correct" };
  }
  return { ...summary, practice };
}

export function describeEvidence(data: Awaited<ReturnType<typeof lessonEvidence>>) {
  if (!data || !data.total) return "";
  const target = data.targetScene?.replace(/^scene_/, "");
  const detail = data.practice;
  const parts = [
    data.correct + "/" + data.total + " checkpoints correct, " + data.firstTry + " on the first try.",
    data.recommendation + (target ? " (scene " + target + ")" : "") + ".",
  ];
  if (detail && (detail.before.total || detail.after.total)) {
    const score = (group: { correct: number; total: number }) =>
      group.total ? group.correct + "/" + group.total : "no answers";
    parts.push("Same-topic practice within 30 days of starting: before " + score(detail.before) +
      ", after " + score(detail.after) + ".");
  }
  return parts.join(" ");
}
