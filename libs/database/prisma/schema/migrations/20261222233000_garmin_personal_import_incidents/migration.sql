CREATE TABLE "garmin_personal_import_incident" (
    "id" SERIAL NOT NULL,
    "connection_id" INTEGER NOT NULL,
    "external_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "window_start" DATE NOT NULL,
    "window_end" DATE NOT NULL,
    "stage" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "occurrences" INTEGER NOT NULL DEFAULT 1,
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMP(3),
    CONSTRAINT "garmin_personal_import_incident_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "garmin_personal_import_incident_connection_id_external_id_key" ON "garmin_personal_import_incident"("connection_id", "external_id");
CREATE INDEX "gp_import_incident_connection_seen_idx" ON "garmin_personal_import_incident"("connection_id", "last_seen_at", "id");
ALTER TABLE "garmin_personal_import_incident" ADD CONSTRAINT "garmin_personal_import_incident_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "garmin_personal_connection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
