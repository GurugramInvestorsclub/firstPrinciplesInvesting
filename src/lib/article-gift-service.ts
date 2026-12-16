import crypto from "crypto"
import { InsightsPlanKey, InsightsSubscriptionStatus, Prisma } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { userHasInsightsAccess } from "@/lib/insights-subscription-service"

export const DEFAULT_GIFT_ARTICLES_PER_PERIOD = 4
export const MAX_GIFT_REDEMPTIONS_PER_ARTICLE = 3
export const GIFT_LINK_EXPIRY_DAYS = 7
export const GIFT_SHARE_DELAY_DAYS = 5
export const GIFT_ACCESS_COOKIE_NAME = "fpi_gift"
export const GIFT_PERIOD_LIMIT_SETTING_KEY = "gift_articles_per_period"
const COOKIE_VERSION = "v1"

export function getArticleGiftUnlockInfo(publishedAt?: string | null): {
  canShare: boolean
  unlocksAt: string | null
  daysRemaining: number
} {
  if (!publishedAt) {
    return { canShare: true, unlocksAt: null, daysRemaining: 0 }
  }
  const publishedMs = new Date(publishedAt).getTime()
  if (Number.isNaN(publishedMs)) {
    return { canShare: true, unlocksAt: null, daysRemaining: 0 }
  }
  const unlockMs = publishedMs + GIFT_SHARE_DELAY_DAYS * 24 * 60 * 60 * 1000
  const nowMs = Date.now()
  if (nowMs >= unlockMs) {
    return { canShare: true, unlocksAt: new Date(unlockMs).toISOString(), daysRemaining: 0 }
  }
  const daysRemaining = Math.max(1, Math.ceil((unlockMs - nowMs) / (24 * 60 * 60 * 1000)))
  return {
    canShare: false,
    unlocksAt: new Date(unlockMs).toISOString(),
    daysRemaining,
  }
}

const ELIGIBLE_PLAN_KEYS: InsightsPlanKey[] = [
  InsightsPlanKey.THREE_MONTHLY,
  InsightsPlanKey.YEARLY,
]

let tablesInitialized = false

export class ArticleGiftError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/**
 * Ensures article_gift_links and article_gift_redemptions tables exist in PostgreSQL.
 * Runs on demand so deployments do not break before a manual schema push.
 */
