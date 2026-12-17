-- CreateTable
CREATE TABLE "translations" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL DEFAULT 'user_default',
    "jobId" TEXT NOT NULL,
    "targetLanguage" TEXT NOT NULL,
    "turnsJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "translations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "translations_userId_idx" ON "translations"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "translations_jobId_targetLanguage_key" ON "translations"("jobId", "targetLanguage");

-- AddForeignKey
ALTER TABLE "translations" ADD CONSTRAINT "translations_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
