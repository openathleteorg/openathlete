-- AlterEnum: a renewal that could not be charged, and a payment page left unpaid
ALTER TYPE "lifecycle_email_kind" ADD VALUE 'PAYMENT_FAILED';
ALTER TYPE "lifecycle_email_kind" ADD VALUE 'CHECKOUT_RECOVERY';
