"use server"

import crypto from "crypto"
import { cookies, headers } from "next/headers"
import { SampleLinkKind } from "@prisma/client"
import { prisma } from "@/lib/prisma"
import { consumeRateLimit, getClientIp } from "@/lib/rate-limit"
import { sendSampleAccessCodeEmail } from "@/lib/email-service"
import { addSampleReaderToBrevoList } from "@/lib/brevo-crm-service"
import { isSampleLinksEnabled, SAMPLE_CONSENT_TEXT } from "@/lib/sample-access/config"
import { isDisposableDomain, normalizeEmail } from "@/lib/sample-access/email"
import { normalizeIndianMobile } from "@/lib/sample-access/phone"
import { checkAndAutoPauseLink, resolveSampleLink } from "@/lib/sample-access/links"
import { isEmailEligibleAbandonedCheckout } from "@/lib/sample-access/abandoned"
import {
    createOtpTokenHash,
    getOtpIdentifier,
    hashVisitorDimension,
    SAMPLE_ACCESS_COOKIE_NAME,
    signAccessCookie,
} from "@/lib/sample-access/tokens"

const GENERIC_ERROR = "Something went wrong. Please check your details and try again."
const OTP_TTL_MS = 10 * 60 * 1000

async function getRequestHashes() {
    const reqHeaders = await headers()
    const ip = getClientIp(reqHeaders)
    const userAgent = (reqHeaders.get("user-agent") ?? "unknown").slice(0, 160)
    return {
        ip,
        userAgent,
        ipUaKey: `${ip}|${userAgent}`,
        ipHash: hashVisitorDimension("ip", ip),
        userAgentHash: hashVisitorDimension("ua", userAgent),
    }
}

async function setSampleCookie(params: {
    unlockId: string
    postSlug: string
    accessExpiresAt: Date
    accessHours: number
}) {
    const cookieStore = await cookies()
    const signedValue = signAccessCookie({
        unlockId: params.unlockId,
        postSlug: params.postSlug,
        expiresAt: params.accessExpiresAt,
    })

    cookieStore.set(SAMPLE_ACCESS_COOKIE_NAME, signedValue, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/read",
        maxAge: params.accessHours * 60 * 60,
    })
}

export async function unlockPersonal(input: {
    token: string
    phone: string
    consent: boolean
    website?: string
}): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!isSampleLinksEnabled()) {
        return { ok: false, error: GENERIC_ERROR }
    }

    if (input.website && input.website.trim().length > 0) {
        return { ok: false, error: GENERIC_ERROR }
    }

    if (!input.consent) {
        return { ok: false, error: "Please accept the consent checkbox to continue." }
    }

    const normalizedPhone = normalizeIndianMobile(input.phone)
    if (!normalizedPhone) {
        return { ok: false, error: "Please enter a valid Indian mobile number." }
    }

    const { ipUaKey, ipHash, userAgentHash } = await getRequestHashes()
    const ipLimit = await consumeRateLimit({
        scope: "sample-submit-ip",
        identifier: ipUaKey,
        maxRequests: 10,
        windowSeconds: 600,
    })
    if (!ipLimit.allowed) {
        return { ok: false, error: "Too many attempts. Please try again in a few minutes." }
    }

    const { link, state } = await resolveSampleLink(input.token)
    if (!link || link.kind !== SampleLinkKind.PERSONAL || !link.invitedEmail) {
        return { ok: false, error: GENERIC_ERROR }
    }
    if (state !== "valid" && state !== "cap_reached") {
        return { ok: false, error: GENERIC_ERROR }
    }

    const invitedEmail = link.invitedEmail.trim().toLowerCase()
    const now = new Date()
    const accessExpiresAt = new Date(now.getTime() + link.accessHours * 60 * 60 * 1000)

    try {
        const unlock = await prisma.$transaction(async (tx) => {
            const lockedRows = await tx.$queryRaw<
                Array<{ id: string; unlock_count: number; max_unlocks: number; revoked_at: Date | null; paused_at: Date | null; expires_at: Date }>
            >`
                SELECT id, unlock_count, max_unlocks, revoked_at, paused_at, expires_at
                FROM sample_links
                WHERE id = ${link.id}
                FOR UPDATE
            `
            const locked = lockedRows[0]
            if (
                !locked ||
                locked.revoked_at ||
                locked.paused_at ||
                locked.expires_at.getTime() <= Date.now()
            ) {
                return null
            }

            const existing = await tx.sampleUnlock.findUnique({
                where: { linkId_email: { linkId: link.id, email: invitedEmail } },
            })

            if (existing) {
                return tx.sampleUnlock.update({
                    where: { id: existing.id },
                    data: {
                        phone: normalizedPhone,
                        consentAt: now,
                        consentText: SAMPLE_CONSENT_TEXT,
                        ipHash,
                        userAgentHash,
                    },
                })
            }

            if (locked.unlock_count >= locked.max_unlocks) {
                return null
            }

            await tx.sampleLink.update({
                where: { id: link.id },
                data: { unlockCount: { increment: 1 } },
            })

            return tx.sampleUnlock.create({
                data: {
                    linkId: link.id,
                    postSlug: link.postSlug,
                    email: invitedEmail,
                    phone: normalizedPhone,
                    consentAt: now,
                    consentText: SAMPLE_CONSENT_TEXT,
                    ipHash,
                    userAgentHash,
                    accessExpiresAt,
                },
            })
        })

        if (!unlock) {
            return { ok: false, error: GENERIC_ERROR }
        }

        await setSampleCookie({
            unlockId: unlock.id,
            postSlug: link.postSlug,
            accessExpiresAt: unlock.accessExpiresAt,
            accessHours: link.accessHours,
        })

        await addSampleReaderToBrevoList({
            email: invitedEmail,
            phone: normalizedPhone,
            name: link.invitedName,
            campaign: link.campaign,
            postSlug: link.postSlug,
            unlockedAt: unlock.unlockedAt,
        }).catch(() => false)

        return { ok: true }
    } catch (err) {
        console.error("[SampleLinks] unlockPersonal error:", err)
        return { ok: false, error: GENERIC_ERROR }
    }
}

