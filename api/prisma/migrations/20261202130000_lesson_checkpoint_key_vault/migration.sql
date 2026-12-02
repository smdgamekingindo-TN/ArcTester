CREATE TABLE "LessonCheckpointKey" (
  "id" TEXT NOT NULL,
  "lessonVersionId" TEXT NOT NULL,
  "sceneId" TEXT NOT NULL,
  "answerKeyJson" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LessonCheckpointKey_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LessonCheckpointKey_lessonVersionId_sceneId_key"
  ON "LessonCheckpointKey"("lessonVersionId", "sceneId");
CREATE INDEX "LessonCheckpointKey_lessonVersionId_createdAt_idx"
  ON "LessonCheckpointKey"("lessonVersionId", "createdAt");
ALTER TABLE "LessonCheckpointKey"
  ADD CONSTRAINT "LessonCheckpointKey_lessonVersionId_fkey"
  FOREIGN KEY ("lessonVersionId") REFERENCES "LessonVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