export async function ensureArticleGiftTablesExist(): Promise<void> {
  if (tablesInitialized) return
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "article_gift_links" (
        "id" TEXT NOT NULL,
        "token" TEXT NOT NULL,
        "post_slug" TEXT NOT NULL,
        "post_title" TEXT NOT NULL,
        "creator_user_id" TEXT NOT NULL,
        "plan_key" "insights_plan_key" NOT NULL,
        "month_key" TEXT NOT NULL,
        "max_redemptions" INTEGER NOT NULL DEFAULT 3,
        "redemption_count" INTEGER NOT NULL DEFAULT 0,
        "expires_at" TIMESTAMP(3) NOT NULL,
        "is_revoked" BOOLEAN NOT NULL DEFAULT false,
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "article_gift_links_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "article_gift_links_creator_user_id_fkey"
          FOREIGN KEY ("creator_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
      );
    `)

    await prisma.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS "article_gift_links_token_key"
      ON "article_gift_links"("token");
    `)

    await prisma.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS "article_gift_links_creator_user_id_post_slug_key"
      ON "article_gift_links"("creator_user_id", "post_slug");
    `)

    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "article_gift_links_creator_user_id_month_key_idx"
      ON "article_gift_links"("creator_user_id", "month_key");
    `)

    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "article_gift_links_post_slug_idx"
      ON "article_gift_links"("post_slug");
    `)

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "article_gift_redemptions" (
        "id" TEXT NOT NULL,
        "gift_link_id" TEXT NOT NULL,
        "post_slug" TEXT NOT NULL,
        "recipient_email" TEXT NOT NULL,
        "recipient_name" TEXT,
        "ip_hash" TEXT,
        "user_agent_hash" TEXT,
        "redeemed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "article_gift_redemptions_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "article_gift_redemptions_gift_link_id_fkey"
          FOREIGN KEY ("gift_link_id") REFERENCES "article_gift_links"("id") ON DELETE CASCADE ON UPDATE CASCADE
      );
    `)

    await prisma.$executeRawUnsafe(`
      CREATE UNIQUE INDEX IF NOT EXISTS "article_gift_redemptions_gift_link_id_recipient_email_key"
      ON "article_gift_redemptions"("gift_link_id", "recipient_email");
    `)

    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "article_gift_redemptions_recipient_email_idx"
      ON "article_gift_redemptions"("recipient_email");
    `)

    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "article_gift_redemptions_post_slug_redeemed_at_idx"
      ON "article_gift_redemptions"("post_slug", "redeemed_at");
    `)

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "app_settings" (
        "key" TEXT NOT NULL,
        "value" TEXT NOT NULL,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
      );
    `)

    tablesInitialized = true
  } catch (err) {
    console.error("[ArticleGiftService] Error ensuring tables exist:", err)
  }
}

function getGiftSecret(): string {
  const secret =
    process.env.GIFT_LINK_SECRET ??
    process.env.SAMPLE_LINK_SECRET ??
    process.env.AUTH_SECRET ??
    process.env.NEXTAUTH_SECRET

  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV !== "production") {
      return "dev-article-gift-secret-override-must-be-at-least-32-chars"
    }
    throw new Error(
      "GIFT_LINK_SECRET (or AUTH_SECRET/NEXTAUTH_SECRET) must be set and at least 32 characters long"
    )
  }

  return secret
}

function safeCompare(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, "utf8")
  const bBuf = Buffer.from(b, "utf8")
  if (aBuf.length !== bBuf.length) return false
  return crypto.timingSafeEqual(aBuf, bBuf)
}

export function hashDimension(prefix: string, value: string): string {
  return crypto
    .createHmac("sha256", getGiftSecret())
    .update(`${prefix}:${value}`)
    .digest("hex")
}

export function getCurrentMonthKeyKolkata(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    timeZone: "Asia/Kolkata",
  }).formatToParts(date)

  const year = parts.find((p) => p.type === "year")?.value ?? String(date.getUTCFullYear())
  const month = parts.find((p) => p.type === "month")?.value ?? String(date.getUTCMonth() + 1).padStart(2, "0")
  return `${year}-${month}`
}

export function isValidSlug(slug: string): boolean {
  return typeof slug === "string" && /^[a-zA-Z0-9_-]{1,200}$/.test(slug)
}

export function normalizeAndValidateEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const email = raw.trim().toLowerCase()
  if (email.length < 5 || email.length > 254) return null
  // Strict email check without catastrophic backtracking
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
  if (!emailRegex.test(email)) return null
  return email
}

export function signGiftAccessCookie(params: {
  redemptionId: string
  giftLinkId: string
  postSlug: string
  expiresAt: Date
}): string {
  const expUnix = Math.floor(params.expiresAt.getTime() / 1000)
  const payload = `${COOKIE_VERSION}.${params.redemptionId}.${params.giftLinkId}.${params.postSlug}.${expUnix}`
  const sig = crypto
    .createHmac("sha256", getGiftSecret())
    .update(`gift-cookie:${payload}`)
    .digest("hex")
  return `${payload}.${sig}`
}

export function parseGiftAccessCookie(
  cookieValue: string | undefined | null,
  expectedPostSlug: string,
  nowMs = Date.now()
): { valid: true; redemptionId: string; giftLinkId: string; expUnix: number } | { valid: false } {
  if (!cookieValue) return { valid: false }

  try {
    const parts = cookieValue.split(".")
    if (parts.length !== 6) return { valid: false }

    const [version, redemptionId, giftLinkId, postSlug, expRaw, providedSig] = parts
    if (
      version !== COOKIE_VERSION ||
      !redemptionId ||
      !giftLinkId ||
      !postSlug ||
      postSlug !== expectedPostSlug
    ) {
      return { valid: false }
    }

    const expUnix = Number(expRaw)
    if (!Number.isInteger(expUnix) || expUnix <= Math.floor(nowMs / 1000)) {
      return { valid: false }
    }

    const payload = `${version}.${redemptionId}.${giftLinkId}.${postSlug}.${expRaw}`
    const expectedSig = crypto
      .createHmac("sha256", getGiftSecret())
      .update(`gift-cookie:${payload}`)
      .digest("hex")

    if (!safeCompare(expectedSig, providedSig)) {
      return { valid: false }
    }

    return { valid: true, redemptionId, giftLinkId, expUnix }
  } catch {
    return { valid: false }
  }
}

/**
 * Verifies a signed gift cookie against the database to ensure the link is not revoked or expired.
 */
export async function verifyGiftAccessCookieForSlug(
  cookieValue: string | undefined | null,
  postSlug: string
): Promise<{
  granted: boolean
  creatorFirstName?: string
  recipientEmail?: string
}> {
  const parsed = parseGiftAccessCookie(cookieValue, postSlug)
  if (!parsed.valid) {
    return { granted: false }
  }

  await ensureArticleGiftTablesExist()

  const redemption = await prisma.articleGiftRedemption.findUnique({
    where: { id: parsed.redemptionId },
    select: {
      id: true,
      recipientEmail: true,
      postSlug: true,
      giftLink: {
        select: {
          id: true,
          isRevoked: true,
          expiresAt: true,
          creator: {
            select: { name: true },
          },
        },
      },
    },
  })

  if (
    !redemption ||
    redemption.postSlug !== postSlug ||
    redemption.giftLink.id !== parsed.giftLinkId ||
    redemption.giftLink.isRevoked ||
    redemption.giftLink.expiresAt.getTime() <= Date.now()
  ) {
    return { granted: false }
  }

  const rawName = redemption.giftLink.creator?.name?.trim() || "A Member"
  const creatorFirstName = rawName.split(/\s+/)[0] || "A Member"

  return {
    granted: true,
    creatorFirstName,
    recipientEmail: redemption.recipientEmail,
  }
}

/**
 * Reads the configurable gift article limit per subscription period from app_settings (default: 4).
 */
export async function getGiftPeriodLimit(): Promise<number> {
  await ensureArticleGiftTablesExist()
  try {
    const setting = await prisma.appSetting.findUnique({
      where: { key: GIFT_PERIOD_LIMIT_SETTING_KEY },
      select: { value: true },
    })
    const parsed = setting ? parseInt(setting.value, 10) : NaN
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 20) {
      return parsed
    }
  } catch {
    // Fallback to default
  }
  return DEFAULT_GIFT_ARTICLES_PER_PERIOD
}

/**
 * Updates the configurable gift article limit per subscription period in app_settings (1 to 20).
 */
export async function setGiftPeriodLimit(limit: number): Promise<number> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
    throw new ArticleGiftError(
      400,
      "INVALID_LIMIT",
      "Gift limit per subscription period must be a whole number between 1 and 20."
    )
  }
  await ensureArticleGiftTablesExist()
  await prisma.appSetting.upsert({
    where: { key: GIFT_PERIOD_LIMIT_SETTING_KEY },
    update: { value: String(limit) },
    create: { key: GIFT_PERIOD_LIMIT_SETTING_KEY, value: String(limit) },
  })
  return limit
}

/**
 * Checks if a user has an eligible active Quarterly or Yearly Insights subscription.
 */
export async function getUserGiftEligibility(userId: string): Promise<{
  eligible: boolean
  planKey: InsightsPlanKey | null
  periodStart: Date | null
  periodUsed: number
  periodLimit: number
}> {
  await ensureArticleGiftTablesExist()
  const periodLimit = await getGiftPeriodLimit()

  const hasAccess = await userHasInsightsAccess(userId)
  if (!hasAccess) {
    return { eligible: false, planKey: null, periodStart: null, periodUsed: 0, periodLimit }
  }

  const activeEligibleSub = await findGiftEligibleSubscription(userId)

  if (!activeEligibleSub) {
    return { eligible: false, planKey: null, periodStart: null, periodUsed: 0, periodLimit }
  }

  const periodStart =
    activeEligibleSub.currentStartAt ?? activeEligibleSub.startAt ?? activeEligibleSub.createdAt

  const periodUsed = await prisma.articleGiftLink.count({
    where: {
      creatorUserId: userId,
      createdAt: { gte: periodStart },
    },
  })

  return {
    eligible: true,
    planKey: activeEligibleSub.planKey,
    periodStart,
    periodUsed,
    periodLimit,
  }
}

export interface GiftLinkStatusResult {
  eligible: boolean
  periodUsed: number
  periodLimit: number
  giftLink: {
    token: string
    postSlug: string
    maxRedemptions: number
    redemptionCount: number
    remainingSlots: number
    expiresAt: string
    isRevoked: boolean
  } | null
}

/**
 * Read-only check for whether to show the gift option on an article page.
 *
 * The caller must already have confirmed access with userHasInsightsAccess().
 * This only decides what the share button looks like: the gift API still runs the
 * full getUserGiftEligibility() check before it reports status or creates a link.
 */
export async function memberPlanIncludesGifting(userId: string): Promise<boolean> {
  return (await findGiftEligibleSubscription(userId)) !== null
}

function findGiftEligibleSubscription(userId: string) {
  return prisma.insightsSubscription.findFirst({
    where: {
      userId,
      planKey: { in: ELIGIBLE_PLAN_KEYS },
      status: {
        in: [
          InsightsSubscriptionStatus.ACTIVE,
          InsightsSubscriptionStatus.CANCEL_REQUESTED,
          InsightsSubscriptionStatus.PENDING,
        ],
      },
    },
    orderBy: { createdAt: "desc" },
    select: {
      planKey: true,
      currentStartAt: true,
      startAt: true,
      createdAt: true,
    },
  })
}

/**
 * Gets the current user's gift link status for a specific article (without creating one).
 */
export async function getGiftLinkStatusForArticle(
  userId: string,
  postSlug: string
): Promise<GiftLinkStatusResult> {
  const eligibility = await getUserGiftEligibility(userId)
  if (!eligibility.eligible) {
    return {
      eligible: false,
      periodUsed: 0,
      periodLimit: eligibility.periodLimit,
      giftLink: null,
    }
  }

  const existing = await prisma.articleGiftLink.findUnique({
    where: {
      creatorUserId_postSlug: {
        creatorUserId: userId,
        postSlug,
      },
    },
  })

  return {
    eligible: true,
    periodUsed: eligibility.periodUsed,
    periodLimit: eligibility.periodLimit,
    giftLink: existing
      ? {
          token: existing.token,
          postSlug: existing.postSlug,
          maxRedemptions: existing.maxRedemptions,
          redemptionCount: existing.redemptionCount,
          remainingSlots: Math.max(0, existing.maxRedemptions - existing.redemptionCount),
          expiresAt: existing.expiresAt.toISOString(),
          isRevoked: existing.isRevoked,
        }
      : null,
  }
}

/**
 * Creates or returns an existing gift link for an eligible subscriber and article.
 * Enforces the configurable limit of distinct articles gifted per subscription period.
 */
export async function createOrGetArticleGiftLink(params: {
  userId: string
  postSlug: string
  postTitle: string
}): Promise<GiftLinkStatusResult> {
  if (!isValidSlug(params.postSlug)) {
    throw new ArticleGiftError(400, "INVALID_SLUG", "Invalid article slug")
  }

  const eligibility = await getUserGiftEligibility(params.userId)
  if (!eligibility.eligible || !eligibility.planKey || !eligibility.periodStart) {
    throw new ArticleGiftError(
      403,
      "INELIGIBLE_PLAN",
      "Article gifting is available for active Quarterly and Yearly Insights members."
    )
  }

  const periodStart = eligibility.periodStart
  const monthKey = getCurrentMonthKeyKolkata()
  const expiresAt = new Date(Date.now() + GIFT_LINK_EXPIRY_DAYS * 24 * 60 * 60 * 1000)

  const result = await prisma.$transaction(
    async (tx) => {
      const existing = await tx.articleGiftLink.findUnique({
        where: {
          creatorUserId_postSlug: {
            creatorUserId: params.userId,
            postSlug: params.postSlug,
          },
        },
      })

      if (existing) {
        const used = await tx.articleGiftLink.count({
          where: {
            creatorUserId: params.userId,
            createdAt: { gte: periodStart },
          },
        })
        return { link: existing, periodUsed: used }
      }

      const usedInPeriod = await tx.articleGiftLink.count({
        where: {
          creatorUserId: params.userId,
          createdAt: { gte: periodStart },
        },
      })

      if (usedInPeriod >= eligibility.periodLimit) {
        throw new ArticleGiftError(
          403,
          "PERIOD_LIMIT_REACHED",
          `You have reached your limit of ${eligibility.periodLimit} gifted articles for this subscription period.`
        )
      }

      const token = crypto.randomBytes(24).toString("base64url")
      const created = await tx.articleGiftLink.create({
        data: {
          token,
          postSlug: params.postSlug,
          postTitle: params.postTitle.slice(0, 250),
          creatorUserId: params.userId,
          planKey: eligibility.planKey!,
          monthKey,
          maxRedemptions: MAX_GIFT_REDEMPTIONS_PER_ARTICLE,
          redemptionCount: 0,
          expiresAt,
        },
      })

      return { link: created, periodUsed: usedInPeriod + 1 }
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10000,
      timeout: 15000,
    }
  )

  return {
    eligible: true,
    periodUsed: result.periodUsed,
    periodLimit: eligibility.periodLimit,
    giftLink: {
      token: result.link.token,
      postSlug: result.link.postSlug,
      maxRedemptions: result.link.maxRedemptions,
      redemptionCount: result.link.redemptionCount,
      remainingSlots: Math.max(0, result.link.maxRedemptions - result.link.redemptionCount),
      expiresAt: result.link.expiresAt.toISOString(),
      isRevoked: result.link.isRevoked,
    },
  }
}

export interface GiftPreviewState {
  valid: boolean
  reason?: "NOT_FOUND" | "EXPIRED" | "REVOKED" | "LIMIT_REACHED" | "SLUG_MISMATCH"
  creatorFirstName?: string
  slotsRemaining?: number
  maxRedemptions?: number
  expiresAt?: string
}

/**
 * Returns non-sensitive metadata for a gift token so the paywall UI can display
 * the Gift Unlock prompt ("Rahul gifted you this article - 2 of 3 slots remaining").
 */
export async function getGiftTokenPreview(token: string, postSlug: string): Promise<GiftPreviewState> {
  if (!token || token.length < 16 || !isValidSlug(postSlug)) {
    return { valid: false, reason: "NOT_FOUND" }
  }

  await ensureArticleGiftTablesExist()

  const link = await prisma.articleGiftLink.findUnique({
    where: { token },
    select: {
      postSlug: true,
      maxRedemptions: true,
      redemptionCount: true,
      expiresAt: true,
      isRevoked: true,
      creator: {
        select: { name: true },
      },
    },
  })

  if (!link) return { valid: false, reason: "NOT_FOUND" }
  if (link.postSlug !== postSlug) return { valid: false, reason: "SLUG_MISMATCH" }
  if (link.isRevoked) return { valid: false, reason: "REVOKED" }
  if (link.expiresAt.getTime() <= Date.now()) return { valid: false, reason: "EXPIRED" }

  const slotsRemaining = Math.max(0, link.maxRedemptions - link.redemptionCount)
  if (slotsRemaining <= 0) {
    return {
      valid: false,
      reason: "LIMIT_REACHED",
      maxRedemptions: link.maxRedemptions,
      slotsRemaining: 0,
    }
  }

  const rawName = link.creator?.name?.trim() || "A Member"
  const creatorFirstName = rawName.split(/\s+/)[0] || "A Member"

  return {
    valid: true,
    creatorFirstName,
    slotsRemaining,
    maxRedemptions: link.maxRedemptions,
    expiresAt: link.expiresAt.toISOString(),
  }
}

/**
 * Atomically redeems a gift token for a recipient email (max 3 unique emails per link).
 * Idempotent if the same email redeems the same link again.
 */
export async function redeemArticleGiftToken(params: {
  token: string
  postSlug: string
  recipientEmail: string
  recipientName?: string | null
  ip?: string | null
  userAgent?: string | null
}): Promise<{
  granted: true
  signedCookieValue: string
  expiresAt: Date
  creatorFirstName: string
  slotsRemaining: number
}> {
  await ensureArticleGiftTablesExist()

  const email = normalizeAndValidateEmail(params.recipientEmail)
  if (!email) {
    throw new ArticleGiftError(400, "INVALID_EMAIL", "Please enter a valid email address.")
  }

  if (!params.token || params.token.length < 16 || !isValidSlug(params.postSlug)) {
    throw new ArticleGiftError(400, "INVALID_TOKEN", "Invalid or malformed gift link.")
  }

  const cleanName =
    typeof params.recipientName === "string" && params.recipientName.trim().length > 0
      ? params.recipientName.trim().slice(0, 100)
      : null

  const ipHash = params.ip ? hashDimension("ip", params.ip) : null
  const userAgentHash = params.userAgent ? hashDimension("ua", params.userAgent) : null

  const txResult = await prisma.$transaction(
    async (tx) => {
      const link = await tx.articleGiftLink.findUnique({
        where: { token: params.token },
        include: {
          creator: { select: { name: true } },
        },
      })

      if (!link || link.postSlug !== params.postSlug) {
        throw new ArticleGiftError(404, "NOT_FOUND", "Gift link not found.")
      }
      if (link.isRevoked) {
        throw new ArticleGiftError(403, "REVOKED", "This gift link has been revoked.")
      }
      if (link.expiresAt.getTime() <= Date.now()) {
        throw new ArticleGiftError(410, "EXPIRED", "This gift link has expired.")
      }

      // Check if this email has already redeemed this gift link (idempotent)
      const existingRedemption = await tx.articleGiftRedemption.findUnique({
        where: {
          giftLinkId_recipientEmail: {
            giftLinkId: link.id,
            recipientEmail: email,
          },
        },
      })

      if (existingRedemption) {
        return {
          redemption: existingRedemption,
          link,
          newRedemptionCount: link.redemptionCount,
          creatorName: link.creator?.name,
        }
      }

      if (link.redemptionCount >= link.maxRedemptions) {
        throw new ArticleGiftError(
          403,
          "LIMIT_REACHED",
          `This gift link has reached its maximum limit of ${link.maxRedemptions} readers.`
        )
      }

      const redemption = await tx.articleGiftRedemption.create({
        data: {
          giftLinkId: link.id,
          postSlug: link.postSlug,
          recipientEmail: email,
          recipientName: cleanName,
          ipHash,
          userAgentHash,
        },
      })

      const updatedLink = await tx.articleGiftLink.update({
        where: { id: link.id },
        data: {
          redemptionCount: { increment: 1 },
        },
      })

      return {
        redemption,
        link: updatedLink,
        newRedemptionCount: updatedLink.redemptionCount,
        creatorName: link.creator?.name,
      }
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10000,
      timeout: 15000,
    }
  )

  const signedCookieValue = signGiftAccessCookie({
    redemptionId: txResult.redemption.id,
    giftLinkId: txResult.link.id,
    postSlug: txResult.link.postSlug,
    expiresAt: txResult.link.expiresAt,
  })

  const rawName = (txResult as { creatorName?: string | null }).creatorName?.trim() || "A Member"
  const creatorFirstName = rawName.split(/\s+/)[0] || "A Member"

  return {
    granted: true,
    signedCookieValue,
    expiresAt: txResult.link.expiresAt,
    creatorFirstName,
    slotsRemaining: Math.max(0, txResult.link.maxRedemptions - txResult.newRedemptionCount),
  }
}
