import crypto from "crypto"

export const SAMPLE_ACCESS_COOKIE_NAME = "fpi_sample"
const COOKIE_VERSION = "v1"

function getSampleLinkSecret(): string {
    const secret =
        process.env.SAMPLE_LINK_SECRET ??
        process.env.AUTH_SECRET ??
        process.env.NEXTAUTH_SECRET

    if (!secret || secret.length < 32) {
        if (process.env.NODE_ENV !== "production") {
            return "dev-sample-link-secret-override-must-be-at-least-32-chars"
        }
        throw new Error(
            "SAMPLE_LINK_SECRET (or AUTH_SECRET/NEXTAUTH_SECRET) must be set and at least 32 characters long"
        )
    }

    return secret
}

function safeCompare(a: string, b: string): boolean {
    const aBuf = Buffer.from(a, "utf8")
    const bBuf = Buffer.from(b, "utf8")
    if (aBuf.length !== bBuf.length) {
        return false
    }
    return crypto.timingSafeEqual(aBuf, bBuf)
}

export function createRawToken(): string {
    return crypto.randomBytes(24).toString("base64url")
}

export function hashToken(rawToken: string): string {
    return crypto
        .createHmac("sha256", getSampleLinkSecret())
        .update(`link:${rawToken}`)
        .digest("hex")
}

export function hashVisitorDimension(prefix: string, value: string): string {
    return crypto
        .createHmac("sha256", getSampleLinkSecret())
        .update(`${prefix}:${value}`)
        .digest("hex")
}

export function createOtpTokenHash(linkId: string, email: string, code: string): string {
    return crypto
        .createHmac("sha256", getSampleLinkSecret())
        .update(`sample-otp:${linkId}:${email}:${code}`)
        .digest("hex")
}

export function getOtpIdentifier(linkId: string, email: string): string {
    return `sample-otp:${linkId}:${email}`
}

export function signAccessCookie(params: {
    unlockId: string
    postSlug: string
    expiresAt: Date
}): string {
    const expUnix = Math.floor(params.expiresAt.getTime() / 1000)
    const payload = `${COOKIE_VERSION}.${params.unlockId}.${params.postSlug}.${expUnix}`
    const sig = crypto
        .createHmac("sha256", getSampleLinkSecret())
        .update(`cookie:${payload}`)
        .digest("hex")
    return `${payload}.${sig}`
}

export function verifyAccessCookie(
    cookieValue: string | undefined | null,
    expectedPostSlug: string,
    nowMs = Date.now()
): { valid: true; unlockId: string; expUnix: number } | { valid: false } {
    if (!cookieValue) {
        return { valid: false }
    }

    try {
        const parts = cookieValue.split(".")
        if (parts.length !== 5) {
            return { valid: false }
        }

        const [version, unlockId, postSlug, expRaw, providedSig] = parts
        if (version !== COOKIE_VERSION || !unlockId || !postSlug || postSlug !== expectedPostSlug) {
            return { valid: false }
        }

        const expUnix = Number(expRaw)
        if (!Number.isInteger(expUnix) || expUnix <= Math.floor(nowMs / 1000)) {
            return { valid: false }
        }

        const payload = `${version}.${unlockId}.${postSlug}.${expRaw}`
        const expectedSig = crypto
            .createHmac("sha256", getSampleLinkSecret())
            .update(`cookie:${payload}`)
            .digest("hex")

        if (!safeCompare(expectedSig, providedSig)) {
            return { valid: false }
        }

        return { valid: true, unlockId, expUnix }
    } catch {
        return { valid: false }
    }
}
