-- A dated plan imported to the library becomes a library plan
ALTER TYPE "migration_item_kind" ADD VALUE 'TRAINING_PLAN';

ALTER TABLE "migration_item" ADD COLUMN "training_plan_template_id" INTEGER;

CREATE INDEX "migration_item_training_plan_template_id_idx" ON "migration_item"("training_plan_template_id");

ALTER TABLE "migration_item" ADD CONSTRAINT "migration_item_training_plan_template_id_fkey" FOREIGN KEY ("training_plan_template_id") REFERENCES "training_plan_template"("training_plan_template_id") ON DELETE CASCADE ON UPDATE CASCADE;
