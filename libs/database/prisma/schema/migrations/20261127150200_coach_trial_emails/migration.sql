-- The two emails of the Coach trial: when it starts, and five days before
-- it ends. Sent once each: an account has one trial.
ALTER TYPE "lifecycle_email_kind" ADD VALUE 'COACH_TRIAL_STARTED';
ALTER TYPE "lifecycle_email_kind" ADD VALUE 'COACH_TRIAL_ENDING';
