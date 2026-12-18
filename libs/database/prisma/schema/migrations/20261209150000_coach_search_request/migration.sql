-- CreateTable
CREATE TABLE "coach_search_request" (
    "coach_search_request_id" SERIAL NOT NULL,
    "sport" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "city" TEXT,
    "budget" TEXT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coach_search_request_pkey" PRIMARY KEY ("coach_search_request_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "coach_search_request_user_id_key" ON "coach_search_request"("user_id");

-- AddForeignKey
ALTER TABLE "coach_search_request" ADD CONSTRAINT "coach_search_request_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;
