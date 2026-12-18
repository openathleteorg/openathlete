-- When the user was reminded of an import read but never confirmed
ALTER TABLE "migration_import" ADD COLUMN "reminded_at" TIMESTAMP(3);
