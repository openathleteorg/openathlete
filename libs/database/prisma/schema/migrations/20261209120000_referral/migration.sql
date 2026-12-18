-- AlterEnum
ALTER TYPE "acquisition_source" ADD VALUE 'REFERRAL';

-- AlterTable
ALTER TABLE "user" ADD COLUMN "referral_code" TEXT,
ADD COLUMN "referred_by_id" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "user_referral_code_key" ON "user"("referral_code");

-- CreateIndex
CREATE INDEX "user_referred_by_id_idx" ON "user"("referred_by_id");

-- AddForeignKey
ALTER TABLE "user" ADD CONSTRAINT "user_referred_by_id_fkey" FOREIGN KEY ("referred_by_id") REFERENCES "user"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;
