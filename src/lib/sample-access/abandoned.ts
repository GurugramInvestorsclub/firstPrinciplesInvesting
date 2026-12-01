import { InsightsSubscriptionChargeStatus, InsightsSubscriptionStatus } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { userHasInsightsAccess } from "@/lib/insights-subscription-service"
import { normalizeEmail } from "./email"

export interface AbandonedCheckoutCandidate {
    userId: string
    name: string | null
    email: string
    phone: string | null
    abandonedAt: Date
    planKey: string
}

/**
 * Checks whether a single email (primary User.email or UserSecondaryEmail.email)
 * belongs to an abandoned Insights checkout (CREATED/EXPIRED with zero CAPTURED charges)
 * and does NOT currently have active Insights access.
 */
export async function isEmailEligibleAbandonedCheckout(rawEmail: string): Promise<boolean> {
    const email = normalizeEmail(rawEmail)
    if (!email) {
        return false
    }

    const [primaryUser, secondaryRecord] = await Promise.all([
        prisma.user.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
            select: { id: true },
        }),
        prisma.userSecondaryEmail.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
            select: { userId: true },
        }),
    ])

    const candidateUserIds = Array.from(
        new Set([primaryUser?.id, secondaryRecord?.userId].filter((id): id is string => Boolean(id)))
    )

    if (candidateUserIds.length === 0) {
        return false
    }

    for (const userId of candidateUserIds) {
        const [abandonedSub, capturedChargeCount, hasAccess] = await Promise.all([
            prisma.insightsSubscription.findFirst({
                where: {
                    userId,
                    status: {
                        in: [InsightsSubscriptionStatus.CREATED, InsightsSubscriptionStatus.EXPIRED],
                    },
                },
                select: { id: true },
            }),
            prisma.insightsSubscriptionCharge.count({
                where: {
                    subscription: { userId },
                    status: InsightsSubscriptionChargeStatus.CAPTURED,
                },
            }),
            userHasInsightsAccess(userId),
        ])

        if (abandonedSub && capturedChargeCount === 0 && !hasAccess) {
            return true
        }
    }

    return false
}

/**
 * Returns users who started an Insights checkout in [from, to], ended in CREATED/EXPIRED
 * with zero captured charges, have no current Insights access, and haven't already
 * received a personal sample link for the target postSlug.
 */
export async function findAbandonedCheckoutUsers(params: {
    from?: Date
    to?: Date
    postSlug?: string
}): Promise<AbandonedCheckoutCandidate[]> {
    const subs = await prisma.insightsSubscription.findMany({
        where: {
            status: {
                in: [InsightsSubscriptionStatus.CREATED, InsightsSubscriptionStatus.EXPIRED],
            },
            ...(params.from || params.to
                ? {
                      createdAt: {
                          ...(params.from ? { gte: params.from } : {}),
                          ...(params.to ? { lte: params.to } : {}),
                      },
                  }
                : {}),
        },
        orderBy: { createdAt: "desc" },
        select: {
            userId: true,
            planKey: true,
            createdAt: true,
            user: {
                select: {
                    id: true,
                    name: true,
                    email: true,
                    phone: true,
                },
            },
            charges: {
                where: { status: InsightsSubscriptionChargeStatus.CAPTURED },
                select: { id: true },
                take: 1,
            },
        },
    })

    // Deduplicate by userId (keep most recent abandoned checkout)
    const byUser = new Map<string, typeof subs[number]>()
    for (const sub of subs) {
        if (!sub.user?.email || sub.charges.length > 0) continue
        if (!byUser.has(sub.userId)) {
            byUser.set(sub.userId, sub)
        }
    }

    const userIds = Array.from(byUser.keys())
    if (userIds.length === 0) {
        return []
    }

    // Exclude users who have ANY captured charge across any subscription or already got a link for this postSlug
    const [usersWithAnyCapture, existingLinks] = await Promise.all([
        prisma.insightsSubscriptionCharge.findMany({
            where: {
                status: InsightsSubscriptionChargeStatus.CAPTURED,
                subscription: { userId: { in: userIds } },
            },
            select: { subscription: { select: { userId: true } } },
        }),
        params.postSlug
            ? prisma.sampleLink.findMany({
                  where: {
                      postSlug: params.postSlug,
                      invitedUserId: { in: userIds },
                  },
                  select: { invitedUserId: true },
              })
            : Promise.resolve([]),
    ])

    const capturedUserSet = new Set(usersWithAnyCapture.map((c) => c.subscription.userId))
    const alreadyInvitedSet = new Set(
        existingLinks.map((l) => l.invitedUserId).filter((id): id is string => Boolean(id))
    )

    const results: AbandonedCheckoutCandidate[] = []

    for (const [userId, sub] of byUser.entries()) {
        if (capturedUserSet.has(userId) || alreadyInvitedSet.has(userId)) {
            continue
        }

        const hasAccess = await userHasInsightsAccess(userId)
        if (hasAccess) {
            continue
        }

        results.push({
            userId,
            name: sub.user.name,
            email: sub.user.email!.trim().toLowerCase(),
            phone: sub.user.phone,
            abandonedAt: sub.createdAt,
            planKey: sub.planKey,
        })
    }

    return results
}
