-- AlterTable
ALTER TABLE "AcceptedResumeChange" ADD COLUMN "identityHash" TEXT;

-- Existing rows must be backfilled with the application identity hash before
-- this NOT NULL constraint is applied. The isolated hireready_test database
-- had zero AcceptedResumeChange rows at migration time.
ALTER TABLE "AcceptedResumeChange" ALTER COLUMN "identityHash" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "AcceptedResumeChange_userId_identityHash_key"
  ON "AcceptedResumeChange"("userId", "identityHash");
