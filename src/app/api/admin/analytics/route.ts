import { prisma } from "@/lib/prisma"
import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"

export const dynamic = "force-dynamic"

interface UserLtvMap {
    id: string
    name: string | null
    email: string
    webinarSpend: number
    subscriptionSpend: number
    totalLtv: number
    transactionCount: number
    firstPurchaseDate: Date | null
    latestPurchaseDate: Date | null
}

function getMonthKey(date: Date): string {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, "0")
    return `${year}-${month}`
}

function formatMonthLabel(monthKey: string): string {
    const [year, month] = monthKey.split("-")
    const date = new Date(parseInt(year, 10), parseInt(month, 10) - 1, 1)
    return date.toLocaleDateString("en-US", { month: "short", year: "numeric" })
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000
const PENDING_GRACE_MS = 7 * 24 * 60 * 60 * 1000

function toIstDateString(date: Date): string {
    const ist = new Date(date.getTime() + IST_OFFSET_MS)
    const y = ist.getUTCFullYear()
    const m = String(ist.getUTCMonth() + 1).padStart(2, "0")
    const d = String(ist.getUTCDate()).padStart(2, "0")
    return `${y}-${m}-${d}`
}

function parseIstStart(dateStr: string): Date {
    const [y, m, d] = dateStr.split("-").map((n) => parseInt(n, 10))
    return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0) - IST_OFFSET_MS)
}

function parseIstEnd(dateStr: string): Date {
    const [y, m, d] = dateStr.split("-").map((n) => parseInt(n, 10))
    return new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999) - IST_OFFSET_MS)
}

function getIstMondayDateString(date: Date): string {
    const ist = new Date(date.getTime() + IST_OFFSET_MS)
    const day = ist.getUTCDay() // 0=Sun .. 6=Sat
    const diffToMonday = day === 0 ? -6 : 1 - day
    const monday = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + diffToMonday))
    const y = monday.getUTCFullYear()
    const m = String(monday.getUTCMonth() + 1).padStart(2, "0")
    const d = String(monday.getUTCDate()).padStart(2, "0")
    return `${y}-${m}-${d}`
}

