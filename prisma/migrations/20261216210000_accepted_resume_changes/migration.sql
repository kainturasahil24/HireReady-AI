-- CreateTable
CREATE TABLE "AcceptedResumeChange" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "resumeId" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "originalText" TEXT NOT NULL,
    "improvedText" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcceptedResumeChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AcceptedResumeChange_userId_createdAt_idx" ON "AcceptedResumeChange"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AcceptedResumeChange_resumeId_createdAt_idx" ON "AcceptedResumeChange"("resumeId", "createdAt");

-- CreateIndex
CREATE INDEX "AcceptedResumeChange_analysisId_idx" ON "AcceptedResumeChange"("analysisId");

-- AddForeignKey
ALTER TABLE "AcceptedResumeChange" ADD CONSTRAINT "AcceptedResumeChange_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcceptedResumeChange" ADD CONSTRAINT "AcceptedResumeChange_resumeId_fkey" FOREIGN KEY ("resumeId") REFERENCES "Resume"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcceptedResumeChange" ADD CONSTRAINT "AcceptedResumeChange_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "ResumeAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;
