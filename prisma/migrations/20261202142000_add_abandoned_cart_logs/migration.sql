-- CreateTable
CREATE TABLE IF NOT EXISTS "abandoned_cart_logs" (
    "id" TEXT NOT NULL,
    "source_type" TEXT NOT NULL DEFAULT 'SUBSCRIPTION',
    "source_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "user_email" TEXT NOT NULL,
    "user_name" TEXT,
    "user_phone" TEXT,
    "plan_key" TEXT,
    "item_label" TEXT NOT NULL,
    "amount_inr" INTEGER NOT NULL DEFAULT 0,
    "abandoned_at" TIMESTAMP(3) NOT NULL,
    "added_to_brevo_at" TIMESTAMP(3),
    "in_brevo_list" BOOLEAN NOT NULL DEFAULT false,
    "email_sent_at" TIMESTAMP(3),
    "email_status" TEXT NOT NULL DEFAULT 'PENDING',
    "email_error" TEXT,
    "brevo_removed" BOOLEAN NOT NULL DEFAULT false,
    "removed_from_brevo_at" TIMESTAMP(3),
    "subscribed" BOOLEAN NOT NULL DEFAULT false,
    "converted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "abandoned_cart_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "abandoned_cart_logs_source_id_key" ON "abandoned_cart_logs"("source_id");
CREATE INDEX IF NOT EXISTS "abandoned_cart_logs_user_id_idx" ON "abandoned_cart_logs"("user_id");
CREATE INDEX IF NOT EXISTS "abandoned_cart_logs_user_email_idx" ON "abandoned_cart_logs"("user_email");
CREATE INDEX IF NOT EXISTS "abandoned_cart_logs_email_status_idx" ON "abandoned_cart_logs"("email_status");
CREATE INDEX IF NOT EXISTS "abandoned_cart_logs_abandoned_at_idx" ON "abandoned_cart_logs"("abandoned_at");
