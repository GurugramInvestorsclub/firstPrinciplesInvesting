import {
  InsightsPlanKey,
  InsightsSubscriptionChargeStatus,
  InsightsSubscriptionStatus,
  Prisma,
} from "@prisma/client"
import crypto from "crypto"
import Razorpay from "razorpay"
import type { Subscriptions } from "razorpay/dist/types/subscriptions"
import { prisma } from "@/lib/prisma"
import { sendManualGrantConfirmationEmail } from "@/lib/email-service"
import {
  addSubscriberToBrevoActiveList,
  removeSubscriberFromBrevoActiveList,
} from "@/lib/brevo-crm-service"
import {
  type SubscriptionPauseState,
  getSubscriptionPauseState,
  isSubscriptionsPaused,
  setSubscriptionPauseMode,
} from "@/lib/subscription-pause-config"
import {
  type InsightsPlanCatalogEntry,
  type InsightsPlanSlug,
  getInsightsSubscriptionKeyId,
  getInsightsSubscriptionKeySecret,
  getInsightsSubscriptionPlanCatalog,
  getInsightsSubscriptionPlanDefinition,
  getInsightsSubscriptionPlanId,
  getInsightsSubscriptionRuntimeState,
  getInsightsSubscriptionTestOffer,
  getInsightsSubscriptionsWebhookSecret,
  hasInsightsSubscriptionCouponCode,
  isInsightsSubscriptionsFeatureEnabled,
} from "@/lib/insights-subscription-config"

const CURRENCY = "INR"
const SUBSCRIPTION_CREATION_STALE_MS = 1000 * 60 * 10
const PROVIDER_SUBSCRIPTION_RETRY_STALE_MS = 1000 * 60 * 45
const WEBHOOK_PROCESSING_TIMEOUT_MS = 1000 * 60 * 5

const OPEN_STATUSES = [
  InsightsSubscriptionStatus.CREATED,
  InsightsSubscriptionStatus.AUTHENTICATED,
  InsightsSubscriptionStatus.ACTIVE,
  InsightsSubscriptionStatus.PENDING,
  InsightsSubscriptionStatus.HALTED,
  InsightsSubscriptionStatus.PAUSED,
  InsightsSubscriptionStatus.CANCEL_REQUESTED,
] as const

type SubscriptionWithLatestCharge = Prisma.InsightsSubscriptionGetPayload<{
  include: {
    charges: true
  }
}>

type RazorpaySubscriptionRecord = Subscriptions.RazorpaySubscription

interface ProviderSubscriptionEntity {
  id: string | null
  planId: string | null
  customerId: string | null
  status: string | null
  currentStartAt: Date | null
  currentEndAt: Date | null
  chargeAt: Date | null
  startAt: Date | null
  endedAt: Date | null
  cancelledAt: Date | null
  quantity: number
  totalCount: number | null
  paidCount: number
  remainingCount: number | null
  source: string | null
  shortUrl: string | null
  notes: Prisma.InputJsonValue | null
}

interface ProviderPaymentEntity {
  id: string | null
  invoiceId: string | null
  subscriptionId: string | null
  amount: number | null
  currency: string
  status: string | null
  failureReason: string | null
  chargedAt: Date | null
  contact?: string | null
  email?: string | null
}

export interface InsightsChargeSummary {
  id: string
  amount: number
  currency: string
  status: "created" | "captured" | "failed"
  chargedAt: Date | null
  razorpayPaymentId: string | null
  razorpayInvoiceId: string | null
  failureReason: string | null
}

export interface InsightsMembershipSummary {
  id: string
  userId: string
  planKey: InsightsPlanSlug
  planLabel: string
  status: InsightsSubscriptionStatus
  statusLabel: string
  hasAccess: boolean
  cancelAtCycleEnd: boolean
  currentStartAt: Date | null
  currentEndAt: Date | null
  cancelRequestedAt: Date | null
  cancelledAt: Date | null
  endedAt: Date | null
  razorpaySubscriptionId: string | null
  latestCharge: InsightsChargeSummary | null
  isPendingGrace?: boolean
  graceEndAt?: Date | null
  renewalUrl?: string | null
  isAdminPaused?: boolean
  createdAt: Date
  updatedAt: Date
}

export interface CreateInsightsSubscriptionResult {
  membership: InsightsMembershipSummary
  razorpaySubscriptionId: string
  razorpayKeyId: string
  reused: boolean
  userPhone?: string | null
}

export class InsightsSubscriptionApiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function compareSignatures(expected: string, actual: string): boolean {
  const expectedBuffer = Buffer.from(expected, "utf8")
  const actualBuffer = Buffer.from(actual, "utf8")

  if (expectedBuffer.length !== actualBuffer.length) {
    return false
  }

  return crypto.timingSafeEqual(expectedBuffer, actualBuffer)
}

function getRazorpaySubscriptionKeyIdOrThrow(): string {
  const keyId = getInsightsSubscriptionKeyId()
  if (!keyId) {
    throw new InsightsSubscriptionApiError(503, "CONFIG_INCOMPLETE", "Razorpay key ID is not configured")
  }
  return keyId
}

function getRazorpaySubscriptionKeySecretOrThrow(): string {
  const secret = getInsightsSubscriptionKeySecret()
  if (!secret) {
    throw new InsightsSubscriptionApiError(503, "CONFIG_INCOMPLETE", "Razorpay key secret is not configured")
  }
  return secret
}

function getRazorpaySubscriptionsWebhookSecretOrThrow(): string {
  const secret = getInsightsSubscriptionsWebhookSecret()
  if (!secret) {
    throw new InsightsSubscriptionApiError(
      503,
      "CONFIG_INCOMPLETE",
      "Insights subscription webhook secret is not configured"
    )
  }
  return secret
}

function ensureFeatureEnabled() {
  if (!isInsightsSubscriptionsFeatureEnabled()) {
    throw new InsightsSubscriptionApiError(
      503,
      "FEATURE_DISABLED",
      "Insights subscriptions are not enabled yet"
    )
  }
}

function ensureCheckoutConfigured() {
  ensureFeatureEnabled()

  const runtime = getInsightsSubscriptionRuntimeState()
  if (!runtime.checkoutReady) {
    throw new InsightsSubscriptionApiError(
      503,
      "CONFIG_INCOMPLETE",
      `Insights subscriptions are enabled but not fully configured: ${runtime.missingCheckoutConfig.join(", ")}`
    )
  }
}

function ensureWebhookConfigured() {
  ensureFeatureEnabled()

  const runtime = getInsightsSubscriptionRuntimeState()
  if (!runtime.webhookReady) {
    throw new InsightsSubscriptionApiError(
      503,
      "CONFIG_INCOMPLETE",
      "Insights subscriptions webhook is not fully configured"
    )
  }
}

function getRazorpayClientOrThrow(): Razorpay {
  return new Razorpay({
    key_id: getRazorpaySubscriptionKeyIdOrThrow(),
    key_secret: getRazorpaySubscriptionKeySecretOrThrow(),
  })
}

function slugToPlanKey(plan: InsightsPlanSlug): InsightsPlanKey {
  if (plan === "monthly") {
    return InsightsPlanKey.MONTHLY
  }

  if (plan === "three_monthly") {
    return InsightsPlanKey.THREE_MONTHLY
  }

  return InsightsPlanKey.YEARLY
}

function planKeyToSlug(planKey: InsightsPlanKey): InsightsPlanSlug {
  if (planKey === InsightsPlanKey.MONTHLY) {
    return "monthly"
  }

  if (planKey === InsightsPlanKey.THREE_MONTHLY) {
    return "three_monthly"
  }

  return "yearly"
}

function addPlanInterval(start: Date, planKey: InsightsPlanKey): Date {
  const end = new Date(start)
  if (planKey === InsightsPlanKey.MONTHLY) {
    end.setMonth(end.getMonth() + 1)
    return end
  }

  if (planKey === InsightsPlanKey.THREE_MONTHLY) {
    end.setMonth(end.getMonth() + 3)
    return end
  }

  end.setFullYear(end.getFullYear() + 1)
  return end
}

function getPlanEntry(plan: InsightsPlanSlug): InsightsPlanCatalogEntry & { planId: string } {
  const definition = getInsightsSubscriptionPlanDefinition(plan)
  const planId = getInsightsSubscriptionPlanId(plan)

  if (!planId) {
    throw new InsightsSubscriptionApiError(
      503,
      "CONFIG_INCOMPLETE",
      `${definition.envVar} is not configured`
    )
  }

  return {
    ...definition,
    planId,
  }
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null
}

function asInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.trunc(value)
  }

  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? Math.trunc(parsed) : null
  }

  return null
}

function toDateFromUnixSeconds(value: unknown): Date | null {
  const seconds = asInt(value)
  if (!seconds || seconds <= 0) {
    return null
  }

  return new Date(seconds * 1000)
}

function normalizeNotes(value: unknown): Prisma.InputJsonValue | null {
  if (Array.isArray(value)) {
    return value as Prisma.InputJsonValue
  }

  if (value && typeof value === "object") {
    return value as Prisma.InputJsonValue
  }

  return null
}

function getStringNote(notes: Prisma.InputJsonValue | null, key: string): string | null {
  if (!notes || Array.isArray(notes) || typeof notes !== "object") {
    return null
  }

  const candidate = (notes as Record<string, unknown>)[key]
  return typeof candidate === "string" && candidate.trim().length > 0 ? candidate.trim() : null
}

function normalizeProviderSubscriptionEntity(value: unknown): ProviderSubscriptionEntity {
  const raw = value as Record<string, unknown> | null | undefined

  return {
    id: asString(raw?.id),
    planId: asString(raw?.plan_id),
    customerId: asString(raw?.customer_id),
    status: asString(raw?.status)?.toLowerCase() ?? null,
    currentStartAt: toDateFromUnixSeconds(raw?.current_start),
    currentEndAt: toDateFromUnixSeconds(raw?.current_end),
    chargeAt: toDateFromUnixSeconds(raw?.charge_at),
    startAt: toDateFromUnixSeconds(raw?.start_at),
    endedAt: toDateFromUnixSeconds(raw?.ended_at),
    cancelledAt: toDateFromUnixSeconds(raw?.ended_at),
    quantity: asInt(raw?.quantity) ?? 1,
    totalCount: asInt(raw?.total_count),
    paidCount: asInt(raw?.paid_count) ?? 0,
    remainingCount: asInt(raw?.remaining_count),
    source: asString(raw?.source),
    shortUrl: asString(raw?.short_url),
    notes: normalizeNotes(raw?.notes),
  }
}

function normalizeProviderPaymentEntity(value: unknown): ProviderPaymentEntity | null {
  const raw = value as Record<string, unknown> | null | undefined
  const id = asString(raw?.id)
  const amount = asInt(raw?.amount)

  if (!id && !amount) {
    return null
  }

  const status = asString(raw?.status)?.toLowerCase() ?? null
  const explicitFailureReason =
    asString(raw?.error_description) ??
    asString(raw?.error_reason) ??
    asString(raw?.error_code)

  return {
    id,
    invoiceId: asString(raw?.invoice_id),
    subscriptionId: asString(raw?.subscription_id),
    amount,
    currency: asString(raw?.currency)?.toUpperCase() ?? CURRENCY,
    status,
    failureReason:
      explicitFailureReason ??
      (status && status !== "captured" ? "PAYMENT_NOT_CAPTURED" : null),
    chargedAt: toDateFromUnixSeconds(raw?.created_at),
    contact: asString(raw?.contact),
    email: asString(raw?.email),
  }
}

function mapProviderStatusToLocal(
  providerStatus: string | null,
  cancelAtCycleEnd: boolean
): InsightsSubscriptionStatus {
  switch (providerStatus) {
    case "created":
      return InsightsSubscriptionStatus.CREATED
    case "authenticated":
      return InsightsSubscriptionStatus.AUTHENTICATED
    case "active":
      return cancelAtCycleEnd
        ? InsightsSubscriptionStatus.CANCEL_REQUESTED
        : InsightsSubscriptionStatus.ACTIVE
    case "pending":
      return InsightsSubscriptionStatus.PENDING
    case "halted":
      return InsightsSubscriptionStatus.HALTED
    case "paused":
      return InsightsSubscriptionStatus.PAUSED
    case "cancelled":
      return InsightsSubscriptionStatus.CANCELLED
    case "completed":
      return InsightsSubscriptionStatus.COMPLETED
    case "expired":
      return InsightsSubscriptionStatus.EXPIRED
    default:
      return cancelAtCycleEnd
        ? InsightsSubscriptionStatus.CANCEL_REQUESTED
        : InsightsSubscriptionStatus.PENDING
  }
}

function statusLabel(status: InsightsSubscriptionStatus): string {
  switch (status) {
    case InsightsSubscriptionStatus.CREATED:
      return "Created"
    case InsightsSubscriptionStatus.AUTHENTICATED:
      return "Authenticated"
    case InsightsSubscriptionStatus.ACTIVE:
      return "Active"
    case InsightsSubscriptionStatus.PENDING:
      return "Pending"
    case InsightsSubscriptionStatus.HALTED:
      return "Renewal Halted"
    case InsightsSubscriptionStatus.PAUSED:
      return "Paused"
    case InsightsSubscriptionStatus.CANCEL_REQUESTED:
      return "Cancels At Period End"
    case InsightsSubscriptionStatus.CANCELLED:
      return "Cancelled"
    case InsightsSubscriptionStatus.COMPLETED:
      return "Completed"
    case InsightsSubscriptionStatus.EXPIRED:
      return "Expired"
  }
}

export function normalizeInsightsPlan(value: unknown): InsightsPlanSlug {
  if (typeof value !== "string") {
    throw new InsightsSubscriptionApiError(400, "INVALID_PLAN", "Plan is required")
  }

  const normalized = value.trim().toLowerCase()
  if (normalized === "three_monthly") {
    return normalized
  }

  throw new InsightsSubscriptionApiError(
    400,
    "INVALID_PLAN",
    "Plan must be three_monthly"
  )
}

export function hashInsightsSubscriptionPayload(rawBody: string): string {
  return crypto.createHash("sha256").update(rawBody).digest("hex")
}

export function verifyInsightsSubscriptionCheckoutSignature(params: {
  razorpayPaymentId: string
  razorpaySubscriptionId: string
  razorpaySignature: string
}): boolean {
  const payload = `${params.razorpayPaymentId}|${params.razorpaySubscriptionId}`
  const generated = crypto
    .createHmac("sha256", getRazorpaySubscriptionKeySecretOrThrow())
    .update(payload)
    .digest("hex")

  return compareSignatures(generated, params.razorpaySignature)
}

export function verifyInsightsSubscriptionWebhookSignature(
  rawBody: string,
  signature: string
): boolean {
  const generated = crypto
    .createHmac("sha256", getRazorpaySubscriptionsWebhookSecretOrThrow())
    .update(rawBody)
    .digest("hex")

  return compareSignatures(generated, signature)
}

async function acquireLock(tx: Prisma.TransactionClient, key: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
}

async function logSubscriptionAudit(
  tx: Prisma.TransactionClient,
  subscriptionId: string,
  action: string,
  metadata?: Prisma.InputJsonValue
) {
  await tx.insightsSubscriptionAuditLog.create({
    data: {
      subscriptionId,
      action,
      metadata,
    },
  })
}

export const PENDING_GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000

export function getPendingGraceEndAt(subscription: {
  currentStartAt?: Date | null
  updatedAt?: Date | null
  charges?: Array<{ status: InsightsSubscriptionChargeStatus }>
  paidCount?: number | null
}): Date | null {
  const hasCapturedCharge =
    (subscription.charges &&
      subscription.charges.some((c) => c.status === InsightsSubscriptionChargeStatus.CAPTURED)) ||
    (subscription.paidCount ?? 0) > 0

  if (!hasCapturedCharge) {
    return null
  }

  const anchorDate = subscription.currentStartAt ?? subscription.updatedAt
  if (!anchorDate) {
    return null
  }

  return new Date(new Date(anchorDate).getTime() + PENDING_GRACE_PERIOD_MS)
}

export function isPendingWithinGracePeriod(
  subscription: {
    status?: InsightsSubscriptionStatus
    currentStartAt?: Date | null
    updatedAt?: Date | null
    charges?: Array<{ status: InsightsSubscriptionChargeStatus }>
    paidCount?: number | null
  },
  now: number = Date.now()
): boolean {
  if (subscription.status !== InsightsSubscriptionStatus.PENDING) {
    return false
  }
  const graceEnd = getPendingGraceEndAt(subscription)
  return Boolean(graceEnd && graceEnd.getTime() > now)
}

function getEffectiveEndAt(subscription: {
  currentStartAt?: Date | null
  currentEndAt?: Date | null
  updatedAt?: Date | null
  planKey: InsightsPlanKey
  status?: InsightsSubscriptionStatus
  paidCount?: number | null
  charges?: Array<{ status: InsightsSubscriptionChargeStatus; chargedAt?: Date | null; createdAt?: Date }>
}): Date | null {
  // If subscription is in PENDING renewal status, access is clamped to the 7-day grace period
  if (subscription.status === InsightsSubscriptionStatus.PENDING) {
    return getPendingGraceEndAt(subscription)
  }

  const capturedCharges = (subscription.charges ?? []).filter(
    (c) => c.status === InsightsSubscriptionChargeStatus.CAPTURED
  )
  const latestCapturedCharge = capturedCharges.slice().sort((a, b) => {
    const timeA = (a.chargedAt ? new Date(a.chargedAt) : a.createdAt ? new Date(a.createdAt) : new Date(0)).getTime()
    const timeB = (b.chargedAt ? new Date(b.chargedAt) : b.createdAt ? new Date(b.createdAt) : new Date(0)).getTime()
    return timeB - timeA
  })[0]

  // If subscription is cancelled or paused, clamp access to the period actually paid for
  if (
    (subscription.status === InsightsSubscriptionStatus.CANCELLED ||
      subscription.status === InsightsSubscriptionStatus.PAUSED) &&
    latestCapturedCharge
  ) {
    const chargeDate = latestCapturedCharge.chargedAt ?? latestCapturedCharge.createdAt
    if (chargeDate) {
      const paidEnd = addPlanInterval(new Date(chargeDate), subscription.planKey)
      if (subscription.currentEndAt && subscription.currentEndAt.getTime() > paidEnd.getTime()) {
        return paidEnd
      }
    }
  }

  const start =
    subscription.currentStartAt ??
    latestCapturedCharge?.chargedAt ??
    latestCapturedCharge?.createdAt ??
    subscription.charges?.[0]?.chargedAt ??
    subscription.charges?.[0]?.createdAt

  if (subscription.currentEndAt && start) {
    if (subscription.currentEndAt.getTime() > start.getTime()) {
      return subscription.currentEndAt
    }
  } else if (subscription.currentEndAt) {
    return subscription.currentEndAt
  }

  if (start) {
    return addPlanInterval(new Date(start), subscription.planKey)
  }

  return null
}

