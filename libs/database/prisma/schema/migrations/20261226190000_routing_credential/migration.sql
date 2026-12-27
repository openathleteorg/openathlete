-- A user's own openrouteservice key, for planning new routes.
-- CreateTable
CREATE TABLE "routing_credential" (
    "routing_credential_id" SERIAL NOT NULL,
    "encrypted_api_key" TEXT NOT NULL,
    "api_key_hint" TEXT NOT NULL,
    "quotas" JSONB NOT NULL,
    "checked_at" TIMESTAMP(3) NOT NULL,
    "rejected_at" TIMESTAMP(3),
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "routing_credential_pkey" PRIMARY KEY ("routing_credential_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "routing_credential_user_id_key" ON "routing_credential"("user_id");

-- AddForeignKey
ALTER TABLE "routing_credential" ADD CONSTRAINT "routing_credential_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;
