-- The notice sent before a yearly subscription renews: the date, the amount
-- and how not to renew (ref: the day of the renewal, one notice a year).
ALTER TYPE "lifecycle_email_kind" ADD VALUE 'SUPPORTER_RENEWAL_NOTICE';