function isAdminBatchPausedSub(notes: Prisma.JsonValue | null | undefined): boolean {
  if (!notes || typeof notes !== "object" || Array.isArray(notes)) {
    return false
  }
  return (notes as Record<string, unknown>).pausedByAdminBatch === true
}

function membershipHasAccess(
  subscription: Pick<SubscriptionWithLatestCharge, "status" | "currentStartAt" | "currentEndAt" | "planKey" | "paidCount"> & {
    updatedAt?: Date | null
    notes?: Prisma.JsonValue | null
    charges: Array<Pick<SubscriptionWithLatestCharge["charges"][number], "status" | "chargedAt" | "createdAt">>
  },
  pauseState?: SubscriptionPauseState
): boolean {
  const now = Date.now()
  const isGlobalPause = Boolean(pauseState?.isPaused)

  // Fallback for new subscribers: if status is still CREATED but we have a CAPTURED charge, grant access.
  if (subscription.status === InsightsSubscriptionStatus.CREATED) {
    return subscription.charges.some(c => c.status === InsightsSubscriptionChargeStatus.CAPTURED)
  }

  // Grace period for renewals in PENDING status:
  if (subscription.status === InsightsSubscriptionStatus.PENDING) {
    return isPendingWithinGracePeriod(subscription, now)
  }

  // During global SEBI/admin pause, preserve access for members who had valid access when paused.
  if (isGlobalPause) {
    if (
      subscription.status === InsightsSubscriptionStatus.ACTIVE ||
      subscription.status === InsightsSubscriptionStatus.CANCEL_REQUESTED ||
      subscription.status === InsightsSubscriptionStatus.AUTHENTICATED
    ) {
      return true
    }

    if (isAdminBatchPausedSub(subscription.notes)) {
      return true
    }
  }

  const entitled =
    subscription.status === InsightsSubscriptionStatus.ACTIVE ||
    subscription.status === InsightsSubscriptionStatus.CANCEL_REQUESTED ||
    subscription.status === InsightsSubscriptionStatus.AUTHENTICATED ||
    subscription.status === InsightsSubscriptionStatus.CANCELLED ||
    subscription.status === InsightsSubscriptionStatus.PAUSED

  if (!entitled) {
    return false
  }

  if (subscription.status === InsightsSubscriptionStatus.AUTHENTICATED) {
    return true
  }

  const hasCapturedCharge =
    subscription.charges.some((c) => c.status === InsightsSubscriptionChargeStatus.CAPTURED) ||
    (subscription.paidCount ?? 0) > 0

  if (
    (subscription.status === InsightsSubscriptionStatus.CANCELLED ||
      subscription.status === InsightsSubscriptionStatus.PAUSED) &&
    !hasCapturedCharge
  ) {
    return false
  }

  const effectiveEndAt = getEffectiveEndAt(subscription)

  if (!effectiveEndAt) {
    return (
      hasCapturedCharge ||
      (subscription.status !== InsightsSubscriptionStatus.CANCELLED &&
        subscription.status !== InsightsSubscriptionStatus.PAUSED)
    )
  }

  if (isGlobalPause && subscription.status === InsightsSubscriptionStatus.PAUSED && pauseState?.pausedAt) {
    if (effectiveEndAt.getTime() > pauseState.pausedAt.getTime()) {
      return true
    }
  }

  return effectiveEndAt.getTime() > now
}

function serializeCharge(
  charge: SubscriptionWithLatestCharge["charges"][number] | undefined
): InsightsChargeSummary | null {
  if (!charge) {
    return null
  }

  return {
    id: charge.id,
    amount: charge.amount,
    currency: charge.currency,
    status:
      charge.status === InsightsSubscriptionChargeStatus.CAPTURED
        ? "captured"
        : charge.status === InsightsSubscriptionChargeStatus.FAILED
          ? "failed"
          : "created",
    chargedAt: charge.chargedAt,
    razorpayPaymentId: charge.razorpayPaymentId ?? null,
    razorpayInvoiceId: charge.razorpayInvoiceId ?? null,
    failureReason: charge.failureReason ?? null,
  }
}

function serializeMembership(
  subscription: SubscriptionWithLatestCharge,
  pauseState?: SubscriptionPauseState
): InsightsMembershipSummary {
  const planKey = planKeyToSlug(subscription.planKey)
  const currentEndAt = getEffectiveEndAt(subscription)
  const isPendingGrace = subscription.status === InsightsSubscriptionStatus.PENDING
  const graceEndAt = isPendingGrace ? getPendingGraceEndAt(subscription) : null

  const notesObj = (subscription.notes && typeof subscription.notes === "object" && !Array.isArray(subscription.notes))
    ? (subscription.notes as Record<string, unknown>)
    : {}
  const renewalUrl = (typeof notesObj.renewalInvoiceUrl === "string" && notesObj.renewalInvoiceUrl)
    ? notesObj.renewalInvoiceUrl
    : (subscription.status !== InsightsSubscriptionStatus.PENDING && typeof notesObj.shortUrl === "string" && notesObj.shortUrl)
    ? notesObj.shortUrl
    : null

  return {
    id: subscription.id,
    userId: subscription.userId,
    planKey,
    planLabel: getInsightsSubscriptionPlanDefinition(planKey).label,
    status: subscription.status,
    statusLabel: statusLabel(subscription.status),
    hasAccess: membershipHasAccess(subscription, pauseState),
    cancelAtCycleEnd: subscription.cancelAtCycleEnd,
    currentStartAt: subscription.currentStartAt,
    currentEndAt,
    cancelRequestedAt: subscription.cancelRequestedAt,
    cancelledAt: subscription.cancelledAt,
    endedAt: subscription.endedAt,
    razorpaySubscriptionId: subscription.razorpaySubscriptionId ?? null,
    latestCharge: serializeCharge(subscription.charges[0]),
    isPendingGrace,
    graceEndAt,
    renewalUrl,
    isAdminPaused: Boolean(
      pauseState?.isPaused &&
        (subscription.status === InsightsSubscriptionStatus.PAUSED || isAdminBatchPausedSub(subscription.notes))
    ),
    createdAt: subscription.createdAt,
    updatedAt: subscription.updatedAt,
  }
}

async function findCurrentMembershipRecord(userId: string): Promise<SubscriptionWithLatestCharge | null> {
  const openSubs = await prisma.insightsSubscription.findMany({
    where: {
      userId,
      status: {
        in: [...OPEN_STATUSES],
      },
    },
    include: {
      charges: {
        orderBy: {
          createdAt: "desc",
        },
        take: 1,
      },
    },
    orderBy: {
      updatedAt: "desc",
    },
  })

  if (openSubs.length > 0) {
    const pauseState = await getSubscriptionPauseState()
    const withAccess = openSubs.find((s) => membershipHasAccess(s, pauseState))
    if (withAccess) {
      return withAccess
    }
    return openSubs[0]
  }

  return prisma.insightsSubscription.findFirst({
    where: { userId },
    include: {
      charges: {
        orderBy: {
          createdAt: "desc",
        },
        take: 1,
      },
    },
    orderBy: {
      updatedAt: "desc",
    },
  })
}

export async function autoExpirePastManualSubscriptions(userId?: string): Promise<number> {
  try {
    if (await isSubscriptionsPaused()) {
      return 0
    }
    const now = new Date()
    const whereClause: Prisma.InsightsSubscriptionWhereInput = {
      status: InsightsSubscriptionStatus.ACTIVE,
      OR: [
        { source: "manual_neft" },
        { razorpayPlanId: "MANUAL_GRANT" },
        { razorpaySubscriptionId: null },
      ],
      currentEndAt: {
        lt: now,
      },
    }

    if (userId) {
      whereClause.userId = userId
    }

    const expired = await prisma.insightsSubscription.findMany({
      where: whereClause,
      select: { id: true, currentEndAt: true },
    })

    if (expired.length === 0) {
      return 0
    }

    await prisma.insightsSubscription.updateMany({
      where: {
        id: { in: expired.map((s) => s.id) },
      },
      data: {
        status: InsightsSubscriptionStatus.EXPIRED,
        endedAt: now,
      },
    })

    for (const sub of expired) {
      try {
        await logSubscriptionAudit(prisma, sub.id, "MANUAL_SUBSCRIPTION_AUTO_EXPIRED", {
          currentEndAt: sub.currentEndAt,
          expiredAt: now,
        })
      } catch (err) {
        console.error(`Failed to audit manual subscription expiration for ${sub.id}:`, err)
      }
    }

    return expired.length
  } catch (error) {
    console.error("Error during autoExpirePastManualSubscriptions:", error)
    return 0
  }
}

// Per-instance memo so repeated page views don't re-run the same sync queries.
// Only "quiet" results (user had no CREATED subscription awaiting healing) are
// memoised; any user with a pending checkout is always synced, exactly as before.
// Access decisions themselves still compare end dates against "now" on every call.
const AUTO_SYNC_QUIET_TTL_MS = 60 * 1000
const AUTO_SYNC_MEMO_MAX_ENTRIES = 5000
const autoSyncQuietUntil = new Map<string, number>()
const autoSyncInFlight = new Map<string, Promise<void>>()

export async function autoSyncCreatedSubscriptionForUser(userId: string): Promise<void> {
  const quietUntil = autoSyncQuietUntil.get(userId)
  if (quietUntil && quietUntil > Date.now()) {
    return
  }

  const existing = autoSyncInFlight.get(userId)
  if (existing) {
    return existing
  }

  const run = runAutoSyncForUser(userId)
    .then((quiet) => {
      if (quiet) {
        if (autoSyncQuietUntil.size >= AUTO_SYNC_MEMO_MAX_ENTRIES) {
          autoSyncQuietUntil.clear()
        }
        autoSyncQuietUntil.set(userId, Date.now() + AUTO_SYNC_QUIET_TTL_MS)
      } else {
        autoSyncQuietUntil.delete(userId)
      }
    })
    .finally(() => {
      autoSyncInFlight.delete(userId)
    })

  autoSyncInFlight.set(userId, run)
  return run
}

/** Clears the memo for a user, e.g. after a checkout or subscription change. */
export function invalidateAutoSyncMemo(userId: string): void {
  autoSyncQuietUntil.delete(userId)
}

/** Returns true when there was nothing to heal (safe to skip for a short while). */
async function runAutoSyncForUser(userId: string): Promise<boolean> {
  try {
    await autoExpirePastManualSubscriptions(userId)
    const subscription = await prisma.insightsSubscription.findFirst({
      where: {
        userId,
        status: InsightsSubscriptionStatus.CREATED,
        razorpaySubscriptionId: {
          not: null,
        },
      },
      select: {
        id: true,
        razorpaySubscriptionId: true,
        status: true,
        cancelAtCycleEnd: true,
        createdAt: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    })

    if (!subscription || !subscription.razorpaySubscriptionId) {
      return true
    }

    // If the local subscription is older than the stale threshold, expire it locally
    const ageMs = Date.now() - subscription.createdAt.getTime()
    if (ageMs > PROVIDER_SUBSCRIPTION_RETRY_STALE_MS) {
      await prisma.$transaction(async (tx) => {
        await acquireLock(tx, `insights-subscription:auto-sync:${subscription.id}`)
        const current = await tx.insightsSubscription.findUnique({
          where: { id: subscription.id },
          select: { status: true },
        })
        if (current && current.status === InsightsSubscriptionStatus.CREATED) {
          await tx.insightsSubscription.update({
            where: { id: subscription.id },
            data: {
              status: InsightsSubscriptionStatus.EXPIRED,
              endedAt: new Date(),
              lastWebhookAt: new Date(),
            },
          })
          await logSubscriptionAudit(tx, subscription.id, "SUBSCRIPTION_AUTO_SYNC_STALE_EXPIRED", {
            ageMs,
          })
        }
      }, {
        maxWait: 15000,
        timeout: 30000,
      })
      return false
    }

    const client = getRazorpayClientOrThrow()
    const providerSubscription = await client.subscriptions.fetch(subscription.razorpaySubscriptionId)
    if (!providerSubscription) {
      return false
    }

    const providerEntity = normalizeProviderSubscriptionEntity(providerSubscription)

    if (providerEntity.status !== "created") {
      let providerPayment: ProviderPaymentEntity | null = null
      if (providerEntity.status === "active") {
        const invoicesResult = await client.invoices.all({
          subscription_id: subscription.razorpaySubscriptionId,
        })

        const invoices = (invoicesResult?.items || invoicesResult || []) as unknown as Array<any>
        const paidInvoice = invoices.find(
          (inv) => (inv.status === "paid" || inv.status === "issued") && inv.payment_id
        )

        if (paidInvoice?.payment_id) {
          providerPayment = await fetchProviderPayment(client, paidInvoice.payment_id as string)
        }
      }

      await prisma.$transaction(
        async (tx) => {
          await acquireLock(tx, `insights-subscription:auto-sync:${subscription.id}`)

          const current = await tx.insightsSubscription.findUnique({
            where: { id: subscription.id },
            select: { status: true, cancelAtCycleEnd: true },
          })

          if (!current || current.status !== InsightsSubscriptionStatus.CREATED) {
            return
          }

          await applyProviderSubscriptionSnapshot(
            tx,
            {
              id: subscription.id,
              status: current.status,
              cancelAtCycleEnd: current.cancelAtCycleEnd,
            },
            providerEntity,
            "SUBSCRIPTION_AUTO_SYNC_HEALED",
            providerPayment
          )
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 15000,
          timeout: 30000,
        }
      )
    }

    // 2. Check for active/pending subscriptions near or past expiration that renewed on Razorpay
    const expiringSub = await prisma.insightsSubscription.findFirst({
      where: {
        userId,
        status: {
          in: [
            InsightsSubscriptionStatus.ACTIVE,
            InsightsSubscriptionStatus.PENDING,
            InsightsSubscriptionStatus.CANCEL_REQUESTED,
            InsightsSubscriptionStatus.PAUSED,
          ],
        },
        razorpaySubscriptionId: { not: null },
        OR: [
          { currentEndAt: null },
          { currentEndAt: { lte: new Date(Date.now() + 48 * 60 * 60 * 1000) } },
        ],
      },
      select: {
        id: true,
        razorpaySubscriptionId: true,
        status: true,
        cancelAtCycleEnd: true,
        paidCount: true,
        currentEndAt: true,
      },
      orderBy: {
        updatedAt: "desc",
      },
    })

    if (expiringSub?.razorpaySubscriptionId) {
      const client = getRazorpayClientOrThrow()
      const providerSubscription = await client.subscriptions.fetch(expiringSub.razorpaySubscriptionId)
      if (providerSubscription) {
        const providerEntity = normalizeProviderSubscriptionEntity(providerSubscription)
        const isRenewed = providerEntity.paidCount > (expiringSub.paidCount ?? 0)
        const isExtended =
          Boolean(providerEntity.currentEndAt &&
          expiringSub.currentEndAt &&
          providerEntity.currentEndAt.getTime() > expiringSub.currentEndAt.getTime())

        if (isRenewed || isExtended) {
          let providerPayment: ProviderPaymentEntity | null = null
          const invoicesResult = await client.invoices.all({
            subscription_id: expiringSub.razorpaySubscriptionId,
          })
          const invoices = (invoicesResult?.items || invoicesResult || []) as unknown as Array<any>
          const paidInvoice = invoices.find(
            (inv) => (inv.status === "paid" || inv.status === "issued") && inv.payment_id
          )
          if (paidInvoice?.payment_id) {
            providerPayment = await fetchProviderPayment(client, paidInvoice.payment_id as string)
          }

          await prisma.$transaction(
            async (tx) => {
              await acquireLock(tx, `insights-subscription:auto-sync:${expiringSub.id}`)
              const current = await tx.insightsSubscription.findUnique({
                where: { id: expiringSub.id },
                select: { status: true, cancelAtCycleEnd: true },
              })
              if (!current) return

              await applyProviderSubscriptionSnapshot(
                tx,
                {
                  id: expiringSub.id,
                  status: current.status,
                  cancelAtCycleEnd: current.cancelAtCycleEnd,
                },
                providerEntity,
                "SUBSCRIPTION_AUTO_SYNC_RENEWAL_HEALED",
                providerPayment
              )
            },
            {
              isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
              maxWait: 15000,
              timeout: 30000,
            }
          )
        }
      }
    }
    return false
  } catch (error) {
    console.error("Error during autoSyncCreatedSubscriptionForUser:", error)
    return false
  }
}

export async function getCurrentInsightsMembershipForUser(
  userId: string
): Promise<InsightsMembershipSummary | null> {
  const [, pauseState] = await Promise.all([
    autoSyncCreatedSubscriptionForUser(userId),
    getSubscriptionPauseState(),
  ])
  let subscription = await findCurrentMembershipRecord(userId)

  if (!subscription || !membershipHasAccess(subscription, pauseState)) {
    // Check if user's email is registered as a secondary email under a primary user
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    })

    if (user?.email) {
      const secondaryRecord = await prisma.userSecondaryEmail.findUnique({
        where: { email: user.email.toLowerCase().trim() },
        select: { userId: true },
      })

      if (secondaryRecord?.userId && secondaryRecord.userId !== userId) {
        await autoSyncCreatedSubscriptionForUser(secondaryRecord.userId)
        const primarySubscription = await findCurrentMembershipRecord(secondaryRecord.userId)
        if (primarySubscription && membershipHasAccess(primarySubscription, pauseState)) {
          subscription = primarySubscription
        }
      }
    }
  }

  return subscription ? serializeMembership(subscription, pauseState) : null
}

