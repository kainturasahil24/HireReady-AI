-- CreateEnum
CREATE TYPE "AnalysisType" AS ENUM ('RESUME_ANALYSIS', 'JOB_MATCH', 'RESUME_IMPROVEMENT', 'CAREER_ROADMAP', 'MOCK_INTERVIEW');

-- CreateTable
CREATE TABLE "Analysis" (
    "id" TEXT NOT NULL,
    "type" "AnalysisType" NOT NULL,
    "title" TEXT NOT NULL,
    "score" INTEGER,
    "input" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Analysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "fullName" TEXT,
    "email" TEXT,
    "targetRole" TEXT,
    "experienceLevel" TEXT NOT NULL DEFAULT 'mid',
    "weeklyHours" INTEGER NOT NULL DEFAULT 5,
    "emailUpdates" BOOLEAN NOT NULL DEFAULT false,
    "interviewReminders" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Analysis_type_createdAt_idx" ON "Analysis"("type", "createdAt");

-- CreateIndex
CREATE INDEX "Analysis_createdAt_idx" ON "Analysis"("createdAt");
