-- Add the PMAX_CYCLING metric type (best short-duration power, in watts) so
-- Pmax can be persisted and manually overridden like CRITICAL_POWER_CYCLING
-- and W_PRIME_CYCLING (#378).
ALTER TYPE "metric_type" ADD VALUE IF NOT EXISTS 'PMAX_CYCLING';
