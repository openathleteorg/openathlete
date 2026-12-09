-- Coach tools preview: 30 days of the coach tools at a coach's first athlete
ALTER TYPE "lifecycle_email_kind" ADD VALUE 'COACH_TOOLS_PREVIEW_ENDED';
ALTER TABLE "subscription" ADD COLUMN "coach_tools_preview_ends_at" TIMESTAMP(3);

-- Demo athlete: an account a coach adds to try the coach views
ALTER TABLE "user" ADD COLUMN "demo_owner_id" INTEGER;
CREATE INDEX "user_demo_owner_id_idx" ON "user"("demo_owner_id");
ALTER TABLE "user" ADD CONSTRAINT "user_demo_owner_id_fkey" FOREIGN KEY ("demo_owner_id") REFERENCES "user"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
