-- The Android app sells Supporter through Google Play Billing. Alone in its
-- migration: PostgreSQL does not let a new enum value be used in the
-- transaction that adds it.
ALTER TYPE "billing_provider" ADD VALUE 'google';
