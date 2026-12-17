"use client"

import React, { useState, useEffect, useCallback } from "react"
import {
  FileText,
  Calendar,
  TrendingUp,
  TrendingDown,
  Eye,
  Users,
  CreditCard,
  RefreshCw,
  Compass,
  ExternalLink,
  ShieldCheck,
  AlertCircle,
  Download,
  Trash2,
  CheckCircle2,
  BookOpen,
  Filter,
  Search,
  Mail,
  ShoppingCart,
  Phone,
  BarChart3,
  RotateCcw,
  ChevronDown,
  ChevronUp,
} from "lucide-react"

export interface SubscriptionSegmentation {
  newSubscribersCount: number
  renewingSubscribersCount: number
  totalPaidSubscribers: number
  newSubscribersRevenue: number
  renewingSubscribersRevenue: number
}

export interface PastWeekRenewalRetention {
  renewalsDueCount: number
  renewalsConvertedCount: number
  renewalsFailedOrChurnedCount: number
  retentionRatePct: number
}

export interface UpcomingRenewalItem {
  subscriptionId: string
  userName: string
  userEmail: string
  userPhone?: string | null
  planKey: string
  renewalDueDate: string
  cancelAtCycleEnd: boolean
  amount: number
}

export interface UpcomingRenewalsData {
  totalDueCount: number
  autoRenewingCount: number
  slatedForCancellationCount: number
  potentialRevenue: number
  planDistribution: {
    monthly: number
    threeMonthly: number
    yearly: number
  }
  items: UpcomingRenewalItem[]
}

export interface WeeklyTrafficPoint {
  weekLabel: string
  weekNumber?: number
  year?: number
  startDate: string
  endDate: string
  visitors: number
  pageviews: number
  wowGrowthPct: number | null
}

export interface TrafficTrend30d {
  weeks: WeeklyTrafficPoint[]
  avgDailyVisitors: number
  totalMonthVisitors: number
  totalMonthPageviews: number
  monthOverMonthGrowthPct: number | null
}

export interface AbandonedCheckoutItem {
  id: string
  userName: string
  userEmail: string
  userPhone?: string | null
  itemType: "subscription" | "webinar"
  itemLabel: string
  amount: number
  createdAt: string
  failureReason?: string | null
}

export interface AbandonedCheckoutsSummary {
  totalCount: number
  totalPotentialRevenue: number
  subscriptionCount: number
  webinarCount: number
  abandonmentRatePct: number
  items: AbandonedCheckoutItem[]
}

interface TopPageItem {
  path: string
  views: number
}

interface ReferrerItem {
  source: string
  count: number
}

interface WowMetrics {
  visitorGrowthPct: number | null
  pageviewsGrowthPct: number | null
  subscriptionGrowthPct: number | null
  revenueGrowthPct: number | null
  signupsGrowthPct: number | null
}

interface DetailedBreakdown {
  planDistribution?: {
    monthly: number
    threeMonthly: number
    yearly: number
  }
  cancellations?: number
  webinarRegistrationsCount?: number
  avgRevenuePerSubscriber?: number
  topArticles?: Array<{ path: string; views: number }>
  abandonedCheckouts?: AbandonedCheckoutsSummary
  subscriptionSegmentation?: SubscriptionSegmentation
  renewalRetention?: PastWeekRenewalRetention
  upcomingRenewals?: UpcomingRenewalsData
  trafficTrend30d?: TrafficTrend30d
  taskSummary?: {
    todoCount: number
    inProgressCount: number
    completedThisWeekCount: number
    todo: Array<{ id: string; title: string; priority: string; assignee: string | null; dueDate: string | null; completedAt: string | null }>
    inProgress: Array<{ id: string; title: string; priority: string; assignee: string | null; dueDate: string | null; completedAt: string | null }>
    completedThisWeek: Array<{ id: string; title: string; priority: string; assignee: string | null; dueDate: string | null; completedAt: string | null }>
  }
}

interface ReportItem {
  id?: string
  reportType: "WEEKLY" | "CUSTOM"
  title: string
  year?: number
  weekNumber?: number
  startDate: string
  endDate: string
  totalVisitors: number
  totalPageviews: number
  topPagePath: string
  topPageViews: number
  topPages?: TopPageItem[]
  insightsVisitors: number
  insightsPageviews: number
  topReferrers?: ReferrerItem[]
  totalNewSubscriptions: number
  renewingSubscriptions?: number
  activeSubscriptions: number
  subscriptionRevenue: number
  webinarRevenue: number
  totalRevenue: number
  newSignups: number
  wowMetrics?: WowMetrics | null
  detailedBreakdown?: DetailedBreakdown
  status: "GENERATED" | "PARTIAL" | "FAILED"
  errorMessage?: string | null
  generatedAt?: string
}

const cardStyle: React.CSSProperties = {
  background: "rgba(26, 26, 26, 0.8)",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "14px",
  padding: "24px",
  backdropFilter: "blur(12px)",
}

const subCardStyle: React.CSSProperties = {
  background: "rgba(255, 255, 255, 0.03)",
  border: "1px solid rgba(255, 255, 255, 0.07)",
  borderRadius: "10px",
  padding: "16px",
}

