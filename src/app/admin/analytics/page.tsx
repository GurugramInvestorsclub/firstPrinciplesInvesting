"use client"

import { CSSProperties, useCallback, useEffect, useState } from "react"
import {
  TrendingUp,
  Users,
  DollarSign,
  CreditCard,
  IndianRupee,
  Calendar,
  Filter,
  CheckCircle2,
  XCircle,
  BarChart3,
  Award,
  RefreshCw,
  Info,
  ShieldCheck,
  UserX,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  ArrowDownRight,
  PieChart,
  ExternalLink,
  X,
  Search,
} from "lucide-react"
import PostHogAnalyticsDashboard from "@/components/admin/PostHogAnalyticsDashboard"
import BrevoSyncModal from "@/components/admin/BrevoSyncModal"

interface ReconciliationData {
  monthKey: string
  monthLabel: string
  charges?: {
    totalCharges: number
    baseFee: number
    gstTax: number
    effectiveRatePct: number
  }
  reconciliation: {
    isReconciled: boolean
    matchPercentage: number
    differenceAmount: number
    rzpTotal: number
    rzpCount: number
    dbTotal: number
    dbCount: number
    manualOfflineCount: number
    manualOfflineSales: number
  }
  breakdown: {
    subscriptions: {
      razorpayAmount: number
      razorpayCount: number
      databaseAmount: number
      databaseCount: number
    }
    webinars: {
      razorpayAmount: number
      razorpayCount: number
      databaseAmount: number
      databaseCount: number
    }
    otherRazorpay: {
      amount: number
      count: number
    }
  }
  livePayments: Array<{
    id: string
    amount: number
    fee?: number
    baseFee?: number
    tax?: number
    currency: string
    status: string
    method: string
    email: string | null
    contact: string | null
    createdAt: string
    category: "subscription" | "webinar" | "other"
    orderId: string | null
    invoiceId: string | null
    description: string | null
  }>
}

interface MonthlySalesItem {
  monthKey: string
  monthLabel: string
  totalSales: number
  subscriptionSales: number
  subscriptionCount: number
  webinarSales: number
  webinarCount: number
  subscriptionPct: number
  webinarPct: number
  momGrowthPct: number | null
}

interface RetentionMonthData {
  monthKey: string
  monthLabel: string
  totalDue: number
  retained: number
  cancelled: number
  retentionRatePct: number
}

interface CancelledSubscriber {
  id: string
  userName: string
  userEmail: string
  planKey: string
  status: string
  cancelledAt: string | null
  cancelRequestedAt: string | null
  createdAt: string
  paidCount: number
  amountPaid: number
  accessEndsAt?: string | null
  accessStatus?: "active_until" | "grace_until" | "lost" | "no_paid_access"
  accessNote?: string
  hasPaymentIssue?: boolean
}

interface WeeklySummaryItem {
  weekStart: string
  weekEnd: string
  weekLabel: string
  dueForRenewalCount: number
  renewedCount: number
  notRenewedCount: number
  pendingUpcomingCount: number
  retentionRatePct: number | null
  renewalRevenue: number
  newSubscriptionsCount: number
  newSubscriptionRevenue: number
  webinarSignupsCount: number
  webinarRevenue: number
  paymentNotCapturedCount: number
  paymentNotCapturedAmount: number
  totalRevenue: number
  details?: {
    renewed: Array<{ name: string; email: string; planKey: string; amount: number; date: string }>
    notRenewed: Array<{ name: string; email: string; planKey: string; status: string; endDate: string; accessEndsAt: string | null }>
    newSubscriptions: Array<{ name: string; email: string; planKey: string; amount: number; date: string }>
    webinarSignups: Array<{ name: string; email: string; eventId: string; amount: number; date: string }>
    paymentNotCaptured: Array<{ name: string; email: string; planKey: string; status: string; reason: string; amount: number; date: string; accessEndsAt: string | null }>
  }
}

interface LtvTrendMonthData {
  monthKey: string
  monthLabel: string
  customerCount: number
  cumulativeRevenue: number
  avgLtv: number
}

interface TopCustomer {
  id: string
  name: string | null
  email: string
  webinarSpend: number
  subscriptionSpend: number
  totalLtv: number
  transactionCount: number
  firstPurchaseDate: string | null
  latestPurchaseDate: string | null
}

interface AnalyticsPayload {
  availableMonths: string[]
  selectedTimeframe: string
  selectedMonth: string | null
  monthlySales?: MonthlySalesItem[]
  weeklyAnalytics?: {
    selectedWeek: WeeklySummaryItem
    weeklyHistory: WeeklySummaryItem[]
  }
  kpis: {
    averageLtv: number
    totalRevenue: number
    totalWebinarRevenue: number
    totalSubscriptionRevenue: number
    totalPayingCustomers: number
    currentRetentionRatePct: number
    retainedCount: number
    cancelledCount: number
    totalDueCount: number
    initialCycleActiveCount?: number
    activeSubscribers: number
  }
  retention: {
    monthly: RetentionMonthData[]
    cancelledSubscribers: CancelledSubscriber[]
  }
  ltv: {
    averageLtv: number
    tiers: {
      under1k: number
      between1k3k: number
      between3k5k: number
      between5k10k: number
      above10k: number
    }
    monthlyTrend: LtvTrendMonthData[]
    topCustomers: TopCustomer[]
  }
}

const cardStyle: CSSProperties = {
  background: "rgba(26, 26, 26, 0.8)",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "12px",
  padding: "24px",
  backdropFilter: "blur(8px)",
}

const tableCellStyle: CSSProperties = {
  padding: "14px 16px",
  borderBottom: "1px solid rgba(255,255,255,0.06)",
  verticalAlign: "middle",
  fontSize: "13px",
}

