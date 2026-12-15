-- AlterEnum: add POWER_TSS (power-based Training Stress Score) as a training
-- load calculation type, alongside FOSTER_RPE and TRIMP.
--
-- ALTER TYPE ... ADD VALUE only adds the label; it is not used by this
-- migration, so it is safe under Prisma's per-migration transaction on
-- PostgreSQL 12+.
ALTER TYPE "public"."training_load_calculation_type" ADD VALUE 'POWER_TSS';