export async function userHasInsightsAccess(userId: string): Promise<boolean> {
  const [, pauseState] = await Promise.all([
    autoSyncCreatedSubscriptionForUser(userId),
    getSubscriptionPauseState(),
  ])
  const subscriptions = await prisma.insightsSubscription.findMany({
    where: {
      userId,
      status: {
        in: [
          InsightsSubscriptionStatus.ACTIVE,
          InsightsSubscriptionStatus.CANCEL_REQUESTED,
          InsightsSubscriptionStatus.AUTHENTICATED,
          InsightsSubscriptionStatus.CREATED,
          InsightsSubscriptionStatus.CANCELLED,
          InsightsSubscriptionStatus.PENDING,
          InsightsSubscriptionStatus.PAUSED,
        ],
      },
    },
    select: {
      planKey: true,
      status: true,
      currentStartAt: true,
      currentEndAt: true,
      updatedAt: true,
      paidCount: true,
      notes: true,
      charges: {
        where: {
          status: InsightsSubscriptionChargeStatus.CAPTURED,
        },
        orderBy: {
          createdAt: "desc",
        },
        select: {
          id: true,
          status: true,
          chargedAt: true,
          createdAt: true,
        },
      },
    },
    orderBy: {
      updatedAt: "desc",
    },
  })

  if (subscriptions.length > 0) {
    for (const subscription of subscriptions) {
      if (membershipHasAccess(subscription, pauseState)) {
        return true
      }
    }
  }

  // Fallback: Check if user's email is linked as a secondary email
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  })

  if (user?.email) {
    const secondaryRecord = await prisma.userSecondaryEmail.findUnique({
      where: { email: user.email.toLowerCase().trim() },
      select: { userId: true },
    })

    if (secondaryRecord?.userId && secondaryRecord.userId !== userId) {
      return userHasInsightsAccess(secondaryRecord.userId)
    }
  }

  return false
}

async function fetchProviderPayment(
  client: Razorpay,
  razorpayPaymentId: string
): Promise<ProviderPaymentEntity | null> {
  try {
    const payment = await client.payments.fetch(razorpayPaymentId)
    return normalizeProviderPaymentEntity(payment)
  } catch {
    return null
  }
}

async function fetchLatestSubscriptionPayment(
  client: Razorpay,
  razorpaySubscriptionId: string
): Promise<ProviderPaymentEntity | null> {
  try {
    const invoicesResult = await client.invoices.all({
      subscription_id: razorpaySubscriptionId,
    })
    const invoices = (invoicesResult?.items || invoicesResult || []) as unknown as Array<any>
    const paidInvoice = invoices.find(
      (inv) => (inv.status === "paid" || inv.status === "issued") && inv.payment_id
    )
    if (paidInvoice?.payment_id) {
      return await fetchProviderPayment(client, paidInvoice.payment_id as string)
    }
  } catch (error) {
    console.error("Failed to fetch latest subscription payment:", error)
  }
  return null
}

async function triggerSubscriptionConfirmationEmailIfNeeded(params: {
  subscriptionId: string
  paymentEntity?: ProviderPaymentEntity | null
}): Promise<boolean> {
  try {
    if (!params.paymentEntity?.id || params.paymentEntity.status !== "captured") {
      return false
    }

    const razorpayPaymentId = params.paymentEntity.id

    const subscription = await prisma.insightsSubscription.findUnique({
      where: { id: params.subscriptionId },
      include: {
        user: true,
        charges: {
          where: { status: InsightsSubscriptionChargeStatus.CAPTURED },
          orderBy: { createdAt: "asc" },
        },
      },
    })

    if (!subscription || !subscription.user?.email) {
      return false
    }

    // Sync subscriber to Brevo Active Members list (non-blocking)
    addSubscriberToBrevoActiveList({
      email: subscription.user.email,
      name: subscription.user.name,
    }).catch((brevoErr) => {
      console.error("Failed to sync subscriber to Brevo active members list:", brevoErr)
    })

    // Mark any abandoned cart recovery log as converted & remove from Brevo List 25 (non-blocking)
    import("@/lib/abandoned-cart-service")
      .then((m) =>
        m.markAbandonedCartConvertedForUser({
          userId: subscription.userId,
          email: subscription.user.email,
        })
      )
      .catch((err) => {
        console.error("Failed to mark abandoned cart converted:", err)
      })

    const existingAudit = await prisma.insightsSubscriptionAuditLog.findFirst({
      where: {
        subscriptionId: subscription.id,
        action: "CHARGE_CONFIRMATION_EMAIL_SENT",
        metadata: {
          path: ["razorpayPaymentId"],
          equals: razorpayPaymentId,
        },
      },
    })

    if (existingAudit) {
      return false
    }

    const planSlug = planKeyToSlug(subscription.planKey)
    const planDef = getInsightsSubscriptionPlanDefinition(planSlug)

    const capturedCharges = subscription.charges
    const isRenewal =
      subscription.paidCount > 1 ||
      capturedCharges.length > 1 ||
      (subscription.startAt &&
        subscription.currentStartAt &&
        subscription.currentStartAt.getTime() > subscription.startAt.getTime() + 1000 * 60 * 60 * 24)

    const amountPaid = params.paymentEntity.amount
      ? Math.round(params.paymentEntity.amount / 100)
      : null

    const currentStartAt = subscription.currentStartAt || subscription.createdAt
    const currentEndAt =
      subscription.currentEndAt || addPlanInterval(currentStartAt, subscription.planKey)

    const sent = await sendManualGrantConfirmationEmail({
      toEmail: subscription.user.email,
      toName: subscription.user.name,
      planLabel: planDef.label,
      currentStartAt,
      currentEndAt,
      paymentMethod: "RAZORPAY",
      utrNumber: razorpayPaymentId,
      amountPaid,
      isRenewal: Boolean(isRenewal),
    })

    if (sent) {
      await prisma.insightsSubscriptionAuditLog.create({
        data: {
          subscriptionId: subscription.id,
          action: "CHARGE_CONFIRMATION_EMAIL_SENT",
          metadata: {
            razorpayPaymentId,
            sentTo: subscription.user.email,
            isRenewal: Boolean(isRenewal),
            sentAt: new Date().toISOString(),
          },
        },
      })
      return true
    }
  } catch (error) {
    console.error("Failed to send subscription confirmation email:", error)
  }

  return false
}

async function fetchProviderSubscription(
  client: Razorpay,
  razorpaySubscriptionId: string
): Promise<ProviderSubscriptionEntity | null> {
  try {
    const subscription = await client.subscriptions.fetch(razorpaySubscriptionId)
    return normalizeProviderSubscriptionEntity(subscription)
  } catch {
    return null
  }
}

async function upsertChargeFromProvider(
  tx: Prisma.TransactionClient,
  subscriptionId: string,
  paymentEntity: ProviderPaymentEntity | null
) {
  if (!paymentEntity?.id || !paymentEntity.amount) {
    return null
  }

  const status =
    paymentEntity.status === "captured"
      ? InsightsSubscriptionChargeStatus.CAPTURED
      : paymentEntity.status === "failed"
        ? InsightsSubscriptionChargeStatus.FAILED
        : paymentEntity.status === "authorized"
          ? InsightsSubscriptionChargeStatus.CREATED
          : paymentEntity.failureReason
            ? InsightsSubscriptionChargeStatus.FAILED
            : InsightsSubscriptionChargeStatus.CREATED

  await tx.insightsSubscriptionCharge.upsert({
    where: {
      razorpayPaymentId: paymentEntity.id,
    },
    update: {
      amount: paymentEntity.amount,
      currency: paymentEntity.currency,
      status,
      failureReason: paymentEntity.failureReason,
      chargedAt: paymentEntity.chargedAt,
      razorpayInvoiceId: paymentEntity.invoiceId,
    },
    create: {
      subscriptionId,
      razorpayPaymentId: paymentEntity.id,
      razorpayInvoiceId: paymentEntity.invoiceId,
      amount: paymentEntity.amount,
      currency: paymentEntity.currency,
      status,
      failureReason: paymentEntity.failureReason,
      chargedAt: paymentEntity.chargedAt,
    },
  })
}

export async function manuallyActivateCapturedInsightsSubscription(params: {
  subscriptionId: string
  razorpayPaymentId: string
}): Promise<InsightsMembershipSummary> {
  ensureCheckoutConfigured()

  const razorpayPaymentId = params.razorpayPaymentId.trim()
  if (!razorpayPaymentId) {
    throw new InsightsSubscriptionApiError(400, "INVALID_PAYMENT_ID", "Razorpay payment ID is required")
  }

  const localSubscription = await prisma.insightsSubscription.findUnique({
    where: {
      id: params.subscriptionId,
    },
    include: {
      charges: {
        orderBy: {
          createdAt: "desc",
        },
        take: 1,
      },
    },
  })

  if (!localSubscription) {
    throw new InsightsSubscriptionApiError(
      404,
      "SUBSCRIPTION_NOT_FOUND",
      "Insights subscription not found"
    )
  }

  const latestCharge = localSubscription.charges[0]
  const isLatestChargeCaptured = latestCharge?.status === InsightsSubscriptionChargeStatus.CAPTURED

  if (
    (localSubscription.status === InsightsSubscriptionStatus.ACTIVE ||
      localSubscription.status === InsightsSubscriptionStatus.AUTHENTICATED ||
      localSubscription.status === InsightsSubscriptionStatus.CANCEL_REQUESTED) &&
    isLatestChargeCaptured
  ) {
    return serializeMembership(localSubscription)
  }

  const client = getRazorpayClientOrThrow()
  const providerPayment = await fetchProviderPayment(client, razorpayPaymentId)

  if (!providerPayment?.id || providerPayment.status !== "captured") {
    throw new InsightsSubscriptionApiError(
      409,
      "PAYMENT_NOT_CAPTURED",
      "Razorpay does not show this payment as captured"
    )
  }

  if (providerPayment.currency !== CURRENCY) {
    throw new InsightsSubscriptionApiError(
      409,
      "PAYMENT_CURRENCY_MISMATCH",
      "Captured payment currency does not match the subscription currency"
    )
  }

  if (latestCharge && latestCharge.amount !== providerPayment.amount) {
    throw new InsightsSubscriptionApiError(
      409,
      "PAYMENT_AMOUNT_MISMATCH",
      "Captured payment amount does not match the recorded subscription charge"
    )
  }

  if (
    providerPayment.subscriptionId &&
    localSubscription.razorpaySubscriptionId &&
    providerPayment.subscriptionId !== localSubscription.razorpaySubscriptionId
  ) {
    throw new InsightsSubscriptionApiError(
      409,
      "PAYMENT_SUBSCRIPTION_MISMATCH",
      "Captured payment belongs to a different Razorpay subscription"
    )
  }

  const providerSubscription = localSubscription.razorpaySubscriptionId
    ? await fetchProviderSubscription(client, localSubscription.razorpaySubscriptionId)
    : null

  const updated = await prisma.$transaction(
    async (tx) => {
      await acquireLock(tx, `insights-subscription:manual-activate:${localSubscription.id}`)

      const duplicateCharge = await tx.insightsSubscriptionCharge.findFirst({
        where: {
          razorpayPaymentId,
          subscriptionId: {
            not: localSubscription.id,
          },
        },
        select: {
          id: true,
        },
      })

      if (duplicateCharge) {
        throw new InsightsSubscriptionApiError(
          409,
          "PAYMENT_ALREADY_USED",
          "This Razorpay payment is already linked to another subscription"
        )
      }

      const subscription = await tx.insightsSubscription.findUnique({
        where: {
          id: localSubscription.id,
        },
        include: {
          charges: {
            orderBy: {
              createdAt: "desc",
            },
            take: 1,
          },
        },
      })

      if (!subscription) {
        throw new InsightsSubscriptionApiError(
          404,
          "SUBSCRIPTION_NOT_FOUND",
          "Insights subscription not found"
        )
      }

      const txLatestCharge = subscription.charges[0]
      const isTxLatestChargeCaptured = txLatestCharge?.status === InsightsSubscriptionChargeStatus.CAPTURED

      if (
        (subscription.status === InsightsSubscriptionStatus.ACTIVE ||
          subscription.status === InsightsSubscriptionStatus.AUTHENTICATED ||
          subscription.status === InsightsSubscriptionStatus.CANCEL_REQUESTED) &&
        isTxLatestChargeCaptured
      ) {
        return tx.insightsSubscription.findUniqueOrThrow({
          where: { id: subscription.id },
          include: {
            charges: {
              orderBy: {
                createdAt: "desc",
              },
              take: 1,
            },
          },
        })
      }

      if (providerSubscription?.id) {
        await applyProviderSubscriptionSnapshot(
          tx,
          {
            id: subscription.id,
            status: subscription.status,
            cancelAtCycleEnd: subscription.cancelAtCycleEnd,
          },
          providerSubscription,
          "SUBSCRIPTION_MANUALLY_ACTIVATED",
          providerPayment
        )

        const refreshed = await tx.insightsSubscription.findUniqueOrThrow({
          where: {
            id: subscription.id,
          },
        })

        if (
          refreshed.status === InsightsSubscriptionStatus.CREATED ||
          refreshed.status === InsightsSubscriptionStatus.PENDING ||
          refreshed.status === InsightsSubscriptionStatus.EXPIRED
        ) {
          const currentStartAt = refreshed.currentStartAt ?? providerPayment.chargedAt ?? new Date()
          await tx.insightsSubscription.update({
            where: {
              id: subscription.id,
            },
            data: {
              status: InsightsSubscriptionStatus.ACTIVE,
              currentStartAt,
              currentEndAt: refreshed.currentEndAt ?? addPlanInterval(currentStartAt, refreshed.planKey),
            },
          })
        }
      } else {
        await upsertChargeFromProvider(tx, subscription.id, providerPayment)

        const currentStartAt = providerPayment.chargedAt ?? new Date()

        await tx.insightsSubscription.update({
          where: {
            id: subscription.id,
          },
          data: {
            status: InsightsSubscriptionStatus.ACTIVE,
            paidCount: {
              increment: 1,
            },
            currentStartAt,
            currentEndAt: subscription.currentEndAt ?? addPlanInterval(currentStartAt, subscription.planKey),
            lastWebhookAt: new Date(),
          },
        })

        await logSubscriptionAudit(tx, subscription.id, "SUBSCRIPTION_MANUALLY_ACTIVATED", {
          razorpayPaymentId,
          providerPaymentStatus: providerPayment.status,
          source: "admin",
        })

        if (subscription.userId) {
          const previousSubs = await tx.insightsSubscription.findMany({
            where: {
              userId: subscription.userId,
              id: { not: subscription.id },
              OR: [
                {
                  status: {
                    in: [
                      InsightsSubscriptionStatus.PENDING,
                      InsightsSubscriptionStatus.HALTED,
                      InsightsSubscriptionStatus.PAUSED,
                      InsightsSubscriptionStatus.CREATED,
                    ],
                  },
                },
                { source: "manual_neft" },
                { razorpayPlanId: "MANUAL_GRANT" },
                { razorpaySubscriptionId: null },
              ],
            },
            select: { id: true, razorpaySubscriptionId: true },
          })

          if (previousSubs.length > 0) {
            await tx.insightsSubscription.updateMany({
              where: {
                id: { in: previousSubs.map((s) => s.id) },
              },
              data: {
                status: InsightsSubscriptionStatus.EXPIRED,
                endedAt: new Date(),
                lastWebhookAt: new Date(),
              },
            })

            for (const oldSub of previousSubs) {
              await logSubscriptionAudit(tx, oldSub.id, "SUBSCRIPTION_SUPERSEDED_BY_MANUAL_ACTIVATION", {
                supersededBySubscriptionId: subscription.id,
              })
            }
          }
        }
      }

      return tx.insightsSubscription.findUniqueOrThrow({
        where: { id: subscription.id },
        include: {
          charges: {
            orderBy: {
              createdAt: "desc",
            },
            take: 1,
          },
        },
      })
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 15000,
      timeout: 30000,
    }
  )

  if (providerPayment) {
    await triggerSubscriptionConfirmationEmailIfNeeded({
      subscriptionId: updated.id,
      paymentEntity: providerPayment,
    })
  }

  return serializeMembership(updated)
}

