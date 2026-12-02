import crypto from "crypto"
import { prisma } from "@/lib/prisma"

export const PUBLIC_LEAD_GATE_COOKIE_NAME = "fpi_public_read"
const PUBLIC_LEAD_GATE_PREFIX = "public_lead_gate:"
const COOKIE_VERSION = "v1"

function getCookieSecret(): string | null {
  return (
    process.env.SAMPLE_LINK_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    process.env.AUTH_SECRET ||
    null
  )
}

export function isValidPostSlug(slug: string): boolean {
  return typeof slug === "string" && /^[a-z0-9][a-z0-9-]{0,180}$/i.test(slug.trim())
}

export function getPublicLeadGateKey(slug: string): string {
  return `${PUBLIC_LEAD_GATE_PREFIX}${slug.trim().toLowerCase()}`
}

/**
 * Returns whether 24-hour free access is currently active for a given article slug.
 */
export async function getPublicLeadGateStatus(slug: string): Promise<{
  active: boolean
  expiresAt: string | null
}> {
  if (!isValidPostSlug(slug)) {
    return { active: false, expiresAt: null }
  }

  try {
    const record = await prisma.appSetting.findUnique({
      where: { key: getPublicLeadGateKey(slug) },
      select: { value: true },
    })

    if (!record?.value) {
      return { active: false, expiresAt: null }
    }

    const expiresMs = new Date(record.value).getTime()
    if (Number.isNaN(expiresMs) || Date.now() >= expiresMs) {
      return { active: false, expiresAt: null }
    }

    return {
      active: true,
      expiresAt: new Date(expiresMs).toISOString(),
    }
  } catch (err) {
    console.warn("[PublicLeadGate] Failed to check status:", err)
    return { active: false, expiresAt: null }
  }
}

/**
 * Returns a map of slug -> expiresAt ISO string for all currently active 24h lead gates.
 */
export async function getAllActivePublicLeadGates(): Promise<Record<string, string>> {
  try {
    const records = await prisma.appSetting.findMany({
      where: {
        key: { startsWith: PUBLIC_LEAD_GATE_PREFIX },
      },
      select: { key: true, value: true },
    })

    const now = Date.now()
    const activeMap: Record<string, string> = {}

    for (const r of records) {
      const slug = r.key.slice(PUBLIC_LEAD_GATE_PREFIX.length)
      const expiresMs = new Date(r.value).getTime()
      if (slug && !Number.isNaN(expiresMs) && now < expiresMs) {
        activeMap[slug] = new Date(expiresMs).toISOString()
      }
    }

    return activeMap
  } catch (err) {
    console.warn("[PublicLeadGate] Failed to list active gates:", err)
    return {}
  }
}

/**
 * Enables 24-hour (or custom hours) public lead-gate access for a post slug.
 */
export async function enablePublicLeadGate(slug: string, hours = 24): Promise<string> {
  const key = getPublicLeadGateKey(slug)
  const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString()

  await prisma.appSetting.upsert({
    where: { key },
    update: { value: expiresAt },
    create: { key, value: expiresAt },
  })

  return expiresAt
}

/**
 * Immediately disables public lead-gate access for a post slug.
 */
export async function disablePublicLeadGate(slug: string): Promise<void> {
  const key = getPublicLeadGateKey(slug)
  await prisma.appSetting.deleteMany({
    where: { key },
  })
}

/**
 * Signs an unlock token for a given slug + expiry timestamp using HMAC-SHA256.
 * Supports multiple unlocked slugs in a single cookie or single-slug token.
 */
export function signPublicLeadGateCookie(params: {
  slug: string
  expiresAt: string
}): string | null {
  const secret = getCookieSecret()
  if (!secret) {
    console.error("[PublicLeadGate] Missing signing secret (NEXTAUTH_SECRET/SAMPLE_LINK_SECRET)")
    return null
  }

  const normalizedSlug = params.slug.trim().toLowerCase()
  const payload = Buffer.from(
    JSON.stringify({
      v: COOKIE_VERSION,
      slug: normalizedSlug,
      exp: new Date(params.expiresAt).getTime(),
    }),
    "utf8"
  ).toString("base64url")

  const signature = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("base64url")

  return `${payload}.${signature}`
}

/**
 * Verifies the HMAC-SHA256 signed cookie for a specific slug and expiry.
 * Uses constant-time comparison to prevent timing attacks.
 */
export function verifyPublicLeadGateCookie(
  cookieValue: string | undefined,
  slug: string
): boolean {
  if (!cookieValue || typeof cookieValue !== "string") return false

  const secret = getCookieSecret()
  if (!secret) return false

  const parts = cookieValue.split(".")
  if (parts.length !== 2) return false

  const [payload, providedSig] = parts
  if (!payload || !providedSig) return false

  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("base64url")

  const providedBuf = Buffer.from(providedSig, "utf8")
  const expectedBuf = Buffer.from(expectedSig, "utf8")
  if (providedBuf.length !== expectedBuf.length) return false
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return false

  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      v?: string
      slug?: string
      exp?: number
    }

    if (decoded.v !== COOKIE_VERSION) return false
    if (decoded.slug !== slug.trim().toLowerCase()) return false
    if (typeof decoded.exp !== "number" || Date.now() >= decoded.exp) return false

    return true
  } catch {
    return false
  }
}
