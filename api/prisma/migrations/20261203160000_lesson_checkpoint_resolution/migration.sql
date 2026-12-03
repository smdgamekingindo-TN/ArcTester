ALTER TABLE "LessonCheckpointAttempt"
  ADD COLUMN "resolved" BOOLEAN NOT NULL DEFAULT false;

-- Existing correct attempts were already resolved. Incorrect legacy attempts
-- remain unresolved because their retry policy cannot be reconstructed safely.
UPDATE "LessonCheckpointAttempt"
SET "resolved" = true
WHERE "correct" = true;
