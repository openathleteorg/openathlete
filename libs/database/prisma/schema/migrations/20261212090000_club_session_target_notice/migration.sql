-- CreateTable
CREATE TABLE "club_session_target_notice" (
    "club_session_target_notice_id" SERIAL NOT NULL,
    "state_key" TEXT NOT NULL,
    "club_session_id" INTEGER NOT NULL,
    "athlete_id" INTEGER NOT NULL,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "club_session_target_notice_pkey" PRIMARY KEY ("club_session_target_notice_id")
);

-- CreateIndex
CREATE INDEX "club_session_target_notice_athlete_id_idx" ON "club_session_target_notice"("athlete_id");

-- CreateIndex
CREATE UNIQUE INDEX "club_session_target_notice_club_session_id_athlete_id_state_key" ON "club_session_target_notice"("club_session_id", "athlete_id", "state_key");

-- AddForeignKey
ALTER TABLE "club_session_target_notice" ADD CONSTRAINT "club_session_target_notice_club_session_id_fkey" FOREIGN KEY ("club_session_id") REFERENCES "club_session"("club_session_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "club_session_target_notice" ADD CONSTRAINT "club_session_target_notice_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;

