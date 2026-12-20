-- CreateTable
CREATE TABLE "OperationLock" (
    "key" TEXT NOT NULL,
    "ownerToken" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OperationLock_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "OperationLock_expiresAt_idx" ON "OperationLock"("expiresAt");
