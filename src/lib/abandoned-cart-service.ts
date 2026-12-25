import { InsightsSubscriptionChargeStatus, InsightsSubscriptionStatus } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import {
  addContactToBrevoAbandonedList,
  removeContactFromBrevoAbandonedList,
} from "@/lib/brevo-crm-service"
import { sendAbandonedCartRecoveryEmail } from "@/lib/abandoned-cart-email"
import { userHasInsightsAccess } from "@/lib/insights-subscription-service"
import { isSubscriptionsPaused } from "@/lib/subscription-pause-config"

const ABANDONED_CART_GRACE_MINUTES = 15
const DEFAULT_LOOKBACK_DAYS = 7
const COOLDOWN_DAYS = 7

function getPlanLabel(planKey?: string | null): string {
  switch ((planKey || "").toUpperCase()) {
    case "YEARLY":
      return "Insights Annual Plan"
    case "THREE_MONTHLY":
      return "Insights Quarterly (3-Mo) Plan"
    case "MONTHLY":
      return "Insights Monthly Plan"
    default:
      return "Insights Membership"
  }
}

function getPlanPriceInr(planKey?: string | null): number {
  switch ((planKey || "").toUpperCase()) {
    case "YEARLY":
      return 9999
    case "THREE_MONTHLY":
      return 2100
    case "MONTHLY":
      return 349
    default:
      return 2100
  }
}

/**
 * Self-healing DDL check: creates abandoned_cart_logs table & indexes if missing.
 */
export async function ensureAbandonedCartTableExists(): Promise<void> {
  try {
    await prisma.$executeRawUnsafe(`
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
    `)
    await prisma.$executeRawUnsafe(
      `CREATE UNIQUE INDEX IF NOT EXISTS "abandoned_cart_logs_source_id_key" ON "abandoned_cart_logs"("source_id");`
    )
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "abandoned_cart_logs_user_id_idx" ON "abandoned_cart_logs"("user_id");`
    )
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "abandoned_cart_logs_user_email_idx" ON "abandoned_cart_logs"("user_email");`
    )
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "abandoned_cart_logs_email_status_idx" ON "abandoned_cart_logs"("email_status");`
    )
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "abandoned_cart_logs_abandoned_at_idx" ON "abandoned_cart_logs"("abandoned_at");`
    )
  } catch (err) {
    console.warn("[AbandonedCartService] Table check warning:", err)
  }
}

/**
 * Reconciles whether any logged abandoned-cart users have subsequently subscribed.
 */
export async function reconcileAbandonedCartConversions(): Promise<number> {
  await ensureAbandonedCartTableExists()

  const unsubscribedLogs = await prisma.abandonedCartLog.findMany({
    where: { subscribed: false },
    select: {
      id: true,
      userId: true,
      userEmail: true,
      emailStatus: true,
      brevoRemoved: true,
    },
  })

  let convertedCount = 0
  for (const log of unsubscribedLogs) {
    try {
      const hasAccess = await userHasInsightsAccess(log.userId)
      if (!hasAccess) continue

      const latestActiveSub = await prisma.insightsSubscription.findFirst({
        where: {
          userId: log.userId,
          status: InsightsSubscriptionStatus.ACTIVE,
        },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      })

      let brevoRemoved = log.brevoRemoved
      let removedFromBrevoAt: Date | undefined
      if (!brevoRemoved) {
        const removed = await removeContactFromBrevoAbandonedList({ email: log.userEmail })
        if (removed) {
          brevoRemoved = true
          removedFromBrevoAt = new Date()
        }
      }

      await prisma.abandonedCartLog.update({
        where: { id: log.id },
        data: {
          subscribed: true,
          convertedAt: latestActiveSub?.createdAt || new Date(),
          ...(log.emailStatus === "PENDING" ? { emailStatus: "SKIPPED_CONVERTED" } : {}),
          brevoRemoved,
          ...(removedFromBrevoAt ? { removedFromBrevoAt, inBrevoList: false } : {}),
        },
      })
      convertedCount += 1
    } catch (err) {
      console.warn(`[AbandonedCartService] Conversion reconcile failed for ${log.id}:`, err)
    }
  }

  return convertedCount
}

/**
 * Non-blocking hook called when a user activates/verifies an Insights subscription.
 * Marks any pending abandoned cart logs as converted and removes them from Brevo List 25.
 */
