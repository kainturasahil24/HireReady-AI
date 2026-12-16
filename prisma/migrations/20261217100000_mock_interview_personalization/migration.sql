-- AlterTable
ALTER TABLE "InterviewSession" ADD COLUMN     "difficulty" TEXT NOT NULL DEFAULT 'medium',
ADD COLUMN     "finalReport" JSONB,
ADD COLUMN     "interviewType" TEXT NOT NULL DEFAULT 'mixed',
ADD COLUMN     "jobDescriptionId" TEXT,
ADD COLUMN     "pendingQuestion" JSONB,
ADD COLUMN     "resumeId" TEXT,
ALTER COLUMN "level" SET DEFAULT 'mid',
ALTER COLUMN "focus" SET DEFAULT 'mixed';

-- AddForeignKey
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_resumeId_fkey" FOREIGN KEY ("resumeId") REFERENCES "Resume"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewSession" ADD CONSTRAINT "InterviewSession_jobDescriptionId_fkey" FOREIGN KEY ("jobDescriptionId") REFERENCES "JobDescription"("id") ON DELETE SET NULL ON UPDATE CASCADE;