export default function AdminReportsPage() {
  const [activeTab, setActiveTab] = useState<"weekly" | "custom">("weekly")

  // Weekly Archive State
  const [reportsList, setReportsList] = useState<ReportItem[]>([])
  const [selectedReportId, setSelectedReportId] = useState<string>("")
  const [currentReport, setCurrentReport] = useState<ReportItem | null>(null)
  const [loadingList, setLoadingList] = useState(true)
  const [generatingWeekly, setGeneratingWeekly] = useState(false)

  // Custom Range State
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date()
    d.setDate(d.getDate() - 7)
    return d.toISOString().split("T")[0]
  })
  const [customEndDate, setCustomEndDate] = useState<string>(() => {
    return new Date().toISOString().split("T")[0]
  })
  const [customReport, setCustomReport] = useState<ReportItem | null>(null)
  const [loadingCustom, setLoadingCustom] = useState(false)
  const [savingCustomToArchive, setSavingCustomToArchive] = useState(false)

  // Feedback State
  const [notification, setNotification] = useState<{ message: string; type: "success" | "error" } | null>(null)
  const [showUpcomingList, setShowUpcomingList] = useState(false)
  const [hoveredTrafficIndex, setHoveredTrafficIndex] = useState<number | null>(null)

  const showNotification = (message: string, type: "success" | "error" = "success") => {
    setNotification({ message, type })
    setTimeout(() => setNotification(null), 4000)
  }

  // Format Helpers
  const formatCurrency = (val?: number) => {
    if (typeof val !== "number") return "₹0"
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val)
  }

  const formatNumber = (val?: number) => {
    if (typeof val !== "number") return "0"
    return new Intl.NumberFormat("en-IN").format(val)
  }

  const formatDateLabel = (isoDate: string) => {
    if (!isoDate) return ""
    return new Date(isoDate).toLocaleDateString("en-IN", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    })
  }

  // Fetch all archived reports
  const fetchReportsList = useCallback(async (selectLatest = false) => {
    setLoadingList(true)
    try {
      const res = await fetch("/api/admin/reports?limit=50")
      const json = await res.json()
      if (json.success && Array.isArray(json.data)) {
        setReportsList(json.data)
        if (json.data.length > 0) {
          if (selectLatest || !selectedReportId) {
            setSelectedReportId(json.data[0].id)
            setCurrentReport(json.data[0])
          } else {
            const found = json.data.find((r: ReportItem) => r.id === selectedReportId)
            setCurrentReport(found || json.data[0])
          }
        }
      }
    } catch (err) {
      console.error("Failed to load reports list:", err)
      showNotification("Failed to load reports archive", "error")
    } finally {
      setLoadingList(false)
    }
  }, [selectedReportId])

  useEffect(() => {
    fetchReportsList(true)
  }, [fetchReportsList])

  // Change selected weekly report
  const handleSelectReport = (id: string) => {
    setSelectedReportId(id)
    const found = reportsList.find((r) => r.id === id)
    if (found) setCurrentReport(found)
  }

  // Trigger manual generation for latest week
  const handleGenerateWeeklyReport = async () => {
    setGeneratingWeekly(true)
    try {
      const res = await fetch("/api/admin/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportType: "WEEKLY" }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to generate weekly report")
      }
      showNotification("Weekly report generated successfully!")
      if (json.data) {
        setCurrentReport(json.data)
        if (json.data.id) setSelectedReportId(json.data.id)
      }
      await fetchReportsList(true)
    } catch (err) {
      showNotification(err instanceof Error ? err.message : "Generation failed", "error")
    } finally {
      setGeneratingWeekly(false)
    }
  }

  // Trigger custom date report fetch
  const handleFetchCustomReport = async (save = false) => {
    if (!customStartDate || !customEndDate) {
      showNotification("Please select both start and end dates", "error")
      return
    }

    if (new Date(customStartDate) > new Date(customEndDate)) {
      showNotification("Start date must be before or equal to end date", "error")
      return
    }

    if (save) setSavingCustomToArchive(true)
    else setLoadingCustom(true)

    try {
      const url = `/api/admin/reports/custom?startDate=${customStartDate}&endDate=${customEndDate}&save=${save}`
      const res = await fetch(url)
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to compute custom report")
      }
      setCustomReport(json.data)
      if (save) {
        showNotification("Custom report saved to archive!")
        fetchReportsList()
      } else {
        showNotification("Custom report fetched successfully")
      }
    } catch (err) {
      showNotification(err instanceof Error ? err.message : "Failed to load custom report", "error")
    } finally {
      setLoadingCustom(false)
      setSavingCustomToArchive(false)
    }
  }

  // Quick Preset handler for custom dates
  const applyDatePreset = (preset: "7d" | "14d" | "30d" | "thisMonth" | "lastMonth") => {
    const today = new Date()
    const endStr = today.toISOString().split("T")[0]
    let startD = new Date()

    if (preset === "7d") {
      startD.setDate(today.getDate() - 7)
    } else if (preset === "14d") {
      startD.setDate(today.getDate() - 14)
    } else if (preset === "30d") {
      startD.setDate(today.getDate() - 30)
    } else if (preset === "thisMonth") {
      startD = new Date(today.getFullYear(), today.getMonth(), 1)
    } else if (preset === "lastMonth") {
      startD = new Date(today.getFullYear(), today.getMonth() - 1, 1)
      const lastMonthEnd = new Date(today.getFullYear(), today.getMonth(), 0)
      setCustomStartDate(startD.toISOString().split("T")[0])
      setCustomEndDate(lastMonthEnd.toISOString().split("T")[0])
      return
    }

    setCustomStartDate(startD.toISOString().split("T")[0])
    setCustomEndDate(endStr)
  }

  // Delete an archived report
  const handleDeleteReport = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (!confirm("Are you sure you want to delete this report from the archive?")) return
    try {
      const res = await fetch(`/api/admin/reports/${id}`, { method: "DELETE" })
      const json = await res.json()
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to delete")
      showNotification("Report deleted")
      fetchReportsList(true)
    } catch (err) {
      showNotification(err instanceof Error ? err.message : "Delete failed", "error")
    }
  }

  // Export active report as CSV
  const handleExportCsv = (rep: ReportItem | null) => {
    if (!rep) return
    const abandoned = rep.detailedBreakdown?.abandonedCheckouts
    const rows = [
      ["Metric", "Value"],
      ["Report Title", rep.title],
      ["Type", rep.reportType],
      ["Period", `${formatDateLabel(rep.startDate)} to ${formatDateLabel(rep.endDate)}`],
      ["Total Subscriptions (New)", rep.totalNewSubscriptions],
      ["New Subscribers", rep.detailedBreakdown?.subscriptionSegmentation?.newSubscribersCount ?? rep.totalNewSubscriptions],
      ["Renewing Subscribers", rep.detailedBreakdown?.subscriptionSegmentation?.renewingSubscribersCount ?? (rep.renewingSubscriptions || 0)],
      ["Total Paying Subscribers", rep.detailedBreakdown?.subscriptionSegmentation?.totalPaidSubscribers ?? (rep.totalNewSubscriptions + (rep.renewingSubscriptions || 0))],
      ["Past Week Renewal Retention Rate (%)", `${rep.detailedBreakdown?.renewalRetention?.retentionRatePct ?? 100}%`],
      ["Renewals Converted in Past Week", rep.detailedBreakdown?.renewalRetention?.renewalsConvertedCount ?? 0],
      ["Renewals Due in Past Week", rep.detailedBreakdown?.renewalRetention?.renewalsDueCount ?? 0],
      ["Upcoming Renewals Due Next Week", rep.detailedBreakdown?.upcomingRenewals?.totalDueCount ?? 0],
      ["Upcoming Renewals Potential Revenue (INR)", rep.detailedBreakdown?.upcomingRenewals?.potentialRevenue ?? 0],
      ["Active Subscribers Base", rep.activeSubscriptions],
      ["Subscription Revenue (INR)", rep.subscriptionRevenue],
      ["Webinar Revenue (INR)", rep.webinarRevenue],
      ["Total Combined Revenue (INR)", rep.totalRevenue],
      ["Total Unique Visitors", rep.totalVisitors],
      ["Total Pageviews", rep.totalPageviews],
      ["Most Visited Page", rep.topPagePath],
      ["Most Visited Page Views", rep.topPageViews],
      ["Insights Section Unique Visitors", rep.insightsVisitors],
      ["Insights Section Pageviews", rep.insightsPageviews],
      [
        "Insights Conversion Rate (%)",
        rep.insightsVisitors > 0
          ? Number((((rep.detailedBreakdown?.subscriptionSegmentation?.newSubscribersCount ?? rep.totalNewSubscriptions) / rep.insightsVisitors) * 100).toFixed(2))
          : 0,
      ],
      ["New Signups", rep.newSignups],
      [""],
      ["Top Visited Pages", "Views"],
      ...(rep.topPages || []).map((p) => [p.path, p.views]),
      [""],
      ["Top Referrers", "Visitors"],
      ...(rep.topReferrers || []).map((r) => [r.source, r.count]),
      ...(abandoned && abandoned.totalCount > 0 ? [
        [""],
        ["--- Abandoned Checkouts (Razorpay Drop-offs) ---", ""],
        ["Total Abandoned", abandoned.totalCount],
        ["Potential Revenue Lost (INR)", abandoned.totalPotentialRevenue],
        ["Abandonment Rate (%)", `${abandoned.abandonmentRatePct}%`],
        ["Customer Name", "Customer Email", "Customer Phone", "Item Attempted", "Value (INR)", "Date", "Failure Reason"],
        ...abandoned.items.map((item) => [
          item.userName,
          item.userEmail,
          item.userPhone || "",
          item.itemLabel,
          item.amount,
          item.createdAt,
          item.failureReason || ""
        ])
      ] : []),
    ]

    const csvContent = "data:text/csv;charset=utf-8," + rows.map((e) => e.join(",")).join("\n")
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement("a")
    link.setAttribute("href", encodedUri)
    link.setAttribute("download", `fpi-report-${rep.startDate.split("T")[0]}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    showNotification("Report exported to CSV")
  }

  // Email active report to Rahul
  const [sendingEmail, setSendingEmail] = useState(false)
  const handleSendEmail = async (reportId?: string) => {
    if (!reportId) {
      showNotification("Please select or save a report first to email it", "error")
      return
    }
    setSendingEmail(true)
    try {
      const res = await fetch(`/api/admin/reports/${reportId}/send-email`, { method: "POST" })
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || json.message || "Failed to send email")
      }
      showNotification("Report emailed successfully to rahul@firstprinciplesresearch.in and rakshithsantosh@gmail.com")
    } catch (err) {
      showNotification(err instanceof Error ? err.message : "Failed to send email", "error")
    } finally {
      setSendingEmail(false)
    }
  }

  // The active report to display in hero cards
  const displayReport: ReportItem | null = activeTab === "weekly" ? currentReport : customReport

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "28px", maxWidth: "1400px", margin: "0 auto" }}>
      {/* Toast Notification */}
      {notification && (
        <div
          style={{
            position: "fixed",
            bottom: "24px",
            right: "24px",
            background: notification.type === "success" ? "#10b981" : "#ef4444",
            color: "#fff",
            padding: "12px 20px",
            borderRadius: "8px",
            fontWeight: 600,
            fontSize: "14px",
            boxShadow: "0 10px 25px rgba(0,0,0,0.5)",
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          {notification.type === "success" ? <CheckCircle2 style={{ width: "18px", height: "18px" }} /> : <AlertCircle style={{ width: "18px", height: "18px" }} />}
          {notification.message}
        </div>
      )}

      {/* Page Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "16px" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div style={{ background: "rgba(245, 184, 0, 0.15)", padding: "10px", borderRadius: "10px" }}>
              <FileText style={{ width: "24px", height: "24px", color: "var(--gold)" }} />
            </div>
            <div>
              <h1 style={{ fontSize: "26px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em", margin: 0 }}>
                Performance & Telemetry Reports
              </h1>
              <p style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "14px", margin: "4px 0 0 0" }}>
                Automated Monday morning executive summaries and on-demand custom date range analytics.
              </p>
            </div>
          </div>
        </div>

        {/* Global Action: Email to Rahul & Export CSV */}
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {displayReport && displayReport.id && (
            <button
              onClick={() => handleSendEmail(displayReport.id)}
              disabled={sendingEmail}
              title="Email this report directly to rahul@firstprinciplesresearch.in and rakshithsantosh@gmail.com"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "10px 18px",
                borderRadius: "8px",
                background: "rgba(245, 184, 0, 0.15)",
                border: "1px solid rgba(245, 184, 0, 0.35)",
                color: "var(--gold)",
                fontSize: "13px",
                fontWeight: 600,
                cursor: sendingEmail ? "not-allowed" : "pointer",
                transition: "all 0.15s ease",
              }}
            >
              <Mail style={{ width: "16px", height: "16px" }} />
              {sendingEmail ? "Sending..." : "Email to Rahul"}
            </button>
          )}

          {displayReport && (
            <button
              onClick={() => handleExportCsv(displayReport)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "10px 18px",
                borderRadius: "8px",
                background: "rgba(255, 255, 255, 0.06)",
                border: "1px solid rgba(255, 255, 255, 0.15)",
                color: "#fff",
                fontSize: "13px",
                fontWeight: 600,
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
            >
              <Download style={{ width: "16px", height: "16px" }} />
              Export CSV
            </button>
          )}
        </div>
      </div>

      {/* Mode Selector Tabs */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "12px",
          borderBottom: "1px solid rgba(255, 255, 255, 0.1)",
          paddingBottom: "12px",
          flexWrap: "wrap",
        }}
      >
        <button
          onClick={() => setActiveTab("weekly")}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            padding: "10px 20px",
            borderRadius: "8px",
            fontSize: "14px",
            fontWeight: 600,
            cursor: "pointer",
            border: "1px solid",
            borderColor: activeTab === "weekly" ? "var(--gold)" : "rgba(255, 255, 255, 0.12)",
            background: activeTab === "weekly" ? "rgba(245, 184, 0, 0.15)" : "rgba(255, 255, 255, 0.03)",
            color: activeTab === "weekly" ? "var(--gold)" : "rgba(255, 255, 255, 0.7)",
            transition: "all 0.15s ease",
          }}
        >
          <Calendar style={{ width: "16px", height: "16px" }} />
          Weekly Reports (Monday Schedule)
        </button>

        <button
          onClick={() => {
            setActiveTab("custom")
            if (!customReport) handleFetchCustomReport(false)
          }}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            padding: "10px 20px",
            borderRadius: "8px",
            fontSize: "14px",
            fontWeight: 600,
            cursor: "pointer",
            border: "1px solid",
            borderColor: activeTab === "custom" ? "var(--gold)" : "rgba(255, 255, 255, 0.12)",
            background: activeTab === "custom" ? "rgba(245, 184, 0, 0.15)" : "rgba(255, 255, 255, 0.03)",
            color: activeTab === "custom" ? "var(--gold)" : "rgba(255, 255, 255, 0.7)",
            transition: "all 0.15s ease",
          }}
        >
          <Filter style={{ width: "16px", height: "16px" }} />
          Custom Date Range & On-Demand
        </button>
      </div>

      {/* TAB 1: WEEKLY REPORTS CONTROLS */}
      {activeTab === "weekly" && (
        <div style={{ ...cardStyle, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "14px", fontWeight: 600, color: "rgba(255,255,255,0.7)" }}>
              Select Archived Week:
            </span>
            <select
              value={selectedReportId}
              onChange={(e) => handleSelectReport(e.target.value)}
              style={{
                background: "rgba(255, 255, 255, 0.07)",
                border: "1px solid rgba(245, 184, 0, 0.3)",
                color: "#fff",
                fontSize: "14px",
                fontWeight: 600,
                borderRadius: "8px",
                padding: "8px 14px",
                cursor: "pointer",
                outline: "none",
                minWidth: "280px",
              }}
            >
              {reportsList.map((r) => (
                <option key={r.id} value={r.id} style={{ background: "#1a1a1a", color: "#fff" }}>
                  {r.title}
                </option>
              ))}
              {reportsList.length === 0 && (
                <option value="" disabled style={{ background: "#1a1a1a", color: "rgba(255,255,255,0.5)" }}>
                  No reports generated yet
                </option>
              )}
            </select>

            <button
              onClick={() => fetchReportsList(false)}
              title="Refresh Reports List"
              style={{
                padding: "8px",
                borderRadius: "8px",
                background: "rgba(255,255,255,0.05)",
                border: "1px solid rgba(255,255,255,0.1)",
                color: "#fff",
                cursor: "pointer",
              }}
            >
              <RefreshCw className={loadingList ? "animate-spin" : ""} style={{ width: "16px", height: "16px" }} />
            </button>
          </div>

          {/* Trigger Immediate Weekly Report */}
          <button
            onClick={handleGenerateWeeklyReport}
            disabled={generatingWeekly}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "10px 18px",
              borderRadius: "8px",
              background: "var(--gold)",
              color: "#000",
              fontWeight: 700,
              fontSize: "13px",
              border: "none",
              cursor: generatingWeekly ? "not-allowed" : "pointer",
              opacity: generatingWeekly ? 0.7 : 1,
              transition: "all 0.15s ease",
            }}
          >
            <RefreshCw className={generatingWeekly ? "animate-spin" : ""} style={{ width: "16px", height: "16px" }} />
            {generatingWeekly ? "Generating Report..." : "Generate Current Week Report Now"}
          </button>
        </div>
      )}

      {/* TAB 2: CUSTOM DATE RANGE CONTROLS */}
      {activeTab === "custom" && (
        <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
            <div>
              <h2 style={{ fontSize: "17px", fontWeight: 700, color: "#fff", margin: 0 }}>
                Query Custom Date Range
              </h2>
              <p style={{ color: "rgba(255,255,255,0.6)", fontSize: "13px", margin: "4px 0 0 0" }}>
                Select any custom window to compute subscriptions, total visitors, most visited page, and insights traffic.
              </p>
            </div>

            {/* Quick Preset Buttons */}
            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
              <span style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", marginRight: "4px" }}>Presets:</span>
              {(["7d", "14d", "30d", "thisMonth", "lastMonth"] as const).map((preset) => {
                const labelMap = { "7d": "Last 7 Days", "14d": "Last 14 Days", "30d": "Last 30 Days", thisMonth: "This Month", lastMonth: "Last Month" }
                return (
                  <button
                    key={preset}
                    onClick={() => applyDatePreset(preset)}
                    style={{
                      padding: "5px 10px",
                      borderRadius: "6px",
                      fontSize: "12px",
                      fontWeight: 500,
                      background: "rgba(255,255,255,0.06)",
                      border: "1px solid rgba(255,255,255,0.12)",
                      color: "rgba(255,255,255,0.8)",
                      cursor: "pointer",
                    }}
                  >
                    {labelMap[preset]}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Date Inputs & Submit */}
          <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <label style={{ fontSize: "13px", color: "rgba(255,255,255,0.7)", fontWeight: 500 }}>From:</label>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                style={{
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.15)",
                  color: "#fff",
                  padding: "8px 12px",
                  borderRadius: "8px",
                  fontSize: "13px",
                  outline: "none",
                }}
              />
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <label style={{ fontSize: "13px", color: "rgba(255,255,255,0.7)", fontWeight: 500 }}>To:</label>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                style={{
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.15)",
                  color: "#fff",
                  padding: "8px 12px",
                  borderRadius: "8px",
                  fontSize: "13px",
                  outline: "none",
                }}
              />
            </div>

            <button
              onClick={() => handleFetchCustomReport(false)}
              disabled={loadingCustom}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 18px",
                borderRadius: "8px",
                background: "var(--gold)",
                color: "#000",
                fontWeight: 700,
                fontSize: "13px",
                border: "none",
                cursor: loadingCustom ? "not-allowed" : "pointer",
                opacity: loadingCustom ? 0.7 : 1,
              }}
            >
              <Search style={{ width: "15px", height: "15px" }} />
              {loadingCustom ? "Computing..." : "Fetch Custom Report"}
            </button>

            <button
              onClick={() => handleFetchCustomReport(true)}
              disabled={savingCustomToArchive}
              title="Save this custom date analysis permanently into the Reports Archive"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 16px",
                borderRadius: "8px",
                background: "rgba(16, 185, 129, 0.15)",
                border: "1px solid rgba(16, 185, 129, 0.35)",
                color: "#34d399",
                fontWeight: 600,
                fontSize: "13px",
                cursor: savingCustomToArchive ? "not-allowed" : "pointer",
              }}
            >
              <ShieldCheck style={{ width: "15px", height: "15px" }} />
              {savingCustomToArchive ? "Saving..." : "Save to Archive"}
            </button>
          </div>
        </div>
      )}

      {/* MAIN REPORT DASHBOARD (Hero Cards & Breakdowns) */}
      {displayReport ? (
        <>
          {/* Active Report Title Banner */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              background: "linear-gradient(90deg, rgba(245, 184, 0, 0.1) 0%, rgba(20, 20, 20, 0.6) 100%)",
              border: "1px solid rgba(245, 184, 0, 0.25)",
              borderRadius: "12px",
              padding: "16px 24px",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <span style={{ fontSize: "18px", fontWeight: 700, color: "#fff" }}>
                  {displayReport.title}
                </span>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    textTransform: "uppercase",
                    padding: "3px 8px",
                    borderRadius: "4px",
                    background: displayReport.status === "GENERATED" ? "rgba(16, 185, 129, 0.2)" : "rgba(245, 184, 0, 0.2)",
                    color: displayReport.status === "GENERATED" ? "#34d399" : "var(--gold)",
                  }}
                >
                  {displayReport.status}
                </span>
              </div>
              <div style={{ fontSize: "13px", color: "rgba(255,255,255,0.6)", marginTop: "4px" }}>
                Range: {formatDateLabel(displayReport.startDate)} &rarr; {formatDateLabel(displayReport.endDate)}
                {displayReport.generatedAt && ` • Generated on ${new Date(displayReport.generatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`}
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)" }}>Combined Revenue</div>
                <div style={{ fontSize: "20px", fontWeight: 700, color: "var(--gold)" }}>
                  {formatCurrency(displayReport.totalRevenue)}
                </div>
              </div>
            </div>
          </div>

          {/* THE 4 KEY MONITORABLES CARDS */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "18px" }}>
            {/* Card 1: Total Subscriptions */}
            <div style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
                <span style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "13px", fontWeight: 500 }}>
                  Subscriptions in Period
                </span>
                <div style={{ background: "rgba(245, 184, 0, 0.15)", padding: "8px", borderRadius: "8px" }}>
                  <CreditCard style={{ width: "20px", height: "20px", color: "var(--gold)" }} />
                </div>
              </div>

              {(() => {
                const seg = displayReport.detailedBreakdown?.subscriptionSegmentation
                const newCount = seg?.newSubscribersCount ?? displayReport.totalNewSubscriptions
                const renewingCount = seg?.renewingSubscribersCount ?? (displayReport.renewingSubscriptions || 0)
                const totalCount = seg?.totalPaidSubscribers ?? (newCount + renewingCount)

                return (
                  <>
                    <div style={{ display: "flex", alignItems: "baseline", gap: "10px", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "32px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em" }}>
                        {totalCount}
                      </span>
                      <span style={{ fontSize: "14px", color: "rgba(255,255,255,0.6)" }}>paying</span>
                      {displayReport.wowMetrics?.subscriptionGrowthPct != null && (
                        <span
                          style={{
                            fontSize: "12px",
                            fontWeight: 600,
                            color: displayReport.wowMetrics.subscriptionGrowthPct >= 0 ? "#10b981" : "#ef4444",
                            display: "flex",
                            alignItems: "center",
                            gap: "2px",
                          }}
                        >
                          {displayReport.wowMetrics.subscriptionGrowthPct >= 0 ? <TrendingUp style={{ width: "14px", height: "14px" }} /> : <TrendingDown style={{ width: "14px", height: "14px" }} />}
                          {displayReport.wowMetrics.subscriptionGrowthPct > 0 ? "+" : ""}{displayReport.wowMetrics.subscriptionGrowthPct}% WoW
                        </span>
                      )}
                    </div>

                    {/* New vs Renewed Distinction Pills */}
                    <div style={{ display: "flex", gap: "8px", marginTop: "10px", alignItems: "center" }}>
                      <span style={{ fontSize: "12px", fontWeight: 600, background: "rgba(16, 185, 129, 0.15)", color: "#10b981", border: "1px solid rgba(16, 185, 129, 0.3)", padding: "2px 8px", borderRadius: "4px" }}>
                        {newCount} New
                      </span>
                      <span style={{ fontSize: "12px", fontWeight: 600, background: "rgba(59, 130, 246, 0.15)", color: "#60a5fa", border: "1px solid rgba(59, 130, 246, 0.3)", padding: "2px 8px", borderRadius: "4px" }}>
                        {renewingCount} Renewed
                      </span>
                    </div>

                    <div style={{ color: "rgba(255,255,255,0.6)", fontSize: "13px", marginTop: "10px" }}>
                      Revenue: <strong style={{ color: "#fff" }}>{formatCurrency(displayReport.subscriptionRevenue)}</strong>
                    </div>

                    {/* Tier breakdown pills */}
                    <div style={{ display: "flex", gap: "8px", marginTop: "12px", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "11px", background: "rgba(255,255,255,0.06)", padding: "3px 8px", borderRadius: "4px", color: "rgba(255,255,255,0.8)" }}>
                        Monthly: {displayReport.detailedBreakdown?.planDistribution?.monthly ?? 0}
                      </span>
                      <span style={{ fontSize: "11px", background: "rgba(255,255,255,0.06)", padding: "3px 8px", borderRadius: "4px", color: "rgba(255,255,255,0.8)" }}>
                        3-Month: {displayReport.detailedBreakdown?.planDistribution?.threeMonthly ?? 0}
                      </span>
                      <span style={{ fontSize: "11px", background: "rgba(255,255,255,0.06)", padding: "3px 8px", borderRadius: "4px", color: "rgba(255,255,255,0.8)" }}>
                        Yearly: {displayReport.detailedBreakdown?.planDistribution?.yearly ?? 0}
                      </span>
                    </div>
                  </>
                )
              })()}
            </div>

            {/* Card 2: Total Visitors */}
            <div style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
                <span style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "13px", fontWeight: 500 }}>
                  Total Visitors
                </span>
                <div style={{ background: "rgba(59, 130, 246, 0.15)", padding: "8px", borderRadius: "8px" }}>
                  <Users style={{ width: "20px", height: "20px", color: "#3b82f6" }} />
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "baseline", gap: "10px" }}>
                <span style={{ fontSize: "32px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em" }}>
                  {formatNumber(displayReport.totalVisitors)}
                </span>
                <span style={{ fontSize: "14px", color: "rgba(255,255,255,0.6)" }}>unique</span>
                {displayReport.wowMetrics?.visitorGrowthPct != null && (
                  <span
                    style={{
                      fontSize: "12px",
                      fontWeight: 600,
                      color: displayReport.wowMetrics.visitorGrowthPct >= 0 ? "#10b981" : "#ef4444",
                      display: "flex",
                      alignItems: "center",
                      gap: "2px",
                    }}
                  >
                    {displayReport.wowMetrics.visitorGrowthPct >= 0 ? <TrendingUp style={{ width: "14px", height: "14px" }} /> : <TrendingDown style={{ width: "14px", height: "14px" }} />}
                    {displayReport.wowMetrics.visitorGrowthPct > 0 ? "+" : ""}{displayReport.wowMetrics.visitorGrowthPct}% WoW
                  </span>
                )}
              </div>

              <div style={{ color: "rgba(255,255,255,0.6)", fontSize: "13px", marginTop: "8px" }}>
                Total Pageviews: <strong style={{ color: "#fff" }}>{formatNumber(displayReport.totalPageviews)}</strong>
              </div>

              <div style={{ color: "rgba(255,255,255,0.5)", fontSize: "12px", marginTop: "14px" }}>
                Avg {displayReport.totalVisitors > 0 ? (displayReport.totalPageviews / displayReport.totalVisitors).toFixed(1) : "0"} views per visitor
              </div>
            </div>

            {/* Card 3: Most Visited Page */}
            <div style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
                <span style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "13px", fontWeight: 500 }}>
                  Page with Most Visits
                </span>
                <div style={{ background: "rgba(16, 185, 129, 0.15)", padding: "8px", borderRadius: "8px" }}>
                  <Eye style={{ width: "20px", height: "20px", color: "#10b981" }} />
                </div>
              </div>

              <div style={{ fontSize: "16px", fontWeight: 700, color: "var(--gold)", wordBreak: "break-all", minHeight: "48px" }}>
                {displayReport.topPagePath || "/"}
              </div>

              <div style={{ display: "flex", alignItems: "baseline", gap: "8px", marginTop: "6px" }}>
                <span style={{ fontSize: "24px", fontWeight: 700, color: "#fff" }}>
                  {formatNumber(displayReport.topPageViews)}
                </span>
                <span style={{ fontSize: "13px", color: "rgba(255,255,255,0.6)" }}>
                  views ({displayReport.totalPageviews > 0 ? ((displayReport.topPageViews / displayReport.totalPageviews) * 100).toFixed(1) : 0}% of traffic)
                </span>
              </div>

              <div style={{ marginTop: "12px" }}>
                <a
                  href={displayReport.topPagePath}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    color: "rgba(255,255,255,0.7)",
                    fontSize: "12px",
                    textDecoration: "none",
                  }}
                >
                  Visit Page <ExternalLink style={{ width: "12px", height: "12px" }} />
                </a>
              </div>
            </div>

            {/* Card 4: Total Visitors on Insights Page */}
            <div style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
                <span style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "13px", fontWeight: 500 }}>
                  Unique Visitors on Insights Page
                </span>
                <div style={{ background: "rgba(168, 85, 247, 0.15)", padding: "8px", borderRadius: "8px" }}>
                  <BookOpen style={{ width: "20px", height: "20px", color: "#a855f7" }} />
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "baseline", gap: "10px" }}>
                <span style={{ fontSize: "32px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em" }}>
                  {formatNumber(displayReport.insightsVisitors)}
                </span>
                <span style={{ fontSize: "14px", color: "rgba(255,255,255,0.6)" }}>unique visitors</span>
              </div>

              {(() => {
                const newSubsForConv =
                  displayReport.detailedBreakdown?.subscriptionSegmentation?.newSubscribersCount ??
                  displayReport.totalNewSubscriptions
                const convRate =
                  displayReport.insightsVisitors > 0
                    ? ((newSubsForConv / displayReport.insightsVisitors) * 100).toFixed(2)
                    : "0.00"
                return (
                  <div style={{ color: "rgba(255,255,255,0.7)", fontSize: "13px", marginTop: "8px", display: "flex", flexDirection: "column", gap: "4px" }}>
                    <div>
                      Insights Pageviews: <strong style={{ color: "#fff" }}>{formatNumber(displayReport.insightsPageviews)}</strong>
                    </div>
                    <div>
                      Conversion Rate:{" "}
                      <strong style={{ color: "#34d399" }}>{convRate}%</strong>{" "}
                      <span style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)" }}>
                        ({newSubsForConv} new subs / {formatNumber(displayReport.insightsVisitors)} unique)
                      </span>
                    </div>
                  </div>
                )
              })()}

              <div style={{ color: "rgba(255,255,255,0.5)", fontSize: "12px", marginTop: "14px" }}>
                {displayReport.totalVisitors > 0
                  ? `${((displayReport.insightsVisitors / displayReport.totalVisitors) * 100).toFixed(1)}% of all site visitors visited Insights`
                  : "Insights section activity"}
              </div>
            </div>
          </div>

          {/* SECONDARY ROW: WEBINARS, SIGNUPS & AUDIENCE */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" }}>
            <div style={subCardStyle}>
              <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", textTransform: "uppercase", fontWeight: 600 }}>
                Webinar Ticket Sales
              </div>
              <div style={{ fontSize: "22px", fontWeight: 700, color: "#fff", marginTop: "4px" }}>
                {formatCurrency(displayReport.webinarRevenue)}
              </div>
              <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.6)", marginTop: "4px" }}>
                {displayReport.detailedBreakdown?.webinarRegistrationsCount ?? 0} registrations
              </div>
            </div>

            <div style={subCardStyle}>
              <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", textTransform: "uppercase", fontWeight: 600 }}>
                New Registered Users
              </div>
              <div style={{ fontSize: "22px", fontWeight: 700, color: "#fff", marginTop: "4px" }}>
                {displayReport.newSignups}
              </div>
              <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.6)", marginTop: "4px" }}>
                Account signups during period
              </div>
            </div>

            <div style={subCardStyle}>
              <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", textTransform: "uppercase", fontWeight: 600 }}>
                Active Subscriber Base
              </div>
              <div style={{ fontSize: "22px", fontWeight: 700, color: "#10b981", marginTop: "4px" }}>
                {displayReport.activeSubscriptions}
              </div>
              <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.6)", marginTop: "4px" }}>
                {displayReport.detailedBreakdown?.cancellations ?? 0} cancelled in period
              </div>
            </div>

            <div style={subCardStyle}>
              <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", textTransform: "uppercase", fontWeight: 600 }}>
                Avg Revenue Per Subscriber
              </div>
              <div style={{ fontSize: "22px", fontWeight: 700, color: "#fff", marginTop: "4px" }}>
                {formatCurrency(displayReport.detailedBreakdown?.avgRevenuePerSubscriber ?? 0)}
              </div>
              <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.6)", marginTop: "4px" }}>
                Across new subscribers
              </div>
            </div>
          </div>

          {/* RENEWALS & RETENTION SECTION */}
          {(() => {
            const retention = displayReport.detailedBreakdown?.renewalRetention
            const upcoming = displayReport.detailedBreakdown?.upcomingRenewals

            if (!retention && !upcoming) return null

            return (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "18px" }}>
                {/* Past Week Renewal Retention Card */}
                <div style={cardStyle}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <RotateCcw style={{ width: "18px", height: "18px", color: "var(--gold)" }} />
                      <span style={{ color: "#fff", fontSize: "14px", fontWeight: 600 }}>
                        Past Week Renewal Retention
                      </span>
                    </div>
                    <span
                      style={{
                        fontSize: "12px",
                        fontWeight: 600,
                        padding: "3px 8px",
                        borderRadius: "4px",
                        background: (retention?.retentionRatePct ?? 100) >= 80 ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
                        color: (retention?.retentionRatePct ?? 100) >= 80 ? "#10b981" : "#ef4444",
                        border: `1px solid ${(retention?.retentionRatePct ?? 100) >= 80 ? "rgba(16, 185, 129, 0.3)" : "rgba(239, 68, 68, 0.3)"}`,
                      }}
                    >
                      {retention?.retentionRatePct ?? 100}% Converted
                    </span>
                  </div>

                  <div style={{ display: "flex", alignItems: "baseline", gap: "10px" }}>
                    <span style={{ fontSize: "30px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em" }}>
                      {retention?.renewalsConvertedCount ?? 0}
                    </span>
                    <span style={{ fontSize: "14px", color: "rgba(255,255,255,0.6)" }}>
                      of {retention?.renewalsDueCount ?? 0} due renewed
                    </span>
                  </div>

                  <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.6)", marginTop: "10px", lineHeight: "1.5" }}>
                    {retention && retention.renewalsFailedOrChurnedCount > 0 ? (
                      <span style={{ color: "#ef4444" }}>
                        {retention.renewalsFailedOrChurnedCount} renewal(s) failed payment or churned during this cycle
                      </span>
                    ) : (
                      <span style={{ color: "#10b981" }}>
                        ✓ 100% of due subscriptions converted to active renewals
                      </span>
                    )}
                  </div>
                </div>

                {/* Upcoming Renewals Card */}
                <div style={cardStyle}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <Calendar style={{ width: "18px", height: "18px", color: "#38bdf8" }} />
                      <span style={{ color: "#fff", fontSize: "14px", fontWeight: 600 }}>
                        Upcoming Renewals (Next 7 Days)
                      </span>
                    </div>
                    {upcoming && upcoming.items.length > 0 && (
                      <button
                        onClick={() => setShowUpcomingList((prev) => !prev)}
                        style={{
                          background: "rgba(255,255,255,0.08)",
                          border: "1px solid rgba(255,255,255,0.12)",
                          color: "#fff",
                          fontSize: "11px",
                          padding: "3px 8px",
                          borderRadius: "4px",
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                        }}
                      >
                        {showUpcomingList ? "Hide List" : `View ${upcoming.totalDueCount} Due`}
                        {showUpcomingList ? <ChevronUp style={{ width: "12px", height: "12px" }} /> : <ChevronDown style={{ width: "12px", height: "12px" }} />}
                      </button>
                    )}
                  </div>

                  <div style={{ display: "flex", alignItems: "baseline", gap: "10px" }}>
                    <span style={{ fontSize: "30px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em" }}>
                      {upcoming?.totalDueCount ?? 0}
                    </span>
                    <span style={{ fontSize: "14px", color: "rgba(255,255,255,0.6)" }}>subscriptions due</span>
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "10px", flexWrap: "wrap", gap: "6px" }}>
                    <div style={{ fontSize: "13px", color: "rgba(255,255,255,0.8)" }}>
                      Potential Pipeline: <strong style={{ color: "var(--gold)" }}>{formatCurrency(upcoming?.potentialRevenue ?? 0)}</strong>
                    </div>
                    <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)" }}>
                      {upcoming?.autoRenewingCount ?? 0} auto &bull; {upcoming?.slatedForCancellationCount ?? 0} cancelling
                    </div>
                  </div>

                  {/* Expandable Upcoming Subscribers Table */}
                  {showUpcomingList && upcoming && upcoming.items.length > 0 && (
                    <div style={{ marginTop: "14px", borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: "12px", maxHeight: "220px", overflowY: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                        <thead>
                          <tr style={{ color: "rgba(255,255,255,0.5)", borderBottom: "1px solid rgba(255,255,255,0.08)", textAlign: "left" }}>
                            <th style={{ padding: "6px 4px" }}>Subscriber</th>
                            <th style={{ padding: "6px 4px" }}>Plan</th>
                            <th style={{ padding: "6px 4px" }}>Due Date</th>
                            <th style={{ padding: "6px 4px", textAlign: "right" }}>Value</th>
                          </tr>
                        </thead>
                        <tbody>
                          {upcoming.items.map((sub) => (
                            <tr key={sub.subscriptionId} style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                              <td style={{ padding: "6px 4px" }}>
                                <div style={{ fontWeight: 600, color: "#fff" }}>{sub.userName}</div>
                                <div style={{ fontSize: "10px", color: "rgba(255,255,255,0.4)" }}>{sub.userEmail}</div>
                              </td>
                              <td style={{ padding: "6px 4px" }}>
                                <span style={{ fontSize: "10px", background: "rgba(255,255,255,0.06)", padding: "2px 5px", borderRadius: "3px", color: "#60a5fa" }}>
                                  {sub.planKey}
                                </span>
                                {sub.cancelAtCycleEnd && (
                                  <span style={{ fontSize: "9px", color: "#ef4444", marginLeft: "4px" }}>Cancelling</span>
                                )}
                              </td>
                              <td style={{ padding: "6px 4px", color: "rgba(255,255,255,0.7)" }}>
                                {sub.renewalDueDate ? new Date(sub.renewalDueDate).toLocaleDateString("en-IN", { month: "short", day: "numeric" }) : "—"}
                              </td>
                              <td style={{ padding: "6px 4px", textAlign: "right", color: "var(--gold)", fontWeight: 600 }}>
                                {formatCurrency(sub.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )
          })()}

          {/* 30-DAY TRAFFIC MOVEMENT (WEEK-ON-WEEK) VISUAL CHART */}
          {(() => {
            const trend = displayReport.detailedBreakdown?.trafficTrend30d
            if (!trend || !trend.weeks || trend.weeks.length === 0) return null

            const maxVis = Math.max(...trend.weeks.map((w) => w.visitors), 1)
            const maxPvs = Math.max(...trend.weeks.map((w) => w.pageviews), 1)

            return (
              <div style={cardStyle}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "18px", flexWrap: "wrap", gap: "10px" }}>
                  <div>
                    <h3 style={{ fontSize: "16px", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
                      <BarChart3 style={{ width: "18px", height: "18px", color: "var(--gold)" }} />
                      30-Day Traffic Movement & Week-on-Week Progression
                    </h3>
                    <p style={{ color: "rgba(255,255,255,0.5)", fontSize: "13px", margin: "4px 0 0 0" }}>
                      Progression of weekly unique visitors and pageviews across the last 4 reporting cycles
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: "14px", alignItems: "center", flexWrap: "wrap" }}>
                    <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.7)" }}>
                      Avg Daily: <strong style={{ color: "#fff" }}>{formatNumber(trend.avgDailyVisitors)}</strong> visitors
                    </div>
                    <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.7)" }}>
                      Total Month: <strong style={{ color: "var(--gold)" }}>{formatNumber(trend.totalMonthVisitors)}</strong> visitors
                    </div>
                    {trend.monthOverMonthGrowthPct != null && (
                      <span
                        style={{
                          fontSize: "12px",
                          fontWeight: 600,
                          padding: "2px 8px",
                          borderRadius: "4px",
                          background: trend.monthOverMonthGrowthPct >= 0 ? "rgba(16, 185, 129, 0.15)" : "rgba(239, 68, 68, 0.15)",
                          color: trend.monthOverMonthGrowthPct >= 0 ? "#10b981" : "#ef4444",
                          border: `1px solid ${trend.monthOverMonthGrowthPct >= 0 ? "rgba(16, 185, 129, 0.3)" : "rgba(239, 68, 68, 0.3)"}`,
                        }}
                      >
                        {trend.monthOverMonthGrowthPct >= 0 ? "+" : ""}{trend.monthOverMonthGrowthPct}% MoM
                      </span>
                    )}
                  </div>
                </div>

                {/* SVG Visual Bars */}
                <div style={{ width: "100%", overflowX: "auto" }}>
                  <svg viewBox="0 0 800 220" style={{ width: "100%", height: "auto", minWidth: "550px" }}>
                    <defs>
                      <linearGradient id="goldBarGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#F5B800" stopOpacity="0.9" />
                        <stop offset="100%" stopColor="#d99b00" stopOpacity="0.6" />
                      </linearGradient>
                      <linearGradient id="blueBarGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.8" />
                        <stop offset="100%" stopColor="#2563eb" stopOpacity="0.4" />
                      </linearGradient>
                    </defs>

                    {/* Horizontal gridlines */}
                    {[0, 0.25, 0.5, 0.75, 1].map((pct, i) => (
                      <line
                        key={i}
                        x1="50"
                        y1={170 - pct * 130}
                        x2="770"
                        y2={170 - pct * 130}
                        stroke="rgba(255,255,255,0.07)"
                        strokeDasharray="4 4"
                      />
                    ))}

                    {/* Bars for each of the 4 weeks */}
                    {trend.weeks.map((w, idx) => {
                      const totalWeeks = trend.weeks.length
                      const colWidth = 720 / totalWeeks
                      const xBase = 50 + idx * colWidth + colWidth / 2
                      const visHeight = (w.visitors / maxVis) * 120
                      const pvsHeight = (w.pageviews / maxPvs) * 120
                      const isHovered = hoveredTrafficIndex === idx

                      return (
                        <g
                          key={idx}
                          onMouseEnter={() => setHoveredTrafficIndex(idx)}
                          onMouseLeave={() => setHoveredTrafficIndex(null)}
                          style={{ cursor: "pointer" }}
                        >
                          {/* Pageviews bar (background) */}
                          <rect
                            x={xBase - 28}
                            y={170 - pvsHeight}
                            width="24"
                            height={Math.max(4, pvsHeight)}
                            rx="4"
                            fill="url(#blueBarGrad)"
                            opacity={isHovered ? 1 : 0.8}
                          />

                          {/* Visitors bar (foreground) */}
                          <rect
                            x={xBase + 4}
                            y={170 - visHeight}
                            width="24"
                            height={Math.max(4, visHeight)}
                            rx="4"
                            fill="url(#goldBarGrad)"
                            opacity={isHovered ? 1 : 0.9}
                          />

                          {/* Visitor count label above bar */}
                          <text
                            x={xBase + 16}
                            y={162 - visHeight}
                            textAnchor="middle"
                            fill="#F5B800"
                            fontSize="11"
                            fontWeight="600"
                          >
                            {w.visitors}
                          </text>

                          {/* Week label below baseline */}
                          <text
                            x={xBase}
                            y="190"
                            textAnchor="middle"
                            fill={idx === totalWeeks - 1 ? "#fff" : "rgba(255,255,255,0.7)"}
                            fontSize="11"
                            fontWeight={idx === totalWeeks - 1 ? "700" : "500"}
                          >
                            {w.weekLabel.split(" ")[0]}
                          </text>

                          {/* WoW Growth pill */}
                          {w.wowGrowthPct != null && (
                            <text
                              x={xBase}
                              y="205"
                              textAnchor="middle"
                              fill={w.wowGrowthPct >= 0 ? "#10b981" : "#ef4444"}
                              fontSize="10"
                              fontWeight="600"
                            >
                              {w.wowGrowthPct >= 0 ? "+" : ""}{w.wowGrowthPct}%
                            </text>
                          )}
                        </g>
                      )
                    })}
                  </svg>
                </div>

                {/* Legend */}
                <div style={{ display: "flex", justifyContent: "center", gap: "24px", marginTop: "12px", fontSize: "12px", color: "rgba(255,255,255,0.7)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <div style={{ width: "12px", height: "12px", background: "#F5B800", borderRadius: "3px" }} />
                    <span>Unique Visitors</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <div style={{ width: "12px", height: "12px", background: "#3b82f6", borderRadius: "3px" }} />
                    <span>Total Pageviews</span>
                  </div>
                </div>
              </div>
            )
          })()}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(450px, 1fr))", gap: "20px" }}>
            {/* Top Visited Pages Ranking Table */}
            <div style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px" }}>
                <h3 style={{ fontSize: "16px", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
                  <Eye style={{ width: "18px", height: "18px", color: "var(--gold)" }} />
                  Top Visited Pages (Ranking)
                </h3>
                <span style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)" }}>
                  {(displayReport.topPages || []).length} pages listed
                </span>
              </div>

              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)", textAlign: "left", color: "rgba(255,255,255,0.5)" }}>
                      <th style={{ padding: "8px 10px", width: "40px" }}>#</th>
                      <th style={{ padding: "8px 10px" }}>Page Path</th>
                      <th style={{ padding: "8px 10px", textAlign: "right" }}>Views</th>
                      <th style={{ padding: "8px 10px", textAlign: "right" }}>Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(displayReport.topPages || []).map((page, idx) => {
                      const sharePct = displayReport.totalPageviews > 0 ? ((page.views / displayReport.totalPageviews) * 100).toFixed(1) : "0"
                      return (
                        <tr key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                          <td style={{ padding: "10px", color: idx === 0 ? "var(--gold)" : "rgba(255,255,255,0.6)", fontWeight: 700 }}>
                            #{idx + 1}
                          </td>
                          <td style={{ padding: "10px", fontFamily: "monospace", color: "#fff" }}>
                            {page.path}
                          </td>
                          <td style={{ padding: "10px", textAlign: "right", fontWeight: 600, color: "#fff" }}>
                            {formatNumber(page.views)}
                          </td>
                          <td style={{ padding: "10px", textAlign: "right", color: "rgba(255,255,255,0.6)" }}>
                            {sharePct}%
                          </td>
                        </tr>
                      )
                    })}
                    {(!displayReport.topPages || displayReport.topPages.length === 0) && (
                      <tr>
                        <td colSpan={4} style={{ padding: "20px", textAlign: "center", color: "rgba(255,255,255,0.4)" }}>
                          No page tracking data recorded for this window.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Top Referrers & Acquisition Sources */}
            <div style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px" }}>
                <h3 style={{ fontSize: "16px", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
                  <Compass style={{ width: "18px", height: "18px", color: "#3b82f6" }} />
                  Traffic Referrers & Sources
                </h3>
              </div>

              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)", textAlign: "left", color: "rgba(255,255,255,0.5)" }}>
                      <th style={{ padding: "8px 10px" }}>Source</th>
                      <th style={{ padding: "8px 10px", textAlign: "right" }}>Visitors</th>
                      <th style={{ padding: "8px 10px", textAlign: "right" }}>Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(displayReport.topReferrers || []).map((ref, idx) => {
                      const sharePct = displayReport.totalVisitors > 0 ? ((ref.count / displayReport.totalVisitors) * 100).toFixed(1) : "0"
                      return (
                        <tr key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                          <td style={{ padding: "10px", color: "#fff", fontWeight: 500 }}>
                            {ref.source}
                          </td>
                          <td style={{ padding: "10px", textAlign: "right", fontWeight: 600, color: "#fff" }}>
                            {formatNumber(ref.count)}
                          </td>
                          <td style={{ padding: "10px", textAlign: "right", color: "rgba(255,255,255,0.6)" }}>
                            {sharePct}%
                          </td>
                        </tr>
                      )
                    })}
                    {(!displayReport.topReferrers || displayReport.topReferrers.length === 0) && (
                      <tr>
                        <td colSpan={3} style={{ padding: "20px", textAlign: "center", color: "rgba(255,255,255,0.4)" }}>
                          Direct / Organic search constitutes primary traffic.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* ABANDONED CHECKOUTS & CARTS SECTION */}
          {displayReport.detailedBreakdown?.abandonedCheckouts && (
            <div style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "20px", flexWrap: "wrap", gap: "12px" }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <div style={{ background: "rgba(239, 68, 68, 0.15)", padding: "8px", borderRadius: "8px" }}>
                      <ShoppingCart style={{ width: "20px", height: "20px", color: "#f87171" }} />
                    </div>
                    <div>
                      <h3 style={{ fontSize: "17px", fontWeight: 700, color: "#fff", margin: 0 }}>
                        Checkout Abandonments & Gateway Drop-offs
                      </h3>
                      <p style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "13px", margin: "4px 0 0 0" }}>
                        Users who initiated purchase and reached Razorpay but did not complete the transaction.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Sub KPI Stats */}
                <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" }}>
                  <div style={{ background: "rgba(255, 255, 255, 0.04)", border: "1px solid rgba(255, 255, 255, 0.08)", padding: "8px 14px", borderRadius: "8px", textAlign: "right" }}>
                    <div style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.5)", textTransform: "uppercase" }}>Abandoned</div>
                    <div style={{ fontSize: "18px", fontWeight: 700, color: "#f87171" }}>
                      {displayReport.detailedBreakdown.abandonedCheckouts.totalCount}
                    </div>
                  </div>
                  <div style={{ background: "rgba(255, 255, 255, 0.04)", border: "1px solid rgba(255, 255, 255, 0.08)", padding: "8px 14px", borderRadius: "8px", textAlign: "right" }}>
                    <div style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.5)", textTransform: "uppercase" }}>Potential Revenue</div>
                    <div style={{ fontSize: "18px", fontWeight: 700, color: "var(--gold)" }}>
                      {formatCurrency(displayReport.detailedBreakdown.abandonedCheckouts.totalPotentialRevenue)}
                    </div>
                  </div>
                  <div style={{ background: "rgba(255, 255, 255, 0.04)", border: "1px solid rgba(255, 255, 255, 0.08)", padding: "8px 14px", borderRadius: "8px", textAlign: "right" }}>
                    <div style={{ fontSize: "11px", color: "rgba(255, 255, 255, 0.5)", textTransform: "uppercase" }}>Drop-off Rate</div>
                    <div style={{ fontSize: "18px", fontWeight: 700, color: "#f87171" }}>
                      {displayReport.detailedBreakdown.abandonedCheckouts.abandonmentRatePct}%
                    </div>
                  </div>
                </div>
              </div>

              {/* Table of Abandoned Items */}
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)", textAlign: "left", color: "rgba(255,255,255,0.5)" }}>
                      <th style={{ padding: "10px 12px" }}>Customer</th>
                      <th style={{ padding: "10px 12px" }}>Phone / Contact</th>
                      <th style={{ padding: "10px 12px" }}>Item Attempted</th>
                      <th style={{ padding: "10px 12px", textAlign: "right" }}>Value</th>
                      <th style={{ padding: "10px 12px" }}>Date & Time</th>
                      <th style={{ padding: "10px 12px" }}>Status / Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayReport.detailedBreakdown.abandonedCheckouts.items.map((item) => (
                      <tr key={item.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                        <td style={{ padding: "12px" }}>
                          <div style={{ fontWeight: 600, color: "#fff" }}>{item.userName}</div>
                          <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", marginTop: "2px" }}>{item.userEmail}</div>
                        </td>
                        <td style={{ padding: "12px", color: "rgba(255,255,255,0.8)" }}>
                          {item.userPhone ? (
                            <a href={`tel:${item.userPhone}`} style={{ color: "var(--gold)", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                              <Phone style={{ width: "12px", height: "12px" }} />
                              {item.userPhone}
                            </a>
                          ) : (
                            <span style={{ color: "rgba(255,255,255,0.4)" }}>—</span>
                          )}
                        </td>
                        <td style={{ padding: "12px" }}>
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 600,
                              padding: "3px 8px",
                              borderRadius: "4px",
                              background: item.itemType === "subscription" ? "rgba(245, 184, 0, 0.15)" : "rgba(59, 130, 246, 0.15)",
                              color: item.itemType === "subscription" ? "var(--gold)" : "#60a5fa",
                            }}
                          >
                            {item.itemLabel}
                          </span>
                        </td>
                        <td style={{ padding: "12px", textAlign: "right", fontWeight: 700, color: "#fff" }}>
                          {formatCurrency(item.amount)}
                        </td>
                        <td style={{ padding: "12px", fontSize: "12px", color: "rgba(255,255,255,0.6)" }}>
                          {new Date(item.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                        </td>
                        <td style={{ padding: "12px", fontSize: "12px", color: "#f87171" }}>
                          {item.failureReason || "Abandoned at checkout"}
                        </td>
                      </tr>
                    ))}
                    {displayReport.detailedBreakdown.abandonedCheckouts.items.length === 0 && (
                      <tr>
                        <td colSpan={6} style={{ padding: "30px", textAlign: "center", color: "rgba(255,255,255,0.5)" }}>
                          No checkout abandonments recorded during this period.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* WEEKLY EXECUTION & TEAM TASKS SECTION */}
          {displayReport.detailedBreakdown?.taskSummary && (
            <div style={cardStyle}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "18px", flexWrap: "wrap", gap: "12px" }}>
                <div>
                  <h3 style={{ fontSize: "17px", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
                    <CheckCircle2 style={{ width: "18px", height: "18px", color: "#34d399" }} />
                    Weekly Execution &amp; Team Tasks
                  </h3>
                  <p style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "13px", margin: "4px 0 0 0" }}>
                    Pending To-Do, Active tasks, and tasks closed within this report window.
                  </p>
                </div>

                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "12px", fontWeight: 600, padding: "5px 10px", borderRadius: "6px", background: "rgba(255,255,255,0.06)", color: "#fff" }}>
                    To-Do: {displayReport.detailedBreakdown.taskSummary.todoCount}
                  </span>
                  <span style={{ fontSize: "12px", fontWeight: 600, padding: "5px 10px", borderRadius: "6px", background: "rgba(245, 184, 0, 0.14)", color: "var(--gold)" }}>
                    Active: {displayReport.detailedBreakdown.taskSummary.inProgressCount}
                  </span>
                  <span style={{ fontSize: "12px", fontWeight: 600, padding: "5px 10px", borderRadius: "6px", background: "rgba(16, 185, 129, 0.15)", color: "#34d399" }}>
                    Closed This Week: {displayReport.detailedBreakdown.taskSummary.completedThisWeekCount}
                  </span>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "16px" }}>
                {(
                  [
                    { title: "To-Do List", items: displayReport.detailedBreakdown.taskSummary.todo, accent: "#cbd5e1", mode: "pending" },
                    { title: "Active (In Progress)", items: displayReport.detailedBreakdown.taskSummary.inProgress, accent: "var(--gold)", mode: "pending" },
                    { title: "Closed This Week", items: displayReport.detailedBreakdown.taskSummary.completedThisWeek, accent: "#34d399", mode: "done" },
                  ] as const
                ).map((col) => (
                  <div key={col.title} style={subCardStyle}>
                    <div style={{ fontSize: "13px", fontWeight: 700, color: col.accent, marginBottom: "10px" }}>
                      {col.title} ({col.items.length})
                    </div>
                    {col.items.length === 0 ? (
                      <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.4)", fontStyle: "italic" }}>
                        None in this category.
                      </div>
                    ) : (
                      <ul style={{ margin: 0, paddingLeft: "16px", display: "flex", flexDirection: "column", gap: "8px", fontSize: "13px", color: "#fff" }}>
                        {col.items.map((t) => (
                          <li key={t.id}>
                            <div style={{ fontWeight: 600 }}>{t.title}</div>
                            <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.55)", marginTop: "2px" }}>
                              {[
                                t.assignee ? `Owner: ${t.assignee}` : null,
                                col.mode === "done" && t.completedAt
                                  ? `Closed ${new Date(t.completedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}`
                                  : t.dueDate
                                    ? `Due ${new Date(t.dueDate).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}`
                                    : null,
                              ]
                                .filter(Boolean)
                                .join(" • ") || "No assignee / due date"}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div style={{ ...cardStyle, textAlign: "center", padding: "60px 20px" }}>
          <FileText style={{ width: "40px", height: "40px", color: "rgba(255,255,255,0.3)", margin: "0 auto 16px" }} />
          <h3 style={{ fontSize: "18px", fontWeight: 600, color: "#fff", marginBottom: "8px" }}>
            No Report Selected
          </h3>
          <p style={{ color: "rgba(255,255,255,0.5)", fontSize: "14px", maxWidth: "450px", margin: "0 auto 20px" }}>
            Click &quot;Generate Current Week Report Now&quot; above, or select a custom date range to compute telemetry and financial monitorables.
          </p>
        </div>
      )}

      {/* HISTORICAL ARCHIVE TABLE (Visible in Weekly Mode) */}
      {activeTab === "weekly" && (
        <div style={{ ...cardStyle, marginTop: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px", flexWrap: "wrap", gap: "8px" }}>
            <div>
              <h3 style={{ fontSize: "17px", fontWeight: 700, color: "#fff", margin: 0 }}>
                Historical Reports Archive
              </h3>
              <p style={{ fontSize: "13px", color: "rgba(255,255,255,0.5)", margin: "4px 0 0 0" }}>
                All automated Monday reports and saved custom runs stored in the database.
              </p>
            </div>
            <span style={{ fontSize: "13px", color: "rgba(255,255,255,0.6)" }}>
              Total Archived: {reportsList.length}
            </span>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.12)", textAlign: "left", color: "rgba(255,255,255,0.6)" }}>
                  <th style={{ padding: "12px 14px" }}>Report Title & Period</th>
                  <th style={{ padding: "12px 14px" }}>Type</th>
                  <th style={{ padding: "12px 14px", textAlign: "right" }}>Visitors</th>
                  <th style={{ padding: "12px 14px", textAlign: "right" }}>Subscriptions</th>
                  <th style={{ padding: "12px 14px", textAlign: "right" }}>Revenue</th>
                  <th style={{ padding: "12px 14px" }}>Top Visited Page</th>
                  <th style={{ padding: "12px 14px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {reportsList.map((rep) => {
                  const isSelected = selectedReportId === rep.id
                  return (
                    <tr
                      key={rep.id}
                      onClick={() => handleSelectReport(rep.id!)}
                      style={{
                        borderBottom: "1px solid rgba(255,255,255,0.06)",
                        background: isSelected ? "rgba(245, 184, 0, 0.08)" : "transparent",
                        cursor: "pointer",
                        transition: "background 0.15s ease",
                      }}
                    >
                      <td style={{ padding: "12px 14px" }}>
                        <div style={{ fontWeight: 600, color: isSelected ? "var(--gold)" : "#fff" }}>
                          {rep.title}
                        </div>
                        <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)", marginTop: "2px" }}>
                          {formatDateLabel(rep.startDate)} - {formatDateLabel(rep.endDate)}
                        </div>
                      </td>

                      <td style={{ padding: "12px 14px" }}>
                        <span
                          style={{
                            fontSize: "10px",
                            fontWeight: 700,
                            padding: "2px 6px",
                            borderRadius: "4px",
                            background: rep.reportType === "WEEKLY" ? "rgba(59, 130, 246, 0.15)" : "rgba(168, 85, 247, 0.15)",
                            color: rep.reportType === "WEEKLY" ? "#60a5fa" : "#c084fc",
                            textTransform: "uppercase",
                          }}
                        >
                          {rep.reportType}
                        </span>
                      </td>

                      <td style={{ padding: "12px 14px", textAlign: "right", fontWeight: 600, color: "#fff" }}>
                        {formatNumber(rep.totalVisitors)}
                      </td>

                      <td style={{ padding: "12px 14px", textAlign: "right", fontWeight: 600, color: "#fff" }}>
                        {rep.detailedBreakdown?.subscriptionSegmentation ? (
                          <span>
                            {rep.detailedBreakdown.subscriptionSegmentation.totalPaidSubscribers}{" "}
                            <span style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)" }}>
                              ({rep.detailedBreakdown.subscriptionSegmentation.newSubscribersCount}n / {rep.detailedBreakdown.subscriptionSegmentation.renewingSubscribersCount}r)
                            </span>
                          </span>
                        ) : (
                          `${rep.totalNewSubscriptions} new`
                        )}
                      </td>

                      <td style={{ padding: "12px 14px", textAlign: "right", fontWeight: 600, color: "var(--gold)" }}>
                        {formatCurrency(rep.totalRevenue)}
                      </td>

                      <td style={{ padding: "12px 14px", fontFamily: "monospace", fontSize: "12px", color: "rgba(255,255,255,0.8)" }}>
                        {rep.topPagePath || "/"}
                      </td>

                      <td style={{ padding: "12px 14px", textAlign: "right" }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "8px" }}>
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              handleSendEmail(rep.id!)
                            }}
                            title="Email Report to Rahul and Rakshith"
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "var(--gold)",
                              cursor: "pointer",
                              padding: "4px",
                            }}
                          >
                            <Mail style={{ width: "15px", height: "15px" }} />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              handleExportCsv(rep)
                            }}
                            title="Export CSV"
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "rgba(255,255,255,0.6)",
                              cursor: "pointer",
                              padding: "4px",
                            }}
                          >
                            <Download style={{ width: "15px", height: "15px" }} />
                          </button>
                          <button
                            onClick={(e) => handleDeleteReport(rep.id!, e)}
                            title="Delete Report"
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "#ef4444",
                              cursor: "pointer",
                              padding: "4px",
                            }}
                          >
                            <Trash2 style={{ width: "15px", height: "15px" }} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}

                {reportsList.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ padding: "30px", textAlign: "center", color: "rgba(255,255,255,0.4)" }}>
                      No reports generated yet. Click &quot;Generate Current Week Report Now&quot; above to create your first report.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
