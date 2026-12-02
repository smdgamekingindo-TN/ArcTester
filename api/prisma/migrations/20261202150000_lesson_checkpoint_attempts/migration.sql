CREATE TABLE "LessonCheckpointAttempt" (
  "id" TEXT NOT NULL,
  "userId" INTEGER NOT NULL,
  "lessonVersionId" TEXT NOT NULL,
  "sceneId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "correct" BOOLEAN NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LessonCheckpointAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LessonCheckpointAttempt_userId_lessonVersionId_sceneId_requestId_key"
ON "LessonCheckpointAttempt"("userId", "lessonVersionId", "sceneId", "requestId");

CREATE UNIQUE INDEX "LessonCheckpointAttempt_userId_lessonVersionId_sceneId_attemptNumber_key"
ON "LessonCheckpointAttempt"("userId", "lessonVersionId", "sceneId", "attemptNumber");

CREATE INDEX "LessonCheckpointAttempt_userId_lessonVersionId_sceneId_createdAt_idx"
ON "LessonCheckpointAttempt"("userId", "lessonVersionId", "sceneId", "createdAt");

ALTER TABLE "LessonCheckpointAttempt"
ADD CONSTRAINT "LessonCheckpointAttempt_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LessonCheckpointAttempt"
ADD CONSTRAINT "LessonCheckpointAttempt_lessonVersionId_fkey"
FOREIGN KEY ("lessonVersionId") REFERENCES "LessonVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