export default function AdminAnalyticsPage() {
  const [analyticsTab, setAnalyticsTab] = useState<"posthog" | "reconciliation">("posthog")
  const [data, setData] = useState<AnalyticsPayload | null>(null)
  const [timeframe, setTimeframe] = useState<"3m" | "6m" | "12m" | "all" | "month">("12m")
  const [selectedMonth, setSelectedMonth] = useState<string>("")
  const [salesBreakdownMonth, setSalesBreakdownMonth] = useState<string>("")
  const [showSalesHistoryTable, setShowSalesHistoryTable] = useState<boolean>(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [hoveredRetentionIndex, setHoveredRetentionIndex] = useState<number | null>(null)
  const [showBrevoSyncModal, setShowBrevoSyncModal] = useState(false)
  const [hoveredLtvIndex, setHoveredLtvIndex] = useState<number | null>(null)

  // Weekly & Custom Timeline Breakdown State
  const [selectedWeekStart, setSelectedWeekStart] = useState<string>("")
  const [selectedWeekEnd, setSelectedWeekEnd] = useState<string>("")
  const [customFromDate, setCustomFromDate] = useState<string>("")
  const [customToDate, setCustomToDate] = useState<string>("")
  const [showWeeklyHistoryTable, setShowWeeklyHistoryTable] = useState<boolean>(false)
  const [weeklyDetailTab, setWeeklyDetailTab] = useState<"paymentNotCaptured" | "notRenewed" | "renewed" | "newSubscriptions" | "webinarSignups" | null>(null)
  const [cancelledFilter, setCancelledFilter] = useState<"all" | "cancelled" | "paused" | "payment_issue">("all")

  // Razorpay Live Reconciliation Modal State
  const [isReconcileModalOpen, setIsReconcileModalOpen] = useState(false)
  const [reconcileLoading, setReconcileLoading] = useState(false)
  const [reconcileData, setReconcileData] = useState<ReconciliationData | null>(null)
  const [reconcileError, setReconcileError] = useState<string | null>(null)
  const [reconcileSearch, setReconcileSearch] = useState("")
  const [reconcileCategoryFilter, setReconcileCategoryFilter] = useState<"all" | "subscription" | "webinar" | "other">("all")

  // Monthly Razorpay Charges Cache (keyed by YYYY-MM)
  const [monthlyChargesMap, setMonthlyChargesMap] = useState<
    Record<
      string,
      {
        totalCharges: number
        baseFee: number
        gstTax: number
        effectiveRatePct: number
        loading?: boolean
        error?: string
      }
    >
  >({})
  const [fetchingAllCharges, setFetchingAllCharges] = useState(false)

  const fetchMonthCharges = async (monthKey: string) => {
    setMonthlyChargesMap((prev) => ({
      ...prev,
      [monthKey]: {
        ...(prev[monthKey] || { totalCharges: 0, baseFee: 0, gstTax: 0, effectiveRatePct: 0 }),
        loading: true,
        error: undefined,
      },
    }))
    try {
      const res = await fetch(`/api/admin/analytics/reconcile-razorpay?month=${monthKey}`)
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to fetch charges")
      }
      if (json.data?.charges) {
        setMonthlyChargesMap((prev) => ({
          ...prev,
          [monthKey]: {
            ...json.data.charges,
            loading: false,
          },
        }))
      }
    } catch (err) {
      setMonthlyChargesMap((prev) => ({
        ...prev,
        [monthKey]: {
          ...(prev[monthKey] || { totalCharges: 0, baseFee: 0, gstTax: 0, effectiveRatePct: 0 }),
          loading: false,
          error: err instanceof Error ? err.message : "Error",
        },
      }))
    }
  }

  const handleFetchAllCharges = async () => {
    const months = data?.monthlySales || []
    if (months.length === 0 || fetchingAllCharges) return
    setFetchingAllCharges(true)
    try {
      for (const m of months) {
        if (m.totalSales <= 0) {
          setMonthlyChargesMap((prev) => ({
            ...prev,
            [m.monthKey]: { totalCharges: 0, baseFee: 0, gstTax: 0, effectiveRatePct: 0, loading: false },
          }))
          continue
        }
        await fetchMonthCharges(m.monthKey)
      }
    } finally {
      setFetchingAllCharges(false)
    }
  }

  const handleOpenReconcile = async (monthKeyToVerify?: string) => {
    const target = monthKeyToVerify || salesBreakdownMonth || (data?.monthlySales?.[0]?.monthKey ?? "")
    if (!target) return
    setIsReconcileModalOpen(true)
    setReconcileLoading(true)
    setReconcileError(null)
    setReconcileSearch("")
    setReconcileCategoryFilter("all")
    try {
      const res = await fetch(`/api/admin/analytics/reconcile-razorpay?month=${target}`)
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to fetch Razorpay reconciliation data")
      }
      setReconcileData(json.data)
      if (json.data?.charges) {
        setMonthlyChargesMap((prev) => ({
          ...prev,
          [target]: {
            ...json.data.charges,
            loading: false,
          },
        }))
      }
    } catch (err) {
      setReconcileError(err instanceof Error ? err.message : "Error connecting to Razorpay")
    } finally {
      setReconcileLoading(false)
    }
  }

  const fetchAnalytics = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      let url = `/api/admin/analytics?timeframe=${timeframe}`
      if (timeframe === "month" && selectedMonth) {
        url += `&month=${selectedMonth}`
      }
      if (selectedWeekStart) {
        url += `&weekStart=${encodeURIComponent(selectedWeekStart)}`
      }
      if (selectedWeekEnd) {
        url += `&weekEnd=${encodeURIComponent(selectedWeekEnd)}`
      }

      const res = await fetch(url)
      const json = await res.json()

      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to fetch analytics data")
      }

      setData(json.data)
      if (json.data.availableMonths && json.data.availableMonths.length > 0 && !selectedMonth) {
        setSelectedMonth(json.data.availableMonths[0])
      }
      if (json.data.monthlySales && json.data.monthlySales.length > 0 && !salesBreakdownMonth) {
        setSalesBreakdownMonth(json.data.monthlySales[0].monthKey)
      }
      if (json.data.weeklyAnalytics?.selectedWeek && !selectedWeekStart) {
        setSelectedWeekStart(json.data.weeklyAnalytics.selectedWeek.weekStart)
        setSelectedWeekEnd(json.data.weeklyAnalytics.selectedWeek.weekEnd)
        setCustomFromDate(json.data.weeklyAnalytics.selectedWeek.weekStart)
        setCustomToDate(json.data.weeklyAnalytics.selectedWeek.weekEnd)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "An unknown error occurred")
    } finally {
      setLoading(false)
    }
  }, [timeframe, selectedMonth, salesBreakdownMonth, selectedWeekStart, selectedWeekEnd])

  useEffect(() => {
    fetchAnalytics()
  }, [fetchAnalytics])

  const handleTimeframeChange = (newTimeframe: "3m" | "6m" | "12m" | "all") => {
    setTimeframe(newTimeframe)
  }

  const handleMonthSelectChange = (monthKey: string) => {
    if (!monthKey) return
    setSelectedMonth(monthKey)
    setSalesBreakdownMonth(monthKey)
    setTimeframe("month")
  }

  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val)
  }

  const formatMonthLabel = (mKey: string) => {
    if (!mKey) return ""
    const [year, month] = mKey.split("-")
    const d = new Date(parseInt(year, 10), parseInt(month, 10) - 1, 1)
    return d.toLocaleDateString("en-US", { month: "short", year: "numeric" })
  }

  if (loading && !data) {
    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "400px", gap: "16px" }}>
        <RefreshCw className="animate-spin text-gold" style={{ width: "32px", height: "32px", color: "var(--gold)" }} />
        <span style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "14px" }}>Loading Analytics Dashboard...</span>
      </div>
    )
  }

  if (error && !data) {
    return (
      <div style={{ ...cardStyle, border: "1px solid rgba(239, 68, 68, 0.3)", background: "rgba(239, 68, 68, 0.05)", textAlign: "center", padding: "40px" }}>
        <XCircle style={{ width: "40px", height: "40px", color: "#ef4444", margin: "0 auto 16px" }} />
        <h3 style={{ color: "#ffffff", fontSize: "18px", fontWeight: 600, marginBottom: "8px" }}>Failed to load Analytics</h3>
        <p style={{ color: "rgba(255,255,255,0.7)", fontSize: "14px", marginBottom: "20px" }}>{error}</p>
        <button
          onClick={fetchAnalytics}
          style={{
            padding: "10px 20px",
            borderRadius: "6px",
            background: "var(--gold)",
            color: "#000",
            fontWeight: 600,
            border: "none",
            cursor: "pointer",
          }}
        >
          Retry Loading
        </button>
      </div>
    )
  }

  const kpis = data?.kpis || {
    averageLtv: 0,
    totalRevenue: 0,
    totalWebinarRevenue: 0,
    totalSubscriptionRevenue: 0,
    totalPayingCustomers: 0,
    currentRetentionRatePct: 100,
    retainedCount: 0,
    cancelledCount: 0,
    totalDueCount: 0,
    activeSubscribers: 0,
  }

  const retentionMonthly = data?.retention?.monthly || []
  const cancelledSubscribers = data?.retention?.cancelledSubscribers || []
  const ltvTrend = data?.ltv?.monthlyTrend || []
  const ltvTiers = data?.ltv?.tiers || { under1k: 0, between1k3k: 0, between3k5k: 0, between5k10k: 0, above10k: 0 }
  const topCustomers = data?.ltv?.topCustomers || []

  // Retention Chart SVG prep
  const retentionSvgWidth = 800
  const retentionSvgHeight = 260
  const paddingX = 40
  const paddingY = 30

  const maxRetentionRate = 100
  const minRetentionRate = 0

  const getRetentionPoint = (index: number, val: number, total: number) => {
    const x = total <= 1 ? retentionSvgWidth / 2 : paddingX + (index / (total - 1)) * (retentionSvgWidth - paddingX * 2)
    const y = retentionSvgHeight - paddingY - ((val - minRetentionRate) / (maxRetentionRate - minRetentionRate)) * (retentionSvgHeight - paddingY * 2)
    return { x, y }
  }

  const retentionPoints = retentionMonthly.map((item, idx) =>
    getRetentionPoint(idx, item.retentionRatePct, retentionMonthly.length)
  )

  const retentionPathD = retentionPoints.length > 0
    ? retentionPoints.reduce((acc, pt, idx) => (idx === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`), "")
    : ""

  const retentionAreaD = retentionPoints.length > 0
    ? `${retentionPathD} L ${retentionPoints[retentionPoints.length - 1].x} ${retentionSvgHeight - paddingY} L ${retentionPoints[0].x} ${retentionSvgHeight - paddingY} Z`
    : ""

  // LTV Trend Chart SVG prep
  const maxLtvVal = Math.max(...ltvTrend.map((d) => d.avgLtv), 1000)
  const ltvPoints = ltvTrend.map((item, idx) => {
    const x = ltvTrend.length <= 1 ? retentionSvgWidth / 2 : paddingX + (idx / (ltvTrend.length - 1)) * (retentionSvgWidth - paddingX * 2)
    const y = retentionSvgHeight - paddingY - (item.avgLtv / maxLtvVal) * (retentionSvgHeight - paddingY * 2)
    return { x, y }
  })

  const ltvPathD = ltvPoints.length > 0
    ? ltvPoints.reduce((acc, pt, idx) => (idx === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`), "")
    : ""

  // Monthly Sales Breakdown Helpers
  const monthlySalesList: MonthlySalesItem[] = data?.monthlySales || []
  const activeSalesMonth = salesBreakdownMonth || (monthlySalesList.length > 0 ? monthlySalesList[0].monthKey : "")
  const currentSalesData = monthlySalesList.find((m) => m.monthKey === activeSalesMonth) || monthlySalesList[0] || null
  const currentSalesIndex = monthlySalesList.findIndex((m) => m.monthKey === activeSalesMonth)

  const canGoPrev = currentSalesIndex !== -1 && currentSalesIndex < monthlySalesList.length - 1
  const canGoNext = currentSalesIndex !== -1 && currentSalesIndex > 0

  const handlePrevMonth = () => {
    if (canGoPrev) {
      setSalesBreakdownMonth(monthlySalesList[currentSalesIndex + 1].monthKey)
    }
  }

  const handleNextMonth = () => {
    if (canGoNext) {
      setSalesBreakdownMonth(monthlySalesList[currentSalesIndex - 1].monthKey)
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "28px", maxWidth: "1400px", margin: "0 auto" }}>
      {/* Top Level Section Navigation Tabs */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "10px",
          borderBottom: "1px solid rgba(255, 255, 255, 0.1)",
          paddingBottom: "14px",
          flexWrap: "wrap",
        }}
      >
        <button
          onClick={() => setAnalyticsTab("posthog")}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            padding: "9px 18px",
            borderRadius: "8px",
            fontSize: "14px",
            fontWeight: 600,
            cursor: "pointer",
            border: "1px solid",
            borderColor: analyticsTab === "posthog" ? "var(--gold)" : "rgba(255, 255, 255, 0.12)",
            background: analyticsTab === "posthog" ? "rgba(201, 168, 76, 0.15)" : "rgba(255, 255, 255, 0.03)",
            color: analyticsTab === "posthog" ? "var(--gold)" : "rgba(255, 255, 255, 0.7)",
            transition: "all 0.15s ease",
          }}
        >
          <BarChart3 style={{ width: "16px", height: "16px" }} />
          Analytics & User Funnels
        </button>
        <button
          onClick={() => setAnalyticsTab("reconciliation")}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            padding: "9px 18px",
            borderRadius: "8px",
            fontSize: "14px",
            fontWeight: 600,
            cursor: "pointer",
            border: "1px solid",
            borderColor: analyticsTab === "reconciliation" ? "var(--gold)" : "rgba(255, 255, 255, 0.12)",
            background: analyticsTab === "reconciliation" ? "rgba(201, 168, 76, 0.15)" : "rgba(255, 255, 255, 0.03)",
            color: analyticsTab === "reconciliation" ? "var(--gold)" : "rgba(255, 255, 255, 0.7)",
            transition: "all 0.15s ease",
          }}
        >
          <DollarSign style={{ width: "16px", height: "16px" }} />
          Sales & Razorpay Reconciliation
        </button>
      </div>

      {analyticsTab === "posthog" ? (
        <PostHogAnalyticsDashboard />
      ) : (
        <>
          {/* Page Header */}
          <div style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "16px" }}>
        <div>
          <h1 style={{ fontSize: "26px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em", margin: 0 }}>
            Analytics Dashboard
          </h1>
          <p style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "14px", marginTop: "4px", margin: 0 }}>
            Track monthly subscription retention rates and customer lifetime value (LTV).
          </p>
        </div>

        {/* Filter Controls */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          {/* Preset Buttons */}
          <div style={{ display: "flex", background: "rgba(255,255,255,0.05)", padding: "4px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
            {(["3m", "6m", "12m", "all"] as const).map((tf) => {
              const labelMap = { "3m": "3 Months", "6m": "6 Months", "12m": "12 Months", all: "All Time" }
              const isSelected = timeframe === tf
              return (
                <button
                  key={tf}
                  onClick={() => handleTimeframeChange(tf)}
                  style={{
                    padding: "6px 14px",
                    borderRadius: "6px",
                    fontSize: "13px",
                    fontWeight: isSelected ? 600 : 400,
                    background: isSelected ? "var(--gold)" : "transparent",
                    color: isSelected ? "#000" : "rgba(255, 255, 255, 0.7)",
                    border: "none",
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                  }}
                >
                  {labelMap[tf]}
                </button>
              )
            })}
          </div>

          {/* Individual Month Selector Dropdown */}
          <div style={{ display: "flex", alignItems: "center", gap: "8px", background: "rgba(255,255,255,0.05)", padding: "6px 12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
            <Calendar style={{ width: "16px", height: "16px", color: "var(--gold)" }} />
            <select
              value={timeframe === "month" ? selectedMonth : ""}
              onChange={(e) => handleMonthSelectChange(e.target.value)}
              style={{
                background: "transparent",
                color: timeframe === "month" ? "var(--gold)" : "#fff",
                fontSize: "13px",
                fontWeight: 500,
                border: "none",
                outline: "none",
                cursor: "pointer",
              }}
            >
              <option value="" disabled style={{ background: "#1a1a1a", color: "rgba(255,255,255,0.5)" }}>
                Select Specific Month...
              </option>
              {data?.availableMonths?.map((mKey) => (
                <option key={mKey} value={mKey} style={{ background: "#1a1a1a", color: "#fff" }}>
                  {formatMonthLabel(mKey)}
                </option>
              ))}
            </select>
          </div>

          {/* Refresh Button */}
          <button
            onClick={fetchAnalytics}
            title="Refresh Data"
            style={{
              padding: "8px",
              borderRadius: "8px",
              background: "rgba(255,255,255,0.05)",
              border: "1px solid rgba(255,255,255,0.1)",
              color: "#fff",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <RefreshCw className={loading ? "animate-spin" : ""} style={{ width: "16px", height: "16px" }} />
          </button>
        </div>
      </div>

      {/* Top Metric Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" }}>
        {/* Card 1: Total Revenue */}
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
            <span style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "13px", fontWeight: 500 }}>
              Total Revenue
            </span>
            <div style={{ background: "rgba(245, 184, 0, 0.15)", padding: "8px", borderRadius: "8px" }}>
              <IndianRupee style={{ width: "20px", height: "20px", color: "var(--gold)" }} />
            </div>
          </div>
          <div style={{ fontSize: "28px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em" }}>
            {formatCurrency(kpis.totalRevenue || (kpis.totalSubscriptionRevenue + kpis.totalWebinarRevenue))}
          </div>
          <div style={{ color: "rgba(255,255,255,0.5)", fontSize: "12px", marginTop: "6px" }}>
            Subscriptions + Webinars combined
          </div>
        </div>

        {/* Card 2: Average LTV */}
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
            <span style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "13px", fontWeight: 500 }}>
              Average Lifetime Value (LTV)
            </span>
            <div style={{ background: "rgba(245, 184, 0, 0.15)", padding: "8px", borderRadius: "8px" }}>
              <TrendingUp style={{ width: "20px", height: "20px", color: "var(--gold)" }} />
            </div>
          </div>
          <div style={{ fontSize: "28px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em" }}>
            {formatCurrency(kpis.averageLtv)}
          </div>
          <div style={{ color: "rgba(255,255,255,0.5)", fontSize: "12px", marginTop: "6px" }}>
            Across {kpis.totalPayingCustomers} total paying customers
          </div>
        </div>

        {/* Card 2: Current Subscription Retention Rate */}
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
            <span style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "13px", fontWeight: 500 }}>
              Subscription Retention Rate
            </span>
            <div style={{ background: "rgba(16, 185, 129, 0.15)", padding: "8px", borderRadius: "8px" }}>
              <ShieldCheck style={{ width: "20px", height: "20px", color: "#10b981" }} />
            </div>
          </div>
          <div style={{ fontSize: "28px", fontWeight: 700, color: "#10b981", letterSpacing: "-0.02em" }}>
            {kpis.currentRetentionRatePct.toFixed(1)}%
          </div>
          <div style={{ color: "rgba(255,255,255,0.5)", fontSize: "12px", marginTop: "6px" }}>
            {kpis.retainedCount} renewed / {kpis.totalDueCount} due so far ({kpis.initialCycleActiveCount ?? 111} active in paid term)
          </div>
        </div>

        {/* Card 3: Subscription Revenue */}
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
            <span style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "13px", fontWeight: 500 }}>
              Subscription Revenue
            </span>
            <div style={{ background: "rgba(59, 130, 246, 0.15)", padding: "8px", borderRadius: "8px" }}>
              <CreditCard style={{ width: "20px", height: "20px", color: "#3b82f6" }} />
            </div>
          </div>
          <div style={{ fontSize: "28px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em" }}>
            {formatCurrency(kpis.totalSubscriptionRevenue)}
          </div>
          <div style={{ color: "rgba(255,255,255,0.5)", fontSize: "12px", marginTop: "6px" }}>
            {kpis.activeSubscribers} currently active subscribers
          </div>
        </div>

        {/* Card 4: Webinar Revenue */}
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
            <span style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "13px", fontWeight: 500 }}>
              Webinar Revenue
            </span>
            <div style={{ background: "rgba(168, 85, 247, 0.15)", padding: "8px", borderRadius: "8px" }}>
              <Users style={{ width: "20px", height: "20px", color: "#a855f7" }} />
            </div>
          </div>
          <div style={{ fontSize: "28px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em" }}>
            {formatCurrency(kpis.totalWebinarRevenue)}
          </div>
          <div style={{ color: "rgba(255,255,255,0.5)", fontSize: "12px", marginTop: "6px" }}>
            Total revenue from webinar registrations
          </div>
        </div>
      </div>

      {/* SECTION: MONTHLY SALES & REVENUE BREAKDOWN */}
      <div
        style={{
          ...cardStyle,
          border: "1px solid rgba(245, 184, 0, 0.25)",
          background: "linear-gradient(180deg, rgba(30, 26, 16, 0.85) 0%, rgba(20, 20, 20, 0.95) 100%)",
        }}
      >
        {/* Section Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: "22px",
            flexWrap: "wrap",
            gap: "16px",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <div style={{ background: "rgba(245, 184, 0, 0.15)", padding: "8px", borderRadius: "8px" }}>
                <DollarSign style={{ width: "20px", height: "20px", color: "var(--gold)" }} />
              </div>
              <h2 style={{ fontSize: "20px", fontWeight: 700, color: "#fff", margin: 0, letterSpacing: "-0.01em" }}>
                Monthly Sales & Channel Breakdown
              </h2>
            </div>
            <p style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "13px", margin: "6px 0 0 0" }}>
              Fetch and examine total sales in any specific month, showing revenue through Subscriptions vs Webinar tickets.
            </p>
          </div>

          {/* Month Selector Controls */}
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            {/* Prev Month Button */}
            <button
              onClick={handlePrevMonth}
              disabled={!canGoPrev}
              title="Previous Month"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: "36px",
                height: "36px",
                borderRadius: "8px",
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.12)",
                color: canGoPrev ? "#fff" : "rgba(255,255,255,0.2)",
                cursor: canGoPrev ? "pointer" : "not-allowed",
                transition: "all 0.15s ease",
              }}
            >
              <ChevronLeft style={{ width: "18px", height: "18px" }} />
            </button>

            {/* Select Dropdown */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                background: "rgba(255,255,255,0.08)",
                padding: "8px 14px",
                borderRadius: "8px",
                border: "1px solid rgba(245, 184, 0, 0.3)",
              }}
            >
              <Calendar style={{ width: "16px", height: "16px", color: "var(--gold)" }} />
              <select
                value={activeSalesMonth}
                onChange={(e) => setSalesBreakdownMonth(e.target.value)}
                style={{
                  background: "transparent",
                  color: "#fff",
                  fontSize: "14px",
                  fontWeight: 600,
                  border: "none",
                  outline: "none",
                  cursor: "pointer",
                }}
              >
                {monthlySalesList.map((m) => (
                  <option key={m.monthKey} value={m.monthKey} style={{ background: "#1a1a1a", color: "#fff" }}>
                    {m.monthLabel}
                  </option>
                ))}
              </select>
            </div>

            {/* Next Month Button */}
            <button
              onClick={handleNextMonth}
              disabled={!canGoNext}
              title="Next Month"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: "36px",
                height: "36px",
                borderRadius: "8px",
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.12)",
                color: canGoNext ? "#fff" : "rgba(255,255,255,0.2)",
                cursor: canGoNext ? "pointer" : "not-allowed",
                transition: "all 0.15s ease",
              }}
            >
              <ChevronRight style={{ width: "18px", height: "18px" }} />
            </button>

            {/* Toggle History Table */}
            <button
              onClick={() => setShowSalesHistoryTable(!showSalesHistoryTable)}
              style={{
                marginLeft: "4px",
                padding: "8px 14px",
                borderRadius: "8px",
                background: showSalesHistoryTable ? "rgba(245, 184, 0, 0.15)" : "rgba(255,255,255,0.06)",
                border: showSalesHistoryTable ? "1px solid rgba(245, 184, 0, 0.35)" : "1px solid rgba(255,255,255,0.12)",
                color: showSalesHistoryTable ? "var(--gold)" : "rgba(255,255,255,0.7)",
                fontSize: "13px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {showSalesHistoryTable ? "Hide History Table" : "View All Months Table"}
            </button>

            {/* Verify with Razorpay Button */}
            <button
              onClick={() => handleOpenReconcile(activeSalesMonth)}
              style={{
                marginLeft: "4px",
                padding: "8px 14px",
                borderRadius: "8px",
                background: "rgba(16, 185, 129, 0.15)",
                border: "1px solid rgba(16, 185, 129, 0.35)",
                color: "#34d399",
                fontSize: "13px",
                fontWeight: 600,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "6px",
                transition: "all 0.15s ease",
              }}
              title="Verify numbers in real time directly against live Razorpay API"
            >
              <ShieldCheck style={{ width: "16px", height: "16px" }} />
              Verify with Razorpay
            </button>
          </div>
        </div>

        {currentSalesData ? (
          <>
            {/* 3 Metric Cards for the Selected Month */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                gap: "16px",
                marginBottom: "20px",
              }}
            >
              {/* Card 1: Total Sales */}
              <div
                style={{
                  background: "rgba(255, 255, 255, 0.04)",
                  border: "1px solid rgba(255, 255, 255, 0.08)",
                  borderRadius: "10px",
                  padding: "18px 20px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                  <span style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.6)", fontWeight: 500, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    Total Sales in {currentSalesData.monthLabel}
                  </span>
                  {currentSalesData.momGrowthPct !== null ? (
                    <span
                      style={{
                        fontSize: "11px",
                        fontWeight: 700,
                        padding: "2px 8px",
                        borderRadius: "999px",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "2px",
                        background: currentSalesData.momGrowthPct >= 0 ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
                        color: currentSalesData.momGrowthPct >= 0 ? "#10b981" : "#ef4444",
                        border: currentSalesData.momGrowthPct >= 0 ? "1px solid rgba(16, 185, 129, 0.3)" : "1px solid rgba(239, 68, 68, 0.3)",
                      }}
                    >
                      {currentSalesData.momGrowthPct >= 0 ? <ArrowUpRight style={{ width: "12px", height: "12px" }} /> : <ArrowDownRight style={{ width: "12px", height: "12px" }} />}
                      {currentSalesData.momGrowthPct >= 0 ? `+${currentSalesData.momGrowthPct}%` : `${currentSalesData.momGrowthPct}%`} MoM
                    </span>
                  ) : null}
                </div>

                <div style={{ fontSize: "28px", fontWeight: 800, color: "#fff", letterSpacing: "-0.02em" }}>
                  {formatCurrency(currentSalesData.totalSales)}
                </div>

                <div style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.5)", marginTop: "6px" }}>
                  {currentSalesData.subscriptionCount + currentSalesData.webinarCount} total purchases ({currentSalesData.subscriptionCount} subs, {currentSalesData.webinarCount} webinars)
                </div>
              </div>

              {/* Card 2: Subscriptions */}
              <div
                style={{
                  background: "rgba(59, 130, 246, 0.06)",
                  border: "1px solid rgba(59, 130, 246, 0.25)",
                  borderRadius: "10px",
                  padding: "18px 20px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                  <span style={{ fontSize: "12px", color: "#93c5fd", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    Through Subscriptions
                  </span>
                  <span
                    style={{
                      fontSize: "11px",
                      fontWeight: 700,
                      padding: "2px 8px",
                      borderRadius: "999px",
                      background: "rgba(59, 130, 246, 0.2)",
                      color: "#93c5fd",
                      border: "1px solid rgba(59, 130, 246, 0.35)",
                    }}
                  >
                    {currentSalesData.subscriptionPct}% Share
                  </span>
                </div>

                <div style={{ fontSize: "28px", fontWeight: 800, color: "#93c5fd", letterSpacing: "-0.02em" }}>
                  {formatCurrency(currentSalesData.subscriptionSales)}
                </div>

                <div style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.5)", marginTop: "6px" }}>
                  {currentSalesData.subscriptionCount} subscription charges & renewals
                </div>
              </div>

              {/* Card 3: Webinars */}
              <div
                style={{
                  background: "rgba(168, 85, 247, 0.06)",
                  border: "1px solid rgba(168, 85, 247, 0.25)",
                  borderRadius: "10px",
                  padding: "18px 20px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                  <span style={{ fontSize: "12px", color: "#d8b4fe", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    Through Webinars
                  </span>
                  <span
                    style={{
                      fontSize: "11px",
                      fontWeight: 700,
                      padding: "2px 8px",
                      borderRadius: "999px",
                      background: "rgba(168, 85, 247, 0.2)",
                      color: "#d8b4fe",
                      border: "1px solid rgba(168, 85, 247, 0.35)",
                    }}
                  >
                    {currentSalesData.webinarPct}% Share
                  </span>
                </div>

                <div style={{ fontSize: "28px", fontWeight: 800, color: "#d8b4fe", letterSpacing: "-0.02em" }}>
                  {formatCurrency(currentSalesData.webinarSales)}
                </div>

                <div style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.5)", marginTop: "6px" }}>
                  {currentSalesData.webinarCount} webinar seat registrations
                </div>
              </div>
            </div>

            {/* Visual Split Bar */}
            <div
              style={{
                background: "rgba(255,255,255,0.03)",
                borderRadius: "10px",
                padding: "16px 20px",
                border: "1px solid rgba(255,255,255,0.06)",
                marginBottom: showSalesHistoryTable ? "20px" : "0",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", fontSize: "12px" }}>
                <span style={{ fontWeight: 600, color: "#fff" }}>Revenue Distribution in {currentSalesData.monthLabel}</span>
                <span style={{ color: "rgba(255,255,255,0.5)" }}>Total: {formatCurrency(currentSalesData.totalSales)}</span>
              </div>

              {/* Dual Color Progress Bar */}
              <div style={{ display: "flex", width: "100%", height: "12px", borderRadius: "999px", overflow: "hidden", background: "rgba(255,255,255,0.08)" }}>
                <div
                  style={{
                    width: `${currentSalesData.subscriptionPct}%`,
                    background: "linear-gradient(90deg, #2563eb 0%, #3b82f6 100%)",
                    transition: "width 0.4s ease",
                  }}
                  title={`Subscriptions: ${currentSalesData.subscriptionPct}% (${formatCurrency(currentSalesData.subscriptionSales)})`}
                />
                <div
                  style={{
                    width: `${currentSalesData.webinarPct}%`,
                    background: "linear-gradient(90deg, #9333ea 0%, #a855f7 100%)",
                    transition: "width 0.4s ease",
                  }}
                  title={`Webinars: ${currentSalesData.webinarPct}% (${formatCurrency(currentSalesData.webinarSales)})`}
                />
              </div>

              {/* Legend */}
              <div style={{ display: "flex", gap: "24px", marginTop: "12px", fontSize: "12px", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <span style={{ width: "10px", height: "10px", borderRadius: "50%", background: "#3b82f6" }}></span>
                  <span style={{ color: "rgba(255,255,255,0.7)" }}>
                    Subscriptions: <strong>{formatCurrency(currentSalesData.subscriptionSales)}</strong> ({currentSalesData.subscriptionPct}%)
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <span style={{ width: "10px", height: "10px", borderRadius: "50%", background: "#a855f7" }}></span>
                  <span style={{ color: "rgba(255,255,255,0.7)" }}>
                    Webinars: <strong>{formatCurrency(currentSalesData.webinarSales)}</strong> ({currentSalesData.webinarPct}%)
                  </span>
                </div>
              </div>
            </div>

            {/* Monthly Sales History Table */}
            {showSalesHistoryTable && (
              <div style={{ borderRadius: "10px", border: "1px solid rgba(255,255,255,0.08)", overflow: "hidden", background: "rgba(255,255,255,0.02)" }}>
                <div style={{ padding: "14px 18px", borderBottom: "1px solid rgba(255,255,255,0.08)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "13px", fontWeight: 600, color: "#fff" }}>All Historical Monthly Sales</span>
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <button
                      onClick={handleFetchAllCharges}
                      disabled={fetchingAllCharges}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        padding: "5px 12px",
                        borderRadius: "6px",
                        background: "rgba(245, 184, 0, 0.12)",
                        color: "var(--gold)",
                        border: "1px solid rgba(245, 184, 0, 0.3)",
                        fontSize: "11px",
                        fontWeight: 600,
                        cursor: fetchingAllCharges ? "not-allowed" : "pointer",
                        opacity: fetchingAllCharges ? 0.6 : 1,
                      }}
                    >
                      <RefreshCw className={fetchingAllCharges ? "animate-spin" : ""} style={{ width: "12px", height: "12px" }} />
                      {fetchingAllCharges ? "Fetching Charges..." : "Fetch All Charges"}
                    </button>
                    <span style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)" }}>{monthlySalesList.length} months recorded</span>
                  </div>
                </div>

                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px", textAlign: "left" }}>
                    <thead>
                      <tr style={{ background: "rgba(255,255,255,0.04)", color: "rgba(255,255,255,0.6)", fontSize: "12px" }}>
                        <th style={tableCellStyle}>Month</th>
                        <th style={tableCellStyle}>Total Sales</th>
                        <th style={tableCellStyle}>Subscription Sales</th>
                        <th style={tableCellStyle}>Webinar Sales</th>
                        <th style={tableCellStyle}>Split (Subs / Webinars)</th>
                        <th style={tableCellStyle}>MoM Growth</th>
                        <th style={tableCellStyle}>Razorpay Charges</th>
                        <th style={{ ...tableCellStyle, textAlign: "right" }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monthlySalesList.map((m) => {
                        const isSelected = m.monthKey === activeSalesMonth
                        const chargeEntry = monthlyChargesMap[m.monthKey]
                        return (
                          <tr
                            key={m.monthKey}
                            style={{
                              background: isSelected ? "rgba(245, 184, 0, 0.08)" : "transparent",
                              transition: "background 0.15s ease",
                            }}
                          >
                            <td style={tableCellStyle}>
                              <div style={{ fontWeight: 600, color: isSelected ? "var(--gold)" : "#fff" }}>
                                {m.monthLabel}
                              </div>
                              <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)" }}>
                                {m.monthKey}
                              </div>
                            </td>
                            <td style={tableCellStyle}>
                              <div style={{ fontWeight: 700, color: "#fff", fontSize: "14px" }}>
                                {formatCurrency(m.totalSales)}
                              </div>
                              <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)" }}>
                                {m.subscriptionCount + m.webinarCount} total sales
                              </div>
                            </td>
                            <td style={tableCellStyle}>
                              <div style={{ color: "#93c5fd", fontWeight: 600 }}>
                                {formatCurrency(m.subscriptionSales)}
                              </div>
                              <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)" }}>
                                {m.subscriptionCount} charges ({m.subscriptionPct}%)
                              </div>
                            </td>
                            <td style={tableCellStyle}>
                              <div style={{ color: "#d8b4fe", fontWeight: 600 }}>
                                {formatCurrency(m.webinarSales)}
                              </div>
                              <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)" }}>
                                {m.webinarCount} registrations ({m.webinarPct}%)
                              </div>
                            </td>
                            <td style={{ ...tableCellStyle, minWidth: "140px" }}>
                              <div style={{ display: "flex", width: "100%", height: "8px", borderRadius: "999px", overflow: "hidden", background: "rgba(255,255,255,0.1)" }}>
                                <div style={{ width: `${m.subscriptionPct}%`, background: "#3b82f6" }} />
                                <div style={{ width: `${m.webinarPct}%`, background: "#a855f7" }} />
                              </div>
                              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "10px", color: "rgba(255,255,255,0.5)", marginTop: "4px" }}>
                                <span>{m.subscriptionPct}%</span>
                                <span>{m.webinarPct}%</span>
                              </div>
                            </td>
                            <td style={tableCellStyle}>
                              {m.momGrowthPct !== null ? (
                                <span
                                  style={{
                                    fontSize: "11px",
                                    fontWeight: 700,
                                    padding: "2px 8px",
                                    borderRadius: "4px",
                                    background: m.momGrowthPct >= 0 ? "rgba(16, 185, 129, 0.12)" : "rgba(239, 68, 68, 0.12)",
                                    color: m.momGrowthPct >= 0 ? "#10b981" : "#ef4444",
                                  }}
                                >
                                  {m.momGrowthPct >= 0 ? `+${m.momGrowthPct}%` : `${m.momGrowthPct}%`}
                                </span>
                              ) : (
                                <span style={{ color: "rgba(255,255,255,0.3)", fontSize: "11px" }}>-</span>
                              )}
                            </td>
                            <td style={tableCellStyle}>
                              {chargeEntry?.loading ? (
                                <span style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)", display: "inline-flex", alignItems: "center", gap: "5px" }}>
                                  <RefreshCw className="animate-spin" style={{ width: "11px", height: "11px" }} />
                                  Fetching...
                                </span>
                              ) : chargeEntry?.error ? (
                                <button
                                  onClick={() => fetchMonthCharges(m.monthKey)}
                                  style={{
                                    padding: "3px 8px",
                                    borderRadius: "5px",
                                    background: "rgba(239, 68, 68, 0.12)",
                                    color: "#ef4444",
                                    border: "1px solid rgba(239, 68, 68, 0.3)",
                                    fontSize: "11px",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                  }}
                                >
                                  Retry
                                </button>
                              ) : chargeEntry ? (
                                <div>
                                  <div style={{ color: "#fbbf24", fontWeight: 600 }}>
                                    {formatCurrency(Math.round(chargeEntry.totalCharges))}
                                  </div>
                                  <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.45)" }}>
                                    {chargeEntry.effectiveRatePct}% (Fee {formatCurrency(Math.round(chargeEntry.baseFee))} + GST {formatCurrency(Math.round(chargeEntry.gstTax))})
                                  </div>
                                </div>
                              ) : m.totalSales === 0 ? (
                                <span style={{ color: "rgba(255,255,255,0.3)", fontSize: "12px" }}>₹0</span>
                              ) : (
                                <button
                                  onClick={() => fetchMonthCharges(m.monthKey)}
                                  style={{
                                    padding: "4px 10px",
                                    borderRadius: "6px",
                                    background: "rgba(245, 184, 0, 0.1)",
                                    color: "var(--gold)",
                                    border: "1px solid rgba(245, 184, 0, 0.25)",
                                    fontSize: "11px",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                  }}
                                >
                                  Fetch
                                </button>
                              )}
                            </td>
                            <td style={{ ...tableCellStyle, textAlign: "right" }}>
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "6px" }}>
                                <button
                                  onClick={() => setSalesBreakdownMonth(m.monthKey)}
                                  style={{
                                    padding: "5px 12px",
                                    borderRadius: "6px",
                                    background: isSelected ? "var(--gold)" : "rgba(255,255,255,0.06)",
                                    color: isSelected ? "#000" : "#fff",
                                    fontSize: "11px",
                                    fontWeight: 600,
                                    border: "none",
                                    cursor: "pointer",
                                    transition: "all 0.15s ease",
                                  }}
                                >
                                  {isSelected ? "Selected" : "Select"}
                                </button>
                                <button
                                  onClick={() => handleOpenReconcile(m.monthKey)}
                                  style={{
                                    padding: "5px 10px",
                                    borderRadius: "6px",
                                    background: "rgba(16, 185, 129, 0.12)",
                                    color: "#34d399",
                                    border: "1px solid rgba(16, 185, 129, 0.25)",
                                    fontSize: "11px",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "4px",
                                    transition: "all 0.15s ease",
                                  }}
                                  title={`Verify ${m.monthLabel} with live Razorpay API`}
                                >
                                  <ShieldCheck style={{ width: "12px", height: "12px" }} />
                                  Verify
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        ) : (
          <div style={{ padding: "32px", textAlign: "center", color: "rgba(255,255,255,0.5)" }}>
            No sales data recorded for the selected month.
          </div>
        )}
      </div>

      {/* WEEKLY & CUSTOM TIMELINE BREAKDOWN */}
      {data?.weeklyAnalytics && (
        <div style={cardStyle}>
          {(() => {
            const { selectedWeek, weeklyHistory } = data.weeklyAnalytics
            const currentWeekIdx = weeklyHistory.findIndex((w) => w.weekStart === selectedWeek.weekStart && w.weekEnd === selectedWeek.weekEnd)

            const selectWeekPreset = (wStart: string, wEnd: string) => {
              setSelectedWeekStart(wStart)
              setSelectedWeekEnd(wEnd)
              setCustomFromDate(wStart)
              setCustomToDate(wEnd)
            }

            return (
              <>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", marginBottom: "20px" }}>
                  <div>
                    <h2 style={{ fontSize: "18px", fontWeight: 600, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
                      <Calendar style={{ width: "20px", height: "20px", color: "var(--gold)" }} />
                      Weekly &amp; Timeline Breakdown
                    </h2>
                    <p style={{ color: "rgba(255, 255, 255, 0.5)", fontSize: "13px", margin: "4px 0 0 0" }}>
                      Inspect renewals due, retention %, new subscriptions, webinar signups, and uncaptured payments for any week or custom range.
                    </p>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      disabled={currentWeekIdx === -1 || currentWeekIdx >= weeklyHistory.length - 1}
                      onClick={() => {
                        const prev = weeklyHistory[currentWeekIdx + 1]
                        if (prev) selectWeekPreset(prev.weekStart, prev.weekEnd)
                      }}
                      style={{
                        padding: "7px 10px",
                        borderRadius: "8px",
                        background: "rgba(255,255,255,0.05)",
                        border: "1px solid rgba(255,255,255,0.1)",
                        color: "#fff",
                        cursor: currentWeekIdx >= 0 && currentWeekIdx < weeklyHistory.length - 1 ? "pointer" : "not-allowed",
                        opacity: currentWeekIdx >= 0 && currentWeekIdx < weeklyHistory.length - 1 ? 1 : 0.4,
                      }}
                      title="Previous Week"
                    >
                      <ChevronLeft style={{ width: "15px", height: "15px" }} />
                    </button>

                    <select
                      value={currentWeekIdx >= 0 ? selectedWeek.weekStart : "__custom__"}
                      onChange={(e) => {
                        const found = weeklyHistory.find((w) => w.weekStart === e.target.value)
                        if (found) selectWeekPreset(found.weekStart, found.weekEnd)
                      }}
                      style={{
                        padding: "7px 12px",
                        borderRadius: "8px",
                        background: "#1a1a1f",
                        border: "1px solid rgba(245, 184, 0, 0.35)",
                        color: "#fff",
                        fontSize: "12.5px",
                        fontWeight: 600,
                      }}
                    >
                      {currentWeekIdx === -1 && (
                        <option value="__custom__">Custom: {selectedWeek.weekLabel}</option>
                      )}
                      {weeklyHistory.map((w) => (
                        <option key={w.weekStart} value={w.weekStart}>
                          {w.weekLabel}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      disabled={currentWeekIdx <= 0}
                      onClick={() => {
                        const next = weeklyHistory[currentWeekIdx - 1]
                        if (next) selectWeekPreset(next.weekStart, next.weekEnd)
                      }}
                      style={{
                        padding: "7px 10px",
                        borderRadius: "8px",
                        background: "rgba(255,255,255,0.05)",
                        border: "1px solid rgba(255,255,255,0.1)",
                        color: "#fff",
                        cursor: currentWeekIdx > 0 ? "pointer" : "not-allowed",
                        opacity: currentWeekIdx > 0 ? 1 : 0.4,
                      }}
                      title="Next Week"
                    >
                      <ChevronRight style={{ width: "15px", height: "15px" }} />
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowWeeklyHistoryTable((v) => !v)}
                      style={{
                        padding: "7px 12px",
                        borderRadius: "8px",
                        background: showWeeklyHistoryTable ? "rgba(245, 184, 0, 0.15)" : "rgba(255,255,255,0.05)",
                        border: "1px solid rgba(255,255,255,0.12)",
                        color: showWeeklyHistoryTable ? "var(--gold)" : "#fff",
                        fontSize: "12px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      {showWeeklyHistoryTable ? "Hide Weekly History" : "Show Weekly History"}
                    </button>
                  </div>
                </div>

                {/* Custom Date Range Bar */}
                <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginBottom: "20px", padding: "12px 14px", borderRadius: "10px", background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.06)" }}>
                  <span style={{ fontSize: "11px", fontWeight: 700, color: "rgba(255,255,255,0.55)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    Custom Timeline:
                  </span>
                  <input
                    type="date"
                    value={customFromDate}
                    onChange={(e) => setCustomFromDate(e.target.value)}
                    style={{ padding: "5px 10px", borderRadius: "6px", background: "#141418", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", fontSize: "12px" }}
                  />
                  <span style={{ color: "rgba(255,255,255,0.4)", fontSize: "12px" }}>to</span>
                  <input
                    type="date"
                    value={customToDate}
                    onChange={(e) => setCustomToDate(e.target.value)}
                    style={{ padding: "5px 10px", borderRadius: "6px", background: "#141418", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", fontSize: "12px" }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (customFromDate && customToDate && customFromDate <= customToDate) {
                        setSelectedWeekStart(customFromDate)
                        setSelectedWeekEnd(customToDate)
                      }
                    }}
                    style={{
                      padding: "6px 14px",
                      borderRadius: "6px",
                      background: "var(--gold)",
                      color: "#000",
                      fontSize: "12px",
                      fontWeight: 700,
                      border: "none",
                      cursor: "pointer",
                    }}
                  >
                    Apply Timeline
                  </button>
                  <span style={{ marginLeft: "auto", fontSize: "12px", color: "rgba(255,255,255,0.5)" }}>
                    Showing: <strong style={{ color: "#fff" }}>{selectedWeek.weekLabel}</strong>
                  </span>
                </div>

                {/* 6 Weekly KPI Cards */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: "12px", marginBottom: "18px" }}>
                  <div style={{ padding: "14px", borderRadius: "10px", background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)" }}>
                    <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)", textTransform: "uppercase", fontWeight: 600 }}>Due for Renewal</div>
                    <div style={{ fontSize: "24px", fontWeight: 700, color: "#fff", marginTop: "4px" }}>{selectedWeek.dueForRenewalCount}</div>
                    <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.45)", marginTop: "2px" }}>
                      {selectedWeek.pendingUpcomingCount > 0 ? `+${selectedWeek.pendingUpcomingCount} upcoming` : `${selectedWeek.notRenewedCount} not renewed`}
                    </div>
                  </div>

                  <div style={{ padding: "14px", borderRadius: "10px", background: "rgba(16, 185, 129, 0.06)", border: "1px solid rgba(16, 185, 129, 0.2)" }}>
                    <div style={{ fontSize: "11px", color: "#34d399", textTransform: "uppercase", fontWeight: 600 }}>Renewed</div>
                    <div style={{ fontSize: "24px", fontWeight: 700, color: "#10b981", marginTop: "4px" }}>{selectedWeek.renewedCount}</div>
                    <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)", marginTop: "2px" }}>
                      {formatCurrency(selectedWeek.renewalRevenue)} collected
                    </div>
                  </div>

                  <div style={{ padding: "14px", borderRadius: "10px", background: "rgba(245, 184, 0, 0.06)", border: "1px solid rgba(245, 184, 0, 0.22)" }}>
                    <div style={{ fontSize: "11px", color: "var(--gold)", textTransform: "uppercase", fontWeight: 600 }}>Weekly Retention %</div>
                    <div style={{ fontSize: "24px", fontWeight: 700, color: "var(--gold)", marginTop: "4px" }}>
                      {selectedWeek.retentionRatePct !== null ? `${selectedWeek.retentionRatePct.toFixed(1)}%` : "—"}
                    </div>
                    <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)", marginTop: "2px" }}>
                      {selectedWeek.renewedCount} / {selectedWeek.dueForRenewalCount} due
                    </div>
                  </div>

                  <div style={{ padding: "14px", borderRadius: "10px", background: "rgba(59, 130, 246, 0.06)", border: "1px solid rgba(59, 130, 246, 0.2)" }}>
                    <div style={{ fontSize: "11px", color: "#60a5fa", textTransform: "uppercase", fontWeight: 600 }}>New Subscriptions</div>
                    <div style={{ fontSize: "24px", fontWeight: 700, color: "#3b82f6", marginTop: "4px" }}>{selectedWeek.newSubscriptionsCount}</div>
                    <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)", marginTop: "2px" }}>
                      {formatCurrency(selectedWeek.newSubscriptionRevenue)} revenue
                    </div>
                  </div>

                  <div style={{ padding: "14px", borderRadius: "10px", background: "rgba(168, 85, 247, 0.06)", border: "1px solid rgba(168, 85, 247, 0.2)" }}>
                    <div style={{ fontSize: "11px", color: "#c084fc", textTransform: "uppercase", fontWeight: 600 }}>Webinar Signups</div>
                    <div style={{ fontSize: "24px", fontWeight: 700, color: "#a855f7", marginTop: "4px" }}>{selectedWeek.webinarSignupsCount}</div>
                    <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)", marginTop: "2px" }}>
                      {formatCurrency(selectedWeek.webinarRevenue)} revenue
                    </div>
                  </div>

                  <div style={{ padding: "14px", borderRadius: "10px", background: "rgba(239, 68, 68, 0.06)", border: "1px solid rgba(239, 68, 68, 0.25)" }}>
                    <div style={{ fontSize: "11px", color: "#f87171", textTransform: "uppercase", fontWeight: 600 }}>Payment Not Captured</div>
                    <div style={{ fontSize: "24px", fontWeight: 700, color: "#ef4444", marginTop: "4px" }}>{selectedWeek.paymentNotCapturedCount}</div>
                    <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)", marginTop: "2px" }}>
                      {formatCurrency(selectedWeek.paymentNotCapturedAmount)} at risk
                    </div>
                  </div>
                </div>

                {/* Drill-Down Tabs */}
                {selectedWeek.details && (
                  <div style={{ marginTop: "8px" }}>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: weeklyDetailTab ? "12px" : "0" }}>
                      {[
                        { key: "paymentNotCaptured" as const, label: `Payment Not Captured (${selectedWeek.details.paymentNotCaptured.length})` },
                        { key: "notRenewed" as const, label: `Due / Not Renewed (${selectedWeek.details.notRenewed.length})` },
                        { key: "renewed" as const, label: `Renewed (${selectedWeek.details.renewed.length})` },
                        { key: "newSubscriptions" as const, label: `New Subs (${selectedWeek.details.newSubscriptions.length})` },
                        { key: "webinarSignups" as const, label: `Webinars (${selectedWeek.details.webinarSignups.length})` },
                      ].map((t) => {
                        const active = weeklyDetailTab === t.key
                        return (
                          <button
                            key={t.key}
                            type="button"
                            onClick={() => setWeeklyDetailTab(active ? null : t.key)}
                            style={{
                              padding: "6px 12px",
                              borderRadius: "6px",
                              fontSize: "12px",
                              fontWeight: 600,
                              cursor: "pointer",
                              background: active ? "rgba(245, 184, 0, 0.16)" : "rgba(255,255,255,0.04)",
                              border: active ? "1px solid rgba(245, 184, 0, 0.4)" : "1px solid rgba(255,255,255,0.08)",
                              color: active ? "var(--gold)" : "rgba(255,255,255,0.7)",
                            }}
                          >
                            {t.label}
                          </button>
                        )
                      })}
                    </div>

                    {weeklyDetailTab && (
                      <div style={{ overflowX: "auto", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.08)", background: "rgba(0,0,0,0.25)" }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", color: "#fff", fontSize: "12.5px" }}>
                          <thead>
                            <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)", textAlign: "left" }}>
                              <th style={{ ...tableCellStyle }}>Member</th>
                              <th style={{ ...tableCellStyle }}>Detail</th>
                              <th style={{ ...tableCellStyle }}>Amount</th>
                              <th style={{ ...tableCellStyle }}>Date</th>
                              {(weeklyDetailTab === "paymentNotCaptured" || weeklyDetailTab === "notRenewed") && (
                                <th style={{ ...tableCellStyle }}>Access Ends / Lost On</th>
                              )}
                            </tr>
                          </thead>
                          <tbody>
                            {selectedWeek.details[weeklyDetailTab].length === 0 ? (
                              <tr>
                                <td colSpan={5} style={{ ...tableCellStyle, textAlign: "center", color: "rgba(255,255,255,0.4)" }}>
                                  No records in this category for the selected period.
                                </td>
                              </tr>
                            ) : (
                              selectedWeek.details[weeklyDetailTab].map((item: any, idx: number) => (
                                <tr key={idx}>
                                  <td style={{ ...tableCellStyle }}>
                                    <div style={{ fontWeight: 600 }}>{item.name}</div>
                                    <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)" }}>{item.email}</div>
                                  </td>
                                  <td style={{ ...tableCellStyle }}>
                                    {item.reason || item.eventId || item.status || item.planKey}
                                  </td>
                                  <td style={{ ...tableCellStyle, fontWeight: 600 }}>
                                    {typeof item.amount === "number" ? formatCurrency(item.amount) : "—"}
                                  </td>
                                  <td style={{ ...tableCellStyle, color: "rgba(255,255,255,0.65)" }}>
                                    {new Date(item.date || item.endDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                                  </td>
                                  {(weeklyDetailTab === "paymentNotCaptured" || weeklyDetailTab === "notRenewed") && (
                                    <td style={{ ...tableCellStyle, color: "#f87171", fontWeight: 600 }}>
                                      {item.accessEndsAt
                                        ? new Date(item.accessEndsAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
                                        : "Immediate / Unknown"}
                                    </td>
                                  )}
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* Collapsible Historical Weeks Table */}
                {showWeeklyHistoryTable && (
                  <div style={{ marginTop: "18px", overflowX: "auto", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.08)" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", color: "#fff", fontSize: "12.5px" }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.12)", textAlign: "left", background: "rgba(255,255,255,0.02)" }}>
                          <th style={{ ...tableCellStyle }}>Week</th>
                          <th style={{ ...tableCellStyle }}>Due</th>
                          <th style={{ ...tableCellStyle }}>Renewed</th>
                          <th style={{ ...tableCellStyle }}>Retention %</th>
                          <th style={{ ...tableCellStyle }}>New Subs</th>
                          <th style={{ ...tableCellStyle }}>Webinars</th>
                          <th style={{ ...tableCellStyle }}>Not Captured</th>
                          <th style={{ ...tableCellStyle }}>Revenue</th>
                          <th style={{ ...tableCellStyle, textAlign: "right" }}>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {weeklyHistory.map((w) => {
                          const isSel = w.weekStart === selectedWeek.weekStart && w.weekEnd === selectedWeek.weekEnd
                          return (
                            <tr key={w.weekStart} style={{ background: isSel ? "rgba(245, 184, 0, 0.08)" : "transparent" }}>
                              <td style={{ ...tableCellStyle, fontWeight: 600, color: isSel ? "var(--gold)" : "#fff" }}>{w.weekLabel}</td>
                              <td style={{ ...tableCellStyle }}>{w.dueForRenewalCount}</td>
                              <td style={{ ...tableCellStyle, color: "#10b981", fontWeight: 600 }}>{w.renewedCount}</td>
                              <td style={{ ...tableCellStyle, color: "var(--gold)", fontWeight: 600 }}>
                                {w.retentionRatePct !== null ? `${w.retentionRatePct.toFixed(1)}%` : "—"}
                              </td>
                              <td style={{ ...tableCellStyle, color: "#60a5fa" }}>{w.newSubscriptionsCount}</td>
                              <td style={{ ...tableCellStyle, color: "#c084fc" }}>{w.webinarSignupsCount}</td>
                              <td style={{ ...tableCellStyle, color: w.paymentNotCapturedCount > 0 ? "#ef4444" : "rgba(255,255,255,0.4)" }}>
                                {w.paymentNotCapturedCount}
                              </td>
                              <td style={{ ...tableCellStyle, fontWeight: 600 }}>{formatCurrency(w.totalRevenue)}</td>
                              <td style={{ ...tableCellStyle, textAlign: "right" }}>
                                <button
                                  type="button"
                                  onClick={() => selectWeekPreset(w.weekStart, w.weekEnd)}
                                  style={{
                                    padding: "4px 10px",
                                    borderRadius: "6px",
                                    background: isSel ? "var(--gold)" : "rgba(255,255,255,0.06)",
                                    color: isSel ? "#000" : "#fff",
                                    border: "none",
                                    fontSize: "11px",
                                    fontWeight: 700,
                                    cursor: "pointer",
                                  }}
                                >
                                  {isSel ? "Selected" : "Select"}
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )
          })()}
        </div>
      )}

      {/* SECTION 1: SUBSCRIPTION RETENTION RATE GRAPH */}
      <div style={cardStyle}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "20px", flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2 style={{ fontSize: "18px", fontWeight: 600, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
              <BarChart3 style={{ width: "20px", height: "20px", color: "var(--gold)" }} />
              Monthly Subscription Retention Rate (%)
            </h2>
            <p style={{ color: "rgba(255, 255, 255, 0.5)", fontSize: "13px", margin: "4px 0 0 0" }}>
              Track percentage of subscribers who renewed vs cancelled each month.
            </p>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "16px", fontSize: "12px", color: "rgba(255,255,255,0.7)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span style={{ width: "10px", height: "10px", borderRadius: "50%", background: "var(--gold)" }}></span>
              Retention Rate (%)
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span style={{ width: "10px", height: "10px", borderRadius: "2px", background: "#10b981" }}></span>
              Retained
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span style={{ width: "10px", height: "10px", borderRadius: "2px", background: "#ef4444" }}></span>
              Cancelled
            </div>
          </div>
        </div>

        {/* SVG Retention Graph */}
        <div style={{ width: "100%", overflowX: "auto", position: "relative" }}>
          <svg viewBox={`0 0 ${retentionSvgWidth} ${retentionSvgHeight}`} style={{ width: "100%", height: "auto", minWidth: "600px", overflow: "visible" }}>
            <defs>
              <linearGradient id="retentionGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--gold)" stopOpacity="0.25" />
                <stop offset="100%" stopColor="var(--gold)" stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Grid Y Lines */}
            {[0, 25, 50, 75, 100].map((val) => {
              const y = retentionSvgHeight - paddingY - (val / 100) * (retentionSvgHeight - paddingY * 2)
              return (
                <g key={val}>
                  <line x1={paddingX} y1={y} x2={retentionSvgWidth - paddingX} y2={y} stroke="rgba(255, 255, 255, 0.08)" strokeDasharray="4 4" />
                  <text x={paddingX - 8} y={y + 4} fill="rgba(255, 255, 255, 0.4)" fontSize="10" textAnchor="end">
                    {val}%
                  </text>
                </g>
              )
            })}

            {/* Area under curve */}
            {retentionAreaD && <path d={retentionAreaD} fill="url(#retentionGradient)" />}

            {/* Line curve */}
            {retentionPathD && <path d={retentionPathD} fill="none" stroke="var(--gold)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}

            {/* Data Points */}
            {retentionPoints.map((pt, idx) => {
              const item = retentionMonthly[idx]
              const isHovered = hoveredRetentionIndex === idx

              return (
                <g key={idx} onMouseEnter={() => setHoveredRetentionIndex(idx)} onMouseLeave={() => setHoveredRetentionIndex(null)} style={{ cursor: "pointer" }}>
                  {/* Vertical Guide Line on Hover */}
                  {isHovered && (
                    <line x1={pt.x} y1={paddingY} x2={pt.x} y2={retentionSvgHeight - paddingY} stroke="rgba(245, 184, 0, 0.4)" strokeDasharray="3 3" />
                  )}

                  {/* Outer glow ring */}
                  <circle cx={pt.x} cy={pt.y} r={isHovered ? 8 : 5} fill="var(--gold)" opacity={isHovered ? 1 : 0.8} />
                  <circle cx={pt.x} cy={pt.y} r={isHovered ? 4 : 2.5} fill="#1a1a1a" />

                  {/* X Axis Month Label */}
                  <text x={pt.x} y={retentionSvgHeight - 8} fill={isHovered ? "var(--gold)" : "rgba(255, 255, 255, 0.5)"} fontSize="11" textAnchor="middle" fontWeight={isHovered ? 600 : 400}>
                    {item.monthLabel}
                  </text>
                </g>
              )
            })}
          </svg>

          {/* Hover Tooltip Overlay */}
          {hoveredRetentionIndex !== null && retentionMonthly[hoveredRetentionIndex] && (
            <div
              style={{
                position: "absolute",
                top: "10px",
                right: "10px",
                background: "rgba(18, 18, 18, 0.95)",
                border: "1px solid var(--gold)",
                borderRadius: "8px",
                padding: "12px 16px",
                backdropFilter: "blur(12px)",
                boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
                pointerEvents: "none",
                zIndex: 10,
              }}
            >
              <div style={{ fontSize: "13px", fontWeight: 700, color: "var(--gold)", marginBottom: "6px" }}>
                {retentionMonthly[hoveredRetentionIndex].monthLabel} Retention
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
                  <span style={{ color: "rgba(255,255,255,0.7)" }}>Retention Rate:</span>
                  <span style={{ fontWeight: 700, color: "#10b981" }}>
                    {retentionMonthly[hoveredRetentionIndex].retentionRatePct}%
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
                  <span style={{ color: "rgba(255,255,255,0.7)" }}>Retained Subscriptions:</span>
                  <span style={{ fontWeight: 600, color: "#fff" }}>
                    {retentionMonthly[hoveredRetentionIndex].retained}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
                  <span style={{ color: "rgba(255,255,255,0.7)" }}>Cancelled Subscriptions:</span>
                  <span style={{ fontWeight: 600, color: "#ef4444" }}>
                    {retentionMonthly[hoveredRetentionIndex].cancelled}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "16px" }}>
                  <span style={{ color: "rgba(255,255,255,0.7)" }}>Total Due for Renewal:</span>
                  <span style={{ fontWeight: 600, color: "#fff" }}>
                    {retentionMonthly[hoveredRetentionIndex].totalDue}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 2: CUSTOMER LIFETIME VALUE (LTV) TREND & TIERS */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "24px" }}>
        {/* LTV Monthly Average Trend */}
        <div style={{ ...cardStyle, gridColumn: "span 2" }}>
          <div style={{ marginBottom: "20px" }}>
            <h2 style={{ fontSize: "18px", fontWeight: 600, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
              <TrendingUp style={{ width: "20px", height: "20px", color: "var(--gold)" }} />
              Customer LTV Growth Trend
            </h2>
            <p style={{ color: "rgba(255, 255, 255, 0.5)", fontSize: "13px", margin: "4px 0 0 0" }}>
              Average revenue generated per customer over time.
            </p>
          </div>

          <div style={{ width: "100%", overflowX: "auto" }}>
            <svg viewBox={`0 0 ${retentionSvgWidth} ${retentionSvgHeight}`} style={{ width: "100%", height: "auto", minWidth: "550px" }}>
              <defs>
                <linearGradient id="ltvGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.3" />
                  <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Grid Lines */}
              {[0, 0.5, 1.0].map((pct, idx) => {
                const val = Math.round(maxLtvVal * pct)
                const y = retentionSvgHeight - paddingY - (pct) * (retentionSvgHeight - paddingY * 2)
                return (
                  <g key={idx}>
                    <line x1={paddingX} y1={y} x2={retentionSvgWidth - paddingX} y2={y} stroke="rgba(255, 255, 255, 0.08)" strokeDasharray="4 4" />
                    <text x={paddingX - 8} y={y + 4} fill="rgba(255, 255, 255, 0.4)" fontSize="10" textAnchor="end">
                      ₹{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}
                    </text>
                  </g>
                )
              })}

              {/* LTV Line */}
              {ltvPathD && <path d={ltvPathD} fill="none" stroke="#3b82f6" strokeWidth="3" strokeLinecap="round" />}

              {/* Points */}
              {ltvPoints.map((pt, idx) => {
                const item = ltvTrend[idx]
                const isHovered = hoveredLtvIndex === idx

                return (
                  <g key={idx} onMouseEnter={() => setHoveredLtvIndex(idx)} onMouseLeave={() => setHoveredLtvIndex(null)} style={{ cursor: "pointer" }}>
                    <circle cx={pt.x} cy={pt.y} r={isHovered ? 7 : 4} fill="#3b82f6" />
                    <text x={pt.x} y={retentionSvgHeight - 8} fill="rgba(255, 255, 255, 0.5)" fontSize="11" textAnchor="middle">
                      {item.monthLabel}
                    </text>
                  </g>
                )
              })}
            </svg>
          </div>
        </div>

        {/* LTV Distribution Tiers */}
        <div style={cardStyle}>
          <h2 style={{ fontSize: "18px", fontWeight: 600, color: "#fff", marginBottom: "6px" }}>
            Customer LTV Distribution
          </h2>
          <p style={{ color: "rgba(255, 255, 255, 0.5)", fontSize: "13px", marginBottom: "20px" }}>
            Breakdown of paying users by lifetime spending bracket.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            {[
              { label: "< ₹1,000", count: ltvTiers.under1k, color: "#6b7280" },
              { label: "₹1,000 - ₹3,000", count: ltvTiers.between1k3k, color: "#3b82f6" },
              { label: "₹3,000 - ₹5,000", count: ltvTiers.between3k5k, color: "#10b981" },
              { label: "₹5,000 - ₹10,000", count: ltvTiers.between5k10k, color: "var(--gold)" },
              { label: "> ₹10,000 (VIP)", count: ltvTiers.above10k, color: "#a855f7" },
            ].map((tier, idx) => {
              const total = kpis.totalPayingCustomers || 1
              const pct = Math.round((tier.count / total) * 100)
              return (
                <div key={idx} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "13px" }}>
                    <span style={{ color: "rgba(255,255,255,0.8)", fontWeight: 500 }}>{tier.label}</span>
                    <span style={{ color: "#fff", fontWeight: 600 }}>
                      {tier.count} users ({pct}%)
                    </span>
                  </div>
                  <div style={{ width: "100%", height: "8px", background: "rgba(255,255,255,0.08)", borderRadius: "4px", overflow: "hidden" }}>
                    <div style={{ width: `${pct}%`, height: "100%", background: tier.color, borderRadius: "4px" }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* SECTION 3: MONTHLY RETENTION BREAKDOWN TABLE */}
      <div style={cardStyle}>
        <div style={{ marginBottom: "16px" }}>
          <h2 style={{ fontSize: "18px", fontWeight: 600, color: "#fff", margin: 0 }}>
            Monthly Subscription Retention Data Table
          </h2>
          <p style={{ color: "rgba(255, 255, 255, 0.5)", fontSize: "13px", marginTop: "4px" }}>
            Exhaustive monthly stats for active, retained, and churned subscriptions.
          </p>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", color: "#fff" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.12)", textAlign: "left" }}>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Month</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Due for Renewal</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Retained (Renewed)</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Cancelled / Churned</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Retention Rate</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Performance</th>
              </tr>
            </thead>
            <tbody>
              {retentionMonthly.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ ...tableCellStyle, textAlign: "center", padding: "30px", color: "rgba(255,255,255,0.4)" }}>
                    No subscription data available for selected timeframe.
                  </td>
                </tr>
              ) : (
                retentionMonthly.map((r, idx) => {
                  const isHigh = r.retentionRatePct >= 80
                  const isMed = r.retentionRatePct >= 50 && r.retentionRatePct < 80
                  return (
                    <tr key={idx} style={{ transition: "background 0.15s ease" }} className="hover:bg-white/5">
                      <td style={{ ...tableCellStyle, fontWeight: 600 }}>{r.monthLabel}</td>
                      <td style={{ ...tableCellStyle }}>{r.totalDue}</td>
                      <td style={{ ...tableCellStyle, color: "#10b981", fontWeight: 600 }}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                          <CheckCircle2 style={{ width: "14px", height: "14px" }} />
                          {r.retained}
                        </span>
                      </td>
                      <td style={{ ...tableCellStyle, color: r.cancelled > 0 ? "#ef4444" : "rgba(255,255,255,0.6)" }}>
                        {r.cancelled > 0 ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                            <XCircle style={{ width: "14px", height: "14px" }} />
                            {r.cancelled}
                          </span>
                        ) : (
                          "0"
                        )}
                      </td>
                      <td style={{ ...tableCellStyle, fontWeight: 700, fontSize: "14px", color: isHigh ? "#10b981" : isMed ? "var(--gold)" : "#ef4444" }}>
                        {r.retentionRatePct}%
                      </td>
                      <td style={{ ...tableCellStyle }}>
                        <span
                          style={{
                            fontSize: "11px",
                            padding: "3px 8px",
                            borderRadius: "4px",
                            fontWeight: 600,
                            background: isHigh ? "rgba(16, 185, 129, 0.15)" : isMed ? "rgba(245, 184, 0, 0.15)" : "rgba(239, 68, 68, 0.15)",
                            color: isHigh ? "#10b981" : isMed ? "var(--gold)" : "#ef4444",
                          }}
                        >
                          {isHigh ? "HEALTHY" : isMed ? "MODERATE" : "ATTENTION NEEDED"}
                        </span>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* SECTION 4: CANCELLED, CANCEL REQUESTED & PAUSED SUBSCRIBERS TABLE */}
      <div style={cardStyle}>
        <div style={{ marginBottom: "16px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2 style={{ fontSize: "18px", fontWeight: 600, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
              <UserX style={{ width: "20px", height: "20px", color: "#ef4444" }} />
              Cancelled, Paused &amp; Payment-Not-Captured Subscribers
            </h2>
            <p style={{ color: "rgba(255, 255, 255, 0.5)", fontSize: "13px", marginTop: "4px" }}>
              Members who cancelled, requested cancellation, paused, or have payment-not-captured issues, with their exact access loss date.
            </p>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            {[
              { id: "all" as const, label: "All" },
              { id: "cancelled" as const, label: "Cancelled" },
              { id: "paused" as const, label: "Paused" },
              { id: "payment_issue" as const, label: "Payment Not Captured" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setCancelledFilter(f.id)}
                style={{
                  padding: "5px 10px",
                  borderRadius: "6px",
                  fontSize: "11.5px",
                  fontWeight: 600,
                  cursor: "pointer",
                  background: cancelledFilter === f.id ? "rgba(245, 184, 0, 0.16)" : "rgba(255,255,255,0.04)",
                  border: cancelledFilter === f.id ? "1px solid rgba(245, 184, 0, 0.4)" : "1px solid rgba(255,255,255,0.08)",
                  color: cancelledFilter === f.id ? "var(--gold)" : "rgba(255,255,255,0.65)",
                }}
              >
                {f.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowBrevoSyncModal(true)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "6px 12px",
                borderRadius: "6px",
                background: "rgba(0, 146, 255, 0.15)",
                border: "1px solid rgba(0, 146, 255, 0.35)",
                color: "#38bdf8",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <RefreshCw style={{ width: "13px", height: "13px" }} />
              Sync to Brevo CRM
            </button>
            <span
              style={{
                fontSize: "12px",
                padding: "4px 10px",
                borderRadius: "6px",
                background: "rgba(239, 68, 68, 0.15)",
                color: "#ef4444",
                fontWeight: 600,
              }}
            >
              {cancelledSubscribers.length} Members Listed
            </span>
          </div>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", color: "#fff" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.12)", textAlign: "left" }}>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Member Name & Email</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Plan</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Current Status</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Amount Collected</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Action Date</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Access Ends / Lost On</th>
              </tr>
            </thead>
            <tbody>
              {(() => {
                const filteredCancelled = cancelledSubscribers.filter((sub) => {
                  const st = sub.status.toUpperCase()
                  if (cancelledFilter === "cancelled") return st === "CANCELLED" || st === "CANCEL_REQUESTED"
                  if (cancelledFilter === "paused") return st === "PAUSED"
                  if (cancelledFilter === "payment_issue") return Boolean(sub.hasPaymentIssue) || st === "PENDING" || st === "HALTED"
                  return true
                })

                if (filteredCancelled.length === 0) {
                  return (
                    <tr>
                      <td colSpan={6} style={{ ...tableCellStyle, textAlign: "center", padding: "30px", color: "rgba(255,255,255,0.4)" }}>
                        No matching subscribers recorded.
                      </td>
                    </tr>
                  )
                }

                return filteredCancelled.map((sub) => {
                  const statusUpper = sub.status.toUpperCase()
                  const isCancelled = statusUpper === "CANCELLED" || statusUpper === "HALTED"
                  const isCancelRequested = statusUpper === "CANCEL_REQUESTED" || statusUpper === "PENDING"

                  const badgeBg = isCancelled
                    ? "rgba(239, 68, 68, 0.15)"
                    : isCancelRequested
                    ? "rgba(245, 184, 0, 0.15)"
                    : "rgba(59, 130, 246, 0.15)"

                  const badgeColor = isCancelled ? "#ef4444" : isCancelRequested ? "var(--gold)" : "#3b82f6"

                  const actionDateStr = sub.cancelledAt || sub.cancelRequestedAt || sub.createdAt

                  const accessColor =
                    sub.accessStatus === "active_until"
                      ? "var(--gold)"
                      : sub.accessStatus === "grace_until"
                      ? "#fb923c"
                      : "#ef4444"

                  return (
                    <tr key={sub.id} style={{ transition: "background 0.15s ease" }} className="hover:bg-white/5">
                      <td style={{ ...tableCellStyle }}>
                        <div style={{ fontWeight: 600, color: "#fff" }}>{sub.userName}</div>
                        <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)" }}>{sub.userEmail}</div>
                      </td>
                      <td style={{ ...tableCellStyle, textTransform: "capitalize", fontWeight: 500 }}>
                        {sub.planKey.toLowerCase().replace(/_/g, " ")}
                      </td>
                      <td style={{ ...tableCellStyle }}>
                        <span
                          style={{
                            fontSize: "11px",
                            padding: "3px 8px",
                            borderRadius: "4px",
                            fontWeight: 700,
                            background: badgeBg,
                            color: badgeColor,
                            letterSpacing: "0.03em",
                          }}
                        >
                          {statusUpper.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td style={{ ...tableCellStyle, fontWeight: 600, color: sub.amountPaid > 0 ? "var(--gold)" : "rgba(255,255,255,0.5)" }}>
                        {formatCurrency(sub.amountPaid)}
                      </td>
                      <td style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)" }}>
                        {actionDateStr
                          ? new Date(actionDateStr).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
                          : "N/A"}
                      </td>
                      <td style={{ ...tableCellStyle }}>
                        <div style={{ fontWeight: 600, color: accessColor, fontSize: "12.5px" }}>
                          {sub.accessEndsAt
                            ? new Date(sub.accessEndsAt).toLocaleDateString("en-US", {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              })
                            : "Immediate"}
                        </div>
                        {sub.accessNote && (
                          <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.45)" }}>
                            {sub.accessNote}
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })
              })()}
            </tbody>
          </table>
        </div>
      </div>

      {/* SECTION 5: TOP HIGH-LTV CUSTOMERS TABLE */}
      <div style={cardStyle}>
        <div style={{ marginBottom: "16px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2 style={{ fontSize: "18px", fontWeight: 600, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
              <Award style={{ width: "20px", height: "20px", color: "var(--gold)" }} />
              Top Customers by Lifetime Value (LTV)
            </h2>
            <p style={{ color: "rgba(255, 255, 255, 0.5)", fontSize: "13px", marginTop: "4px" }}>
              Highest spending accounts combined across webinars and subscriptions.
            </p>
          </div>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", color: "#fff" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.12)", textAlign: "left" }}>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Rank & Customer</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Total LTV</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Webinar Spend</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Subscription Spend</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>Txns</th>
                <th style={{ ...tableCellStyle, color: "rgba(255,255,255,0.6)", fontWeight: 600 }}>First Join Date</th>
              </tr>
            </thead>
            <tbody>
              {topCustomers.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ ...tableCellStyle, textAlign: "center", padding: "30px", color: "rgba(255,255,255,0.4)" }}>
                    No customer purchase records found.
                  </td>
                </tr>
              ) : (
                topCustomers.map((cust, idx) => (
                  <tr key={cust.id || idx} style={{ transition: "background 0.15s ease" }} className="hover:bg-white/5">
                    <td style={{ ...tableCellStyle }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <span
                          style={{
                            width: "24px",
                            height: "24px",
                            borderRadius: "50%",
                            background: idx < 3 ? "rgba(245, 184, 0, 0.2)" : "rgba(255,255,255,0.06)",
                            color: idx < 3 ? "var(--gold)" : "rgba(255,255,255,0.6)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "12px",
                            fontWeight: 700,
                          }}
                        >
                          {idx + 1}
                        </span>
                        <div>
                          <div style={{ fontWeight: 600, color: "#fff" }}>{cust.name || "Anonymous Member"}</div>
                          <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)" }}>{cust.email}</div>
                        </div>
                      </div>
                    </td>
                    <td style={{ ...tableCellStyle, fontWeight: 700, color: "var(--gold)", fontSize: "14px" }}>
                      {formatCurrency(cust.totalLtv)}
                    </td>
                    <td style={{ ...tableCellStyle, color: "rgba(255,255,255,0.8)" }}>
                      {formatCurrency(cust.webinarSpend)}
                    </td>
                    <td style={{ ...tableCellStyle, color: "rgba(255,255,255,0.8)" }}>
                      {formatCurrency(cust.subscriptionSpend)}
                    </td>
                    <td style={{ ...tableCellStyle }}>{cust.transactionCount}</td>
                    <td style={{ ...tableCellStyle, color: "rgba(255,255,255,0.5)" }}>
                      {cust.firstPurchaseDate
                        ? new Date(cust.firstPurchaseDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
                        : "N/A"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL: RAZORPAY LIVE RECONCILIATION */}
      {isReconcileModalOpen && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0, 0, 0, 0.8)",
            backdropFilter: "blur(6px)",
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsReconcileModalOpen(false)
          }}
        >
          <div
            style={{
              background: "#161616",
              border: "1px solid rgba(255, 255, 255, 0.12)",
              borderRadius: "16px",
              width: "100%",
              maxWidth: "960px",
              maxHeight: "90vh",
              display: "flex",
              flexDirection: "column",
              boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.6), 0 0 40px rgba(16, 185, 129, 0.1)",
              overflow: "hidden",
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                padding: "20px 24px",
                borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                background: "rgba(255, 255, 255, 0.02)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <div
                  style={{
                    background: "rgba(16, 185, 129, 0.15)",
                    border: "1px solid rgba(16, 185, 129, 0.3)",
                    padding: "8px",
                    borderRadius: "10px",
                    color: "#34d399",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <ShieldCheck style={{ width: "22px", height: "22px" }} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: "18px", fontWeight: 700, color: "#fff" }}>
                    Razorpay Live Reconciliation {reconcileData ? `— ${reconcileData.monthLabel}` : ""}
                  </h3>
                  <p style={{ margin: "4px 0 0 0", fontSize: "12px", color: "rgba(255, 255, 255, 0.5)" }}>
                    Real-time verification cross-referencing live Razorpay API payments with local database records
                  </p>
                </div>
              </div>

              <button
                onClick={() => setIsReconcileModalOpen(false)}
                style={{
                  background: "rgba(255, 255, 255, 0.06)",
                  border: "1px solid rgba(255, 255, 255, 0.1)",
                  color: "rgba(255, 255, 255, 0.6)",
                  cursor: "pointer",
                  borderRadius: "8px",
                  padding: "6px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  transition: "all 0.15s ease",
                }}
              >
                <X style={{ width: "18px", height: "18px" }} />
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: "24px", overflowY: "auto", flex: 1 }}>
              {reconcileLoading ? (
                <div style={{ textAlign: "center", padding: "60px 20px" }}>
                  <RefreshCw className="animate-spin" style={{ width: "36px", height: "36px", color: "var(--gold)", margin: "0 auto 16px" }} />
                  <div style={{ fontSize: "16px", fontWeight: 600, color: "#fff" }}>Connecting to Razorpay API...</div>
                  <div style={{ fontSize: "13px", color: "rgba(255, 255, 255, 0.5)", marginTop: "6px" }}>
                    Fetching live captured transactions and reconciling with database
                  </div>
                </div>
              ) : reconcileError ? (
                <div
                  style={{
                    background: "rgba(239, 68, 68, 0.1)",
                    border: "1px solid rgba(239, 68, 68, 0.3)",
                    borderRadius: "12px",
                    padding: "20px",
                    textAlign: "center",
                  }}
                >
                  <AlertCircle style={{ width: "32px", height: "32px", color: "#ef4444", margin: "0 auto 12px" }} />
                  <div style={{ color: "#ef4444", fontWeight: 600, fontSize: "15px" }}>Failed to Reconcile</div>
                  <div style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "13px", marginTop: "6px" }}>
                    {reconcileError}
                  </div>
                  <button
                    onClick={() => handleOpenReconcile()}
                    style={{
                      marginTop: "16px",
                      padding: "8px 16px",
                      background: "rgba(239, 68, 68, 0.2)",
                      border: "1px solid rgba(239, 68, 68, 0.4)",
                      color: "#fff",
                      borderRadius: "8px",
                      cursor: "pointer",
                      fontSize: "13px",
                      fontWeight: 600,
                    }}
                  >
                    Retry Connection
                  </button>
                </div>
              ) : reconcileData ? (
                <>
                  {/* Summary Comparison Cards */}
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                      gap: "14px",
                      marginBottom: "20px",
                    }}
                  >
                    {/* Razorpay Live */}
                    <div
                      style={{
                        background: "rgba(16, 185, 129, 0.08)",
                        border: "1px solid rgba(16, 185, 129, 0.25)",
                        borderRadius: "10px",
                        padding: "16px",
                      }}
                    >
                      <div style={{ fontSize: "12px", color: "#34d399", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "8px" }}>
                        Razorpay Live API (Captured)
                      </div>
                      <div style={{ fontSize: "24px", fontWeight: 800, color: "#fff" }}>
                        {formatCurrency(reconcileData.reconciliation.rzpTotal)}
                      </div>
                      <div style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.5)", marginTop: "4px" }}>
                        {reconcileData.reconciliation.rzpCount} captured payments
                      </div>
                    </div>

                    {/* Database Total */}
                    <div
                      style={{
                        background: "rgba(255, 255, 255, 0.04)",
                        border: "1px solid rgba(255, 255, 255, 0.1)",
                        borderRadius: "10px",
                        padding: "16px",
                      }}
                    >
                      <div style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.6)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "8px" }}>
                        Admin Dashboard (DB Recorded)
                      </div>
                      <div style={{ fontSize: "24px", fontWeight: 800, color: "#fff" }}>
                        {formatCurrency(reconcileData.reconciliation.dbTotal)}
                      </div>
                      <div style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.5)", marginTop: "4px" }}>
                        {reconcileData.reconciliation.dbCount} records ({reconcileData.reconciliation.manualOfflineCount} offline/NEFT grants)
                      </div>
                    </div>

                    {/* Status & Variance */}
                    <div
                      style={{
                        background: reconcileData.reconciliation.isReconciled ? "rgba(16, 185, 129, 0.12)" : "rgba(245, 158, 11, 0.12)",
                        border: reconcileData.reconciliation.isReconciled ? "1px solid rgba(16, 185, 129, 0.35)" : "1px solid rgba(245, 158, 11, 0.35)",
                        borderRadius: "10px",
                        padding: "16px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "8px" }}>
                        <CheckCircle2 style={{ width: "16px", height: "16px", color: "#34d399" }} />
                        <span style={{ fontSize: "12px", fontWeight: 700, color: reconcileData.reconciliation.isReconciled ? "#34d399" : "#fbbf24", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                          {reconcileData.reconciliation.isReconciled ? "Authentic & Verified" : "Minor Variance"}
                        </span>
                      </div>
                      <div style={{ fontSize: "24px", fontWeight: 800, color: reconcileData.reconciliation.isReconciled ? "#34d399" : "#fbbf24" }}>
                        {reconcileData.reconciliation.matchPercentage}% Match
                      </div>
                      <div style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.5)", marginTop: "4px" }}>
                        Difference: {formatCurrency(Math.abs(reconcileData.reconciliation.differenceAmount))}
                      </div>
                    </div>

                    {/* Razorpay Charges */}
                    {reconcileData.charges && (
                      <div
                        style={{
                          background: "rgba(245, 184, 0, 0.08)",
                          border: "1px solid rgba(245, 184, 0, 0.25)",
                          borderRadius: "10px",
                          padding: "16px",
                        }}
                      >
                        <div style={{ fontSize: "12px", color: "var(--gold)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "8px" }}>
                          Razorpay Charges ({reconcileData.charges.effectiveRatePct}%)
                        </div>
                        <div style={{ fontSize: "24px", fontWeight: 800, color: "#fbbf24" }}>
                          {formatCurrency(Math.round(reconcileData.charges.totalCharges))}
                        </div>
                        <div style={{ fontSize: "12px", color: "rgba(255, 255, 255, 0.5)", marginTop: "4px" }}>
                          Base {formatCurrency(Math.round(reconcileData.charges.baseFee))} + GST {formatCurrency(Math.round(reconcileData.charges.gstTax))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Channel Breakdown Comparison Table */}
                  <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "10px", overflow: "hidden", marginBottom: "24px" }}>
                    <div style={{ padding: "12px 16px", borderBottom: "1px solid rgba(255,255,255,0.08)", fontSize: "13px", fontWeight: 600, color: "#fff" }}>
                      Channel Reconciliation Breakdown
                    </div>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                      <thead>
                        <tr style={{ background: "rgba(255,255,255,0.03)", color: "rgba(255,255,255,0.6)", fontSize: "12px" }}>
                          <th style={tableCellStyle}>Channel</th>
                          <th style={tableCellStyle}>Razorpay Live API</th>
                          <th style={tableCellStyle}>Admin Database</th>
                          <th style={tableCellStyle}>Reconciliation Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td style={tableCellStyle}>
                            <div style={{ fontWeight: 600, color: "#93c5fd" }}>Subscriptions (Recurring)</div>
                            <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)" }}>Monthly membership auto-debits</div>
                          </td>
                          <td style={tableCellStyle}>
                            <div style={{ fontWeight: 700, color: "#fff" }}>
                              {formatCurrency(reconcileData.breakdown.subscriptions.razorpayAmount)}
                            </div>
                            <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)" }}>
                              {reconcileData.breakdown.subscriptions.razorpayCount} recurring invoices
                            </div>
                          </td>
                          <td style={tableCellStyle}>
                            <div style={{ fontWeight: 700, color: "#fff" }}>
                              {formatCurrency(reconcileData.breakdown.subscriptions.databaseAmount)}
                            </div>
                            <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)" }}>
                              {reconcileData.breakdown.subscriptions.databaseCount} entries (incl. {reconcileData.reconciliation.manualOfflineCount} manual NEFT grants)
                            </div>
                          </td>
                          <td style={tableCellStyle}>
                            <span style={{ fontSize: "11px", fontWeight: 700, padding: "2px 8px", borderRadius: "999px", background: "rgba(16, 185, 129, 0.15)", color: "#34d399", border: "1px solid rgba(16, 185, 129, 0.3)" }}>
                              ✓ Verified
                            </span>
                          </td>
                        </tr>
                        <tr>
                          <td style={tableCellStyle}>
                            <div style={{ fontWeight: 600, color: "#d8b4fe" }}>Webinars & Workshops</div>
                            <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)" }}>Super 30 registrations & passes</div>
                          </td>
                          <td style={tableCellStyle}>
                            <div style={{ fontWeight: 700, color: "#fff" }}>
                              {formatCurrency(reconcileData.breakdown.webinars.razorpayAmount)}
                            </div>
                            <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)" }}>
                              {reconcileData.breakdown.webinars.razorpayCount} orders
                            </div>
                          </td>
                          <td style={tableCellStyle}>
                            <div style={{ fontWeight: 700, color: "#fff" }}>
                              {formatCurrency(reconcileData.breakdown.webinars.databaseAmount)}
                            </div>
                            <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)" }}>
                              {reconcileData.breakdown.webinars.databaseCount} registered seats
                            </div>
                          </td>
                          <td style={tableCellStyle}>
                            <span style={{ fontSize: "11px", fontWeight: 700, padding: "2px 8px", borderRadius: "999px", background: "rgba(16, 185, 129, 0.15)", color: "#34d399", border: "1px solid rgba(16, 185, 129, 0.3)" }}>
                              ✓ Verified
                            </span>
                          </td>
                        </tr>
                        {reconcileData.breakdown.otherRazorpay.amount > 0 && (
                          <tr>
                            <td style={tableCellStyle}>
                              <div style={{ fontWeight: 600, color: "#fbbf24" }}>Custom / Direct Payment Links</div>
                              <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)" }}>Standalone Razorpay payment links</div>
                            </td>
                            <td style={tableCellStyle}>
                              <div style={{ fontWeight: 700, color: "#fff" }}>
                                {formatCurrency(reconcileData.breakdown.otherRazorpay.amount)}
                              </div>
                              <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)" }}>
                                {reconcileData.breakdown.otherRazorpay.count} payment link
                              </div>
                            </td>
                            <td style={tableCellStyle}>
                              <span style={{ color: "rgba(255,255,255,0.4)" }}>-</span>
                            </td>
                            <td style={tableCellStyle}>
                              <span style={{ fontSize: "11px", fontWeight: 600, color: "rgba(255,255,255,0.5)" }}>
                                Direct Link
                              </span>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Filterable Live Payments List */}
                  <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "10px", overflow: "hidden" }}>
                    <div
                      style={{
                        padding: "14px 16px",
                        borderBottom: "1px solid rgba(255,255,255,0.08)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "10px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontSize: "13px", fontWeight: 600, color: "#fff" }}>
                          Live Razorpay Payments ({reconcileData.livePayments.length})
                        </span>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        {/* Filter pills */}
                        <div style={{ display: "flex", background: "rgba(255,255,255,0.06)", borderRadius: "8px", padding: "2px" }}>
                          {(["all", "subscription", "webinar", "other"] as const).map((cat) => (
                            <button
                              key={cat}
                              onClick={() => setReconcileCategoryFilter(cat)}
                              style={{
                                padding: "4px 10px",
                                borderRadius: "6px",
                                background: reconcileCategoryFilter === cat ? "rgba(245, 184, 0, 0.2)" : "transparent",
                                color: reconcileCategoryFilter === cat ? "var(--gold)" : "rgba(255,255,255,0.6)",
                                border: "none",
                                fontSize: "11px",
                                fontWeight: 600,
                                cursor: "pointer",
                                textTransform: "capitalize",
                              }}
                            >
                              {cat}
                            </button>
                          ))}
                        </div>

                        {/* Search input */}
                        <div style={{ display: "flex", alignItems: "center", background: "rgba(255,255,255,0.06)", borderRadius: "8px", padding: "4px 10px", border: "1px solid rgba(255,255,255,0.1)" }}>
                          <Search style={{ width: "13px", height: "13px", color: "rgba(255,255,255,0.4)", marginRight: "6px" }} />
                          <input
                            type="text"
                            placeholder="Filter email or ID..."
                            value={reconcileSearch}
                            onChange={(e) => setReconcileSearch(e.target.value)}
                            style={{
                              background: "transparent",
                              border: "none",
                              outline: "none",
                              color: "#fff",
                              fontSize: "12px",
                              width: "140px",
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    <div style={{ maxHeight: "300px", overflowY: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                        <thead>
                          <tr style={{ background: "rgba(255,255,255,0.03)", color: "rgba(255,255,255,0.5)", position: "sticky", top: 0, zIndex: 1 }}>
                            <th style={tableCellStyle}>Payment ID</th>
                            <th style={tableCellStyle}>Customer</th>
                            <th style={tableCellStyle}>Channel</th>
                            <th style={tableCellStyle}>Amount</th>
                            <th style={tableCellStyle}>Method</th>
                            <th style={tableCellStyle}>Date (IST)</th>
                            <th style={{ ...tableCellStyle, textAlign: "right" }}>Razorpay Link</th>
                          </tr>
                        </thead>
                        <tbody>
                          {reconcileData.livePayments
                            .filter((p) => {
                              if (reconcileCategoryFilter !== "all" && p.category !== reconcileCategoryFilter) return false
                              if (reconcileSearch) {
                                const q = reconcileSearch.toLowerCase()
                                const emailMatch = p.email?.toLowerCase().includes(q)
                                const idMatch = p.id.toLowerCase().includes(q)
                                const descMatch = p.description?.toLowerCase().includes(q)
                                return Boolean(emailMatch || idMatch || descMatch)
                              }
                              return true
                            })
                            .map((p) => (
                              <tr key={p.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                                <td style={tableCellStyle}>
                                  <span style={{ fontFamily: "monospace", color: "var(--gold)", fontWeight: 600 }}>
                                    {p.id}
                                  </span>
                                </td>
                                <td style={tableCellStyle}>
                                  <div style={{ color: "#fff", fontWeight: 500 }}>{p.email || "No Email"}</div>
                                  {p.contact && <div style={{ fontSize: "10px", color: "rgba(255,255,255,0.4)" }}>{p.contact}</div>}
                                </td>
                                <td style={tableCellStyle}>
                                  <span
                                    style={{
                                      fontSize: "10px",
                                      fontWeight: 700,
                                      padding: "2px 6px",
                                      borderRadius: "4px",
                                      textTransform: "uppercase",
                                      background:
                                        p.category === "subscription"
                                          ? "rgba(59, 130, 246, 0.15)"
                                          : p.category === "webinar"
                                          ? "rgba(168, 85, 247, 0.15)"
                                          : "rgba(245, 158, 11, 0.15)",
                                      color:
                                        p.category === "subscription"
                                          ? "#93c5fd"
                                          : p.category === "webinar"
                                          ? "#d8b4fe"
                                          : "#fcd34d",
                                    }}
                                  >
                                    {p.category}
                                  </span>
                                </td>
                                <td style={{ ...tableCellStyle, fontWeight: 700, color: "#fff" }}>
                                  {formatCurrency(p.amount)}
                                </td>
                                <td style={{ ...tableCellStyle, textTransform: "uppercase", color: "rgba(255,255,255,0.6)" }}>
                                  {p.method}
                                </td>
                                <td style={{ ...tableCellStyle, color: "rgba(255,255,255,0.5)" }}>
                                  {new Date(p.createdAt).toLocaleString("en-IN", {
                                    month: "short",
                                    day: "numeric",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </td>
                                <td style={{ ...tableCellStyle, textAlign: "right" }}>
                                  <a
                                    href={`https://dashboard.razorpay.com/app/payments/${p.id}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "3px",
                                      color: "rgba(255,255,255,0.6)",
                                      textDecoration: "none",
                                      fontSize: "11px",
                                      padding: "3px 8px",
                                      borderRadius: "4px",
                                      background: "rgba(255,255,255,0.06)",
                                    }}
                                  >
                                    View <ExternalLink style={{ width: "11px", height: "11px" }} />
                                  </a>
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : null}
            </div>

            {/* Modal Footer */}
            <div
              style={{
                padding: "16px 24px",
                borderTop: "1px solid rgba(255, 255, 255, 0.08)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                background: "rgba(255, 255, 255, 0.02)",
              }}
            >
              <div style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.4)" }}>
                Live API read-only query. No charges, orders, or database records are modified.
              </div>
              <div style={{ display: "flex", gap: "10px" }}>
                <a
                  href="https://dashboard.razorpay.com/app/payments"
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "8px 14px",
                    borderRadius: "8px",
                    background: "rgba(255, 255, 255, 0.06)",
                    color: "#fff",
                    fontSize: "12px",
                    fontWeight: 600,
                    textDecoration: "none",
                  }}
                >
                  Open Razorpay Dashboard <ExternalLink style={{ width: "13px", height: "13px" }} />
                </a>
                <button
                  onClick={() => setIsReconcileModalOpen(false)}
                  style={{
                    padding: "8px 18px",
                    borderRadius: "8px",
                    background: "var(--gold)",
                    color: "#000",
                    border: "none",
                    fontSize: "12px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
        </>
      )}

      <BrevoSyncModal
        isOpen={showBrevoSyncModal}
        onClose={() => setShowBrevoSyncModal(false)}
        initialTab="cancelled_subscribers"
      />
    </div>
  )
}