export async function markAbandonedCartConvertedForUser(params: {
  userId: string
  email?: string | null
}): Promise<void> {
  try {
    await ensureAbandonedCartTableExists()

    const normalizedEmail = params.email?.trim().toLowerCase()
    const matchingLogs = await prisma.abandonedCartLog.findMany({
      where: {
        OR: [
          { userId: params.userId },
          ...(normalizedEmail
            ? [{ userEmail: { equals: normalizedEmail, mode: "insensitive" as const } }]
            : []),
        ],
        subscribed: false,
      },
      select: {
        id: true,
        userEmail: true,
        emailStatus: true,
        brevoRemoved: true,
      },
    })

    if (matchingLogs.length === 0) return

    const now = new Date()
    for (const log of matchingLogs) {
      const removed = log.brevoRemoved
        ? true
        : await removeContactFromBrevoAbandonedList({ email: log.userEmail })

      await prisma.abandonedCartLog.update({
        where: { id: log.id },
        data: {
          subscribed: true,
          convertedAt: now,
          ...(log.emailStatus === "PENDING" ? { emailStatus: "SKIPPED_CONVERTED" } : {}),
          ...(removed
            ? { brevoRemoved: true, removedFromBrevoAt: now, inBrevoList: false }
            : {}),
        },
      })
    }
  } catch (err) {
    console.warn("[AbandonedCartService] Non-fatal conversion hook warning:", err)
  }
}

export interface AbandonedCartSweepResult {
  discoveredCount: number
  emailsSentCount: number
  emailsFailedCount: number
  skippedConvertedCount: number
  skippedCooldownCount: number
  brevoRemovedCount: number
  conversionsReconciledCount: number
}

/**
 * Foolproof recovery sweep:
 * 1. Discovers Insights subscriptions in CREATED/EXPIRED older than grace period (15 mins)
 *    with 0 captured charges and no active access, logs them & adds to Brevo List 25.
 * 2. Re-verifies live subscription status & cooldown before sending recovery email.
 * 3. Persists emailSentAt immediately, then removes contact from Brevo List 25.
 * 4. Retries any pending Brevo removals and reconciles post-email conversions.
 */
