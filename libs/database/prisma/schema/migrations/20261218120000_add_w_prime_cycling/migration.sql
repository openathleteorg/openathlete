-- Add the W_PRIME_CYCLING metric type: the W' reserve (joules) used by the
-- native W'bal, as a manually-entered counterpart of CRITICAL_POWER_CYCLING.
ALTER TYPE "public"."metric_type" ADD VALUE 'W_PRIME_CYCLING';