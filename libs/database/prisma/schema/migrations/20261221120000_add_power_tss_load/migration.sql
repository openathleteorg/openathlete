-- AlterEnum: add POWER_TSS (power-based Training Stress Score) as a training
-- load calculation type, alongside FOSTER_RPE and TRIMP.
--
-- Idempotent by design: ALTER TYPE ... ADD VALUE fails on a database that
-- already carries the label — e.g. an instance that applied the earlier
-- 20261215120000 revision of this migration before it was renumbered past
-- main's latest. The duplicate_object handler makes a re-run a no-op.
-- The value is not used by this migration, so it is safe under Prisma's
-- per-migration transaction on PostgreSQL 12+.
DO $$
BEGIN
  ALTER TYPE "public"."training_load_calculation_type" ADD VALUE 'POWER_TSS';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;