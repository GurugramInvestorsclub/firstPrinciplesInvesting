-- CreateEnum
CREATE TYPE "sample_link_kind" AS ENUM ('personal', 'campaign');

-- CreateTable
CREATE TABLE "sample_links" (
    "id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "post_slug" TEXT NOT NULL,
    "post_title" TEXT NOT NULL,
    "campaign" TEXT NOT NULL,
    "channel" TEXT,
    "kind" "sample_link_kind" NOT NULL,
    "restrict_to_abandoned" BOOLEAN NOT NULL DEFAULT false,
    "invited_email" TEXT,
    "invited_name" TEXT,
    "invited_phone" TEXT,
    "invited_user_id" TEXT,
    "source" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "access_hours" INTEGER NOT NULL DEFAULT 72,
    "max_unlocks" INTEGER NOT NULL DEFAULT 1,
    "unlock_count" INTEGER NOT NULL DEFAULT 0,
    "open_count" INTEGER NOT NULL DEFAULT 0,
    "first_opened_at" TIMESTAMP(3),
    "paused_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sample_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sample_unlocks" (
    "id" TEXT NOT NULL,
    "link_id" TEXT NOT NULL,
    "post_slug" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email_verified_at" TIMESTAMP(3),
    "consent_at" TIMESTAMP(3) NOT NULL,
    "consent_text" TEXT NOT NULL,
    "ip_hash" TEXT NOT NULL,
    "user_agent_hash" TEXT,
    "unlocked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "access_expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sample_unlocks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sample_links_token_hash_key" ON "sample_links"("token_hash");

-- CreateIndex
CREATE INDEX "sample_links_campaign_idx" ON "sample_links"("campaign");

-- CreateIndex
CREATE INDEX "sample_links_post_slug_idx" ON "sample_links"("post_slug");

-- CreateIndex
CREATE INDEX "sample_links_invited_email_idx" ON "sample_links"("invited_email");

-- CreateIndex
CREATE UNIQUE INDEX "sample_unlocks_link_id_email_key" ON "sample_unlocks"("link_id", "email");

-- CreateIndex
CREATE INDEX "sample_unlocks_email_idx" ON "sample_unlocks"("email");

-- CreateIndex
CREATE INDEX "sample_unlocks_phone_idx" ON "sample_unlocks"("phone");

-- CreateIndex
CREATE INDEX "sample_unlocks_post_slug_unlocked_at_idx" ON "sample_unlocks"("post_slug", "unlocked_at");

-- AddForeignKey
ALTER TABLE "sample_links" ADD CONSTRAINT "sample_links_invited_user_id_fkey" FOREIGN KEY ("invited_user_id") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sample_unlocks" ADD CONSTRAINT "sample_unlocks_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "sample_links"("id") ON DELETE CASCADE ON UPDATE CASCADE;