export async function runAbandonedCartRecoverySweep(options?: {
  graceMinutes?: number
  lookbackDays?: number
}): Promise<AbandonedCartSweepResult> {
  await ensureAbandonedCartTableExists()

  if (await isSubscriptionsPaused()) {
    return {
      conversionsReconciledCount: 0,
      discoveredCount: 0,
      emailsSentCount: 0,
      emailsFailedCount: 0,
      skippedConvertedCount: 0,
      skippedCooldownCount: 0,
      brevoRemovedCount: 0,
    }
  }

  const graceMinutes = options?.graceMinutes ?? ABANDONED_CART_GRACE_MINUTES
  const lookbackDays = options?.lookbackDays ?? DEFAULT_LOOKBACK_DAYS

  const now = new Date()
  const graceCutoff = new Date(now.getTime() - graceMinutes * 60 * 1000)
  const lookbackStart = new Date(now.getTime() - lookbackDays * 24 * 60 * 60 * 1000)
  const cooldownCutoff = new Date(now.getTime() - COOLDOWN_DAYS * 24 * 60 * 60 * 1000)

  let discoveredCount = 0
  let emailsSentCount = 0
  let emailsFailedCount = 0
  let skippedConvertedCount = 0
  let skippedCooldownCount = 0
  let brevoRemovedCount = 0

  // 1. Discover newly abandoned subscription checkouts
  const rawAbandonedSubs = await prisma.insightsSubscription.findMany({
    where: {
      createdAt: {
        gte: lookbackStart,
        lte: graceCutoff,
      },
      status: {
        in: [InsightsSubscriptionStatus.CREATED, InsightsSubscriptionStatus.EXPIRED],
      },
      charges: {
        none: { status: InsightsSubscriptionChargeStatus.CAPTURED },
      },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      userId: true,
      planKey: true,
      createdAt: true,
      notes: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
        },
      },
    },
  })

  // Deduplicate per userId in this sweep (take most recent attempt)
  const seenUserIds = new Set<string>()
  for (const sub of rawAbandonedSubs) {
    if (seenUserIds.has(sub.userId)) continue
    seenUserIds.add(sub.userId)

    const existingForSource = await prisma.abandonedCartLog.findUnique({
      where: { sourceId: sub.id },
      select: { id: true },
    })
    if (existingForSource) continue

    // Also check if we already logged another checkout for this same user within lookback
    const existingRecentForUser = await prisma.abandonedCartLog.findFirst({
      where: {
        userId: sub.userId,
        abandonedAt: { gte: cooldownCutoff },
      },
      select: { id: true },
    })
    if (existingRecentForUser) continue

    const hasAccess = await userHasInsightsAccess(sub.userId)
    if (hasAccess) continue

    const notesObj =
      sub.notes && typeof sub.notes === "object" && !Array.isArray(sub.notes)
        ? (sub.notes as Record<string, unknown>)
        : null

    const userEmail = ((notesObj?.userEmail as string) || sub.user?.email || "").trim().toLowerCase()
    if (!userEmail || !userEmail.includes("@")) continue

    const userName = ((notesObj?.userName as string) || sub.user?.name || "").trim() || null
    const userPhone = ((notesObj?.userPhone as string) || sub.user?.phone || "").trim() || null

    const addedToBrevo = await addContactToBrevoAbandonedList({
      email: userEmail,
      name: userName,
      phone: userPhone,
      attributes: {
        ABANDONED_PLAN: getPlanLabel(sub.planKey),
      },
    })

    await prisma.abandonedCartLog.create({
      data: {
        sourceType: "SUBSCRIPTION",
        sourceId: sub.id,
        userId: sub.userId,
        userEmail,
        userName,
        userPhone,
        planKey: sub.planKey,
        itemLabel: getPlanLabel(sub.planKey),
        amountInr: getPlanPriceInr(sub.planKey),
        abandonedAt: sub.createdAt,
        inBrevoList: addedToBrevo,
        addedToBrevoAt: addedToBrevo ? new Date() : null,
        emailStatus: "PENDING",
      },
    })

    discoveredCount += 1
  }

  // 2. Process PENDING abandoned carts ready for email dispatch
  const pendingLogs = await prisma.abandonedCartLog.findMany({
    where: {
      emailStatus: "PENDING",
      abandonedAt: { lte: graceCutoff },
    },
    orderBy: { abandonedAt: "asc" },
  })

  for (const log of pendingLogs) {
    // Live conversion check before sending
    const hasAccess = await userHasInsightsAccess(log.userId)
    if (hasAccess) {
      const removed = await removeContactFromBrevoAbandonedList({ email: log.userEmail })
      await prisma.abandonedCartLog.update({
        where: { id: log.id },
        data: {
          emailStatus: "SKIPPED_CONVERTED",
          subscribed: true,
          convertedAt: new Date(),
          ...(removed
            ? { brevoRemoved: true, removedFromBrevoAt: new Date(), inBrevoList: false }
            : {}),
        },
      })
      skippedConvertedCount += 1
      if (removed) brevoRemovedCount += 1
      continue
    }

    // Cooldown guard: never send duplicate email to same email within 7 days
    const recentSent = await prisma.abandonedCartLog.findFirst({
      where: {
        id: { not: log.id },
        userEmail: { equals: log.userEmail, mode: "insensitive" },
        emailStatus: "SENT",
        emailSentAt: { gte: cooldownCutoff },
      },
      select: { id: true },
    })

    if (recentSent) {
      const removed = await removeContactFromBrevoAbandonedList({ email: log.userEmail })
      await prisma.abandonedCartLog.update({
        where: { id: log.id },
        data: {
          emailStatus: "SKIPPED_COOLDOWN",
          ...(removed
            ? { brevoRemoved: true, removedFromBrevoAt: new Date(), inBrevoList: false }
            : {}),
        },
      })
      skippedCooldownCount += 1
      if (removed) brevoRemovedCount += 1
      continue
    }

    // Step A: Send transactional recovery email
    const emailResult = await sendAbandonedCartRecoveryEmail({
      email: log.userEmail,
      name: log.userName,
    })

    if (emailResult.success) {
      const sentAt = new Date()
      // Step B: Persist emailSentAt immediately so retries never duplicate emails
      await prisma.abandonedCartLog.update({
        where: { id: log.id },
        data: {
          emailStatus: "SENT",
          emailSentAt: sentAt,
          emailError: null,
        },
      })
      emailsSentCount += 1

      // Step C: Remove from Brevo List 25
      const removed = await removeContactFromBrevoAbandonedList({ email: log.userEmail })
      if (removed) {
        await prisma.abandonedCartLog.update({
          where: { id: log.id },
          data: {
            brevoRemoved: true,
            removedFromBrevoAt: new Date(),
            inBrevoList: false,
          },
        })
        brevoRemovedCount += 1
      }
    } else {
      await prisma.abandonedCartLog.update({
        where: { id: log.id },
        data: {
          emailStatus: "FAILED",
          emailError: emailResult.error || "Unknown email error",
        },
      })
      emailsFailedCount += 1
    }
  }

  // 3. Retry any incomplete Brevo List 25 removals for already-sent/skipped rows
  const pendingRemovals = await prisma.abandonedCartLog.findMany({
    where: {
      emailStatus: { in: ["SENT", "SKIPPED_CONVERTED", "SKIPPED_COOLDOWN"] },
      brevoRemoved: false,
    },
    select: { id: true, userEmail: true },
  })

  for (const row of pendingRemovals) {
    const removed = await removeContactFromBrevoAbandonedList({ email: row.userEmail })
    if (removed) {
      await prisma.abandonedCartLog.update({
        where: { id: row.id },
        data: {
          brevoRemoved: true,
          removedFromBrevoAt: new Date(),
          inBrevoList: false,
        },
      })
      brevoRemovedCount += 1
    }
  }

  // 4. Reconcile post-email conversions
  const conversionsReconciledCount = await reconcileAbandonedCartConversions()

  return {
    discoveredCount,
    emailsSentCount,
    emailsFailedCount,
    skippedConvertedCount,
    skippedCooldownCount,
    brevoRemovedCount,
    conversionsReconciledCount,
  }
}