async function applyProviderSubscriptionSnapshot(
  tx: Prisma.TransactionClient,
  subscription: {
    id: string
    status: InsightsSubscriptionStatus
    cancelAtCycleEnd: boolean
  },
  providerEntity: ProviderSubscriptionEntity,
  auditAction: string,
  paymentEntity?: ProviderPaymentEntity | null
) {
  const cancelAtCycleEnd =
    subscription.cancelAtCycleEnd ||
    subscription.status === InsightsSubscriptionStatus.CANCEL_REQUESTED

  let mappedStatus = mapProviderStatusToLocal(providerEntity.status, cancelAtCycleEnd)
  const terminalStatus =
    mappedStatus === InsightsSubscriptionStatus.CANCELLED ||
    mappedStatus === InsightsSubscriptionStatus.COMPLETED ||
    mappedStatus === InsightsSubscriptionStatus.EXPIRED

  const currentSub = await tx.insightsSubscription.findUnique({
    where: { id: subscription.id },
    select: { currentStartAt: true, currentEndAt: true, planKey: true, startAt: true, userId: true },
  })

  let currentStartAt = providerEntity.currentStartAt ?? currentSub?.currentStartAt ?? null
  const calculatedEndAt =
    currentStartAt && currentSub?.planKey ? addPlanInterval(currentStartAt, currentSub.planKey) : null

  let currentEndAt = providerEntity.currentEndAt ?? currentSub?.currentEndAt ?? calculatedEndAt
  if (
    currentSub?.currentEndAt &&
    currentEndAt &&
    currentSub.currentEndAt.getTime() > currentEndAt.getTime()
  ) {
    currentEndAt = currentSub.currentEndAt
  }

  if (terminalStatus && currentSub?.startAt && currentSub?.planKey) {
    const paidCount = providerEntity.paidCount || 1
    const expectedPaidEnd = new Date(currentSub.startAt)
    for (let i = 0; i < paidCount; i++) {
      const next = addPlanInterval(expectedPaidEnd, currentSub.planKey)
      expectedPaidEnd.setTime(next.getTime())
    }
    if (currentEndAt && currentEndAt.getTime() > expectedPaidEnd.getTime()) {
      currentStartAt = currentSub.startAt
      currentEndAt = expectedPaidEnd
    }
  } else if (
    currentEndAt &&
    currentStartAt &&
    currentEndAt.getTime() <= currentStartAt.getTime() &&
    calculatedEndAt
  ) {
    currentEndAt = calculatedEndAt
  }

  if (
    (mappedStatus === InsightsSubscriptionStatus.PENDING ||
      mappedStatus === InsightsSubscriptionStatus.PAUSED) &&
    (providerEntity.paidCount || 0) > 0 &&
    currentEndAt &&
    currentEndAt.getTime() > Date.now()
  ) {
    mappedStatus = InsightsSubscriptionStatus.ACTIVE
  }

  // When a subscription becomes ACTIVE, expire any older pending, halted, created, or manual subscriptions
  if (mappedStatus === InsightsSubscriptionStatus.ACTIVE && currentSub?.userId) {
    const previousSubs = await tx.insightsSubscription.findMany({
      where: {
        userId: currentSub.userId,
        id: { not: subscription.id },
        OR: [
          {
            status: {
              in: [
                InsightsSubscriptionStatus.PENDING,
                InsightsSubscriptionStatus.HALTED,
                InsightsSubscriptionStatus.PAUSED,
                InsightsSubscriptionStatus.CREATED,
              ],
            },
          },
          { source: "manual_neft" },
          { razorpayPlanId: "MANUAL_GRANT" },
          { razorpaySubscriptionId: null },
        ],
      },
      select: { id: true, razorpaySubscriptionId: true },
    })

    if (previousSubs.length > 0) {
      await tx.insightsSubscription.updateMany({
        where: {
          id: { in: previousSubs.map((s) => s.id) },
        },
        data: {
          status: InsightsSubscriptionStatus.EXPIRED,
          endedAt: new Date(),
          lastWebhookAt: new Date(),
        },
      })

      for (const oldSub of previousSubs) {
        await logSubscriptionAudit(tx, oldSub.id, "SUBSCRIPTION_SUPERSEDED_BY_RENEWAL", {
          newSubscriptionId: subscription.id,
          newRazorpaySubscriptionId: providerEntity.id,
        })
      }
    }
  }

  const existingSubForNotes = await tx.insightsSubscription.findUnique({
    where: { id: subscription.id },
    select: { notes: true },
  })
  const existingNotesObj =
    existingSubForNotes?.notes &&
    typeof existingSubForNotes.notes === "object" &&
    !Array.isArray(existingSubForNotes.notes)
      ? (existingSubForNotes.notes as Record<string, unknown>)
      : {}
  const providerNotesObj =
    providerEntity.notes &&
    typeof providerEntity.notes === "object" &&
    !Array.isArray(providerEntity.notes)
      ? (providerEntity.notes as Record<string, unknown>)
      : {}

  const preservedAdminKeys: Record<string, unknown> = {}
  for (const k of [
    "pausedByAdminBatch",
    "adminBatchPausedAt",
    "adminBatchResumedAt",
    "prePauseStatus",
    "prePauseEndAt",
  ]) {
    if (existingNotesObj[k] !== undefined) {
      preservedAdminKeys[k] = existingNotesObj[k]
    }
  }

  const mergedNotes =
    Object.keys(providerNotesObj).length > 0 || Object.keys(preservedAdminKeys).length > 0
      ? ({ ...providerNotesObj, ...preservedAdminKeys } as Prisma.InputJsonValue)
      : Prisma.JsonNull

  await tx.insightsSubscription.update({
    where: { id: subscription.id },
    data: {
      razorpaySubscriptionId: providerEntity.id ?? undefined,
      razorpayPlanId: providerEntity.planId ?? undefined,
      customerId: providerEntity.customerId ?? undefined,
      status: mappedStatus,
      currentStartAt,
      currentEndAt,
      chargeAt: providerEntity.chargeAt,
      startAt: providerEntity.startAt,
      endedAt: providerEntity.endedAt,
      cancelledAt:
        mappedStatus === InsightsSubscriptionStatus.CANCELLED
          ? providerEntity.cancelledAt ?? new Date()
          : terminalStatus
            ? providerEntity.endedAt
            : null,
      cancelAtCycleEnd:
        mappedStatus === InsightsSubscriptionStatus.CANCEL_REQUESTED
          ? true
          : terminalStatus
            ? false
            : subscription.cancelAtCycleEnd,
      quantity: providerEntity.quantity,
      totalCount: providerEntity.totalCount,
      paidCount: providerEntity.paidCount,
      remainingCount: providerEntity.remainingCount,
      source: providerEntity.source ?? undefined,
      shortUrl: providerEntity.shortUrl ?? undefined,
      notes: mergedNotes,
      lastWebhookAt: new Date(),
    },
  })

  await upsertChargeFromProvider(tx, subscription.id, paymentEntity ?? null)

  if (paymentEntity?.contact && currentSub?.userId) {
    const rawContact = paymentEntity.contact.trim()
    if (rawContact) {
      try {
        const existingUser = await tx.user.findUnique({
          where: { id: currentSub.userId },
          select: { phone: true },
        })
        if (existingUser && !existingUser.phone) {
          await tx.user.update({
            where: { id: currentSub.userId },
            data: { phone: rawContact },
          })
        }
      } catch (err) {
        console.error("Failed to backfill user phone from provider payment:", err)
      }
    }
  }

  await logSubscriptionAudit(tx, subscription.id, auditAction, {
    providerStatus: providerEntity.status,
    razorpaySubscriptionId: providerEntity.id,
    razorpayPaymentId: paymentEntity?.id ?? null,
  })
}

export async function createInsightsSubscription(params: {
  userId: string
  email: string | null
  name: string | null
  phone?: string | null
  plan: InsightsPlanSlug
  couponCode?: string | null
}): Promise<CreateInsightsSubscriptionResult> {
  ensureCheckoutConfigured()
  if (await isSubscriptionsPaused()) {
    throw new InsightsSubscriptionApiError(
      503,
      "SUBSCRIPTIONS_PAUSED",
      "New subscriptions are temporarily paused."
    )
  }
  // A new checkout means the next page view must run the full sync again.
  invalidateAutoSyncMemo(params.userId)

  const plan = getPlanEntry(params.plan)
  const testOffer = getInsightsSubscriptionTestOffer({
    couponCode: params.couponCode,
    plan: params.plan,
  })

  if (hasInsightsSubscriptionCouponCode(params.couponCode) && !testOffer) {
    throw new InsightsSubscriptionApiError(
      400,
      "INVALID_SUBSCRIPTION_COUPON",
      "This subscription coupon or offer code is not configured"
    )
  }

  const prepared = await prisma.$transaction(
    async (tx) => {
      await acquireLock(tx, `insights-subscription:create:${params.userId}`)

      let resolvedPhone = params.phone?.trim() || null
      if (resolvedPhone) {
        try {
          await tx.user.update({
            where: { id: params.userId },
            data: { phone: resolvedPhone },
          })
        } catch (err) {
          console.error("Failed to update user phone during subscription creation:", err)
        }
      } else {
        const u = await tx.user.findUnique({
          where: { id: params.userId },
          select: { phone: true },
        })
        resolvedPhone = u?.phone ?? null
      }

      const openSubs = await tx.insightsSubscription.findMany({
        where: {
          userId: params.userId,
          status: {
            in: [...OPEN_STATUSES],
          },
        },
        include: {
          charges: {
            orderBy: {
              createdAt: "desc",
            },
            take: 1,
          },
        },
        orderBy: {
          createdAt: "desc",
        },
      })

      let existingToReplace: (typeof openSubs)[number] | null = null

      for (const existing of openSubs) {
        const isManual =
          existing.source === "manual_neft" ||
          existing.razorpayPlanId === "MANUAL_GRANT" ||
          existing.razorpaySubscriptionId === null
        const hasAccess = membershipHasAccess(existing)
        const effectiveEnd = getEffectiveEndAt(existing)
        const isEnded = !hasAccess || (effectiveEnd !== null && effectiveEnd.getTime() <= Date.now())

        if (existing.status === InsightsSubscriptionStatus.CREATED) {
          const ageMs = Date.now() - existing.createdAt.getTime()

          if (!existing.razorpaySubscriptionId) {
            if (ageMs > SUBSCRIPTION_CREATION_STALE_MS) {
              await tx.insightsSubscription.update({
                where: { id: existing.id },
                data: {
                  status: InsightsSubscriptionStatus.EXPIRED,
                  endedAt: new Date(),
                  lastWebhookAt: new Date(),
                },
              })
              await logSubscriptionAudit(tx, existing.id, "SUBSCRIPTION_CREATION_STALE_EXPIRED", {
                ageMs,
              })
              existing.status = InsightsSubscriptionStatus.EXPIRED
            } else {
              throw new InsightsSubscriptionApiError(
                409,
                "SUBSCRIPTION_CREATION_IN_PROGRESS",
                "An Insights membership is already being created. Retry in a few seconds."
              )
            }
          } else {
            if (ageMs > PROVIDER_SUBSCRIPTION_RETRY_STALE_MS) {
              await tx.insightsSubscription.update({
                where: { id: existing.id },
                data: {
                  status: InsightsSubscriptionStatus.EXPIRED,
                  endedAt: new Date(),
                  lastWebhookAt: new Date(),
                },
              })
              await logSubscriptionAudit(tx, existing.id, "SUBSCRIPTION_PROVIDER_CREATED_STALE_EXPIRED", {
                ageMs,
                razorpaySubscriptionId: existing.razorpaySubscriptionId,
              })
              existing.status = InsightsSubscriptionStatus.EXPIRED
            } else if (existing.planKey === slugToPlanKey(params.plan)) {
              return { type: "reuse", subscription: existing, userPhone: resolvedPhone }
            } else {
              await tx.insightsSubscription.update({
                where: { id: existing.id },
                data: {
                  status: InsightsSubscriptionStatus.EXPIRED,
                  endedAt: new Date(),
                  lastWebhookAt: new Date(),
                },
              })
              await logSubscriptionAudit(tx, existing.id, "SUBSCRIPTION_ABANDONED_FOR_NEW_PLAN", {
                ageMs,
                razorpaySubscriptionId: existing.razorpaySubscriptionId,
                newPlan: params.plan,
              })
              existing.status = InsightsSubscriptionStatus.EXPIRED
            }
          }
        } else if (isEnded) {
          // The previous subscription or manual/complimentary grant has reached its end date or has no access.
          // Auto-expire it so checkout can proceed cleanly.
          await tx.insightsSubscription.update({
            where: { id: existing.id },
            data: {
              status: InsightsSubscriptionStatus.EXPIRED,
              endedAt: existing.endedAt || effectiveEnd || new Date(),
            },
          })
          await logSubscriptionAudit(tx, existing.id, "SUBSCRIPTION_PREVIOUS_EXPIRED_ON_CHECKOUT", {
            previousStatus: existing.status,
            isManual,
            effectiveEnd,
            newPlan: params.plan,
          })
          existing.status = InsightsSubscriptionStatus.EXPIRED
          if (!existingToReplace) {
            existingToReplace = existing
          }
        } else if (
          existing.status === InsightsSubscriptionStatus.PENDING ||
          existing.status === InsightsSubscriptionStatus.HALTED ||
          existing.status === InsightsSubscriptionStatus.PAUSED
        ) {
          // Subscriptions in PENDING (exhausted auto-debit attempts), HALTED, or PAUSED
          // cannot accept customer payments on their old subscription mandate in Razorpay.
          // We allow creating a new Razorpay subscription to establish a fresh recurring mandate.
          await logSubscriptionAudit(tx, existing.id, "SUBSCRIPTION_RENEWAL_INITIATED", {
            previousStatus: existing.status,
            previousRazorpaySubscriptionId: existing.razorpaySubscriptionId,
            newPlan: params.plan,
          })
          if (!existingToReplace) {
            existingToReplace = existing
          }
        } else if (isManual) {
          // User currently has an active complimentary / manual offline grant,
          // but wants to upgrade to a paid recurring Razorpay subscription. Allow checkout!
          await logSubscriptionAudit(tx, existing.id, "MANUAL_SUBSCRIPTION_UPGRADE_INITIATED", {
            previousStatus: existing.status,
            manualGrantId: existing.id,
            newPlan: params.plan,
          })
          if (!existingToReplace) {
            existingToReplace = existing
          }
        } else {
          // Active recurring Razorpay subscription that still has current access
          throw new InsightsSubscriptionApiError(
            409,
            "ALREADY_SUBSCRIBED",
            "An Insights membership already exists for this account"
          )
        }
      }

      const localSubscription = await tx.insightsSubscription.create({
        data: {
          userId: params.userId,
          planKey: slugToPlanKey(params.plan),
          razorpayPlanId: plan.planId,
          status: InsightsSubscriptionStatus.CREATED,
          notes: {
            userEmail: params.email,
            userName: params.name,
            userPhone: resolvedPhone,
            plan: params.plan,
            couponCode: testOffer?.couponCode ?? null,
            offerId: testOffer?.offerId ?? null,
            ...(existingToReplace?.razorpaySubscriptionId
              ? { replacesRazorpaySubscriptionId: existingToReplace.razorpaySubscriptionId }
              : {}),
            ...(existingToReplace &&
            (existingToReplace.source === "manual_neft" ||
              existingToReplace.razorpayPlanId === "MANUAL_GRANT" ||
              !existingToReplace.razorpaySubscriptionId)
              ? { replacesManualGrantId: existingToReplace.id }
              : {}),
          },
        },
        include: {
          charges: {
            orderBy: {
              createdAt: "desc",
            },
            take: 1,
          },
        },
      })

      await logSubscriptionAudit(tx, localSubscription.id, "SUBSCRIPTION_CREATED_LOCAL", {
        plan: params.plan,
      })

      return { type: "new", subscription: localSubscription, userPhone: resolvedPhone }
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 15000,
      timeout: 30000,
    }
  )

  if (prepared.type === "reuse") {
    return {
      membership: serializeMembership(prepared.subscription),
      razorpaySubscriptionId: prepared.subscription.razorpaySubscriptionId!,
      razorpayKeyId: getRazorpaySubscriptionKeyIdOrThrow(),
      reused: true,
      userPhone: prepared.userPhone,
    }
  }

  const client = getRazorpayClientOrThrow()

  let providerSubscription: RazorpaySubscriptionRecord
  try {
    const subscriptionCreatePayload: Subscriptions.RazorpaySubscriptionCreateRequestBody = {
      plan_id: plan.planId,
      total_count: plan.totalCount,
      quantity: 1,
      customer_notify: true,
      expire_by: Math.floor(Date.now() / 1000) + 60 * 30,
      ...(testOffer ? { offer_id: testOffer.offerId } : {}),
      notes: {
        localSubscriptionId: prepared.subscription.id,
        userId: params.userId,
        userEmail: params.email ?? "",
        userPhone: prepared.userPhone ?? "",
        plan: params.plan,
        couponCode: testOffer?.couponCode ?? "",
        offerId: testOffer?.offerId ?? "",
      },
    }

    providerSubscription = await client.subscriptions.create(subscriptionCreatePayload)
  } catch {
    await prisma.$transaction(async (tx) => {
      await acquireLock(tx, `insights-subscription:create-failed:${prepared.subscription.id}`)
      await tx.insightsSubscription.update({
        where: { id: prepared.subscription.id },
        data: {
          status: InsightsSubscriptionStatus.EXPIRED,
          endedAt: new Date(),
        },
      })
      await logSubscriptionAudit(tx, prepared.subscription.id, "SUBSCRIPTION_PROVIDER_CREATE_FAILED", {
        plan: params.plan,
      })
    }, {
      maxWait: 15000,
      timeout: 30000,
    })

    throw new InsightsSubscriptionApiError(
      502,
      "SUBSCRIPTION_CREATE_FAILED",
      "Unable to create Insights subscription with Razorpay"
    )
  }

  const providerEntity = normalizeProviderSubscriptionEntity(providerSubscription)
  if (!providerEntity.id) {
    throw new InsightsSubscriptionApiError(
      502,
      "SUBSCRIPTION_CREATE_FAILED",
      "Razorpay did not return a valid subscription ID"
    )
  }

  const updated = await prisma.$transaction(
    async (tx) => {
      await acquireLock(tx, `insights-subscription:finalize-create:${prepared.subscription.id}`)

      await applyProviderSubscriptionSnapshot(
        tx,
        {
          id: prepared.subscription.id,
          status: prepared.subscription.status,
          cancelAtCycleEnd: prepared.subscription.cancelAtCycleEnd,
        },
        providerEntity,
        "SUBSCRIPTION_CREATED_PROVIDER"
      )

      return tx.insightsSubscription.findUniqueOrThrow({
        where: { id: prepared.subscription.id },
        include: {
          charges: {
            orderBy: {
              createdAt: "desc",
            },
            take: 1,
          },
        },
      })
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 15000,
      timeout: 30000,
    }
  )

  invalidateAutoSyncMemo(params.userId)

  return {
    membership: serializeMembership(updated),
    razorpaySubscriptionId: providerEntity.id,
    razorpayKeyId: getRazorpaySubscriptionKeyIdOrThrow(),
    reused: false,
    userPhone: prepared.userPhone,
  }
}

