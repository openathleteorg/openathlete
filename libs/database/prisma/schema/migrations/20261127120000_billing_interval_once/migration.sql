-- A one-time Supporter payment has its own billing interval. Alone in its
-- migration: PostgreSQL does not let a new enum value be used in the
-- transaction that adds it.
ALTER TYPE "billing_interval" ADD VALUE 'once';
