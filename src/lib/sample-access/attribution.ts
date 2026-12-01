import { InsightsSubscriptionChargeStatus, SampleLinkKind } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { getSampleAttributionDays } from "./config"
import { normalizeIndianMobile } from "./phone"

export interface CampaignSummaryRow {
    campaign: string
    postSlug: string
    postTitle: string
    kind: SampleLinkKind
    restrictToAbandoned: boolean
    linksCount: number
    openedCount: number
    unlockedCount: number
    subscribedCount: number
    conversionPct: number
    revenueInr: number
    createdAt: string
    status: "active" | "paused" | "revoked" | "expired"
}

export interface CampaignReport {
    campaign: string
    postSlug: string
    postTitle: string
    attributionDays: number
    metrics: {
        sent: number
        opened: number
        unlocked: number
        matched: number
        subscribed: number
        conversionPct: number
        revenueInr: number
        medianDaysToConvert: number | null
    }
    links: Array<{
        id: string
        kind: SampleLinkKind
        restrictToAbandoned: boolean
        channel: string | null
        invitedEmail: string | null
        invitedName: string | null
        invitedPhone: string | null
        openCount: number
        firstOpenedAt: string | null
        unlockCount: number
        maxUnlocks: number
        accessHours: number
        expiresAt: string
        pausedAt: string | null
        revokedAt: string | null
        status: "active" | "paused" | "revoked" | "expired" | "cap_reached"
    }>
    unlocks: Array<{
        id: string
        linkId: string
        email: string
        phone: string
        unlockedAt: string
        accessExpiresAt: string
        matchedUserId: string | null
        matchedUserEmail: string | null
        convertedAt: string | null
        revenueInr: number
    }>
}

function getLinkStatus(link: {
    revokedAt: Date | null
    pausedAt: Date | null
    expiresAt: Date
    unlockCount: number
    maxUnlocks: number
}): "active" | "paused" | "revoked" | "expired" | "cap_reached" {
    if (link.revokedAt) return "revoked"
    if (link.pausedAt) return "paused"
    if (link.expiresAt.getTime() <= Date.now()) return "expired"
    if (link.unlockCount >= link.maxUnlocks) return "cap_reached"
    return "active"
}

