-- Reads of an athlete's zones scanned both tables in full (about 57,000 rows
-- each on the hosted instance): plain CREATE INDEX takes well under a second.
CREATE INDEX "training_zone_athlete_id_idx" ON "training_zone"("athlete_id");

CREATE INDEX "training_zone_value_training_zone_id_idx" ON "training_zone_value"("training_zone_id");
