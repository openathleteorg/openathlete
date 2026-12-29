-- CreateTable
CREATE TABLE "stream_object_garbage" (
    "object_key" TEXT NOT NULL,
    "delete_after" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stream_object_garbage_pkey" PRIMARY KEY ("object_key")
);

-- CreateIndex
CREATE INDEX "stream_object_garbage_delete_after_idx" ON "stream_object_garbage"("delete_after");

-- A trigger, so that every way of deleting or replacing a recording is
-- covered, cascades included. Objects outlive the 4 weeks of backups, so that
-- a restored database finds them, unless the account itself is being erased
-- (AccountDeletionService sets openathlete.erase_streams).
CREATE FUNCTION "forget_stream_object"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "stream_object_garbage" ("object_key", "delete_after")
  VALUES (
    OLD."object_key",
    (now() AT TIME ZONE 'UTC') + CASE
      WHEN current_setting('openathlete.erase_streams', true) = 'on' THEN interval '0'
      ELSE interval '35 days'
    END
  )
  ON CONFLICT ("object_key") DO UPDATE
    SET "delete_after" = LEAST("stream_object_garbage"."delete_after", EXCLUDED."delete_after");
  RETURN NULL;
END
$$;

CREATE TRIGGER "activity_stream_deleted"
  AFTER DELETE ON "activity_stream"
  FOR EACH ROW WHEN (OLD."object_key" IS NOT NULL)
  EXECUTE FUNCTION "forget_stream_object"();

CREATE TRIGGER "activity_stream_replaced"
  AFTER UPDATE ON "activity_stream"
  FOR EACH ROW WHEN (OLD."object_key" IS NOT NULL AND OLD."object_key" IS DISTINCT FROM NEW."object_key")
  EXECUTE FUNCTION "forget_stream_object"();