async function computeCampaignAttribution(
    links: Array<{
        id: string
        kind: SampleLinkKind
        invitedUserId: string | null
        openCount: number
        firstOpenedAt: Date | null
    }>,
    unlocks: Array<{
        id: string
        linkId: string
        email: string
        phone: string
        unlockedAt: Date
        accessExpiresAt: Date
    }>
) {
    const attributionDays = getSampleAttributionDays()
    const attributionMs = attributionDays * 24 * 60 * 60 * 1000

    const invitedUserIds = Array.from(
        new Set(links.map((l) => l.invitedUserId).filter((id): id is string => Boolean(id)))
    )
    const unlockEmails = Array.from(new Set(unlocks.map((u) => u.email.toLowerCase())))
    const unlockPhones = Array.from(new Set(unlocks.map((u) => u.phone)))

    const [directUsers, secondaryMatches, phoneUsers] = await Promise.all([
        invitedUserIds.length > 0 || unlockEmails.length > 0
            ? prisma.user.findMany({
                  where: {
                      OR: [
                          ...(invitedUserIds.length > 0 ? [{ id: { in: invitedUserIds } }] : []),
                          ...(unlockEmails.length > 0 ? [{ email: { in: unlockEmails } }] : []),
                      ],
                  },
                  select: { id: true, email: true, phone: true },
              })
            : Promise.resolve([]),
        unlockEmails.length > 0
            ? prisma.userSecondaryEmail.findMany({
                  where: { email: { in: unlockEmails } },
                  select: {
                      email: true,
                      user: { select: { id: true, email: true, phone: true } },
                  },
              })
            : Promise.resolve([]),
        unlockPhones.length > 0
            ? prisma.user.findMany({
                  where: { phone: { not: null } },
                  select: { id: true, email: true, phone: true },
              })
            : Promise.resolve([]),
    ])

    const userById = new Map<string, { id: string; email: string | null }>()
    const userByEmail = new Map<string, { id: string; email: string | null }>()
    const userByPhone = new Map<string, { id: string; email: string | null }>()

    for (const u of directUsers) {
        userById.set(u.id, { id: u.id, email: u.email })
        if (u.email) userByEmail.set(u.email.toLowerCase(), { id: u.id, email: u.email })
    }
    for (const sec of secondaryMatches) {
        userById.set(sec.user.id, { id: sec.user.id, email: sec.user.email })
        userByEmail.set(sec.email.toLowerCase(), { id: sec.user.id, email: sec.user.email })
    }
    for (const u of phoneUsers) {
        const norm = normalizeIndianMobile(u.phone)
        if (norm) {
            userByPhone.set(norm, { id: u.id, email: u.email })
        }
    }

    const linkById = new Map(links.map((l) => [l.id, l]))

    const unlockMatches = unlocks.map((u) => {
        const parentLink = linkById.get(u.linkId)
        let matched: { id: string; email: string | null } | undefined

        if (parentLink?.invitedUserId) {
            matched = userById.get(parentLink.invitedUserId)
        }
        if (!matched) {
            matched = userByEmail.get(u.email.toLowerCase())
        }
        if (!matched) {
            matched = userByPhone.get(u.phone)
        }

        return {
            unlock: u,
            matchedUser: matched || null,
        }
    })

    const matchedUserIds = Array.from(
        new Set(unlockMatches.map((m) => m.matchedUser?.id).filter((id): id is string => Boolean(id)))
    )

    const capturedCharges =
        matchedUserIds.length > 0
            ? await prisma.insightsSubscriptionCharge.findMany({
                  where: {
                      status: InsightsSubscriptionChargeStatus.CAPTURED,
                      chargedAt: { not: null },
                      subscription: { userId: { in: matchedUserIds } },
                  },
                  orderBy: { chargedAt: "asc" },
                  select: {
                      amount: true,
                      chargedAt: true,
                      subscription: { select: { userId: true } },
                  },
              })
            : []

    const chargesByUser = new Map<string, Array<{ amount: number; chargedAt: Date }>>()
    for (const c of capturedCharges) {
        if (!c.chargedAt) continue
        const uid = c.subscription.userId
        const list = chargesByUser.get(uid) || []
        list.push({ amount: c.amount, chargedAt: c.chargedAt })
        chargesByUser.set(uid, list)
    }

    const attributedUsers = new Set<string>()
    const daysToConvert: number[] = []
    let totalRevenueInr = 0

    const enrichedUnlocks = unlockMatches.map(({ unlock, matchedUser }) => {
        let convertedAt: Date | null = null
        let revenueInr = 0

        if (matchedUser) {
            const windowEnd = new Date(unlock.unlockedAt.getTime() + attributionMs)
            const userCharges = chargesByUser.get(matchedUser.id) || []
            const firstInWindow = userCharges.find(
                (c) => c.chargedAt >= unlock.unlockedAt && c.chargedAt <= windowEnd
            )

            if (firstInWindow && !attributedUsers.has(matchedUser.id)) {
                attributedUsers.add(matchedUser.id)
                convertedAt = firstInWindow.chargedAt
                revenueInr = Math.round(firstInWindow.amount / 100)
                totalRevenueInr += revenueInr
                const diffDays =
                    (firstInWindow.chargedAt.getTime() - unlock.unlockedAt.getTime()) /
                    (24 * 60 * 60 * 1000)
                daysToConvert.push(Math.max(0, Number(diffDays.toFixed(1))))
            }
        }

        return {
            id: unlock.id,
            linkId: unlock.linkId,
            email: unlock.email,
            phone: unlock.phone,
            unlockedAt: unlock.unlockedAt.toISOString(),
            accessExpiresAt: unlock.accessExpiresAt.toISOString(),
            matchedUserId: matchedUser?.id || null,
            matchedUserEmail: matchedUser?.email || null,
            convertedAt: convertedAt ? convertedAt.toISOString() : null,
            revenueInr,
        }
    })

    daysToConvert.sort((a, b) => a - b)
    let medianDaysToConvert: number | null = null
    if (daysToConvert.length > 0) {
        const mid = Math.floor(daysToConvert.length / 2)
        medianDaysToConvert =
            daysToConvert.length % 2 === 0
                ? Number(((daysToConvert[mid - 1] + daysToConvert[mid]) / 2).toFixed(1))
                : daysToConvert[mid]
    }

    return {
        attributionDays,
        matchedCount: matchedUserIds.length,
        subscribedCount: attributedUsers.size,
        revenueInr: totalRevenueInr,
        medianDaysToConvert,
        enrichedUnlocks,
    }
}