export async function verifyInsightsCheckoutAndSync(params: {
  userId: string
  razorpaySubscriptionId: string
  razorpayPaymentId: string
  razorpaySignature: string
}): Promise<InsightsMembershipSummary> {
  ensureCheckoutConfigured()

  const localSubscription = await prisma.insightsSubscription.findUnique({
    where: {
      razorpaySubscriptionId: params.razorpaySubscriptionId,
    },
  })

  if (!localSubscription) {
    throw new InsightsSubscriptionApiError(
      404,
      "SUBSCRIPTION_NOT_FOUND",
      "Insights subscription not found"
    )
  }

  if (localSubscription.userId !== params.userId) {
    throw new InsightsSubscriptionApiError(
      403,
      "SUBSCRIPTION_ACCESS_DENIED",
      "This Insights subscription does not belong to you"
    )
  }

  if (!localSubscription.razorpaySubscriptionId) {
    throw new InsightsSubscriptionApiError(
      409,
      "SUBSCRIPTION_NOT_READY",
      "Insights subscription is not ready to be verified yet"
    )
  }
  const verifiedSubscriptionId = localSubscription.razorpaySubscriptionId

  if (
    !verifyInsightsSubscriptionCheckoutSignature({
      razorpayPaymentId: params.razorpayPaymentId,
      razorpaySubscriptionId: verifiedSubscriptionId,
      razorpaySignature: params.razorpaySignature,
    })
  ) {
    throw new InsightsSubscriptionApiError(
      400,
      "INVALID_SIGNATURE",
      "Subscription signature verification failed"
    )
  }

  const client = getRazorpayClientOrThrow()

  let providerSubscription: RazorpaySubscriptionRecord
  try {
    providerSubscription = await client.subscriptions.fetch(params.razorpaySubscriptionId)
  } catch {
    throw new InsightsSubscriptionApiError(
      502,
      "SUBSCRIPTION_FETCH_FAILED",
      "Unable to verify subscription status with Razorpay"
    )
  }

  const providerEntity = normalizeProviderSubscriptionEntity(providerSubscription)
  const providerPayment = await fetchProviderPayment(client, params.razorpayPaymentId)

  const updated = await prisma.$transaction(
    async (tx) => {
      await acquireLock(tx, `insights-subscription:verify:${params.razorpaySubscriptionId}`)

      const subscription = await tx.insightsSubscription.findUnique({
        where: {
          razorpaySubscriptionId: verifiedSubscriptionId,
        },
      })

      if (!subscription) {
        throw new InsightsSubscriptionApiError(
          404,
          "SUBSCRIPTION_NOT_FOUND",
          "Insights subscription not found"
        )
      }

      if (subscription.userId !== params.userId) {
        throw new InsightsSubscriptionApiError(
          403,
          "SUBSCRIPTION_ACCESS_DENIED",
          "This Insights subscription does not belong to you"
        )
      }

      await applyProviderSubscriptionSnapshot(
        tx,
        {
          id: subscription.id,
          status: subscription.status,
          cancelAtCycleEnd: subscription.cancelAtCycleEnd,
        },
        providerEntity,
        "SUBSCRIPTION_VERIFIED_API",
        providerPayment
      )

      return tx.insightsSubscription.findUniqueOrThrow({
        where: { id: subscription.id },
        include: {
          charges: {
            orderBy: {
              createdAt: "desc",
            },
            take: 1,
          },
        },
      })
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 15000,
      timeout: 30000,
    }
  )

  if (providerPayment) {
    await triggerSubscriptionConfirmationEmailIfNeeded({
      subscriptionId: updated.id,
      paymentEntity: providerPayment,
    })
  }

  return serializeMembership(updated)
}

export async function cancelInsightsMembership(params: {
  userId: string
}): Promise<{ membership: InsightsMembershipSummary; idempotent: boolean }> {
  ensureCheckoutConfigured()

  const current = await prisma.insightsSubscription.findFirst({
    where: {
      userId: params.userId,
      status: {
        in: [
          InsightsSubscriptionStatus.AUTHENTICATED,
          InsightsSubscriptionStatus.ACTIVE,
          InsightsSubscriptionStatus.PENDING,
          InsightsSubscriptionStatus.HALTED,
          InsightsSubscriptionStatus.PAUSED,
          InsightsSubscriptionStatus.CANCEL_REQUESTED,
        ],
      },
    },
    include: {
      charges: {
        orderBy: {
          createdAt: "desc",
        },
        take: 1,
      },
    },
    orderBy: {
      updatedAt: "desc",
    },
  })

  if (!current) {
    throw new InsightsSubscriptionApiError(
      404,
      "SUBSCRIPTION_NOT_FOUND",
      "No cancellable Insights subscription was found"
    )
  }

  if (!current.razorpaySubscriptionId) {
    throw new InsightsSubscriptionApiError(
      409,
      "SUBSCRIPTION_NOT_READY",
      "Insights subscription is not ready to be cancelled yet"
    )
  }

  if (current.status === InsightsSubscriptionStatus.CANCEL_REQUESTED) {
    return {
      membership: serializeMembership(current),
      idempotent: true,
    }
  }

  const client = getRazorpayClientOrThrow()
  let providerSubscription: RazorpaySubscriptionRecord
  try {
    providerSubscription = await client.subscriptions.cancel(current.razorpaySubscriptionId, true)
  } catch {
    throw new InsightsSubscriptionApiError(
      502,
      "SUBSCRIPTION_CANCEL_FAILED",
      "Unable to request cancellation with Razorpay"
    )
  }

  const providerEntity = normalizeProviderSubscriptionEntity(providerSubscription)

  const updated = await prisma.$transaction(
    async (tx) => {
      await acquireLock(tx, `insights-subscription:cancel:${current.id}`)

      const currentStartAt = providerEntity.currentStartAt ?? current.currentStartAt ?? null
      const calculatedEndAt =
        currentStartAt ? addPlanInterval(currentStartAt, current.planKey) : null

      let currentEndAt = providerEntity.currentEndAt ?? current.currentEndAt ?? calculatedEndAt
      if (
        currentEndAt &&
        currentStartAt &&
        currentEndAt.getTime() <= currentStartAt.getTime() &&
        calculatedEndAt
      ) {
        currentEndAt = calculatedEndAt
      }

      await tx.insightsSubscription.update({
        where: { id: current.id },
        data: {
          status:
            providerEntity.status === "cancelled"
              ? InsightsSubscriptionStatus.CANCELLED
              : InsightsSubscriptionStatus.CANCEL_REQUESTED,
          cancelAtCycleEnd: providerEntity.status !== "cancelled",
          cancelRequestedAt: new Date(),
          cancelledAt:
            providerEntity.status === "cancelled"
              ? providerEntity.cancelledAt ?? new Date()
              : null,
          currentStartAt,
          currentEndAt,
          chargeAt: providerEntity.chargeAt,
          endedAt: providerEntity.endedAt,
          remainingCount: providerEntity.remainingCount,
          paidCount: providerEntity.paidCount,
          lastWebhookAt: new Date(),
        },
      })

      await logSubscriptionAudit(tx, current.id, "SUBSCRIPTION_CANCEL_REQUESTED", {
        razorpaySubscriptionId: current.razorpaySubscriptionId,
        providerStatus: providerEntity.status,
      })

      return tx.insightsSubscription.findUniqueOrThrow({
        where: { id: current.id },
        include: {
          charges: {
            orderBy: {
              createdAt: "desc",
            },
            take: 1,
          },
        },
      })
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 15000,
      timeout: 30000,
    }
  )

  return {
    membership: serializeMembership(updated),
    idempotent: false,
  }
}

export async function reserveInsightsWebhookEventProcessing(params: {
  webhookEventId: string
  eventType: string
  payloadHash: string
  razorpaySubscriptionId?: string | null
  razorpayPaymentId?: string | null
}): Promise<boolean> {
  ensureWebhookConfigured()

  const now = new Date()
  try {
    await prisma.insightsSubscriptionWebhookEvent.create({
      data: {
        webhookEventId: params.webhookEventId,
        eventType: params.eventType,
        payloadHash: params.payloadHash,
        razorpaySubscriptionId: params.razorpaySubscriptionId ?? null,
        razorpayPaymentId: params.razorpayPaymentId ?? null,
        processingStartedAt: now,
      },
    })

    return true
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
      throw error
    }
  }

  const existing = await prisma.insightsSubscriptionWebhookEvent.findUnique({
    where: { webhookEventId: params.webhookEventId },
    select: {
      id: true,
      payloadHash: true,
      processedAt: true,
      processingStartedAt: true,
    },
  })

  if (!existing) {
    return false
  }

  if (existing.payloadHash !== params.payloadHash) {
    throw new InsightsSubscriptionApiError(
      409,
      "WEBHOOK_EVENT_CONFLICT",
      "Subscription webhook event ID was reused with a different payload"
    )
  }

  if (existing.processedAt) {
    return false
  }

  const processingStartedAtMs = existing.processingStartedAt?.getTime() ?? 0
  if (processingStartedAtMs > 0 && Date.now() - processingStartedAtMs <= WEBHOOK_PROCESSING_TIMEOUT_MS) {
    return false
  }

  const takeover = await prisma.insightsSubscriptionWebhookEvent.updateMany({
    where: {
      id: existing.id,
      processedAt: null,
      processingStartedAt: existing.processingStartedAt,
    },
    data: {
      processingStartedAt: now,
    },
  })

  return takeover.count === 1
}

export async function markInsightsWebhookEventProcessed(webhookEventId: string) {
  await prisma.insightsSubscriptionWebhookEvent.updateMany({
    where: {
      webhookEventId,
      processedAt: null,
    },
    data: {
      processedAt: new Date(),
    },
  })
}

export async function processInsightsSubscriptionWebhook(params: {
  eventType: string
  subscriptionEntity: unknown
  paymentEntity?: unknown
}): Promise<{ handled: boolean; membership: InsightsMembershipSummary | null }> {
  ensureWebhookConfigured()

  const providerSubscription = normalizeProviderSubscriptionEntity(params.subscriptionEntity)
  const providerPayment = normalizeProviderPaymentEntity(params.paymentEntity)

  if (!providerSubscription.id) {
    return {
      handled: false,
      membership: null,
    }
  }

  const providerSubscriptionId = providerSubscription.id

  const updated = await prisma.$transaction(
    async (tx) => {
      await acquireLock(tx, `insights-subscription:webhook:${providerSubscriptionId}`)

      let subscription = await tx.insightsSubscription.findUnique({
        where: {
          razorpaySubscriptionId: providerSubscriptionId,
        },
      })

      if (!subscription) {
        const localSubscriptionId = getStringNote(providerSubscription.notes, "localSubscriptionId")
        if (localSubscriptionId) {
          subscription = await tx.insightsSubscription.findUnique({
            where: { id: localSubscriptionId },
          })
        }
      }

      if (!subscription) {
        const notedUserId = getStringNote(providerSubscription.notes, "userId")
        if (notedUserId) {
          subscription = await tx.insightsSubscription.findFirst({
            where: {
              userId: notedUserId,
              status: {
                in: [
                  InsightsSubscriptionStatus.CREATED,
                  InsightsSubscriptionStatus.AUTHENTICATED,
                  InsightsSubscriptionStatus.PENDING,
                ],
              },
            },
            orderBy: {
              createdAt: "desc",
            },
          })
        }
      }

      if (!subscription) {
        return null
      }

      await applyProviderSubscriptionSnapshot(
        tx,
        {
          id: subscription.id,
          status: subscription.status,
          cancelAtCycleEnd: subscription.cancelAtCycleEnd,
        },
        providerSubscription,
        `WEBHOOK_${params.eventType.toUpperCase().replace(/\./g, "_")}`,
        providerPayment
      )

      return tx.insightsSubscription.findUniqueOrThrow({
        where: { id: subscription.id },
        include: {
          charges: {
            orderBy: {
              createdAt: "desc",
            },
            take: 1,
          },
        },
      })
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 15000,
      timeout: 30000,
    }
  )

  if (updated) {
    let effectivePayment = providerPayment
    if (!effectivePayment && updated.razorpaySubscriptionId) {
      try {
        const client = getRazorpayClientOrThrow()
        effectivePayment = await fetchLatestSubscriptionPayment(client, updated.razorpaySubscriptionId)
      } catch (err) {
        console.error("Webhook payment fetch error:", err)
      }
    }

    if (effectivePayment) {
      await triggerSubscriptionConfirmationEmailIfNeeded({
        subscriptionId: updated.id,
        paymentEntity: effectivePayment,
      })
    }
  }

  return {
    handled: Boolean(updated),
    membership: updated ? serializeMembership(updated) : null,
  }
}

export function mapInsightsSubscriptionApiError(error: unknown): {
  status: number
  code: string
  message: string
} {
  if (error instanceof InsightsSubscriptionApiError) {
    return {
      status: error.status,
      code: error.code,
      message: error.message,
    }
  }

  console.error("Insights subscription error", error)

  return {
    status: 500,
    code: "INTERNAL_ERROR",
    message: "Unexpected Insights subscription error",
  }
}

export function getInsightsSubscriptionUiState() {
  const runtime = getInsightsSubscriptionRuntimeState()

  return {
    enabled: runtime.featureEnabled,
    checkoutReady: runtime.checkoutReady,
    webhookReady: runtime.webhookReady,
    plans: getInsightsSubscriptionPlanCatalog().map((plan) => ({
      key: plan.key,
      label: plan.label,
      description: plan.description,
      cadence: plan.cadence,
      priceLabel: plan.priceLabel,
      badge: plan.badge ?? null,
    })),
  }
}

export interface GrantManualSubscriptionParams {
  email: string
  name?: string | null
  planKey: "three_monthly" | "yearly"
  durationPreset: "1_month" | "2_months" | "3_months" | "1_year"
  paymentMethod: string
  utrNumber?: string | null
  amountPaid?: number | null
  adminNotes?: string | null
  grantedByAdminEmail?: string | null
  sendEmailNotification?: boolean
}

export async function grantManualInsightsSubscription(
  params: GrantManualSubscriptionParams
): Promise<InsightsMembershipSummary> {
  const email = params.email.trim().toLowerCase()
  if (!email || !email.includes("@")) {
    throw new InsightsSubscriptionApiError(400, "INVALID_EMAIL", "A valid user email address is required")
  }

  const durationPreset: "1_month" | "2_months" | "3_months" | "1_year" =
    params.durationPreset === "1_year"
      ? "1_year"
      : params.durationPreset === "2_months"
      ? "2_months"
      : params.durationPreset === "1_month"
      ? "1_month"
      : "3_months"
  const planSlug: InsightsPlanSlug = durationPreset === "1_year" ? "yearly" : "three_monthly"
  const dbPlanKey = slugToPlanKey(planSlug)

  const currentStartAt = new Date()
  const currentEndAt = new Date(currentStartAt)
  if (durationPreset === "1_year") {
    currentEndAt.setFullYear(currentEndAt.getFullYear() + 1)
  } else if (durationPreset === "2_months") {
    currentEndAt.setMonth(currentEndAt.getMonth() + 2)
  } else if (durationPreset === "1_month") {
    currentEndAt.setMonth(currentEndAt.getMonth() + 1)
  } else {
    currentEndAt.setMonth(currentEndAt.getMonth() + 3)
  }

  // 1. Find or create User
  let user = await prisma.user.findUnique({
    where: { email },
  })

  if (!user) {
    user = await prisma.user.create({
      data: {
        email,
        name: params.name?.trim() || null,
      },
    })
  } else if (params.name?.trim() && !user.name) {
    user = await prisma.user.update({
      where: { id: user.id },
      data: { name: params.name.trim() },
    })
  }

  const notesJson: Prisma.InputJsonValue = {
    paymentMethod: (params.paymentMethod || "NEFT").trim().toUpperCase(),
    utrNumber: params.utrNumber?.trim() || null,
    amountPaid: params.amountPaid ?? null,
    adminNotes: params.adminNotes?.trim() || null,
    grantedByAdminEmail: params.grantedByAdminEmail?.trim() || null,
    durationPreset,
    grantedAt: currentStartAt.toISOString(),
  }

  const amountInPaise = params.amountPaid !== undefined && params.amountPaid !== null
    ? Math.round(params.amountPaid * 100)
    : durationPreset === "1_year"
      ? 999900
      : (durationPreset === "2_months" || durationPreset === "1_month")
        ? 1
        : 299900

  const paymentRefId = params.utrNumber?.trim()
    ? `NEFT_${params.utrNumber.trim()}`
    : `MANUAL_${Date.now()}`

  // 2. Perform DB creation inside transaction
  const updatedSubscription = await prisma.$transaction(
    async (tx) => {
      await acquireLock(tx, `insights-subscription:grant-manual:${user.id}`)

      // Deactivate/Expire any existing open subscription for this user
      const existingOpen = await tx.insightsSubscription.findMany({
        where: {
          userId: user.id,
          status: {
            in: [...OPEN_STATUSES],
          },
        },
      })

      for (const openSub of existingOpen) {
        await tx.insightsSubscription.update({
          where: { id: openSub.id },
          data: {
            status: InsightsSubscriptionStatus.EXPIRED,
            endedAt: new Date(),
          },
        })
      }

      // Create new manual subscription record
      const subscription = await tx.insightsSubscription.create({
        data: {
          userId: user.id,
          planKey: dbPlanKey,
          razorpayPlanId: "MANUAL_GRANT",
          razorpaySubscriptionId: null,
          status: InsightsSubscriptionStatus.ACTIVE,
          currentStartAt,
          currentEndAt,
          startAt: currentStartAt,
          source: "manual_neft",
          notes: notesJson,
        },
      })

      // Create matching charge record (ensuring amount >= 1 paise to satisfy DB check constraint for free grants)
      await tx.insightsSubscriptionCharge.create({
        data: {
          subscriptionId: subscription.id,
          razorpayPaymentId: paymentRefId,
          amount: Math.max(1, amountInPaise),
          currency: CURRENCY,
          status: InsightsSubscriptionChargeStatus.CAPTURED,
          chargedAt: currentStartAt,
        },
      })

      // Create audit log
      await logSubscriptionAudit(tx, subscription.id, "MANUAL_SUBSCRIPTION_GRANTED", {
        grantedBy: params.grantedByAdminEmail ?? "ADMIN",
        email,
        durationPreset,
        currentStartAt,
        currentEndAt,
        paymentMethod: params.paymentMethod,
        utrNumber: params.utrNumber ?? null,
        amountPaid: params.amountPaid ?? null,
        adminNotes: params.adminNotes ?? null,
      })

      return tx.insightsSubscription.findUniqueOrThrow({
        where: { id: subscription.id },
        include: {
          charges: {
            orderBy: {
              createdAt: "desc",
            },
            take: 1,
          },
        },
      })
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 15000,
      timeout: 30000,
    }
  )

  // 3. Send email confirmation if requested
  if (params.sendEmailNotification !== false) {
    const planDef = getInsightsSubscriptionPlanDefinition(planSlug)
    sendManualGrantConfirmationEmail({
      toEmail: email,
      toName: user.name,
      planLabel: planDef.label,
      currentStartAt,
      currentEndAt,
      paymentMethod: (params.paymentMethod || "NEFT").toUpperCase(),
      utrNumber: params.utrNumber?.trim() || null,
      amountPaid: params.amountPaid ?? null,
    }).catch((err) => {
      console.error("Failed to send manual grant confirmation email:", err)
    })
  }

  // 4. Automatically sync to Brevo Active Members list
  addSubscriberToBrevoActiveList({
    email,
    name: user.name,
  }).catch((err) => {
    console.error("Failed to add manually granted subscriber to Brevo active members list:", err)
  })

  // Mark any abandoned cart recovery log as converted & remove from Brevo List 25 (non-blocking)
  import("@/lib/abandoned-cart-service")
    .then((m) =>
      m.markAbandonedCartConvertedForUser({
        userId: user.id,
        email,
      })
    )
    .catch((err) => {
      console.error("Failed to mark abandoned cart converted on manual grant:", err)
    })

  return serializeMembership(updatedSubscription)
}

