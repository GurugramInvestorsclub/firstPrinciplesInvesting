/**
 * Normalize an Indian mobile number to E.164 format (+91XXXXXXXXXX).
 * Accepts 10-digit numbers starting with 6-9, optional leading 0, or 91/+91 prefix.
 */
export function normalizeIndianMobile(raw: string | null | undefined): string | null {
    if (!raw || typeof raw !== "string") {
        return null
    }

    const digits = raw.replace(/\D/g, "")

    if (/^[6-9]\d{9}$/.test(digits)) {
        return `+91${digits}`
    }

    if (/^0[6-9]\d{9}$/.test(digits)) {
        return `+91${digits.slice(1)}`
    }

    if (/^91[6-9]\d{9}$/.test(digits)) {
        return `+${digits}`
    }

    return null
}