export async function listCampaignSummaries(): Promise<CampaignSummaryRow[]> {
    const links = await prisma.sampleLink.findMany({
        orderBy: { createdAt: "desc" },
        include: {
            unlocks: {
                select: {
                    id: true,
                    linkId: true,
                    email: true,
                    phone: true,
                    unlockedAt: true,
                    accessExpiresAt: true,
                },
            },
        },
    })

    const grouped = new Map<string, typeof links>()
    for (const link of links) {
        const arr = grouped.get(link.campaign) || []
        arr.push(link)
        grouped.set(link.campaign, arr)
    }

    const rows: CampaignSummaryRow[] = []

    for (const [campaign, groupLinks] of grouped.entries()) {
        const unlocks = groupLinks.flatMap((l) => l.unlocks)
        const attr = await computeCampaignAttribution(groupLinks, unlocks)
        const first = groupLinks[0]

        const openedCount =
            first.kind === SampleLinkKind.PERSONAL
                ? groupLinks.filter((l) => l.firstOpenedAt !== null).length
                : groupLinks.reduce((sum, l) => sum + l.openCount, 0)

        const hasActive = groupLinks.some((l) => getLinkStatus(l) === "active")
        const hasPaused = groupLinks.some((l) => getLinkStatus(l) === "paused")
        const allRevoked = groupLinks.every((l) => Boolean(l.revokedAt))
        const status: CampaignSummaryRow["status"] = hasActive
            ? "active"
            : hasPaused
              ? "paused"
              : allRevoked
                ? "revoked"
                : "expired"

        const conversionPct =
            unlocks.length > 0
                ? Number(((attr.subscribedCount / unlocks.length) * 100).toFixed(1))
                : 0

        rows.push({
            campaign,
            postSlug: first.postSlug,
            postTitle: first.postTitle,
            kind: first.kind,
            restrictToAbandoned: groupLinks.some((l) => l.restrictToAbandoned),
            linksCount: groupLinks.length,
            openedCount,
            unlockedCount: unlocks.length,
            subscribedCount: attr.subscribedCount,
            conversionPct,
            revenueInr: attr.revenueInr,
            createdAt: first.createdAt.toISOString(),
            status,
        })
    }

    return rows
}

export async function buildCampaignReport(campaign: string): Promise<CampaignReport | null> {
    const links = await prisma.sampleLink.findMany({
        where: { campaign },
        orderBy: { createdAt: "desc" },
        include: {
            unlocks: {
                orderBy: { unlockedAt: "desc" },
                select: {
                    id: true,
                    linkId: true,
                    email: true,
                    phone: true,
                    unlockedAt: true,
                    accessExpiresAt: true,
                },
            },
        },
    })

    if (links.length === 0) {
        return null
    }

    const unlocks = links.flatMap((l) => l.unlocks)
    const attr = await computeCampaignAttribution(links, unlocks)
    const first = links[0]

    const sent =
        first.kind === SampleLinkKind.PERSONAL ? links.length : links.length
    const opened =
        first.kind === SampleLinkKind.PERSONAL
            ? links.filter((l) => l.firstOpenedAt !== null).length
            : links.reduce((sum, l) => sum + l.openCount, 0)

    const conversionPct =
        unlocks.length > 0
            ? Number(((attr.subscribedCount / unlocks.length) * 100).toFixed(1))
            : 0

    return {
        campaign,
        postSlug: first.postSlug,
        postTitle: first.postTitle,
        attributionDays: attr.attributionDays,
        metrics: {
            sent,
            opened,
            unlocked: unlocks.length,
            matched: attr.matchedCount,
            subscribed: attr.subscribedCount,
            conversionPct,
            revenueInr: attr.revenueInr,
            medianDaysToConvert: attr.medianDaysToConvert,
        },
        links: links.map((l) => ({
            id: l.id,
            kind: l.kind,
            restrictToAbandoned: l.restrictToAbandoned,
            channel: l.channel,
            invitedEmail: l.invitedEmail,
            invitedName: l.invitedName,
            invitedPhone: l.invitedPhone,
            openCount: l.openCount,
            firstOpenedAt: l.firstOpenedAt ? l.firstOpenedAt.toISOString() : null,
            unlockCount: l.unlockCount,
            maxUnlocks: l.maxUnlocks,
            accessHours: l.accessHours,
            expiresAt: l.expiresAt.toISOString(),
            pausedAt: l.pausedAt ? l.pausedAt.toISOString() : null,
            revokedAt: l.revokedAt ? l.revokedAt.toISOString() : null,
            status: getLinkStatus(l),
        })),
        unlocks: attr.enrichedUnlocks,
    }
}