function addDaysToDateString(dateStr: string, days: number): string {
    const [y, m, d] = dateStr.split("-").map((n) => parseInt(n, 10))
    const next = new Date(Date.UTC(y, m - 1, d + days))
    return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`
}

function formatWeekRangeLabel(startStr: string, endStr: string): string {
    const start = parseIstStart(startStr)
    const end = parseIstStart(endStr)
    const startFmt = start.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "Asia/Kolkata" })
    const endFmt = end.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Kolkata" })
    return `${startFmt} – ${endFmt}`
}

function getEffectiveEndDate(sub: {
    currentEndAt: Date | null
    currentStartAt: Date | null
    planKey: string
}): Date | null {
    if (sub.currentEndAt) return new Date(sub.currentEndAt)
    if (!sub.currentStartAt) return null
    const end = new Date(sub.currentStartAt)
    if (sub.planKey === "MONTHLY") end.setMonth(end.getMonth() + 1)
    else if (sub.planKey === "YEARLY") end.setFullYear(end.getFullYear() + 1)
    else end.setMonth(end.getMonth() + 3)
    return end
}

/**
 * Returns the true cycle/termination date for retention & due-date checks.
 * If a subscription halted or ended earlier (e.g., endedAt = Sep 24 while currentEndAt = Dec 19),
 * endedAt is used so already-terminated subscriptions are not counted in future months/weeks.
 */
function getEffectiveCycleOrTerminationDate(sub: {
    status: string
    endedAt: Date | null
    currentEndAt: Date | null
    currentStartAt: Date | null
    planKey: string
}): Date | null {
    const cycleEnd = getEffectiveEndDate(sub)
    if (sub.endedAt && (sub.status === "HALTED" || sub.status === "CANCELLED" || sub.status === "EXPIRED")) {
        const ended = new Date(sub.endedAt)
        if (!cycleEnd || ended < cycleEnd) {
            return ended
        }
    }
    return cycleEnd
}

function computeAccessLossInfo(
    sub: {
        status: string
        planKey: string
        paidCount: number
        currentStartAt: Date | null
        currentEndAt: Date | null
        cancelledAt: Date | null
        cancelRequestedAt: Date | null
        endedAt: Date | null
        updatedAt: Date
        charges: Array<{ status: string }>
    },
    now: Date
): {
    accessEndsAt: string | null
    accessStatus: "active_until" | "grace_until" | "lost" | "no_paid_access"
    accessNote: string
} {
    const hasCaptured = sub.charges.some((c) => c.status === "CAPTURED") || sub.paidCount > 0
    const effectiveEnd = getEffectiveEndDate(sub)

    if (sub.status === "PENDING") {
        const anchor = sub.currentEndAt || sub.updatedAt
        const graceEnd = new Date(new Date(anchor).getTime() + PENDING_GRACE_MS)
        const active = graceEnd > now
        return {
            accessEndsAt: graceEnd.toISOString(),
            accessStatus: active ? "grace_until" : "lost",
            accessNote: active ? "7-day payment grace active" : "Grace period expired",
        }
    }

    if (sub.status === "HALTED") {
        const lostDate = sub.endedAt || sub.updatedAt || effectiveEnd
        return {
            accessEndsAt: lostDate ? new Date(lostDate).toISOString() : null,
            accessStatus: "lost",
            accessNote: "Retries exhausted (access lost)",
        }
    }

    if (!hasCaptured) {
        const lostDate = sub.cancelledAt || sub.updatedAt
        return {
            accessEndsAt: lostDate ? new Date(lostDate).toISOString() : null,
            accessStatus: "no_paid_access",
            accessNote: "Payment not captured",
        }
    }

    if (effectiveEnd) {
        const active = effectiveEnd > now
        return {
            accessEndsAt: effectiveEnd.toISOString(),
            accessStatus: active ? "active_until" : "lost",
            accessNote: active ? "Access active until cycle end" : "Billing cycle ended",
        }
    }

    return {
        accessEndsAt: null,
        accessStatus: "lost",
        accessNote: "End date unavailable",
    }
}

export async function GET(request: NextRequest) {
    try {
        if (!(await isAdminAuthenticated())) {
            return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
        }

        const { searchParams } = new URL(request.url)
        const timeframe = searchParams.get("timeframe") || "12m" // "3m", "6m", "12m", "all", "month"
        const selectedMonth = searchParams.get("month") // "YYYY-MM" e.g., "2026-03"
        const weekStartParam = searchParams.get("weekStart") // "YYYY-MM-DD"
        const weekEndParam = searchParams.get("weekEnd") // "YYYY-MM-DD"

        const now = new Date()

        // 1. Fetch Subscriptions & Charges (Only Real Paid/Active Subscriptions)
        const subscriptions = await prisma.insightsSubscription.findMany({
            where: {
                OR: [
                    { paidCount: { gt: 0 } },
                    { status: { in: ["ACTIVE", "AUTHENTICATED", "CANCELLED", "CANCEL_REQUESTED", "PAUSED"] } },
                    { charges: { some: {} } },
                ],
            },
            include: {
                charges: {
                    orderBy: { createdAt: "asc" },
                },
                user: {
                    select: {
                        id: true,
                        name: true,
                        email: true,
                        createdAt: true,
                    },
                },
            },
            orderBy: { createdAt: "asc" },
        })

        // 2. Fetch Webinar Payments (Only SUCCESS status) + Registrations + Payment-Issue Subs in parallel
        const [webinarPayments, webinarRegistrations, paymentIssueSubs] = await Promise.all([
            prisma.payment.findMany({
                where: { status: "SUCCESS" },
                include: {
                    user: {
                        select: {
                            id: true,
                            name: true,
                            email: true,
                            createdAt: true,
                        },
                    },
                },
                orderBy: { createdAt: "asc" },
            }),
            prisma.registration.findMany({
                where: { paymentStatus: { in: ["paid", "confirmed", "success", "SUCCESS"] } },
                orderBy: { createdAt: "asc" },
            }),
            prisma.insightsSubscription.findMany({
                where: {
                    OR: [
                        { status: { in: ["PENDING", "HALTED"] } },
                        { charges: { some: { status: { in: ["FAILED", "CREATED"] } } } },
                    ],
                },
                include: {
                    charges: { orderBy: { createdAt: "asc" } },
                    user: { select: { id: true, name: true, email: true } },
                },
                orderBy: { updatedAt: "desc" },
            }),
        ])

        // Collect all distinct months from real data
        const monthSet = new Set<string>()

        // Add last 12 months by default to ensure continuous timeline
        for (let i = 11; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
            monthSet.add(getMonthKey(d))
        }

        subscriptions.forEach((sub) => {
            if (sub.createdAt) monthSet.add(getMonthKey(sub.createdAt))
            if (sub.currentStartAt) monthSet.add(getMonthKey(sub.currentStartAt))
            if (sub.cancelledAt) monthSet.add(getMonthKey(sub.cancelledAt))
            sub.charges.forEach((c) => {
                const date = c.chargedAt || c.createdAt
                if (date) monthSet.add(getMonthKey(new Date(date)))
            })
        })

        webinarPayments.forEach((p) => {
            const date = p.paidAt || p.createdAt
            if (date) monthSet.add(getMonthKey(date))
        })

        const allMonthsSorted = Array.from(monthSet).sort()

        // Filter months based on requested timeframe / month selection
        let filteredMonths = [...allMonthsSorted]

        if (timeframe === "3m") {
            filteredMonths = filteredMonths.slice(-3)
        } else if (timeframe === "6m") {
            filteredMonths = filteredMonths.slice(-6)
        } else if (timeframe === "12m") {
            filteredMonths = filteredMonths.slice(-12)
        } else if (timeframe === "month" && selectedMonth) {
            filteredMonths = filteredMonths.filter((m) => m === selectedMonth)
        }

        // Build user-level subscription index to detect re-subscribers
        // (prevents counting a user who switched to a new subscription row as churned)
        const subsByUserId = new Map<string, typeof subscriptions>()
        subscriptions.forEach((s) => {
            const list = subsByUserId.get(s.userId) || []
            list.push(s)
            subsByUserId.set(s.userId, list)
        })

        const hasUserResubscribedNear = (sub: (typeof subscriptions)[number], endAt: Date | null): boolean => {
            if (!endAt) return false
            const userSubs = subsByUserId.get(sub.userId) || []
            const windowStart = new Date(endAt.getTime() - 7 * 24 * 60 * 60 * 1000)
            const windowEnd = new Date(endAt.getTime() + 30 * 24 * 60 * 60 * 1000)

            return userSubs.some((other) => {
                if (other.id === sub.id) return false
                const otherCaptured = other.charges.filter((c) => c.status === "CAPTURED")
                const otherHasPaid = otherCaptured.length > 0 || other.paidCount > 0 || other.status === "ACTIVE" || other.status === "AUTHENTICATED"
                if (!otherHasPaid) return false

                const otherStart = otherCaptured[0]?.chargedAt || otherCaptured[0]?.createdAt || other.currentStartAt || other.createdAt
                const otherEnd = getEffectiveEndDate(other)
                const startedNearEnd = otherStart >= windowStart && otherStart <= windowEnd
                const coversPastEnd = otherEnd !== null && otherEnd > endAt
                return startedNearEnd || coversPastEnd
            })
        }

        // ==========================================
        // RETENTION RATE METRICS BY MONTH
        // ==========================================
        // A renewal charge (2nd, 3rd, etc. CAPTURED charge) is mapped to the month in which it was charged.
        const monthlyRetentionData = filteredMonths.map((monthKey) => {
            const [yearStr, monthStr] = monthKey.split("-")
            const monthEnd = new Date(parseInt(yearStr, 10), parseInt(monthStr, 10), 0, 23, 59, 59, 999)
            let retained = 0
            let cancelled = 0

            subscriptions.forEach((sub) => {
                const capturedCharges = sub.charges.filter((c) => c.status === "CAPTURED")
                const renewalChargesInMonth = capturedCharges.filter((c, idx) => {
                    if (idx === 0) return false // 1st CAPTURED charge is initial purchase
                    const date = c.chargedAt || c.createdAt
                    return date && getMonthKey(new Date(date)) === monthKey
                })

                if (renewalChargesInMonth.length > 0) {
                    retained += renewalChargesInMonth.length
                } else if (sub.paidCount >= 2 && capturedCharges.length === 0) {
                    const startAt = sub.currentStartAt ? new Date(sub.currentStartAt) : null
                    if (startAt && getMonthKey(startAt) === monthKey) {
                        retained++
                    }
                }

                // Check if cancelled/halted with effective end in this month (and user did not re-subscribe)
                const isCancelled =
                    sub.status === "CANCELLED" ||
                    sub.status === "CANCEL_REQUESTED" ||
                    sub.status === "HALTED" ||
                    sub.cancelledAt !== null ||
                    sub.cancelRequestedAt !== null

                const endAt = getEffectiveCycleOrTerminationDate(sub)
                if (
                    renewalChargesInMonth.length === 0 &&
                    isCancelled &&
                    endAt &&
                    endAt <= monthEnd &&
                    getMonthKey(endAt) === monthKey &&
                    !hasUserResubscribedNear(sub, endAt)
                ) {
                    cancelled++
                }
            })

            const totalDue = retained + cancelled
            const retentionRatePct = totalDue > 0 ? Math.round((retained / totalDue) * 1000) / 10 : 100.0

            return {
                monthKey,
                monthLabel: formatMonthLabel(monthKey),
                totalDue,
                retained,
                cancelled,
                retentionRatePct,
            }
        })

        // Overall KPI Retention Rate Across All Subscriptions
        let renewedCount = 0
        let renewalCancelledPastDueCount = 0
        let cancellationPendingFutureCount = 0
        let initialCycleActiveCount = 0

        subscriptions.forEach((sub) => {
            const capturedCharges = sub.charges.filter((c) => c.status === "CAPTURED")
            const hasRenewed = sub.paidCount >= 2 || capturedCharges.length >= 2
            const isCancelled =
                sub.status === "CANCELLED" ||
                sub.status === "CANCEL_REQUESTED" ||
                sub.status === "HALTED" ||
                sub.cancelledAt !== null ||
                sub.cancelRequestedAt !== null

            const endAt = getEffectiveCycleOrTerminationDate(sub)
            const isPastDue = endAt ? endAt <= now : false

            if (hasRenewed) {
                renewedCount++
            } else if (isCancelled) {
                if (isPastDue) {
                    if (!hasUserResubscribedNear(sub, endAt)) {
                        renewalCancelledPastDueCount++
                    }
                } else {
                    cancellationPendingFutureCount++
                    initialCycleActiveCount++
                }
            } else {
                initialCycleActiveCount++
            }
        })

        const totalRenewalDueCount = renewedCount + renewalCancelledPastDueCount
        const currentRetentionRatePct =
            totalRenewalDueCount > 0 ? Math.round((renewedCount / totalRenewalDueCount) * 1000) / 10 : 100.0

        // ==========================================
        // CANCELLED, PAUSED & PAYMENT-NOT-CAPTURED SUBSCRIBERS DETAILS
        // ==========================================
        const cancelledAndIssueMap = new Map<string, (typeof subscriptions)[number]>()
        subscriptions
            .filter(
                (s) =>
                    s.status === "CANCELLED" ||
                    s.status === "CANCEL_REQUESTED" ||
                    s.status === "PAUSED" ||
                    s.status === "HALTED" ||
                    s.cancelledAt !== null ||
                    s.cancelRequestedAt !== null
            )
            .forEach((s) => cancelledAndIssueMap.set(s.id, s))

        paymentIssueSubs.forEach((s) => {
            const hasPendingOrHalted = s.status === "PENDING" || s.status === "HALTED"
            const hasUncapturedCharge =
                s.charges.some((c) => c.status === "FAILED" || c.status === "CREATED") &&
                !s.charges.some((c) => c.status === "CAPTURED")
            if (hasPendingOrHalted || hasUncapturedCharge) {
                if (!cancelledAndIssueMap.has(s.id)) {
                    cancelledAndIssueMap.set(s.id, s as unknown as (typeof subscriptions)[number])
                }
            }
        })

        const cancelledSubscribers = Array.from(cancelledAndIssueMap.values())
            .map((s) => {
                let amountPaid = 0
                if (s.charges && s.charges.length > 0) {
                    s.charges.forEach((c) => {
                        if (c.status === "CAPTURED") {
                            amountPaid += c.amount > 10000 ? Math.round(c.amount / 100) : c.amount
                        }
                    })
                } else {
                    const notesObj =
                        s.notes && typeof s.notes === "object" && !Array.isArray(s.notes)
                            ? (s.notes as Record<string, unknown>)
                            : null
                    if (typeof notesObj?.amountPaid === "number") {
                        amountPaid += notesObj.amountPaid
                    }
                }

                const accessInfo = computeAccessLossInfo(s, now)
                const hasPaymentIssue =
                    s.status === "PENDING" ||
                    s.status === "HALTED" ||
                    s.charges.some((c) => c.status === "FAILED") ||
                    (s.charges.some((c) => c.status === "CREATED") && !s.charges.some((c) => c.status === "CAPTURED"))

                return {
                    id: s.id,
                    userName: s.user?.name || "Member",
                    userEmail: s.user?.email || "No Email",
                    planKey: s.planKey,
                    status: s.status,
                    cancelledAt: s.cancelledAt,
                    cancelRequestedAt: s.cancelRequestedAt,
                    createdAt: s.createdAt,
                    paidCount: s.paidCount,
                    amountPaid,
                    accessEndsAt: accessInfo.accessEndsAt,
                    accessStatus: accessInfo.accessStatus,
                    accessNote: accessInfo.accessNote,
                    hasPaymentIssue,
                }
            })
            .sort((a, b) => {
                const dateA = a.cancelledAt || a.cancelRequestedAt || a.createdAt
                const dateB = b.cancelledAt || b.cancelRequestedAt || b.createdAt
                return new Date(dateB).getTime() - new Date(dateA).getTime()
            })

        // ==========================================
        // LIFETIME VALUE (LTV) & RECOGNIZED REVENUE
        // ==========================================
        const customerMap = new Map<string, UserLtvMap>()

        const getOrCreateCustomer = (email: string, userId?: string, name?: string | null, userCreatedAt?: Date) => {
            const key = (email || userId || `unknown_${Math.random()}`).toLowerCase().trim()
            if (!customerMap.has(key)) {
                customerMap.set(key, {
                    id: userId || key,
                    name: name || null,
                    email: email.toLowerCase().trim(),
                    webinarSpend: 0,
                    subscriptionSpend: 0,
                    totalLtv: 0,
                    transactionCount: 0,
                    firstPurchaseDate: userCreatedAt || null,
                    latestPurchaseDate: null,
                })
            }
            const cust = customerMap.get(key)!
            if (name && !cust.name) cust.name = name
            if (userId && cust.id.startsWith("unknown_")) cust.id = userId
            return cust
        }

        // 1. Process Webinar Payments (Recognized Revenue)
        let totalWebinarRevenue = 0
        webinarPayments.forEach((p) => {
            const email = p.user?.email
            if (!email) return
            const cust = getOrCreateCustomer(email, p.user?.id, p.user?.name, p.user?.createdAt)

            const rupees = p.amount > 10000 ? Math.round(p.amount / 100) : p.amount
            totalWebinarRevenue += rupees
            cust.webinarSpend += rupees
            cust.totalLtv += rupees
            cust.transactionCount++

            const txDate = p.paidAt || p.createdAt
            if (txDate) {
                if (!cust.firstPurchaseDate || txDate < cust.firstPurchaseDate) cust.firstPurchaseDate = txDate
                if (!cust.latestPurchaseDate || txDate > cust.latestPurchaseDate) cust.latestPurchaseDate = txDate
            }
        })

        // 2. Process Subscription Charges (Recognized Revenue)
        let totalSubscriptionRevenue = 0
        subscriptions.forEach((sub) => {
            const email = sub.user?.email
            if (!email) return
            const cust = getOrCreateCustomer(email, sub.user?.id, sub.user?.name, sub.user?.createdAt)

            let subRev = 0
            if (sub.charges && sub.charges.length > 0) {
                sub.charges.forEach((c) => {
                    if (c.status === "CAPTURED" || c.status === "CREATED") {
                        const rupees = c.amount > 10000 ? Math.round(c.amount / 100) : c.amount
                        subRev += rupees
                        const txDate = c.chargedAt || c.createdAt
                        if (txDate) {
                            if (!cust.firstPurchaseDate || txDate < cust.firstPurchaseDate) cust.firstPurchaseDate = txDate
                            if (!cust.latestPurchaseDate || txDate > cust.latestPurchaseDate) cust.latestPurchaseDate = txDate
                        }
                    }
                })
            } else {
                const notesObj = sub.notes && typeof sub.notes === "object" && !Array.isArray(sub.notes)
                    ? (sub.notes as Record<string, unknown>)
                    : null
                if (typeof notesObj?.amountPaid === "number") {
                    subRev += notesObj.amountPaid
                }
            }

            totalSubscriptionRevenue += subRev
            cust.subscriptionSpend += subRev
            cust.totalLtv += subRev
            cust.transactionCount += Math.max(1, sub.charges.length)

            if (sub.createdAt) {
                if (!cust.firstPurchaseDate || sub.createdAt < cust.firstPurchaseDate) cust.firstPurchaseDate = sub.createdAt
                if (!cust.latestPurchaseDate || sub.createdAt > cust.latestPurchaseDate) cust.latestPurchaseDate = sub.createdAt
            }
        })

        const allCustomers = Array.from(customerMap.values())
        const payingCustomers = allCustomers.filter((c) => c.totalLtv > 0)

        const totalRevenue = totalWebinarRevenue + totalSubscriptionRevenue
        const totalCustomerCount = payingCustomers.length
        const averageLtv = totalCustomerCount > 0 ? Math.round(totalRevenue / totalCustomerCount) : 0

        // Sort Top Customers by LTV
        const topCustomers = [...payingCustomers]
            .sort((a, b) => b.totalLtv - a.totalLtv)
            .slice(0, 25)

        // LTV Tiers Breakdown
        const ltvTiers = {
            under1k: payingCustomers.filter((c) => c.totalLtv < 1000).length,
            between1k3k: payingCustomers.filter((c) => c.totalLtv >= 1000 && c.totalLtv < 3000).length,
            between3k5k: payingCustomers.filter((c) => c.totalLtv >= 3000 && c.totalLtv < 5000).length,
            between5k10k: payingCustomers.filter((c) => c.totalLtv >= 5000 && c.totalLtv < 10000).length,
            above10k: payingCustomers.filter((c) => c.totalLtv >= 10000).length,
        }

        // Monthly LTV Trend
        const monthlyLtvTrend = filteredMonths.map((monthKey) => {
            const [yearStr, monthStr] = monthKey.split("-")
            const monthEnd = new Date(parseInt(yearStr, 10), parseInt(monthStr, 10), 0, 23, 59, 59, 999)

            const activeCustomersUpToMonth = payingCustomers.filter(
                (c) => c.firstPurchaseDate && new Date(c.firstPurchaseDate) <= monthEnd
            )

            const totalRevUpToMonth = activeCustomersUpToMonth.reduce((acc, c) => acc + c.totalLtv, 0)
            const count = activeCustomersUpToMonth.length
            const avgLtvMonth = count > 0 ? Math.round(totalRevUpToMonth / count) : 0

            return {
                monthKey,
                monthLabel: formatMonthLabel(monthKey),
                customerCount: count,
                cumulativeRevenue: totalRevUpToMonth,
                avgLtv: avgLtvMonth,
            }
        })

        // Active Subscribers Count (Exact 113)
        const activeSubscribersCount = subscriptions.filter(
            (s) => s.status === "ACTIVE" || s.status === "AUTHENTICATED"
        ).length

        // ==========================================
        // MONTHLY SALES & REVENUE BREAKDOWN
        // ==========================================
        const monthlySalesMap: Record<string, {
            totalSales: number
            subscriptionSales: number
            subscriptionCount: number
            webinarSales: number
            webinarCount: number
        }> = {}

        const ensureMonthSales = (mKey: string) => {
            if (!monthlySalesMap[mKey]) {
                monthlySalesMap[mKey] = {
                    totalSales: 0,
                    subscriptionSales: 0,
                    subscriptionCount: 0,
                    webinarSales: 0,
                    webinarCount: 0,
                }
            }
            return monthlySalesMap[mKey]
        }

        allMonthsSorted.forEach((mKey) => ensureMonthSales(mKey))

        // 1. Map Webinar Payments to payment month
        webinarPayments.forEach((p) => {
            const date = p.paidAt || p.createdAt
            if (!date) return
            const mKey = getMonthKey(date)
            const rupees = p.amount > 10000 ? Math.round(p.amount / 100) : p.amount
            const entry = ensureMonthSales(mKey)
            entry.totalSales += rupees
            entry.webinarSales += rupees
            entry.webinarCount++
        })

        // 2. Map Subscription Charges & Manual Grants to charge month
        subscriptions.forEach((sub) => {
            if (sub.charges && sub.charges.length > 0) {
                sub.charges.forEach((c) => {
                    if (c.status === "CAPTURED" || c.status === "CREATED") {
                        const date = c.chargedAt || c.createdAt
                        if (!date) return
                        const mKey = getMonthKey(new Date(date))
                        const rupees = c.amount > 10000 ? Math.round(c.amount / 100) : c.amount
                        const entry = ensureMonthSales(mKey)
                        entry.totalSales += rupees
                        entry.subscriptionSales += rupees
                        entry.subscriptionCount++
                    }
                })
            } else {
                const notesObj = sub.notes && typeof sub.notes === "object" && !Array.isArray(sub.notes)
                    ? (sub.notes as Record<string, unknown>)
                    : null
                const amt = typeof notesObj?.amountPaid === "number" ? notesObj.amountPaid : 0
                if (amt > 0) {
                    const date = notesObj?.grantedAt ? new Date(notesObj.grantedAt as string) : sub.createdAt
                    if (date) {
                        const mKey = getMonthKey(new Date(date))
                        const entry = ensureMonthSales(mKey)
                        entry.totalSales += amt
                        entry.subscriptionSales += amt
                        entry.subscriptionCount++
                    }
                }
            }
        })

        // Sort chronologically ascending to calculate month-over-month growth
        const chronologicalMonths = Object.keys(monthlySalesMap).sort()
        const allMonthlySalesList = chronologicalMonths.map((mKey, idx) => {
            const current = monthlySalesMap[mKey]
            const prevMonthKey = idx > 0 ? chronologicalMonths[idx - 1] : null
            const prev = prevMonthKey ? monthlySalesMap[prevMonthKey] : null

            let momGrowthPct: number | null = null
            if (prev && prev.totalSales > 0) {
                momGrowthPct = Math.round(((current.totalSales - prev.totalSales) / prev.totalSales) * 1000) / 10
            }

            const subscriptionPct = current.totalSales > 0
                ? Math.round((current.subscriptionSales / current.totalSales) * 1000) / 10
                : 0
            const webinarPct = current.totalSales > 0
                ? Math.round((current.webinarSales / current.totalSales) * 1000) / 10
                : 0

            return {
                monthKey: mKey,
                monthLabel: formatMonthLabel(mKey),
                totalSales: current.totalSales,
                subscriptionSales: current.subscriptionSales,
                subscriptionCount: current.subscriptionCount,
                webinarSales: current.webinarSales,
                webinarCount: current.webinarCount,
                subscriptionPct,
                webinarPct,
                momGrowthPct,
            }
        })

        const activeMonthlySales = allMonthlySalesList.filter((m) => m.totalSales > 0 || m.monthKey >= "2026-03")

        // ==========================================
        // WEEKLY & CUSTOM TIMELINE BREAKDOWN
        // ==========================================
        const currentMonday = getIstMondayDateString(now)
        const activeWeekStart =
            weekStartParam && /^\d{4}-\d{2}-\d{2}$/.test(weekStartParam) ? weekStartParam : currentMonday
        const activeWeekEnd =
            weekEndParam && /^\d{4}-\d{2}-\d{2}$/.test(weekEndParam)
                ? weekEndParam
                : addDaysToDateString(activeWeekStart, 6)

        const computeWindowMetrics = (startStr: string, endStr: string, includeDetails: boolean) => {
            const rangeStart = parseIstStart(startStr)
            const rangeEnd = parseIstEnd(endStr)
            const inRange = (d: Date | string | null | undefined) => {
                if (!d) return false
                const dt = new Date(d)
                return dt >= rangeStart && dt <= rangeEnd
            }

            let renewedCount = 0
            let renewalRevenue = 0
            let notRenewedCount = 0
            let pendingUpcomingCount = 0
            let newSubscriptionsCount = 0
            let newSubscriptionRevenue = 0
            let paymentNotCapturedCount = 0
            let paymentNotCapturedAmount = 0

            const renewedList: Array<{ name: string; email: string; planKey: string; amount: number; date: string }> = []
            const notRenewedList: Array<{ name: string; email: string; planKey: string; status: string; endDate: string; accessEndsAt: string | null }> = []
            const newSubsList: Array<{ name: string; email: string; planKey: string; amount: number; date: string }> = []
            const notCapturedList: Array<{ name: string; email: string; planKey: string; status: string; reason: string; amount: number; date: string; accessEndsAt: string | null }> = []
            const seenNotCapturedSubIds = new Set<string>()

            subscriptions.forEach((sub) => {
                const name = sub.user?.name || "Member"
                const email = sub.user?.email || "No Email"
                const capturedCharges = sub.charges.filter((c) => c.status === "CAPTURED")

                // 1. New subscriptions (first CAPTURED charge or manual grant in window)
                if (capturedCharges.length > 0) {
                    const first = capturedCharges[0]
                    if (inRange(first.chargedAt || first.createdAt)) {
                        const rupees = first.amount > 10000 ? Math.round(first.amount / 100) : first.amount
                        newSubscriptionsCount++
                        newSubscriptionRevenue += rupees
                        if (includeDetails) {
                            newSubsList.push({
                                name,
                                email,
                                planKey: sub.planKey,
                                amount: rupees,
                                date: new Date(first.chargedAt || first.createdAt).toISOString(),
                            })
                        }
                    }
                } else if (sub.charges.length === 0) {
                    const notesObj =
                        sub.notes && typeof sub.notes === "object" && !Array.isArray(sub.notes)
                            ? (sub.notes as Record<string, unknown>)
                            : null
                    const amt = typeof notesObj?.amountPaid === "number" ? notesObj.amountPaid : 0
                    const grantDate = notesObj?.grantedAt ? new Date(notesObj.grantedAt as string) : sub.createdAt
                    if (amt > 0 && inRange(grantDate)) {
                        newSubscriptionsCount++
                        newSubscriptionRevenue += amt
                        if (includeDetails) {
                            newSubsList.push({
                                name,
                                email,
                                planKey: sub.planKey,
                                amount: amt,
                                date: new Date(grantDate).toISOString(),
                            })
                        }
                    }
                }

                // 2. Renewals (2nd+ CAPTURED charge in window)
                const renewalCharges = capturedCharges.filter(
                    (c, idx) => idx >= 1 && inRange(c.chargedAt || c.createdAt)
                )
                if (renewalCharges.length > 0) {
                    renewalCharges.forEach((rc) => {
                        const rupees = rc.amount > 10000 ? Math.round(rc.amount / 100) : rc.amount
                        renewedCount++
                        renewalRevenue += rupees
                        if (includeDetails) {
                            renewedList.push({
                                name,
                                email,
                                planKey: sub.planKey,
                                amount: rupees,
                                date: new Date(rc.chargedAt || rc.createdAt).toISOString(),
                            })
                        }
                    })
                } else if (sub.paidCount >= 2 && capturedCharges.length === 0 && inRange(sub.currentStartAt)) {
                    renewedCount++
                    if (includeDetails && sub.currentStartAt) {
                        renewedList.push({
                            name,
                            email,
                            planKey: sub.planKey,
                            amount: 0,
                            date: new Date(sub.currentStartAt).toISOString(),
                        })
                    }
                }

                // 3. Cancelled / Halted due in window without renewing (using true termination/cycle end date, excluding re-subscribers)
                const isCancelledOrHalted =
                    sub.status === "CANCELLED" ||
                    sub.status === "CANCEL_REQUESTED" ||
                    sub.status === "HALTED" ||
                    sub.cancelledAt !== null ||
                    sub.cancelRequestedAt !== null
                const endAt = getEffectiveCycleOrTerminationDate(sub)
                if (renewalCharges.length === 0 && endAt && inRange(endAt)) {
                    if (isCancelledOrHalted) {
                        if (!hasUserResubscribedNear(sub, endAt)) {
                            notRenewedCount++
                            if (includeDetails) {
                                const accessInfo = computeAccessLossInfo(sub, now)
                                notRenewedList.push({
                                    name,
                                    email,
                                    planKey: sub.planKey,
                                    status: sub.status,
                                    endDate: endAt.toISOString(),
                                    accessEndsAt: accessInfo.accessEndsAt,
                                })
                            }
                        }
                    } else if (sub.status === "ACTIVE" && endAt > now) {
                        pendingUpcomingCount++
                    }
                }
            })

            // 4. Payment-not-captured issues in window
            paymentIssueSubs.forEach((sub) => {
                const name = sub.user?.name || "Member"
                const email = sub.user?.email || "No Email"
                const failedOrPendingCharges = sub.charges.filter(
                    (c) => (c.status === "FAILED" || c.status === "CREATED") && inRange(c.createdAt)
                )
                const subIssueDate = getEffectiveCycleOrTerminationDate(sub) || sub.updatedAt
                const isSubStatusIssue = (sub.status === "PENDING" || sub.status === "HALTED") && inRange(subIssueDate)

                if (failedOrPendingCharges.length > 0 && !sub.charges.some((c) => c.status === "CAPTURED" && inRange(c.chargedAt || c.createdAt))) {
                    const latestBad = failedOrPendingCharges[failedOrPendingCharges.length - 1]
                    const rupees = latestBad.amount > 10000 ? Math.round(latestBad.amount / 100) : latestBad.amount
                    paymentNotCapturedCount++
                    paymentNotCapturedAmount += rupees
                    seenNotCapturedSubIds.add(sub.id)
                    if (includeDetails) {
                        const accessInfo = computeAccessLossInfo(sub, now)
                        notCapturedList.push({
                            name,
                            email,
                            planKey: sub.planKey,
                            status: sub.status,
                            reason: latestBad.failureReason || (latestBad.status === "FAILED" ? "Charge failed" : "Payment not captured"),
                            amount: rupees,
                            date: new Date(latestBad.createdAt).toISOString(),
                            accessEndsAt: accessInfo.accessEndsAt,
                        })
                    }
                } else if (isSubStatusIssue && !seenNotCapturedSubIds.has(sub.id)) {
                    const fallbackAmt = sub.planKey === "YEARLY" ? 7200 : sub.planKey === "MONTHLY" ? 900 : 2100
                    paymentNotCapturedCount++
                    paymentNotCapturedAmount += fallbackAmt
                    seenNotCapturedSubIds.add(sub.id)
                    if (includeDetails) {
                        const accessInfo = computeAccessLossInfo(sub, now)
                        notCapturedList.push({
                            name,
                            email,
                            planKey: sub.planKey,
                            status: sub.status,
                            reason: sub.status === "HALTED" ? "Retries exhausted" : "Renewal payment pending",
                            amount: fallbackAmt,
                            date: new Date(subIssueDate).toISOString(),
                            accessEndsAt: accessInfo.accessEndsAt,
                        })
                    }
                }
            })

            // 5. Webinar signups in window (SUCCESS payments + deduplicated registrations)
            let webinarSignupsCount = 0
            let webinarRevenue = 0
            const seenWebinarKeys = new Set<string>()
            const webinarList: Array<{ name: string; email: string; eventId: string; amount: number; date: string }> = []

            webinarPayments.forEach((p) => {
                const txDate = p.paidAt || p.createdAt
                if (!inRange(txDate)) return
                const email = (p.user?.email || "").toLowerCase().trim()
                if (email) seenWebinarKeys.add(`${email}|${p.eventId}`)
                const rupees = p.amount > 10000 ? Math.round(p.amount / 100) : p.amount
                webinarSignupsCount++
                webinarRevenue += rupees
                if (includeDetails) {
                    webinarList.push({
                        name: p.user?.name || "Attendee",
                        email: p.user?.email || "No Email",
                        eventId: p.eventId,
                        amount: rupees,
                        date: new Date(txDate).toISOString(),
                    })
                }
            })

            webinarRegistrations.forEach((r) => {
                if (!inRange(r.createdAt)) return
                const key = `${r.email.toLowerCase().trim()}|${r.seminarSlug}`
                if (seenWebinarKeys.has(key)) return
                seenWebinarKeys.add(key)
                webinarSignupsCount++
                if (includeDetails) {
                    webinarList.push({
                        name: r.name,
                        email: r.email,
                        eventId: r.seminarSlug,
                        amount: 0,
                        date: new Date(r.createdAt).toISOString(),
                    })
                }
            })

            const dueForRenewalCount = renewedCount + notRenewedCount
            const retentionRatePct =
                dueForRenewalCount > 0 ? Math.round((renewedCount / dueForRenewalCount) * 1000) / 10 : null

            return {
                weekStart: startStr,
                weekEnd: endStr,
                weekLabel: formatWeekRangeLabel(startStr, endStr),
                dueForRenewalCount,
                renewedCount,
                notRenewedCount,
                pendingUpcomingCount,
                retentionRatePct,
                renewalRevenue,
                newSubscriptionsCount,
                newSubscriptionRevenue,
                webinarSignupsCount,
                webinarRevenue,
                paymentNotCapturedCount,
                paymentNotCapturedAmount,
                totalRevenue: newSubscriptionRevenue + renewalRevenue + webinarRevenue,
                ...(includeDetails
                    ? {
                          details: {
                              renewed: renewedList,
                              notRenewed: notRenewedList,
                              newSubscriptions: newSubsList,
                              webinarSignups: webinarList,
                              paymentNotCaptured: notCapturedList,
                          },
                      }
                    : {}),
            }
        }

        const weeklyHistory = Array.from({ length: 26 }, (_, idx) => {
            const wStart = addDaysToDateString(currentMonday, -idx * 7)
            const wEnd = addDaysToDateString(wStart, 6)
            return computeWindowMetrics(wStart, wEnd, false)
        })

        const selectedWeek = computeWindowMetrics(activeWeekStart, activeWeekEnd, true)

        return NextResponse.json({
            success: true,
            data: {
                availableMonths: allMonthsSorted.reverse(),
                selectedTimeframe: timeframe,
                selectedMonth: selectedMonth || null,
                monthlySales: [...activeMonthlySales].reverse(),
                weeklyAnalytics: {
                    selectedWeek,
                    weeklyHistory,
                },
                kpis: {
                    averageLtv,
                    totalRevenue,
                    totalWebinarRevenue,
                    totalSubscriptionRevenue,
                    totalPayingCustomers: totalCustomerCount,
                    currentRetentionRatePct,
                    retainedCount: renewedCount,
                    cancelledCount: renewalCancelledPastDueCount,
                    cancellationPendingFutureCount,
                    totalDueCount: totalRenewalDueCount,
                    initialCycleActiveCount,
                    activeSubscribers: activeSubscribersCount,
                },
                retention: {
                    monthly: monthlyRetentionData,
                    cancelledSubscribers,
                },
                ltv: {
                    averageLtv,
                    tiers: ltvTiers,
                    monthlyTrend: monthlyLtvTrend,
                    topCustomers,
                },
            },
        })
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return NextResponse.json({ success: false, error: message }, { status: 500 })
    }
}