export async function requestSampleCode(input: {
    token: string
    email: string
    phone: string
    consent: boolean
    website?: string
}): Promise<{ ok: true; step: "verify" } | { ok: false; error: string }> {
    if (!isSampleLinksEnabled()) {
        return { ok: false, error: GENERIC_ERROR }
    }

    if (input.website && input.website.trim().length > 0) {
        return { ok: false, error: GENERIC_ERROR }
    }

    if (!input.consent) {
        return { ok: false, error: "Please accept the consent checkbox to continue." }
    }

    const email = normalizeEmail(input.email)
    if (!email || isDisposableDomain(email)) {
        return { ok: false, error: "Please enter a valid personal or work email address." }
    }

    const normalizedPhone = normalizeIndianMobile(input.phone)
    if (!normalizedPhone) {
        return { ok: false, error: "Please enter a valid Indian mobile number." }
    }

    const { ipUaKey } = await getRequestHashes()
    const [ipLimit, emailLimit] = await Promise.all([
        consumeRateLimit({
            scope: "sample-submit-ip",
            identifier: ipUaKey,
            maxRequests: 10,
            windowSeconds: 600,
        }),
        consumeRateLimit({
            scope: "sample-code-email",
            identifier: email,
            maxRequests: 3,
            windowSeconds: 3600,
        }),
    ])

    if (!ipLimit.allowed || !emailLimit.allowed) {
        return { ok: false, error: "Too many code requests. Please try again later." }
    }

    const { link, state } = await resolveSampleLink(input.token)
    if (!link || link.kind !== SampleLinkKind.CAMPAIGN || state !== "valid") {
        return { ok: false, error: GENERIC_ERROR }
    }

    if (link.restrictToAbandoned) {
        const eligible = await isEmailEligibleAbandonedCheckout(email)
        if (!eligible) {
            // Non-enumerating response: do not reveal whether the email is in the abandoned list
            return { ok: true, step: "verify" }
        }
    }

    const code = String(crypto.randomInt(100000, 1000000))
    const identifier = getOtpIdentifier(link.id, email)
    const tokenHash = createOtpTokenHash(link.id, email, code)
    const expires = new Date(Date.now() + OTP_TTL_MS)

    await prisma.verificationToken.deleteMany({
        where: { identifier },
    })

    await prisma.verificationToken.create({
        data: {
            identifier,
            token: tokenHash,
            expires,
        },
    })

    await sendSampleAccessCodeEmail({
        toEmail: email,
        postTitle: link.postTitle,
        code,
    })

    return { ok: true, step: "verify" }
}