/**
 * Manual admin retry for a single AbandonedCartLog row
 */
export async function retryAbandonedCartAction(
  id: string,
  action: "send_email" | "remove_brevo"
): Promise<{ success: boolean; message: string }> {
  await ensureAbandonedCartTableExists()

  const log = await prisma.abandonedCartLog.findUnique({ where: { id } })
  if (!log) {
    return { success: false, message: "Abandoned cart record not found" }
  }

  if (action === "remove_brevo") {
    const removed = await removeContactFromBrevoAbandonedList({ email: log.userEmail })
    if (!removed) {
      return { success: false, message: "Failed to remove contact from Brevo List 25" }
    }
    await prisma.abandonedCartLog.update({
      where: { id: log.id },
      data: {
        brevoRemoved: true,
        removedFromBrevoAt: new Date(),
        inBrevoList: false,
      },
    })
    return { success: true, message: "Removed from Brevo List 25" }
  }

  // action === "send_email"
  if (log.emailStatus === "SENT") {
    return { success: false, message: "Email was already sent for this record" }
  }

  const hasAccess = await userHasInsightsAccess(log.userId)
  if (hasAccess) {
    const removed = await removeContactFromBrevoAbandonedList({ email: log.userEmail })
    await prisma.abandonedCartLog.update({
      where: { id: log.id },
      data: {
        emailStatus: "SKIPPED_CONVERTED",
        subscribed: true,
        convertedAt: new Date(),
        ...(removed
          ? { brevoRemoved: true, removedFromBrevoAt: new Date(), inBrevoList: false }
          : {}),
      },
    })
    return { success: true, message: "User already subscribed! Marked as converted and cleaned up." }
  }

  const emailResult = await sendAbandonedCartRecoveryEmail({
    email: log.userEmail,
    name: log.userName,
  })

  if (!emailResult.success) {
    await prisma.abandonedCartLog.update({
      where: { id: log.id },
      data: {
        emailStatus: "FAILED",
        emailError: emailResult.error || "Email dispatch failed",
      },
    })
    return { success: false, message: emailResult.error || "Email dispatch failed" }
  }

  await prisma.abandonedCartLog.update({
    where: { id: log.id },
    data: {
      emailStatus: "SENT",
      emailSentAt: new Date(),
      emailError: null,
    },
  })

  const removed = await removeContactFromBrevoAbandonedList({ email: log.userEmail })
  if (removed) {
    await prisma.abandonedCartLog.update({
      where: { id: log.id },
      data: {
        brevoRemoved: true,
        removedFromBrevoAt: new Date(),
        inBrevoList: false,
      },
    })
  }

  return {
    success: true,
    message: removed
      ? "Email sent and contact removed from Brevo List 25"
      : "Email sent (Brevo List 25 removal pending retry)",
  }
}

/**
 * Fetches all AbandonedCartLog records + summary stats for the Admin UI
 */
export async function getAbandonedCartDashboardData() {
  await ensureAbandonedCartTableExists()
  await reconcileAbandonedCartConversions()

  const logs = await prisma.abandonedCartLog.findMany({
    orderBy: { abandonedAt: "desc" },
    take: 500,
  })

  const totalAbandoned = logs.length
  const emailsSent = logs.filter((l) => l.emailStatus === "SENT").length
  const brevoRemovedCount = logs.filter((l) => l.brevoRemoved).length
  const subscribedCount = logs.filter((l) => l.subscribed).length
  const recoveredRevenueInr = logs
    .filter((l) => l.subscribed)
    .reduce((sum, l) => sum + (l.amountInr || 0), 0)

  const conversionRatePct =
    emailsSent > 0 ? Number(((subscribedCount / emailsSent) * 100).toFixed(1)) : 0

  return {
    summary: {
      totalAbandoned,
      emailsSent,
      brevoRemovedCount,
      subscribedCount,
      recoveredRevenueInr,
      conversionRatePct,
    },
    logs,
  }
}
