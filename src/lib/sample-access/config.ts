export const SAMPLE_CONSENT_TEXT =
    "I agree to receive emails and WhatsApp/phone messages from First Principles Investing about research and membership. I can unsubscribe at any time."

export function isSampleLinksEnabled(): boolean {
    return process.env.SAMPLE_LINKS_ENABLED?.trim().toLowerCase() === "true"
}

export function getSampleAttributionDays(): number {
    const raw = Number(process.env.SAMPLE_ATTRIBUTION_DAYS)
    if (Number.isInteger(raw) && raw > 0 && raw <= 365) {
        return raw
    }
    return 30
}

export function getSampleAutoPauseThresholds(): { maxUnlocks: number; minDistinctIps: number } {
    const unlocks = Number(process.env.SAMPLE_AUTOPAUSE_UNLOCKS)
    const ips = Number(process.env.SAMPLE_AUTOPAUSE_IPS)
    return {
        maxUnlocks: Number.isInteger(unlocks) && unlocks > 0 ? unlocks : 20,
        minDistinctIps: Number.isInteger(ips) && ips > 0 ? ips : 15,
    }
}