export async function verifySampleCode(input: {
    token: string
    email: string
    phone: string
    consent: boolean
    code: string
}): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!isSampleLinksEnabled()) {
        return { ok: false, error: GENERIC_ERROR }
    }

    if (!input.consent) {
        return { ok: false, error: "Please accept the consent checkbox to continue." }
    }

    const email = normalizeEmail(input.email)
    const normalizedPhone = normalizeIndianMobile(input.phone)
    const cleanCode = (input.code || "").replace(/\D/g, "")

    if (!email || !normalizedPhone || cleanCode.length !== 6) {
        return { ok: false, error: "Please enter the 6-digit verification code." }
    }

    const { link, state } = await resolveSampleLink(input.token)
    if (!link || link.kind !== SampleLinkKind.CAMPAIGN) {
        return { ok: false, error: GENERIC_ERROR }
    }
    if (state !== "valid" && state !== "cap_reached") {
        return { ok: false, error: GENERIC_ERROR }
    }

    const [otpLimit, linkLimit] = await Promise.all([
        consumeRateLimit({
            scope: "sample-otp-verify",
            identifier: `${link.id}:${email}`,
            maxRequests: 5,
            windowSeconds: 600,
        }),
        consumeRateLimit({
            scope: "sample-link-unlocks",
            identifier: link.id,
            maxRequests: 60,
            windowSeconds: 3600,
        }),
    ])

    if (!otpLimit.allowed || !linkLimit.allowed) {
        return { ok: false, error: "Too many verification attempts. Please request a new code later." }
    }

    const identifier = getOtpIdentifier(link.id, email)
    const expectedHash = createOtpTokenHash(link.id, email, cleanCode)

    const tokenRecord = await prisma.verificationToken.findUnique({
        where: {
            identifier_token: {
                identifier,
                token: expectedHash,
            },
        },
    })

    if (!tokenRecord || tokenRecord.expires.getTime() <= Date.now()) {
        return { ok: false, error: "Invalid or expired verification code." }
    }

    const { ipHash, userAgentHash } = await getRequestHashes()
    const now = new Date()
    const accessExpiresAt = new Date(now.getTime() + link.accessHours * 60 * 60 * 1000)

    try {
        const unlock = await prisma.$transaction(async (tx) => {
            const lockedRows = await tx.$queryRaw<
                Array<{ id: string; unlock_count: number; max_unlocks: number; revoked_at: Date | null; paused_at: Date | null; expires_at: Date }>
            >`
                SELECT id, unlock_count, max_unlocks, revoked_at, paused_at, expires_at
                FROM sample_links
                WHERE id = ${link.id}
                FOR UPDATE
            `
            const locked = lockedRows[0]
            if (
                !locked ||
                locked.revoked_at ||
                locked.paused_at ||
                locked.expires_at.getTime() <= Date.now()
            ) {
                return null
            }

            const existing = await tx.sampleUnlock.findUnique({
                where: { linkId_email: { linkId: link.id, email } },
            })

            if (existing) {
                return tx.sampleUnlock.update({
                    where: { id: existing.id },
                    data: {
                        phone: normalizedPhone,
                        emailVerifiedAt: now,
                        consentAt: now,
                        consentText: SAMPLE_CONSENT_TEXT,
                        ipHash,
                        userAgentHash,
                    },
                })
            }

            if (locked.unlock_count >= locked.max_unlocks) {
                return null
            }

            await tx.sampleLink.update({
                where: { id: link.id },
                data: { unlockCount: { increment: 1 } },
            })

            return tx.sampleUnlock.create({
                data: {
                    linkId: link.id,
                    postSlug: link.postSlug,
                    email,
                    phone: normalizedPhone,
                    emailVerifiedAt: now,
                    consentAt: now,
                    consentText: SAMPLE_CONSENT_TEXT,
                    ipHash,
                    userAgentHash,
                    accessExpiresAt,
                },
            })
        })

        if (!unlock) {
            return { ok: false, error: GENERIC_ERROR }
        }

        await prisma.verificationToken.deleteMany({
            where: { identifier },
        })

        await setSampleCookie({
            unlockId: unlock.id,
            postSlug: link.postSlug,
            accessExpiresAt: unlock.accessExpiresAt,
            accessHours: link.accessHours,
        })

        await checkAndAutoPauseLink(link.id).catch(() => false)
        await addSampleReaderToBrevoList({
            email,
            phone: normalizedPhone,
            campaign: link.campaign,
            postSlug: link.postSlug,
            unlockedAt: unlock.unlockedAt,
        }).catch(() => false)

        return { ok: true }
    } catch (err) {
        console.error("[SampleLinks] verifySampleCode error:", err)
        return { ok: false, error: GENERIC_ERROR }
    }
}
