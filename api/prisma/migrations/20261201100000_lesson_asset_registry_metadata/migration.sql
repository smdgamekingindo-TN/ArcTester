-- Preserve descriptive, licensing, accessibility and renderer metadata for the admin asset registry.
ALTER TABLE "LessonVersionAsset"
  ADD COLUMN "name" TEXT,
  ADD COLUMN "description" TEXT,
  ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "creator" TEXT,
  ADD COLUMN "source" TEXT,
  ADD COLUMN "license" TEXT,
  ADD COLUMN "licenseUrl" TEXT,
  ADD COLUMN "acquiredAt" TIMESTAMP(3),
  ADD COLUMN "versionLabel" TEXT,
  ADD COLUMN "renderer" TEXT,
  ADD COLUMN "supportedActions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "altText" TEXT,
  ADD COLUMN "voice" TEXT,
  ADD COLUMN "model" TEXT;

CREATE INDEX "LessonVersionAsset_role_renderer_createdAt_idx"
  ON "LessonVersionAsset"("role", "renderer", "createdAt");
CREATE INDEX "LessonVersionAsset_license_createdAt_idx"
  ON "LessonVersionAsset"("license", "createdAt");
