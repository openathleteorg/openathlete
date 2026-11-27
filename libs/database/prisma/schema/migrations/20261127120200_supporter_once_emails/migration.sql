-- The two emails of a one-time Supporter payment: two weeks before its
-- months end, and once they have.
ALTER TYPE "lifecycle_email_kind" ADD VALUE 'SUPPORTER_ONCE_ENDING';
ALTER TYPE "lifecycle_email_kind" ADD VALUE 'SUPPORTER_ONCE_ENDED';