export async function revokeManualInsightsSubscription(params: {
  subscriptionId: string
  adminNotes?: string | null
  revokedByAdminEmail?: string | null
}): Promise<InsightsMembershipSummary> {
  const updatedSubscription = await prisma.$transaction(
    async (tx) => {
      await acquireLock(tx, `insights-subscription:revoke-manual:${params.subscriptionId}`)

      const sub = await tx.insightsSubscription.findUnique({
        where: { id: params.subscriptionId },
      })

      if (!sub) {
        throw new InsightsSubscriptionApiError(404, "NOT_FOUND", "Subscription record not found")
      }

      const now = new Date()
      await tx.insightsSubscription.update({
        where: { id: sub.id },
        data: {
          status: InsightsSubscriptionStatus.CANCELLED,
          cancelledAt: now,
          endedAt: now,
          currentEndAt: now,
        },
      })

      await logSubscriptionAudit(tx, sub.id, "MANUAL_SUBSCRIPTION_REVOKED", {
        revokedBy: params.revokedByAdminEmail ?? "ADMIN",
        adminNotes: params.adminNotes ?? null,
        revokedAt: now,
      })

      return tx.insightsSubscription.findUniqueOrThrow({
        where: { id: sub.id },
        include: {
          user: true,
          charges: {
            orderBy: {
              createdAt: "desc",
            },
            take: 1,
          },
        },
      })
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 15000,
      timeout: 30000,
    }
  )

  if (updatedSubscription.user?.email) {
    removeSubscriberFromBrevoActiveList({
      email: updatedSubscription.user.email,
    }).catch((err) => {
      console.error("Failed to remove revoked subscriber from Brevo active members list:", err)
    })
  }

  return serializeMembership(updatedSubscription)
}

export async function resendSubscriptionConfirmationEmail(params: {
  subscriptionId: string
  resentByAdminEmail?: string | null
}): Promise<{ success: boolean; email: string }> {
  const subscription = await prisma.insightsSubscription.findUnique({
    where: { id: params.subscriptionId },
    include: {
      user: true,
      charges: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  })

  if (!subscription) {
    throw new InsightsSubscriptionApiError(404, "NOT_FOUND", "Subscription record not found")
  }

  if (!subscription.user?.email) {
    throw new InsightsSubscriptionApiError(400, "MISSING_EMAIL", "User email address is missing for this subscription")
  }

  const planSlug = planKeyToSlug(subscription.planKey)
  const planDef = getInsightsSubscriptionPlanDefinition(planSlug)
  const latestCharge = subscription.charges[0]
  const notesObj = (subscription.notes && typeof subscription.notes === "object" && !Array.isArray(subscription.notes))
    ? (subscription.notes as Record<string, unknown>)
    : null

  const isManual = subscription.source === "manual_neft" || subscription.razorpayPlanId === "MANUAL_GRANT" || subscription.razorpaySubscriptionId === null
  const isRazorpay = Boolean(subscription.razorpaySubscriptionId && subscription.razorpaySubscriptionId.startsWith("sub_"))

  const paymentMethod = typeof notesObj?.paymentMethod === "string" && notesObj.paymentMethod.trim()
    ? notesObj.paymentMethod.trim()
    : isRazorpay
      ? "RAZORPAY"
      : "NEFT"

  const rawPaymentId = latestCharge?.razorpayPaymentId
  const isSyntheticId = !rawPaymentId || rawPaymentId.startsWith("NEFT_") || rawPaymentId.startsWith("MANUAL_")

  const utrNumber = typeof notesObj?.utrNumber === "string" && notesObj.utrNumber.trim()
    ? notesObj.utrNumber.trim()
    : (!isSyntheticId ? rawPaymentId : subscription.razorpaySubscriptionId ?? null)

  const amountPaid = typeof notesObj?.amountPaid === "number"
    ? notesObj.amountPaid
    : latestCharge?.amount
      ? Math.round(latestCharge.amount / 100)
      : null

  const currentStartAt = subscription.currentStartAt || subscription.createdAt
  const currentEndAt = subscription.currentEndAt || addPlanInterval(currentStartAt, subscription.planKey)

  const sent = await sendManualGrantConfirmationEmail({
    toEmail: subscription.user.email,
    toName: subscription.user.name,
    planLabel: planDef.label,
    currentStartAt,
    currentEndAt,
    paymentMethod,
    utrNumber,
    amountPaid,
    isResend: true,
  })

  if (!sent) {
    throw new InsightsSubscriptionApiError(500, "EMAIL_FAILED", "Failed to deliver confirmation email via email service. Check API key configuration.")
  }

  await prisma.insightsSubscriptionAuditLog.create({
    data: {
      subscriptionId: subscription.id,
      action: "CONFIRMATION_EMAIL_RESENT",
      metadata: {
        resentBy: params.resentByAdminEmail ?? "ADMIN",
        sentTo: subscription.user.email,
        resentAt: new Date().toISOString(),
      },
    },
  })

  return {
    success: true,
    email: subscription.user.email,
  }
}

export interface ExtendSubscriptionAccessParams {
  subscriptionId: string
  durationPreset?: "1_month" | "2_months" | "3_months" | "1_year" | "custom"
  customEndAt?: Date | string | null
  baseFrom?: "current_end" | "today"
  paymentMethod?: string | null
  utrNumber?: string | null
  amountPaid?: number | null
  adminNotes?: string | null
  extendedByAdminEmail?: string | null
  sendEmailNotification?: boolean
}

export async function extendSubscriptionAccess(
  params: ExtendSubscriptionAccessParams
): Promise<InsightsMembershipSummary> {
  const subscription = await prisma.insightsSubscription.findUnique({
    where: { id: params.subscriptionId },
    include: {
      user: true,
      charges: {
        orderBy: { createdAt: "desc" },
        take: 5,
      },
    },
  })

  if (!subscription) {
    throw new InsightsSubscriptionApiError(404, "NOT_FOUND", "Subscription record not found")
  }

  const now = new Date()
  let baseDate = now
  if (
    params.baseFrom !== "today" &&
    subscription.currentEndAt &&
    new Date(subscription.currentEndAt).getTime() > now.getTime()
  ) {
    baseDate = new Date(subscription.currentEndAt)
  }

  let newEndAt: Date
  if (params.durationPreset === "custom" && params.customEndAt) {
    newEndAt = new Date(params.customEndAt)
  } else if (params.durationPreset === "1_year") {
    newEndAt = new Date(baseDate)
    newEndAt.setFullYear(newEndAt.getFullYear() + 1)
  } else if (params.durationPreset === "2_months") {
    newEndAt = new Date(baseDate)
    newEndAt.setMonth(newEndAt.getMonth() + 2)
  } else if (params.durationPreset === "1_month") {
    newEndAt = new Date(baseDate)
    newEndAt.setMonth(newEndAt.getMonth() + 1)
  } else {
    newEndAt = new Date(baseDate)
    newEndAt.setMonth(newEndAt.getMonth() + 3)
  }

  if (isNaN(newEndAt.getTime())) {
    throw new InsightsSubscriptionApiError(400, "INVALID_DATE", "Invalid extension date calculated")
  }

  const durationPreset = params.durationPreset || "3_months"
  const amountInPaise =
    params.amountPaid !== undefined && params.amountPaid !== null
      ? Math.round(params.amountPaid * 100)
      : durationPreset === "1_year"
        ? 999900
        : (durationPreset === "2_months" || durationPreset === "1_month")
          ? 1
          : 210000

  const paymentRefId = params.utrNumber?.trim()
    ? (params.utrNumber.trim().startsWith("NEFT_") ||
       params.utrNumber.trim().startsWith("UPI_") ||
       params.utrNumber.trim().startsWith("MANUAL_")
        ? params.utrNumber.trim()
        : `UPI_${params.utrNumber.trim()}`)
    : `MANUAL_EXT_${Date.now()}`

  const paymentMethod = (params.paymentMethod || "UPI_DIRECT").trim().toUpperCase()

  const updatedSubscription = await prisma.$transaction(
    async (tx) => {
      await acquireLock(tx, `insights-subscription:extend-access:${subscription.id}`)

      const existingNotes = (subscription.notes && typeof subscription.notes === "object" && !Array.isArray(subscription.notes))
        ? (subscription.notes as Record<string, unknown>)
        : {}

      const previousHistory = Array.isArray(existingNotes.extensionHistory)
        ? (existingNotes.extensionHistory as Array<Record<string, unknown>>)
        : []

      const extensionRecord = {
        extendedAt: now.toISOString(),
        extendedBy: params.extendedByAdminEmail ?? "ADMIN",
        durationPreset,
        previousEndAt: subscription.currentEndAt ? new Date(subscription.currentEndAt).toISOString() : null,
        newEndAt: newEndAt.toISOString(),
        paymentMethod,
        utrNumber: params.utrNumber?.trim() || null,
        amountPaid: params.amountPaid ?? null,
        adminNotes: params.adminNotes?.trim() || null,
      }

      const updatedNotes = {
        ...existingNotes,
        paymentMethod,
        utrNumber: params.utrNumber?.trim() || (existingNotes.utrNumber as string | null) || null,
        amountPaid: params.amountPaid ?? (existingNotes.amountPaid as number | null) ?? null,
        adminNotes: params.adminNotes?.trim() || (existingNotes.adminNotes as string | null) || null,
        lastExtendedAt: now.toISOString(),
        lastExtendedBy: params.extendedByAdminEmail ?? "ADMIN",
        extensionHistory: [...previousHistory, extensionRecord],
      }

      await tx.insightsSubscription.update({
        where: { id: subscription.id },
        data: {
          status: InsightsSubscriptionStatus.ACTIVE,
          currentEndAt: newEndAt,
          endedAt: null,
          paidCount: (subscription.paidCount ?? 0) + 1,
          notes: updatedNotes as unknown as Prisma.InputJsonValue,
        },
      })

      // Create captured charge record for this offline payment extension
      await tx.insightsSubscriptionCharge.create({
        data: {
          subscriptionId: subscription.id,
          razorpayPaymentId: paymentRefId,
          amount: Math.max(1, amountInPaise),
          currency: CURRENCY,
          status: InsightsSubscriptionChargeStatus.CAPTURED,
          chargedAt: now,
        },
      })

      // Create audit log
      await logSubscriptionAudit(tx, subscription.id, "SUBSCRIPTION_ACCESS_EXTENDED", {
        extendedBy: params.extendedByAdminEmail ?? "ADMIN",
        email: subscription.user.email,
        durationPreset,
        previousEndAt: subscription.currentEndAt,
        newEndAt,
        paymentMethod,
        utrNumber: params.utrNumber ?? null,
        amountPaid: params.amountPaid ?? null,
        adminNotes: params.adminNotes ?? null,
      })

      return tx.insightsSubscription.findUniqueOrThrow({
        where: { id: subscription.id },
        include: {
          charges: {
            orderBy: { createdAt: "desc" },
            take: 5,
          },
        },
      })
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 15000,
      timeout: 30000,
    }
  )

  // Send confirmation email if requested
  if (params.sendEmailNotification !== false && subscription.user.email) {
    const planSlug: InsightsPlanSlug =
      subscription.planKey === InsightsPlanKey.YEARLY ? "yearly" : "three_monthly"
    const planDef = getInsightsSubscriptionPlanDefinition(planSlug)

    sendManualGrantConfirmationEmail({
      toEmail: subscription.user.email,
      toName: subscription.user.name,
      planLabel: planDef.label,
      currentStartAt: subscription.currentStartAt || now,
      currentEndAt: newEndAt,
      paymentMethod,
      utrNumber: params.utrNumber?.trim() || null,
      amountPaid: params.amountPaid ?? null,
      isRenewal: true,
    }).catch((err) => {
      console.error("Failed to send access extension confirmation email:", err)
    })
  }

  // Automatically sync to Brevo active members list
  if (subscription.user.email) {
    addSubscriberToBrevoActiveList({
      email: subscription.user.email,
      name: subscription.user.name,
    }).catch((err) => {
      console.error("Failed to sync extended subscriber to Brevo active members list:", err)
    })
  }

  return serializeMembership(updatedSubscription)
}

export interface UpdateSubscriptionDetailsParams {
  subscriptionId: string
  paymentMethod?: string | null
  utrNumber?: string | null
  amountPaid?: number | null
  currentEndAt?: Date | string | null
  adminNotes?: string | null
  updatedByAdminEmail?: string | null
  resendEmail?: boolean
}

export async function updateSubscriptionDetails(
  params: UpdateSubscriptionDetailsParams
): Promise<InsightsMembershipSummary> {
  const subscription = await prisma.insightsSubscription.findUnique({
    where: { id: params.subscriptionId },
    include: {
      user: true,
      charges: {
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  })

  if (!subscription) {
    throw new InsightsSubscriptionApiError(404, "NOT_FOUND", "Subscription record not found")
  }

  const existingNotes = (subscription.notes && typeof subscription.notes === "object" && !Array.isArray(subscription.notes))
    ? (subscription.notes as Record<string, unknown>)
    : {}

  const updatedNotes: Prisma.InputJsonValue = {
    ...existingNotes,
    paymentMethod: params.paymentMethod !== undefined ? (params.paymentMethod?.trim().toUpperCase() || null) : (existingNotes.paymentMethod ?? null),
    utrNumber: params.utrNumber !== undefined ? (params.utrNumber?.trim() || null) : (existingNotes.utrNumber ?? null),
    amountPaid: params.amountPaid !== undefined ? (params.amountPaid ?? null) : (existingNotes.amountPaid ?? null),
    adminNotes: params.adminNotes !== undefined ? (params.adminNotes?.trim() || null) : (existingNotes.adminNotes ?? null),
    lastEditedAt: new Date().toISOString(),
    lastEditedBy: params.updatedByAdminEmail ?? "ADMIN",
  }

  let newEndAt: Date | undefined = undefined
  if (params.currentEndAt) {
    const parsedDate = new Date(params.currentEndAt)
    if (!isNaN(parsedDate.getTime())) {
      newEndAt = parsedDate
    }
  }

  const updated = await prisma.$transaction(
    async (tx) => {
      await acquireLock(tx, `insights-subscription:update:${subscription.id}`)

      const updatedSub = await tx.insightsSubscription.update({
        where: { id: subscription.id },
        data: {
          notes: updatedNotes,
          ...(newEndAt ? { currentEndAt: newEndAt } : {}),
        },
      })

      // Update latest charge if present or create one if manual
      const latestCharge = subscription.charges[0]
      const amountInPaise = params.amountPaid
        ? Math.round(params.amountPaid * 100)
        : latestCharge?.amount ?? 0

      const utrRef = params.utrNumber?.trim()
        ? `NEFT_${params.utrNumber.trim()}`
        : latestCharge?.razorpayPaymentId ?? `MANUAL_${Date.now()}`

      if (latestCharge) {
        await tx.insightsSubscriptionCharge.update({
          where: { id: latestCharge.id },
          data: {
            amount: Math.max(1, amountInPaise),
            razorpayPaymentId: utrRef,
          },
        })
      } else if (params.amountPaid || params.utrNumber) {
        await tx.insightsSubscriptionCharge.create({
          data: {
            subscriptionId: subscription.id,
            razorpayPaymentId: utrRef,
            amount: Math.max(1, amountInPaise),
            currency: CURRENCY,
            status: InsightsSubscriptionChargeStatus.CAPTURED,
            chargedAt: subscription.currentStartAt || subscription.createdAt,
          },
        })
      }

      await logSubscriptionAudit(tx, subscription.id, "SUBSCRIPTION_DETAILS_UPDATED", {
        updatedBy: params.updatedByAdminEmail ?? "ADMIN",
        paymentMethod: params.paymentMethod ?? null,
        utrNumber: params.utrNumber ?? null,
        amountPaid: params.amountPaid ?? null,
        currentEndAt: newEndAt?.toISOString() ?? null,
        adminNotes: params.adminNotes ?? null,
      })

      return tx.insightsSubscription.findUniqueOrThrow({
        where: { id: subscription.id },
        include: {
          charges: {
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
      })
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 15000,
      timeout: 30000,
    }
  )

  if (params.resendEmail) {
    try {
      await resendSubscriptionConfirmationEmail({
        subscriptionId: subscription.id,
        resentByAdminEmail: params.updatedByAdminEmail,
      })
    } catch (err) {
      console.error("Failed to resend confirmation email after update:", err)
    }
  }

  return serializeMembership(updated)
}

export interface ActiveSubscriberInfo {
  id: string
  email: string
  name: string | null
}

export async function getEligibleSubscribersWithActiveTenure(): Promise<ActiveSubscriberInfo[]> {
  const subscriptions = await prisma.insightsSubscription.findMany({
    where: {
      status: {
        in: [
          InsightsSubscriptionStatus.ACTIVE,
          InsightsSubscriptionStatus.CANCEL_REQUESTED,
          InsightsSubscriptionStatus.AUTHENTICATED,
          InsightsSubscriptionStatus.CREATED,
          InsightsSubscriptionStatus.CANCELLED,
          InsightsSubscriptionStatus.PENDING,
          InsightsSubscriptionStatus.PAUSED,
        ],
      },
      user: {
        email: {
          not: null,
        },
      },
    },
    select: {
      userId: true,
      planKey: true,
      status: true,
      currentStartAt: true,
      currentEndAt: true,
      updatedAt: true,
      paidCount: true,
      user: {
        select: {
          id: true,
          email: true,
          name: true,
        },
      },
      charges: {
        where: {
          status: InsightsSubscriptionChargeStatus.CAPTURED,
        },
        orderBy: {
          createdAt: "desc",
        },
        select: {
          id: true,
          status: true,
          chargedAt: true,
          createdAt: true,
        },
      },
    },
    orderBy: {
      updatedAt: "desc",
    },
  })

  const now = Date.now()
  const eligibleUsersMap = new Map<string, ActiveSubscriberInfo>()

  for (const subscription of subscriptions) {
    if (!subscription.user?.email) continue
    if (eligibleUsersMap.has(subscription.user.id)) continue

    let hasAccess = false

    if (subscription.status === InsightsSubscriptionStatus.CREATED) {
      if (subscription.charges.length > 0) {
        hasAccess = true
      }
    } else if (subscription.status === InsightsSubscriptionStatus.PENDING) {
      if (isPendingWithinGracePeriod(subscription, now)) {
        hasAccess = true
      }
    } else if (
      subscription.status === InsightsSubscriptionStatus.ACTIVE ||
      subscription.status === InsightsSubscriptionStatus.CANCEL_REQUESTED ||
      subscription.status === InsightsSubscriptionStatus.AUTHENTICATED ||
      subscription.status === InsightsSubscriptionStatus.CANCELLED ||
      subscription.status === InsightsSubscriptionStatus.PAUSED
    ) {
      if (subscription.status === InsightsSubscriptionStatus.AUTHENTICATED) {
        hasAccess = true
      } else {
        const hasCapturedCharge =
          subscription.charges.length > 0 || (subscription.paidCount ?? 0) > 0

        const isTerminalOrPaused =
          subscription.status === InsightsSubscriptionStatus.CANCELLED ||
          subscription.status === InsightsSubscriptionStatus.PAUSED

        if (!isTerminalOrPaused || hasCapturedCharge) {
          const effectiveEndAt = getEffectiveEndAt(subscription)
          if (!effectiveEndAt || effectiveEndAt.getTime() > now) {
            hasAccess = true
          }
        }
      }
    }

    if (hasAccess) {
      eligibleUsersMap.set(subscription.user.id, {
        id: subscription.user.id,
        email: subscription.user.email,
        name: subscription.user.name,
      })
    }
  }

  return Array.from(eligibleUsersMap.values())
}

export async function addSecondaryEmailForUser(params: {
  userId: string
  secondaryEmail: string
}) {
  const normalizedEmail = params.secondaryEmail.trim().toLowerCase()
  if (!normalizedEmail || !normalizedEmail.includes("@")) {
    throw new InsightsSubscriptionApiError(400, "INVALID_EMAIL", "A valid email address is required")
  }

  const primaryUser = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { id: true, email: true },
  })

  if (!primaryUser) {
    throw new InsightsSubscriptionApiError(404, "USER_NOT_FOUND", "User not found")
  }

  if (primaryUser.email?.toLowerCase() === normalizedEmail) {
    throw new InsightsSubscriptionApiError(
      400,
      "EMAIL_ALREADY_PRIMARY",
      "This email is already the primary email for this user"
    )
  }

  // Check if email is already taken by another primary user
  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  })

  if (existingUser && existingUser.id !== params.userId) {
    // If the account exists, check if it's already linked
    const existingSecondary = await prisma.userSecondaryEmail.findUnique({
      where: { email: normalizedEmail },
    })

    if (existingSecondary) {
      if (existingSecondary.userId === params.userId) {
        return existingSecondary
      }
      throw new InsightsSubscriptionApiError(
        400,
        "EMAIL_ALREADY_LINKED",
        "This email is already granted access under another user"
      )
    }
  }

  return prisma.userSecondaryEmail.create({
    data: {
      userId: params.userId,
      email: normalizedEmail,
    },
  })
}

export async function removeSecondaryEmail(params: {
  id?: string
  email?: string
  userId?: string
}) {
  if (params.id) {
    return prisma.userSecondaryEmail.delete({
      where: { id: params.id },
    })
  }

  if (params.email) {
    const normalized = params.email.trim().toLowerCase()
    return prisma.userSecondaryEmail.delete({
      where: { email: normalized },
    })
  }

  throw new InsightsSubscriptionApiError(400, "INVALID_PAYLOAD", "Email or ID is required")
}

export async function getSecondaryEmailsForUser(userId: string) {
  return prisma.userSecondaryEmail.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  })
}

