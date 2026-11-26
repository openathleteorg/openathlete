-- CreateTable
CREATE TABLE "activity_upload_webhook" (
    "user_id" INTEGER NOT NULL,
    "connector" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "encrypted_passkey" TEXT,
    "last_upload_at" TIMESTAMP(3),

    CONSTRAINT "activity_upload_webhook_pkey" PRIMARY KEY ("user_id", "connector"),
    CONSTRAINT "activity_upload_webhook_connector_passkey_check" CHECK (
        ("connector" = 'generic' AND "encrypted_passkey" IS NULL) OR
        ("connector" = 'rungap' AND "encrypted_passkey" IS NOT NULL)
    )
);

-- CreateIndex
CREATE UNIQUE INDEX "activity_upload_webhook_token_hash_key" ON "activity_upload_webhook"("token_hash");

-- AddForeignKey
ALTER TABLE "activity_upload_webhook" ADD CONSTRAINT "activity_upload_webhook_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "event_activity" ADD COLUMN "pending_webhook_bulk_import" BOOLEAN;
