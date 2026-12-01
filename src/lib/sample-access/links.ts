import { SampleLink, SampleLinkKind } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { getSampleAutoPauseThresholds } from "./config"
import { createRawToken, hashToken } from "./tokens"
import { normalizeEmail } from "./email"
import { normalizeIndianMobile } from "./phone"

export type SampleLinkResolutionState =
    | "invalid"
    | "expired"
    | "revoked"
    | "paused"
    | "cap_reached"
    | "valid"

export interface ResolvedSampleLink {
    link: SampleLink | null
    state: SampleLinkResolutionState
}

const BOT_USER_AGENT_REGEX =
    /(bot|crawler|spider|whatsapp|slackbot|facebookexternalhit|twitterbot|linkedinbot|telegrambot|discordbot|applebot|googlebot|bingbot|curl|wget|python-requests|headlesschrome|preview)/i

export async function resolveSampleLink(rawToken: string): Promise<ResolvedSampleLink> {
    if (!rawToken || rawToken.length < 16 || rawToken.length > 128) {
        return { link: null, state: "invalid" }
    }

    const tokenHash = hashToken(rawToken)
    const link = await prisma.sampleLink.findUnique({
        where: { tokenHash },
    })

    if (!link) {
        return { link: null, state: "invalid" }
    }

    if (link.revokedAt) {
        return { link, state: "revoked" }
    }

    if (link.pausedAt) {
        return { link, state: "paused" }
    }

    if (link.expiresAt.getTime() <= Date.now()) {
        return { link, state: "expired" }
    }

    if (link.unlockCount >= link.maxUnlocks) {
        return { link, state: "cap_reached" }
    }

    return { link, state: "valid" }
}

export async function recordLinkOpenIfHuman(
    link: SampleLink,
    userAgent: string | null | undefined
): Promise<void> {
    if (userAgent && BOT_USER_AGENT_REGEX.test(userAgent)) {
        return
    }

    try {
        await prisma.sampleLink.update({
            where: { id: link.id },
            data: {
                openCount: { increment: 1 },
                ...(link.firstOpenedAt ? {} : { firstOpenedAt: new Date() }),
            },
        })
    } catch (err) {
        console.warn("[SampleLinks] Failed to increment openCount:", err)
    }
}

export async function checkAndAutoPauseLink(linkId: string): Promise<boolean> {
    const { maxUnlocks, minDistinctIps } = getSampleAutoPauseThresholds()
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000)

    const recentUnlocks = await prisma.sampleUnlock.findMany({
        where: {
            linkId,
            unlockedAt: { gte: oneHourAgo },
        },
        select: { ipHash: true },
    })

    if (recentUnlocks.length < maxUnlocks) {
        return false
    }

    const distinctIps = new Set(recentUnlocks.map((u) => u.ipHash))
    if (distinctIps.size < minDistinctIps) {
        return false
    }

    await prisma.sampleLink.update({
        where: { id: linkId },
        data: { pausedAt: new Date() },
    })

    console.warn(
        `[SampleLinks] Auto-paused link ${linkId}: ${recentUnlocks.length} unlocks from ${distinctIps.size} distinct IPs in 1h`
    )
    return true
}

export async function createCampaignSampleLink(params: {
    postSlug: string
    postTitle: string
    campaign: string
    channel?: string | null
    restrictToAbandoned?: boolean
    expiresInDays: number
    accessHours: number
    maxUnlocks: number
    createdBy?: string | null
}): Promise<{ id: string; rawToken: string; expiresAt: Date }> {
    const rawToken = createRawToken()
    const tokenHash = hashToken(rawToken)
    const expiresAt = new Date(Date.now() + params.expiresInDays * 24 * 60 * 60 * 1000)

    const created = await prisma.sampleLink.create({
        data: {
            tokenHash,
            postSlug: params.postSlug,
            postTitle: params.postTitle,
            campaign: params.campaign.trim(),
            channel: params.channel?.trim() || "email",
            kind: SampleLinkKind.CAMPAIGN,
            restrictToAbandoned: Boolean(params.restrictToAbandoned),
            source: "manual",
            expiresAt,
            accessHours: params.accessHours,
            maxUnlocks: params.maxUnlocks,
            createdBy: params.createdBy || "admin",
        },
        select: { id: true, expiresAt: true },
    })

    return {
        id: created.id,
        rawToken,
        expiresAt: created.expiresAt,
    }
}

export interface PersonalRecipientInput {
    email: string
    name?: string | null
    phone?: string | null
    userId?: string | null
    source?: string | null
}

export async function createPersonalSampleLinks(params: {
    postSlug: string
    postTitle: string
    campaign: string
    channel?: string | null
    expiresInDays: number
    accessHours: number
    recipients: PersonalRecipientInput[]
    createdBy?: string | null
}): Promise<
    Array<{
        id: string
        rawToken: string
        email: string
        name: string | null
        phone: string | null
        expiresAt: Date
    }>
> {
    const expiresAt = new Date(Date.now() + params.expiresInDays * 24 * 60 * 60 * 1000)
    const seen = new Set<string>()
    const results: Array<{
        id: string
        rawToken: string
        email: string
        name: string | null
        phone: string | null
        expiresAt: Date
    }> = []

    for (const r of params.recipients) {
        const email = normalizeEmail(r.email)
        if (!email || seen.has(email)) continue
        seen.add(email)

        const normalizedPhone = normalizeIndianMobile(r.phone)
        const rawToken = createRawToken()
        const tokenHash = hashToken(rawToken)

        const created = await prisma.sampleLink.create({
            data: {
                tokenHash,
                postSlug: params.postSlug,
                postTitle: params.postTitle,
                campaign: params.campaign.trim(),
                channel: params.channel?.trim() || "email",
                kind: SampleLinkKind.PERSONAL,
                restrictToAbandoned: false,
                invitedEmail: email,
                invitedName: r.name?.trim() || null,
                invitedPhone: normalizedPhone,
                invitedUserId: r.userId || null,
                source: r.source || "manual",
                expiresAt,
                accessHours: params.accessHours,
                maxUnlocks: 1,
                createdBy: params.createdBy || "admin",
            },
            select: { id: true, expiresAt: true },
        })

        results.push({
            id: created.id,
            rawToken,
            email,
            name: r.name?.trim() || null,
            phone: normalizedPhone,
            expiresAt: created.expiresAt,
        })
    }

    return results
}

export async function updateSampleLinkStatus(
    id: string,
    action: "revoke" | "pause" | "resume"
): Promise<SampleLink> {
    if (action === "revoke") {
        return prisma.sampleLink.update({
            where: { id },
            data: { revokedAt: new Date() },
        })
    }

    if (action === "pause") {
        return prisma.sampleLink.update({
            where: { id },
            data: { pausedAt: new Date() },
        })
    }

    return prisma.sampleLink.update({
        where: { id },
        data: { pausedAt: null },
    })
}
