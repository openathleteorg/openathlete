-- AlterEnum: the getting-started emails of coaches without athletes
ALTER TYPE "lifecycle_email_kind" ADD VALUE 'COACH_START';
ALTER TYPE "lifecycle_email_kind" ADD VALUE 'COACH_INVITE';
ALTER TYPE "lifecycle_email_kind" ADD VALUE 'COACH_QUESTION';

-- CreateEnum
CREATE TYPE "onboarding_platform" AS ENUM ('WEB', 'MOBILE_WEB', 'IOS', 'ANDROID');

-- AlterTable: all unknown for existing accounts
ALTER TABLE "user" ADD COLUMN "migration_help_requested_at" TIMESTAMP(3),
ADD COLUMN "onboarding_platform" "onboarding_platform",
ADD COLUMN "onboarding_roles" "user_role"[] DEFAULT ARRAY[]::"user_role"[];
