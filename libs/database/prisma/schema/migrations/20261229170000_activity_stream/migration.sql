-- Fail rather than queue every query behind this one: the foreign key locks
-- event_activity for a moment
SET LOCAL lock_timeout = '5s';

-- CreateTable
CREATE TABLE "activity_stream" (
    "event_activity_id" INTEGER NOT NULL,
    "format" SMALLINT NOT NULL,
    "data" BYTEA,
    "object_key" TEXT,
    "sha256" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "channels" TEXT[],
    "written_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_stream_pkey" PRIMARY KEY ("event_activity_id"),
    -- In the row or in the bucket, never neither
    CONSTRAINT "activity_stream_one_place" CHECK (("data" IS NULL) <> ("object_key" IS NULL))
);

-- Already compressed: PostgreSQL would only waste time trying again
ALTER TABLE "activity_stream" ALTER COLUMN "data" SET STORAGE EXTERNAL;

-- AddForeignKey
ALTER TABLE "activity_stream" ADD CONSTRAINT "activity_stream_event_activity_id_fkey" FOREIGN KEY ("event_activity_id") REFERENCES "event_activity"("event_activity_id") ON DELETE CASCADE ON UPDATE CASCADE;
