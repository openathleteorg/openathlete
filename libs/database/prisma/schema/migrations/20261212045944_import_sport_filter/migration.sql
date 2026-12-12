-- AlterTable
ALTER TABLE "garmin_personal_connection" ADD COLUMN     "excluded_sports" "sport_type"[] DEFAULT ARRAY[]::"sport_type"[];

-- AlterTable
ALTER TABLE "provider_account" ADD COLUMN     "excluded_sports" "sport_type"[] DEFAULT ARRAY[]::"sport_type"[];

-- CreateTable
CREATE TABLE "provider_skipped_import" (
    "provider_skipped_import_id" SERIAL NOT NULL,
    "provider_account_id" INTEGER NOT NULL,
    "external_id" TEXT NOT NULL,
    "sport" "sport_type" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "provider_skipped_import_pkey" PRIMARY KEY ("provider_skipped_import_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "provider_skipped_import_provider_account_id_external_id_key" ON "provider_skipped_import"("provider_account_id", "external_id");

-- AddForeignKey
ALTER TABLE "provider_skipped_import" ADD CONSTRAINT "provider_skipped_import_provider_account_id_fkey" FOREIGN KEY ("provider_account_id") REFERENCES "provider_account"("provider_account_id") ON DELETE CASCADE ON UPDATE CASCADE;
