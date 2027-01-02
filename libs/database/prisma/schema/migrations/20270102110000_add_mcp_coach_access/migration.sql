-- CreateTable
CREATE TABLE "mcp_coach_access" (
    "mcp_coach_access_id" SERIAL NOT NULL,
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "athlete_id" INTEGER NOT NULL,
    "coach_user_id" INTEGER NOT NULL,

    CONSTRAINT "mcp_coach_access_pkey" PRIMARY KEY ("mcp_coach_access_id")
);

-- CreateIndex
CREATE INDEX "mcp_coach_access_coach_user_id_idx" ON "mcp_coach_access"("coach_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "mcp_coach_access_athlete_id_coach_user_id_key" ON "mcp_coach_access"("athlete_id", "coach_user_id");

-- AddForeignKey
ALTER TABLE "mcp_coach_access" ADD CONSTRAINT "mcp_coach_access_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mcp_coach_access" ADD CONSTRAINT "mcp_coach_access_coach_user_id_fkey" FOREIGN KEY ("coach_user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

