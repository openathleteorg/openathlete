-- A user's devices send Apple Health data without a session: a third kind of
-- access, whose tokens are good for the two Apple Health routes only. Nothing
-- existing changes.
-- AlterEnum
ALTER TYPE "mcp_grant_kind" ADD VALUE 'DEVICE';

-- AlterEnum
ALTER TYPE "oauth_resource" ADD VALUE 'HEALTH_IMPORT';

-- AlterTable
ALTER TABLE "mcp_grant" ADD COLUMN     "device_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "mcp_grant_user_id_device_id_key" ON "mcp_grant"("user_id", "device_id");
