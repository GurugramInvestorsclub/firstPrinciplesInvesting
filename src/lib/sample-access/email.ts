import { DISPOSABLE_EMAIL_DOMAINS } from "./disposable-domains"

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function normalizeEmail(raw: string | null | undefined): string | null {
    if (!raw || typeof raw !== "string") {
        return null
    }
    const normalized = raw.trim().toLowerCase()
    if (!normalized || normalized.length > 254 || !EMAIL_REGEX.test(normalized)) {
        return null
    }
    return normalized
}

export function isDisposableDomain(email: string): boolean {
    const atIdx = email.lastIndexOf("@")
    if (atIdx === -1) return true
    const domain = email.slice(atIdx + 1).toLowerCase()
    return DISPOSABLE_EMAIL_DOMAINS.has(domain)
}
