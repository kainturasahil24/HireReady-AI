-- AlterTable
ALTER TABLE "Resume" ADD COLUMN     "fileName" TEXT,
ADD COLUMN     "fileSize" INTEGER,
ADD COLUMN     "mimeType" TEXT,
ADD COLUMN     "pageCount" INTEGER;

-- CreateIndex
CREATE INDEX "Resume_userId_fileName_idx" ON "Resume"("userId", "fileName");
