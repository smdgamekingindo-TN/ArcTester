CREATE TABLE "AnimatedLessonProgress" (
  "id" TEXT NOT NULL,
  "userId" INTEGER NOT NULL,
  "lessonVersionId" TEXT NOT NULL,
  "currentSceneIndex" INTEGER NOT NULL DEFAULT 0,
  "furthestSceneIndex" INTEGER NOT NULL DEFAULT 0,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastViewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "AnimatedLessonProgress_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AnimatedLessonProgress_userId_lessonVersionId_key"
  ON "AnimatedLessonProgress"("userId", "lessonVersionId");
CREATE INDEX "AnimatedLessonProgress_userId_lastViewedAt_idx"
  ON "AnimatedLessonProgress"("userId", "lastViewedAt");
CREATE INDEX "AnimatedLessonProgress_lessonVersionId_completedAt_idx"
  ON "AnimatedLessonProgress"("lessonVersionId", "completedAt");

ALTER TABLE "AnimatedLessonProgress"
  ADD CONSTRAINT "AnimatedLessonProgress_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AnimatedLessonProgress"
  ADD CONSTRAINT "AnimatedLessonProgress_lessonVersionId_fkey"
  FOREIGN KEY ("lessonVersionId") REFERENCES "LessonVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