export function normalizePhoneFormat(phone: unknown): string | null {
  if (phone === null || phone === undefined) return null
  const trimmed = String(phone).trim()
  if (!trimmed) return null
  const digits = trimmed.replace(/[^0-9]/g, "")
  if (digits.length === 10) {
    return `+91${digits}`
  }
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+${digits}`
  }
  if (trimmed.startsWith("+")) {
    return trimmed
  }
  return digits.length >= 10 ? `+91${digits.slice(-10)}` : trimmed
}

export async function syncSubscriptionFromRazorpay(subscriptionId: string) {
  ensureCheckoutConfigured()

  const localSubscription = await prisma.insightsSubscription.findUnique({
    where: { id: subscriptionId },
    include: {
      user: {
        select: { id: true, email: true, name: true, phone: true },
      },
      charges: true,
    },
  })

  if (!localSubscription) {
    throw new InsightsSubscriptionApiError(404, "SUBSCRIPTION_NOT_FOUND", "Insights subscription not found")
  }

  if (!localSubscription.razorpaySubscriptionId) {
    throw new InsightsSubscriptionApiError(
      400,
      "MANUAL_SUBSCRIPTION",
      "This is a manual offline subscription and cannot be synced from Razorpay"
    )
  }

  const client = getRazorpayClientOrThrow()
  const providerSubscription = await client.subscriptions.fetch(localSubscription.razorpaySubscriptionId)
  if (!providerSubscription) {
    throw new InsightsSubscriptionApiError(
      404,
      "PROVIDER_SUBSCRIPTION_NOT_FOUND",
      "Subscription not found in Razorpay"
    )
  }

  const providerEntity = normalizeProviderSubscriptionEntity(providerSubscription)

  // Fetch all invoices for this subscription
  const invoicesResult = await client.invoices.all({
    subscription_id: localSubscription.razorpaySubscriptionId,
  })
  const invoices = ((invoicesResult as any)?.items || invoicesResult || []) as Array<any>

  let newlySyncedCharges = 0

  // Attempt to recover user phone if currently missing
  let recoveredPhone: string | null = null
  if (!localSubscription.user.phone) {
    if ((providerSubscription as any).customer_contact) {
      recoveredPhone = normalizePhoneFormat((providerSubscription as any).customer_contact)
    } else if (providerSubscription.customer_id) {
      try {
        const cust = await client.customers.fetch(providerSubscription.customer_id)
        if (cust?.contact) {
          recoveredPhone = normalizePhoneFormat(cust.contact)
        }
      } catch (e) {}
    }

    if (!recoveredPhone && invoices.length > 0) {
      for (const inv of invoices) {
        if (inv.payment_id) {
          try {
            const pay = await client.payments.fetch(inv.payment_id)
            if (pay?.contact) {
              recoveredPhone = normalizePhoneFormat(pay.contact)
              break
            }
          } catch (e) {}
        }
      }
    }

    if (!recoveredPhone && localSubscription.user.email) {
      try {
        const reg = await prisma.registration.findFirst({
          where: {
            email: { equals: localSubscription.user.email, mode: "insensitive" },
            phone: { not: null },
          },
          select: { phone: true },
        })
        if (reg?.phone) {
          recoveredPhone = normalizePhoneFormat(reg.phone)
        }
      } catch (e) {}
    }
  }

  await prisma.$transaction(
    async (tx) => {
      await acquireLock(tx, `insights-subscription:sync:${localSubscription.id}`)

      if (recoveredPhone && !localSubscription.user.phone) {
        await tx.user.update({
          where: { id: localSubscription.user.id },
          data: { phone: recoveredPhone },
        })
      }

      for (const inv of invoices) {
        if (!inv.payment_id) continue

        const status =
          inv.status === "paid"
            ? InsightsSubscriptionChargeStatus.CAPTURED
            : inv.status === "cancelled" || inv.status === "expired"
              ? InsightsSubscriptionChargeStatus.FAILED
              : InsightsSubscriptionChargeStatus.CREATED

        const chargedAt = inv.paid_at
          ? new Date(inv.paid_at * 1000)
          : inv.issued_at
            ? new Date(inv.issued_at * 1000)
            : new Date()

        const chargeAmount = inv.amount_paid || inv.amount || 0

        const existingCharge = await tx.insightsSubscriptionCharge.findFirst({
          where: {
            OR: [
              { razorpayPaymentId: inv.payment_id },
              { razorpayInvoiceId: inv.id },
            ],
          },
        })

        if (!existingCharge) {
          await tx.insightsSubscriptionCharge.create({
            data: {
              subscriptionId: localSubscription.id,
              razorpayPaymentId: inv.payment_id,
              razorpayInvoiceId: inv.id,
              amount: chargeAmount,
              currency: inv.currency || "INR",
              status,
              chargedAt,
            },
          })
          newlySyncedCharges++
        } else {
          await tx.insightsSubscriptionCharge.update({
            where: { id: existingCharge.id },
            data: {
              razorpayPaymentId: inv.payment_id,
              razorpayInvoiceId: inv.id,
              amount: chargeAmount,
              currency: inv.currency || "INR",
              status,
              chargedAt,
            },
          })
        }
      }

      // Re-query captured charges count
      const capturedChargesCount = await tx.insightsSubscriptionCharge.count({
        where: {
          subscriptionId: localSubscription.id,
          status: InsightsSubscriptionChargeStatus.CAPTURED,
        },
      })

      const finalPaidCount = Math.max(providerEntity.paidCount || 0, capturedChargesCount)

      const cancelAtCycleEnd =
        localSubscription.cancelAtCycleEnd ||
        localSubscription.status === InsightsSubscriptionStatus.CANCEL_REQUESTED

      let mappedStatus = mapProviderStatusToLocal(providerEntity.status, cancelAtCycleEnd)

      const terminalStatus =
        mappedStatus === InsightsSubscriptionStatus.CANCELLED ||
        mappedStatus === InsightsSubscriptionStatus.COMPLETED ||
        mappedStatus === InsightsSubscriptionStatus.EXPIRED

      let currentStartAt = providerEntity.currentStartAt ?? localSubscription.currentStartAt ?? null
      const calculatedEndAt =
        currentStartAt && localSubscription.planKey
          ? addPlanInterval(currentStartAt, localSubscription.planKey)
          : null
      let currentEndAt = providerEntity.currentEndAt ?? localSubscription.currentEndAt ?? calculatedEndAt
      if (
        localSubscription.currentEndAt &&
        currentEndAt &&
        localSubscription.currentEndAt.getTime() > currentEndAt.getTime()
      ) {
        currentEndAt = localSubscription.currentEndAt
      }

      if (terminalStatus && localSubscription.startAt && localSubscription.planKey) {
        const expectedPaidEnd = new Date(localSubscription.startAt)
        for (let i = 0; i < finalPaidCount; i++) {
          const next = addPlanInterval(expectedPaidEnd, localSubscription.planKey)
          expectedPaidEnd.setTime(next.getTime())
        }
        if (currentEndAt && currentEndAt.getTime() > expectedPaidEnd.getTime()) {
          currentStartAt = localSubscription.startAt
          currentEndAt = expectedPaidEnd
        }
      } else if (
        currentEndAt &&
        currentStartAt &&
        currentEndAt.getTime() <= currentStartAt.getTime() &&
        calculatedEndAt
      ) {
        currentEndAt = calculatedEndAt
      }

      if (
        (mappedStatus === InsightsSubscriptionStatus.PENDING ||
          mappedStatus === InsightsSubscriptionStatus.PAUSED) &&
        finalPaidCount > 0 &&
        currentEndAt &&
        currentEndAt.getTime() > Date.now()
      ) {
        mappedStatus = InsightsSubscriptionStatus.ACTIVE
      }

      await tx.insightsSubscription.update({
        where: { id: localSubscription.id },
        data: {
          status: mappedStatus,
          currentStartAt,
          currentEndAt,
          chargeAt: providerEntity.chargeAt,
          startAt: providerEntity.startAt ?? localSubscription.startAt,
          endedAt: providerEntity.endedAt,
          cancelledAt:
            mappedStatus === InsightsSubscriptionStatus.CANCELLED
              ? providerEntity.cancelledAt ?? new Date()
              : terminalStatus
                ? providerEntity.endedAt
                : null,
          quantity: providerEntity.quantity,
          totalCount: providerEntity.totalCount,
          paidCount: finalPaidCount,
          remainingCount: providerEntity.remainingCount,
          lastWebhookAt: new Date(),
        },
      })

      await logSubscriptionAudit(tx, localSubscription.id, "ADMIN_RAZORPAY_SYNC", {
        razorpaySubscriptionId: localSubscription.razorpaySubscriptionId,
        providerStatus: providerEntity.status,
        mappedStatus,
        invoicesFound: invoices.length,
        newlySyncedCharges,
        paidCount: finalPaidCount,
      })
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 15000,
      timeout: 30000,
    }
  )

  const refreshed = await prisma.insightsSubscription.findUniqueOrThrow({
    where: { id: localSubscription.id },
    include: {
      charges: {
        orderBy: { createdAt: "desc" },
      },
      auditLogs: {
        orderBy: { createdAt: "desc" },
        take: 5,
      },
    },
  })

  return {
    subscription: refreshed,
    invoicesCount: invoices.length,
    newlySyncedCharges,
    userPhone: recoveredPhone || localSubscription.user.phone || null,
  }
}

export async function syncAllSubscriptionsFromRazorpay() {
  ensureCheckoutConfigured()

  const subscriptions = await prisma.insightsSubscription.findMany({
    where: {
      razorpaySubscriptionId: { not: null },
      source: { not: "manual_neft" },
    },
    select: {
      id: true,
      razorpaySubscriptionId: true,
      user: { select: { email: true } },
    },
    orderBy: { updatedAt: "desc" },
  })

  let successCount = 0
  let totalNewCharges = 0
  const errors: Array<{ subscriptionId: string; email: string | null; error: string }> = []

  for (const sub of subscriptions) {
    try {
      const result = await syncSubscriptionFromRazorpay(sub.id)
      successCount++
      totalNewCharges += result.newlySyncedCharges
    } catch (err) {
      errors.push({
        subscriptionId: sub.id,
        email: sub.user.email,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  return {
    totalSubscriptions: subscriptions.length,
    successCount,
    totalNewCharges,
    errors,
  }
}

export interface BackfillSubscriberPhonesResult {
  totalSubscribers: number
  alreadyHadPhone: number
  matchedFromRegistrations: number
  fetchedFromRazorpay: number
  totalUpdated: number
  stillMissingPhone: number
}

export async function backfillSubscriberPhoneNumbers(): Promise<BackfillSubscriberPhonesResult> {
  const subscriberUsers = await prisma.user.findMany({
    where: {
      insightsSubscriptions: { some: {} },
    },
    select: {
      id: true,
      email: true,
      phone: true,
      insightsSubscriptions: {
        select: {
          id: true,
          status: true,
          razorpaySubscriptionId: true,
          charges: {
            where: { razorpayPaymentId: { not: null } },
            select: { razorpayPaymentId: true },
            take: 2,
          },
        },
        orderBy: { updatedAt: "desc" },
      },
    },
  })

  let alreadyHadPhone = 0
  let matchedFromRegistrations = 0
  let fetchedFromRazorpay = 0

  // 1. Pass 1: Local Registration table match
  const registrationsWithPhone = await prisma.registration.findMany({
    where: { phone: { not: null } },
    select: { email: true, phone: true },
  })

  const regMap = new Map<string, string>()
  for (const reg of registrationsWithPhone) {
    if (reg.email && reg.phone && reg.phone.trim().length >= 8) {
      const norm = normalizePhoneFormat(reg.phone)
      if (norm) {
        regMap.set(reg.email.toLowerCase().trim(), norm)
      }
    }
  }

  const usersNeedingRazorpay: typeof subscriberUsers = []

  for (const user of subscriberUsers) {
    if (user.phone) {
      alreadyHadPhone++
      continue
    }

    const emailKey = user.email?.toLowerCase().trim()
    if (emailKey && regMap.has(emailKey)) {
      const phoneFromReg = regMap.get(emailKey)!
      try {
        await prisma.user.update({
          where: { id: user.id },
          data: { phone: phoneFromReg },
        })
        user.phone = phoneFromReg
        matchedFromRegistrations++
      } catch (err) {
        console.error(`Failed to update phone from registration for ${user.email}:`, err)
      }
    } else {
      usersNeedingRazorpay.push(user)
    }
  }

  // 2. Pass 2: Razorpay API lookup
  if (usersNeedingRazorpay.length > 0) {
    let client: any = null
    try {
      client = getRazorpayClientOrThrow()
    } catch (e) {
      console.warn("Razorpay client not configured for phone backfill:", e)
    }

    if (client) {
      // Prioritize users with charges or active/halted/cancelled subscriptions
      usersNeedingRazorpay.sort((a, b) => {
        const aHasCharges = a.insightsSubscriptions.some((s) => s.charges.length > 0)
        const bHasCharges = b.insightsSubscriptions.some((s) => s.charges.length > 0)
        if (aHasCharges && !bHasCharges) return -1
        if (!aHasCharges && bHasCharges) return 1
        return 0
      })

      for (const user of usersNeedingRazorpay) {
        let foundPhone: string | null = null

        for (const sub of user.insightsSubscriptions) {
          if (foundPhone) break

          // Try charge payment
          for (const charge of sub.charges) {
            if (charge.razorpayPaymentId) {
              try {
                const payment = await client.payments.fetch(charge.razorpayPaymentId)
                if (payment?.contact && payment.contact.trim().length >= 8) {
                  foundPhone = normalizePhoneFormat(payment.contact)
                  break
                }
              } catch (err) {
                // continue
              }
            }
          }

          // Try subscription entity
          if (!foundPhone && sub.razorpaySubscriptionId) {
            try {
              const rSub = await client.subscriptions.fetch(sub.razorpaySubscriptionId)
              if (rSub?.customer_contact && rSub.customer_contact.trim().length >= 8) {
                foundPhone = normalizePhoneFormat(rSub.customer_contact)
              } else if (rSub?.customer_id) {
                try {
                  const cust = await client.customers.fetch(rSub.customer_id)
                  if (cust?.contact && cust.contact.trim().length >= 8) {
                    foundPhone = normalizePhoneFormat(cust.contact)
                  }
                } catch (e) {}
              }

              // Try invoices if still not found
              if (!foundPhone) {
                try {
                  const invResult = await client.invoices.all({ subscription_id: sub.razorpaySubscriptionId })
                  const invoices = ((invResult as any)?.items || invResult || []) as Array<any>
                  for (const inv of invoices) {
                    if (inv.payment_id) {
                      try {
                        const pay = await client.payments.fetch(inv.payment_id)
                        if (pay?.contact && pay.contact.trim().length >= 8) {
                          foundPhone = normalizePhoneFormat(pay.contact)
                          break
                        }
                      } catch (e) {}
                    }
                  }
                } catch (e) {}
              }
            } catch (err) {
              // ignore
            }
          }
        }

        if (foundPhone) {
          try {
            await prisma.user.update({
              where: { id: user.id },
              data: { phone: foundPhone },
            })
            user.phone = foundPhone
            fetchedFromRazorpay++
          } catch (err) {
            console.error(`Failed to update phone from Razorpay for ${user.email}:`, err)
          }
        }

        // Controlled delay to respect Razorpay rate limits
        await new Promise((resolve) => setTimeout(resolve, 40))
      }
    }
  }

  const totalUpdated = matchedFromRegistrations + fetchedFromRazorpay
  const stillMissingPhone = Math.max(0, subscriberUsers.length - alreadyHadPhone - totalUpdated)

  return {
    totalSubscribers: subscriberUsers.length,
    alreadyHadPhone,
    matchedFromRegistrations,
    fetchedFromRazorpay,
    totalUpdated,
    stillMissingPhone,
  }
}

function isManualSubscriptionRecord(sub: {
  source: string | null
  razorpayPlanId: string
  razorpaySubscriptionId: string | null
}): boolean {
  return (
    sub.source === "manual_neft" ||
    sub.razorpayPlanId === "MANUAL_GRANT" ||
    !sub.razorpaySubscriptionId
  )
}

function mergeSubscriptionNotes(
  existing: Prisma.JsonValue | null | undefined,
  patch: Record<string, unknown>
): Prisma.InputJsonValue {
  const base =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? { ...(existing as Record<string, unknown>) }
      : {}
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) {
      delete base[k]
    } else {
      base[k] = v
    }
  }
  return base as Prisma.InputJsonValue
}

export interface AdminPauseOverview {
  pauseState: {
    isPaused: boolean
    pausedAt: string | null
    resumedAt: string | null
  }
  counts: {
    activeRazorpay: number
    authenticatedRazorpay: number
    cancelRequested: number
    pausedByAdmin: number
    pausedOther: number
    manualActive: number
  }
}

export async function getAdminSubscriptionPauseOverview(): Promise<AdminPauseOverview> {
  const [pauseState, subs] = await Promise.all([
    getSubscriptionPauseState(),
    prisma.insightsSubscription.findMany({
      where: {
        status: {
          in: [
            InsightsSubscriptionStatus.ACTIVE,
            InsightsSubscriptionStatus.AUTHENTICATED,
            InsightsSubscriptionStatus.CANCEL_REQUESTED,
            InsightsSubscriptionStatus.PAUSED,
          ],
        },
      },
      select: {
        id: true,
        status: true,
        source: true,
        razorpayPlanId: true,
        razorpaySubscriptionId: true,
        notes: true,
      },
    }),
  ])

  let activeRazorpay = 0
  let authenticatedRazorpay = 0
  let cancelRequested = 0
  let pausedByAdmin = 0
  let pausedOther = 0
  let manualActive = 0

  for (const sub of subs) {
    const isManual = isManualSubscriptionRecord(sub)
    if (sub.status === InsightsSubscriptionStatus.ACTIVE) {
      if (isManual) {
        manualActive++
      } else {
        activeRazorpay++
      }
    } else if (sub.status === InsightsSubscriptionStatus.AUTHENTICATED) {
      authenticatedRazorpay++
    } else if (sub.status === InsightsSubscriptionStatus.CANCEL_REQUESTED) {
      cancelRequested++
    } else if (sub.status === InsightsSubscriptionStatus.PAUSED) {
      if (isAdminBatchPausedSub(sub.notes)) {
        pausedByAdmin++
      } else {
        pausedOther++
      }
    }
  }

  return {
    pauseState: {
      isPaused: pauseState.isPaused,
      pausedAt: pauseState.pausedAt ? pauseState.pausedAt.toISOString() : null,
      resumedAt: pauseState.resumedAt ? pauseState.resumedAt.toISOString() : null,
    },
    counts: {
      activeRazorpay,
      authenticatedRazorpay,
      cancelRequested,
      pausedByAdmin,
      pausedOther,
      manualActive,
    },
  }
}

export interface AdminBatchPauseResult {
  pauseState: {
    isPaused: boolean
    pausedAt: string | null
    resumedAt: string | null
  }
  pausedRazorpay: number
  alreadyPaused: number
  preservedManual: number
  skippedAuthenticated: number
  skippedCancelRequested: number
  failed: Array<{
    id: string
    email: string | null
    razorpaySubscriptionId: string | null
    error: string
  }>
}

/**
 * Enables global SEBI/admin pause mode and pauses all ACTIVE Razorpay subscriptions
 * via Razorpay's native pause API so autopay mandates are preserved for future relaunch.
 */
async function runInBatches<T>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<void>,
  delayBetweenBatchesMs = 100
): Promise<void> {
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize)
    await Promise.all(chunk.map((item) => worker(item)))
    if (delayBetweenBatchesMs > 0 && i + batchSize < items.length) {
      await new Promise((resolve) => setTimeout(resolve, delayBetweenBatchesMs))
    }
  }
}

export async function pauseAllSubscriptionsForAdmin(): Promise<AdminBatchPauseResult> {
  const now = new Date()
  const updatedPauseState = await setSubscriptionPauseMode(true, now)
  const client = getRazorpayClientOrThrow()

  const candidates = await prisma.insightsSubscription.findMany({
    where: {
      status: {
        in: [
          InsightsSubscriptionStatus.ACTIVE,
          InsightsSubscriptionStatus.AUTHENTICATED,
          InsightsSubscriptionStatus.CANCEL_REQUESTED,
          InsightsSubscriptionStatus.PAUSED,
        ],
      },
    },
    include: {
      user: {
        select: { email: true },
      },
    },
  })

  let pausedRazorpay = 0
  let alreadyPaused = 0
  let preservedManual = 0
  let skippedAuthenticated = 0
  let skippedCancelRequested = 0
  const failed: AdminBatchPauseResult["failed"] = []

  await runInBatches(candidates, 10, async (sub) => {
    if (sub.status === InsightsSubscriptionStatus.AUTHENTICATED) {
      skippedAuthenticated++
      return
    }

    if (sub.status === InsightsSubscriptionStatus.CANCEL_REQUESTED) {
      skippedCancelRequested++
      return
    }

    if (sub.status === InsightsSubscriptionStatus.PAUSED) {
      alreadyPaused++
      return
    }

    if (isManualSubscriptionRecord(sub)) {
      await prisma.insightsSubscription.update({
        where: { id: sub.id },
        data: {
          notes: mergeSubscriptionNotes(sub.notes, {
            pausedByAdminBatch: true,
            adminBatchPausedAt: now.toISOString(),
            prePauseStatus: sub.status,
            prePauseEndAt: sub.currentEndAt ? sub.currentEndAt.toISOString() : null,
          }),
        },
      })
      await prisma.insightsSubscriptionAuditLog.create({
        data: {
          subscriptionId: sub.id,
          action: "ADMIN_BATCH_PAUSE_MANUAL",
          metadata: { pausedAt: now.toISOString() },
        },
      })
      preservedManual++
      return
    }

    const rzpSubId = sub.razorpaySubscriptionId!
    try {
      // Verify live Razorpay state first: pausing an 'authenticated' sub on Razorpay cancels it!
      const liveSub = await client.subscriptions.fetch(rzpSubId)
      const liveStatus = (liveSub as unknown as { status?: string })?.status?.toLowerCase()

      if (liveStatus === "paused") {
        await prisma.insightsSubscription.update({
          where: { id: sub.id },
          data: {
            status: InsightsSubscriptionStatus.PAUSED,
            notes: mergeSubscriptionNotes(sub.notes, {
              pausedByAdminBatch: true,
              adminBatchPausedAt: now.toISOString(),
              prePauseStatus: sub.status,
              prePauseEndAt: sub.currentEndAt ? sub.currentEndAt.toISOString() : null,
            }),
          },
        })
        alreadyPaused++
        return
      }

      if (liveStatus !== "active") {
        if (liveStatus === "authenticated") {
          skippedAuthenticated++
        } else {
          failed.push({
            id: sub.id,
            email: sub.user.email,
            razorpaySubscriptionId: rzpSubId,
            error: `Skipped: Razorpay status is "${liveStatus ?? "unknown"}" (only active subscriptions can be paused)`,
          })
        }
        return
      }

      await client.subscriptions.pause(rzpSubId, { pause_at: "now" })

      await prisma.insightsSubscription.update({
        where: { id: sub.id },
        data: {
          status: InsightsSubscriptionStatus.PAUSED,
          notes: mergeSubscriptionNotes(sub.notes, {
            pausedByAdminBatch: true,
            adminBatchPausedAt: now.toISOString(),
            prePauseStatus: sub.status,
            prePauseEndAt: sub.currentEndAt ? sub.currentEndAt.toISOString() : null,
          }),
        },
      })

      await prisma.insightsSubscriptionAuditLog.create({
        data: {
          subscriptionId: sub.id,
          action: "ADMIN_BATCH_PAUSE",
          metadata: {
            razorpaySubscriptionId: rzpSubId,
            pausedAt: now.toISOString(),
          },
        },
      })

      pausedRazorpay++
    } catch (err) {
      const msg =
        (err as { error?: { description?: string }; message?: string })?.error?.description ||
        (err instanceof Error ? err.message : "Razorpay pause failed")
      failed.push({
        id: sub.id,
        email: sub.user.email,
        razorpaySubscriptionId: rzpSubId,
        error: msg,
      })
    }
  })

  return {
    pauseState: {
      isPaused: updatedPauseState.isPaused,
      pausedAt: updatedPauseState.pausedAt ? updatedPauseState.pausedAt.toISOString() : null,
      resumedAt: updatedPauseState.resumedAt ? updatedPauseState.resumedAt.toISOString() : null,
    },
    pausedRazorpay,
    alreadyPaused,
    preservedManual,
    skippedAuthenticated,
    skippedCancelRequested,
    failed,
  }
}

export interface AdminBatchResumeResult {
  pauseState: {
    isPaused: boolean
    pausedAt: string | null
    resumedAt: string | null
  }
  resumedRazorpay: number
  extendedManual: number
  failed: Array<{
    id: string
    email: string | null
    razorpaySubscriptionId: string | null
    error: string
  }>
}

/**
 * Resumes all admin-paused Razorpay subscriptions via Razorpay's resume API,
 * extends manual grants by the pause duration, and turns off global pause mode.
 */
export async function resumeAllSubscriptionsForAdmin(params?: {
  extendManualGrants?: boolean
}): Promise<AdminBatchResumeResult> {
  const now = new Date()
  const extendManualGrants = params?.extendManualGrants !== false
  const client = getRazorpayClientOrThrow()

  const candidates = await prisma.insightsSubscription.findMany({
    where: {
      status: {
        in: [InsightsSubscriptionStatus.PAUSED, InsightsSubscriptionStatus.ACTIVE],
      },
    },
    include: {
      user: {
        select: { email: true },
      },
    },
  })

  let resumedRazorpay = 0
  let extendedManual = 0
  const failed: AdminBatchResumeResult["failed"] = []

  await runInBatches(candidates, 10, async (sub) => {
    if (!isAdminBatchPausedSub(sub.notes)) {
      return
    }

    const notesObj =
      sub.notes && typeof sub.notes === "object" && !Array.isArray(sub.notes)
        ? (sub.notes as Record<string, unknown>)
        : {}

    if (isManualSubscriptionRecord(sub)) {
      const pausedAtStr = typeof notesObj.adminBatchPausedAt === "string" ? notesObj.adminBatchPausedAt : null
      const pausedAtDate = pausedAtStr ? new Date(pausedAtStr) : null
      const pauseDurationMs =
        pausedAtDate && !Number.isNaN(pausedAtDate.getTime())
          ? Math.max(0, now.getTime() - pausedAtDate.getTime())
          : 0

      let newEndAt = sub.currentEndAt
      if (extendManualGrants && pauseDurationMs > 0) {
        const baseEnd = sub.currentEndAt ?? pausedAtDate ?? now
        newEndAt = new Date(baseEnd.getTime() + pauseDurationMs)
      }

      await prisma.insightsSubscription.update({
        where: { id: sub.id },
        data: {
          currentEndAt: newEndAt,
          notes: mergeSubscriptionNotes(sub.notes, {
            pausedByAdminBatch: undefined,
            adminBatchResumedAt: now.toISOString(),
          }),
        },
      })

      await prisma.insightsSubscriptionAuditLog.create({
        data: {
          subscriptionId: sub.id,
          action: "ADMIN_BATCH_RESUME_MANUAL",
          metadata: {
            resumedAt: now.toISOString(),
            extendedTo: newEndAt ? newEndAt.toISOString() : null,
          },
        },
      })

      extendedManual++
      return
    }

    if (sub.status !== InsightsSubscriptionStatus.PAUSED || !sub.razorpaySubscriptionId) {
      return
    }

    const rzpSubId = sub.razorpaySubscriptionId
    try {
      const resumedEntity = await client.subscriptions.resume(rzpSubId, { resume_at: "now" })
      const normalized = normalizeProviderSubscriptionEntity(resumedEntity)

      await prisma.insightsSubscription.update({
        where: { id: sub.id },
        data: {
          status: InsightsSubscriptionStatus.ACTIVE,
          currentStartAt: normalized.currentStartAt ?? sub.currentStartAt,
          currentEndAt: normalized.currentEndAt ?? sub.currentEndAt,
          chargeAt: normalized.chargeAt ?? sub.chargeAt,
          notes: mergeSubscriptionNotes(sub.notes, {
            pausedByAdminBatch: undefined,
            adminBatchResumedAt: now.toISOString(),
          }),
        },
      })

      await prisma.insightsSubscriptionAuditLog.create({
        data: {
          subscriptionId: sub.id,
          action: "ADMIN_BATCH_RESUME",
          metadata: {
            razorpaySubscriptionId: rzpSubId,
            resumedAt: now.toISOString(),
            nextChargeAt: normalized.chargeAt ? normalized.chargeAt.toISOString() : null,
          },
        },
      })

      resumedRazorpay++
    } catch (err) {
      const rawMsg =
        (err as { error?: { description?: string }; message?: string })?.error?.description ||
        (err instanceof Error ? err.message : "Razorpay resume failed")
      const isUpiCustomerPaused = rawMsg.toLowerCase().includes("customer") || rawMsg.toLowerCase().includes("upi")
      failed.push({
        id: sub.id,
        email: sub.user.email,
        razorpaySubscriptionId: rzpSubId,
        error: isUpiCustomerPaused
          ? `${rawMsg} (Note: If customer paused UPI Autopay in their UPI app, only they can resume it or re-subscribe.)`
          : rawMsg,
      })
    }
  })

  const updatedPauseState = await setSubscriptionPauseMode(false, now)

  return {
    pauseState: {
      isPaused: updatedPauseState.isPaused,
      pausedAt: updatedPauseState.pausedAt ? updatedPauseState.pausedAt.toISOString() : null,
      resumedAt: updatedPauseState.resumedAt ? updatedPauseState.resumedAt.toISOString() : null,
    },
    resumedRazorpay,
    extendedManual,
    failed,
  }
}






