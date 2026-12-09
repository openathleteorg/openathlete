-- CreateTable
CREATE TABLE "world_wallet" (
    "user_id" INTEGER NOT NULL,
    "sparks" INTEGER NOT NULL DEFAULT 0,
    "lifetime" INTEGER NOT NULL DEFAULT 0,
    "last_credit_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "world_wallet_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "world_purchase" (
    "world_purchase_id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "item_id" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "world_purchase_pkey" PRIMARY KEY ("world_purchase_id")
);

-- CreateTable
CREATE TABLE "world_badge" (
    "world_badge_id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "route_id" TEXT NOT NULL,
    "earned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "world_badge_pkey" PRIMARY KEY ("world_badge_id")
);

-- CreateTable
CREATE TABLE "world_effort" (
    "world_effort_id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "segment_id" TEXT NOT NULL,
    "time_ms" INTEGER NOT NULL,
    "avg_power_w" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "world_effort_pkey" PRIMARY KEY ("world_effort_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "world_purchase_user_id_item_id_key" ON "world_purchase"("user_id", "item_id");

-- CreateIndex
CREATE UNIQUE INDEX "world_badge_user_id_route_id_key" ON "world_badge"("user_id", "route_id");

-- CreateIndex
CREATE INDEX "world_effort_segment_id_time_ms_idx" ON "world_effort"("segment_id", "time_ms");

-- CreateIndex
CREATE INDEX "world_effort_user_id_segment_id_idx" ON "world_effort"("user_id", "segment_id");

-- AddForeignKey
ALTER TABLE "world_wallet" ADD CONSTRAINT "world_wallet_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "world_purchase" ADD CONSTRAINT "world_purchase_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "world_badge" ADD CONSTRAINT "world_badge_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "world_effort" ADD CONSTRAINT "world_effort_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

