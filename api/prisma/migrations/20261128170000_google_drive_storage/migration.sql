-- Store the single Google Drive OAuth connection and immutable file ID mapping.
-- OAuth refresh tokens are encrypted by the API before they reach this table.
CREATE TABLE "GoogleDriveConnection" (
  "id" TEXT NOT NULL DEFAULT 'primary',
  "accountEmail" TEXT NOT NULL,
  "refreshTokenEncrypted" TEXT NOT NULL,
  "folderId" TEXT NOT NULL,
  "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastCheckedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdById" INTEGER NOT NULL,
  CONSTRAINT "GoogleDriveConnection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GoogleDriveObject" (
  "id" TEXT NOT NULL,
  "connectionId" TEXT NOT NULL DEFAULT 'primary',
  "objectKey" TEXT NOT NULL,
  "fileId" TEXT NOT NULL,
  "sha256" TEXT NOT NULL,
  "sizeBytes" BIGINT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GoogleDriveObject_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GoogleDriveObject_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "GoogleDriveConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GoogleDriveObject_objectKey_key" ON "GoogleDriveObject"("objectKey");
CREATE UNIQUE INDEX "GoogleDriveObject_fileId_key" ON "GoogleDriveObject"("fileId");
CREATE INDEX "GoogleDriveObject_connectionId_createdAt_idx" ON "GoogleDriveObject"("connectionId","createdAt");

CREATE TABLE "GoogleDriveOAuthState" (
  "stateHash" TEXT NOT NULL,
  "adminId" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GoogleDriveOAuthState_pkey" PRIMARY KEY ("stateHash")
);
CREATE INDEX "GoogleDriveOAuthState_expiresAt_idx" ON "GoogleDriveOAuthState"("expiresAt");

ALTER TABLE "GoogleDriveConnection" ALTER COLUMN "refreshTokenEncrypted" DROP NOT NULL;
