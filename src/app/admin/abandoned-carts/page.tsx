"use client"

import React, { useState, useEffect, useCallback, useMemo } from "react"
import {
  ShoppingCart,
  Mail,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Download,
  Phone,
  Search,
  UserCheck,
  Clock,
  XCircle,
  Send,
  Trash2,
} from "lucide-react"

interface AbandonedCartLogItem {
  id: string
  sourceType: string
  sourceId: string
  userId: string
  userEmail: string
  userName: string | null
  userPhone: string | null
  planKey: string | null
  itemLabel: string
  amountInr: number
  abandonedAt: string
  addedToBrevoAt: string | null
  inBrevoList: boolean
  emailSentAt: string | null
  emailStatus: string
  emailError: string | null
  brevoRemoved: boolean
  removedFromBrevoAt: string | null
  subscribed: boolean
  convertedAt: string | null
}

interface SummaryStats {
  totalAbandoned: number
  emailsSent: number
  brevoRemovedCount: number
  subscribedCount: number
  recoveredRevenueInr: number
  conversionRatePct: number
}

type FilterTab = "ALL" | "SENT" | "PENDING" | "FAILED" | "SUBSCRIBED" | "BREVO_PENDING"

const cardStyle: React.CSSProperties = {
  background: "rgba(255, 255, 255, 0.03)",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "12px",
  padding: "20px",
}

export default function AdminAbandonedCartsPage() {
  const [logs, setLogs] = useState<AbandonedCartLogItem[]>([])
  const [summary, setSummary] = useState<SummaryStats>({
    totalAbandoned: 0,
    emailsSent: 0,
    brevoRemovedCount: 0,
    subscribedCount: 0,
    recoveredRevenueInr: 0,
    conversionRatePct: 0,
  })
  const [loading, setLoading] = useState(true)
  const [runningSweep, setRunningSweep] = useState(false)
  const [retryingId, setRetryingId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const [activeFilter, setActiveFilter] = useState<FilterTab>("ALL")
  const [showTestEmailPanel, setShowTestEmailPanel] = useState(false)
  const [testEmail, setTestEmail] = useState("")
  const [testName, setTestName] = useState("")
  const [sendingTestEmail, setSendingTestEmail] = useState(false)
  const [notification, setNotification] = useState<{ message: string; type: "success" | "error" } | null>(null)

  const showNotification = (message: string, type: "success" | "error" = "success") => {
    setNotification({ message, type })
    setTimeout(() => setNotification(null), 4500)
  }

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(val || 0)

  const formatDateTime = (iso?: string | null) => {
    if (!iso) return "—"
    return new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })
  }

  const fetchData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/admin/abandoned-carts")
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load abandoned cart logs")
      }
      setLogs(json.data.logs || [])
      setSummary(json.data.summary)
    } catch (err) {
      showNotification(err instanceof Error ? err.message : "Failed to load data", "error")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const handleRunSweep = async () => {
    setRunningSweep(true)
    try {
      const res = await fetch("/api/admin/abandoned-carts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Sweep failed")
      }
      const s = json.sweepResult
      setLogs(json.data.logs || [])
      setSummary(json.data.summary)
      showNotification(
        `Sweep complete: ${s.discoveredCount} new, ${s.emailsSentCount} emails sent, ${s.brevoRemovedCount} removed from Brevo List 25.`
      )
    } catch (err) {
      showNotification(err instanceof Error ? err.message : "Sweep failed", "error")
    } finally {
      setRunningSweep(false)
    }
  }

  const handleRetryAction = async (id: string, action: "send_email" | "remove_brevo") => {
    setRetryingId(id)
    try {
      const res = await fetch(`/api/admin/abandoned-carts/${id}/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.message || json.error || "Action failed")
      }
      showNotification(json.message || "Action completed")
      await fetchData()
    } catch (err) {
      showNotification(err instanceof Error ? err.message : "Action failed", "error")
    } finally {
      setRetryingId(null)
    }
  }

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmedEmail = testEmail.trim()
    if (!trimmedEmail) {
      showNotification("Please enter a recipient email address.", "error")
      return
    }
    setSendingTestEmail(true)
    try {
      const res = await fetch("/api/admin/abandoned-carts/test-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          name: testName.trim() || undefined,
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to send test email")
      }
      showNotification(json.message || `Test email sent to ${trimmedEmail}`)
      setTestEmail("")
      setTestName("")
      setShowTestEmailPanel(false)
    } catch (err) {
      showNotification(err instanceof Error ? err.message : "Failed to send test email", "error")
    } finally {
      setSendingTestEmail(false)
    }
  }

  const filteredLogs = useMemo(() => {
    return logs.filter((item) => {
      if (activeFilter === "SENT" && item.emailStatus !== "SENT") return false
      if (activeFilter === "PENDING" && item.emailStatus !== "PENDING") return false
      if (activeFilter === "FAILED" && item.emailStatus !== "FAILED") return false
      if (activeFilter === "SUBSCRIBED" && !item.subscribed) return false
      if (activeFilter === "BREVO_PENDING" && item.brevoRemoved) return false

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase()
        const hay = `${item.userName || ""} ${item.userEmail} ${item.userPhone || ""} ${item.itemLabel}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [logs, activeFilter, searchQuery])

  const handleExportCsv = () => {
    const rows = [
      [
        "Name",
        "Email",
        "Phone",
        "Plan",
        "Value (INR)",
        "Abandoned At",
        "Email Status",
        "Email Sent At",
        "Subscribed?",
        "Subscribed At",
        "Removed from Brevo List 25?",
        "Removed from Brevo At",
      ],
      ...filteredLogs.map((l) => [
        `"${(l.userName || "").replace(/"/g, '""')}"`,
        l.userEmail,
        l.userPhone || "",
        `"${l.itemLabel}"`,
        l.amountInr,
        l.abandonedAt,
        l.emailStatus,
        l.emailSentAt || "",
        l.subscribed ? "YES" : "NO",
        l.convertedAt || "",
        l.brevoRemoved ? "YES" : "NO",
        l.removedFromBrevoAt || "",
      ]),
    ]
    const csv = "data:text/csv;charset=utf-8," + rows.map((r) => r.join(",")).join("\n")
    const link = document.createElement("a")
    link.setAttribute("href", encodeURI(csv))
    link.setAttribute("download", `abandoned-carts-${new Date().toISOString().split("T")[0]}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    showNotification("Exported CSV")
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px", maxWidth: "1400px", margin: "0 auto" }}>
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
          {notification.type === "success" ? (
            <CheckCircle2 style={{ width: "18px", height: "18px" }} />
          ) : (
            <AlertCircle style={{ width: "18px", height: "18px" }} />
          )}
          {notification.message}
        </div>
      )}

      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "16px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <div style={{ background: "rgba(245, 184, 0, 0.15)", padding: "10px", borderRadius: "10px" }}>
            <ShoppingCart style={{ width: "24px", height: "24px", color: "var(--gold)" }} />
          </div>
          <div>
            <h1 style={{ fontSize: "26px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em", margin: 0 }}>
              Abandoned Cart Recovery &amp; Brevo List 25
            </h1>
            <p style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "14px", margin: "4px 0 0 0" }}>
              Automated subscription checkout recovery emails, Brevo List 25 removal status, and post-email conversions.
            </p>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <button
            onClick={() => setShowTestEmailPanel((prev) => !prev)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "10px 16px",
              borderRadius: "8px",
              background: showTestEmailPanel ? "rgba(245, 184, 0, 0.16)" : "rgba(255,255,255,0.06)",
              border: showTestEmailPanel ? "1px solid var(--gold)" : "1px solid rgba(255,255,255,0.12)",
              color: showTestEmailPanel ? "var(--gold)" : "#fff",
              fontSize: "13px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <Send style={{ width: "15px", height: "15px" }} />
            Send Test Email
          </button>

          <button
            onClick={handleExportCsv}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "10px 16px",
              borderRadius: "8px",
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.12)",
              color: "#fff",
              fontSize: "13px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <Download style={{ width: "15px", height: "15px" }} />
            Export CSV
          </button>

          <button
            onClick={handleRunSweep}
            disabled={runningSweep}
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
              cursor: runningSweep ? "not-allowed" : "pointer",
              opacity: runningSweep ? 0.7 : 1,
            }}
          >
            <RefreshCw className={runningSweep ? "animate-spin" : ""} style={{ width: "16px", height: "16px" }} />
            {runningSweep ? "Running Recovery Sweep..." : "Run Recovery Sweep Now"}
          </button>
        </div>
      </div>

      {/* Send Test Email Panel */}
      {showTestEmailPanel && (
        <form
          onSubmit={handleSendTestEmail}
          style={{
            ...cardStyle,
            border: "1px solid rgba(245, 184, 0, 0.35)",
            background: "rgba(245, 184, 0, 0.04)",
            display: "flex",
            flexDirection: "column",
            gap: "14px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
            <div>
              <h2 style={{ fontSize: "15px", fontWeight: 700, color: "#fff", margin: 0 }}>
                Send Test Recovery Email
              </h2>
              <p style={{ fontSize: "12px", color: "rgba(255,255,255,0.6)", margin: "4px 0 0 0" }}>
                Send a preview of the abandoned cart recovery email to any email address.
              </p>
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "flex-end" }}>
            <div style={{ flex: "1 1 260px", display: "flex", flexDirection: "column", gap: "6px" }}>
              <label style={{ fontSize: "12px", fontWeight: 600, color: "rgba(255,255,255,0.75)" }}>
                Recipient Email *
              </label>
              <input
                type="email"
                required
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="e.g. rahul@firstprinciples.in"
                style={{
                  padding: "9px 12px",
                  borderRadius: "8px",
                  background: "rgba(0,0,0,0.35)",
                  border: "1px solid rgba(255,255,255,0.15)",
                  color: "#fff",
                  fontSize: "13px",
                  outline: "none",
                }}
              />
            </div>

            <div style={{ flex: "1 1 200px", display: "flex", flexDirection: "column", gap: "6px" }}>
              <label style={{ fontSize: "12px", fontWeight: 600, color: "rgba(255,255,255,0.75)" }}>
                Recipient Name (Optional)
              </label>
              <input
                type="text"
                value={testName}
                onChange={(e) => setTestName(e.target.value)}
                placeholder="e.g. Rahul"
                style={{
                  padding: "9px 12px",
                  borderRadius: "8px",
                  background: "rgba(0,0,0,0.35)",
                  border: "1px solid rgba(255,255,255,0.15)",
                  color: "#fff",
                  fontSize: "13px",
                  outline: "none",
                }}
              />
            </div>

            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="submit"
                disabled={sendingTestEmail}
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
                  cursor: sendingTestEmail ? "not-allowed" : "pointer",
                  opacity: sendingTestEmail ? 0.7 : 1,
                }}
              >
                <Send style={{ width: "14px", height: "14px" }} />
                {sendingTestEmail ? "Sending..." : "Send Test"}
              </button>

              <button
                type="button"
                onClick={() => setShowTestEmailPanel(false)}
                disabled={sendingTestEmail}
                style={{
                  padding: "10px 14px",
                  borderRadius: "8px",
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  color: "rgba(255,255,255,0.8)",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Summary KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "16px" }}>
        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
            <span style={{ fontSize: "13px", color: "rgba(255,255,255,0.6)" }}>Total Abandoned Carts</span>
            <ShoppingCart style={{ width: "18px", height: "18px", color: "#f87171" }} />
          </div>
          <div style={{ fontSize: "30px", fontWeight: 700, color: "#fff" }}>{summary.totalAbandoned}</div>
          <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", marginTop: "6px" }}>
            Insights subscription drop-offs tracked
          </div>
        </div>

        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
            <span style={{ fontSize: "13px", color: "rgba(255,255,255,0.6)" }}>Recovery Emails Sent</span>
            <Mail style={{ width: "18px", height: "18px", color: "var(--gold)" }} />
          </div>
          <div style={{ fontSize: "30px", fontWeight: 700, color: "var(--gold)" }}>{summary.emailsSent}</div>
          <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", marginTop: "6px" }}>
            Sent automatically after 15m grace window
          </div>
        </div>

        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
            <span style={{ fontSize: "13px", color: "rgba(255,255,255,0.6)" }}>Removed from Brevo List 25</span>
            <CheckCircle2 style={{ width: "18px", height: "18px", color: "#3b82f6" }} />
          </div>
          <div style={{ fontSize: "30px", fontWeight: 700, color: "#60a5fa" }}>{summary.brevoRemovedCount}</div>
          <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", marginTop: "6px" }}>
            Cleaned from List 25 post-email / conversion
          </div>
        </div>

        <div style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
            <span style={{ fontSize: "13px", color: "rgba(255,255,255,0.6)" }}>Subscribed After Abandonment</span>
            <UserCheck style={{ width: "18px", height: "18px", color: "#10b981" }} />
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: "10px" }}>
            <span style={{ fontSize: "30px", fontWeight: 700, color: "#10b981" }}>{summary.subscribedCount}</span>
            <span style={{ fontSize: "13px", color: "#34d399", fontWeight: 600 }}>
              ({summary.conversionRatePct}% recovery)
            </span>
          </div>
          <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", marginTop: "6px" }}>
            Recovered value: <strong style={{ color: "#fff" }}>{formatCurrency(summary.recoveredRevenueInr)}</strong>
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div style={{ ...cardStyle, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {(
            [
              { id: "ALL", label: "All Records" },
              { id: "SENT", label: "Email Sent" },
              { id: "PENDING", label: "Pending" },
              { id: "FAILED", label: "Failed" },
              { id: "SUBSCRIBED", label: "Subscribed" },
              { id: "BREVO_PENDING", label: "Not Removed from Brevo" },
            ] as { id: FilterTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveFilter(tab.id)}
              style={{
                padding: "7px 14px",
                borderRadius: "8px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                background: activeFilter === tab.id ? "rgba(245, 184, 0, 0.16)" : "rgba(255,255,255,0.04)",
                border: activeFilter === tab.id ? "1px solid var(--gold)" : "1px solid rgba(255,255,255,0.1)",
                color: activeFilter === tab.id ? "var(--gold)" : "rgba(255,255,255,0.7)",
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div style={{ position: "relative", minWidth: "260px" }}>
          <Search
            style={{
              width: "15px",
              height: "15px",
              color: "rgba(255,255,255,0.4)",
              position: "absolute",
              left: "12px",
              top: "50%",
              transform: "translateY(-50%)",
            }}
          />
          <input
            type="text"
            placeholder="Search name, email, phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: "100%",
              padding: "8px 12px 8px 36px",
              borderRadius: "8px",
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.12)",
              color: "#fff",
              fontSize: "13px",
              outline: "none",
            }}
          />
        </div>
      </div>

      {/* Main Tracking Table */}
      <div style={cardStyle}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
            <thead>
              <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.12)", textAlign: "left", color: "rgba(255,255,255,0.55)" }}>
                <th style={{ padding: "12px" }}>Customer</th>
                <th style={{ padding: "12px" }}>Plan Attempted</th>
                <th style={{ padding: "12px" }}>Abandoned Cart At</th>
                <th style={{ padding: "12px" }}>Recovery Email Sent</th>
                <th style={{ padding: "12px" }}>Subscribed?</th>
                <th style={{ padding: "12px" }}>Removed from Brevo (List 25)?</th>
                <th style={{ padding: "12px", textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} style={{ padding: "40px", textAlign: "center", color: "rgba(255,255,255,0.5)" }}>
                    Loading abandoned cart recovery records...
                  </td>
                </tr>
              )}

              {!loading &&
                filteredLogs.map((item) => (
                  <tr key={item.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                    {/* Customer */}
                    <td style={{ padding: "12px" }}>
                      <div style={{ fontWeight: 600, color: "#fff" }}>{item.userName || "Guest Reader"}</div>
                      <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.6)", marginTop: "2px" }}>
                        {item.userEmail}
                      </div>
                      {item.userPhone && (
                        <a
                          href={`tel:${item.userPhone}`}
                          style={{
                            fontSize: "11px",
                            color: "var(--gold)",
                            textDecoration: "none",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            marginTop: "3px",
                          }}
                        >
                          <Phone style={{ width: "11px", height: "11px" }} />
                          {item.userPhone}
                        </a>
                      )}
                    </td>

                    {/* Plan */}
                    <td style={{ padding: "12px" }}>
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          padding: "3px 8px",
                          borderRadius: "4px",
                          background: "rgba(245, 184, 0, 0.14)",
                          color: "var(--gold)",
                          display: "inline-block",
                        }}
                      >
                        {item.itemLabel}
                      </span>
                      <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.7)", marginTop: "4px", fontWeight: 600 }}>
                        {formatCurrency(item.amountInr)}
                      </div>
                    </td>

                    {/* Abandoned At */}
                    <td style={{ padding: "12px", color: "rgba(255,255,255,0.85)", fontSize: "12px" }}>
                      {formatDateTime(item.abandonedAt)}
                    </td>

                    {/* Email Sent At & Status */}
                    <td style={{ padding: "12px" }}>
                      {item.emailStatus === "SENT" ? (
                        <div>
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 700,
                              padding: "2px 8px",
                              borderRadius: "4px",
                              background: "rgba(16, 185, 129, 0.16)",
                              color: "#34d399",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                            }}
                          >
                            <CheckCircle2 style={{ width: "12px", height: "12px" }} />
                            Sent
                          </span>
                          <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.6)", marginTop: "4px" }}>
                            {formatDateTime(item.emailSentAt)}
                          </div>
                        </div>
                      ) : item.emailStatus === "FAILED" ? (
                        <div>
                          <span
                            title={item.emailError || "Delivery failed"}
                            style={{
                              fontSize: "11px",
                              fontWeight: 700,
                              padding: "2px 8px",
                              borderRadius: "4px",
                              background: "rgba(239, 68, 68, 0.16)",
                              color: "#f87171",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                            }}
                          >
                            <XCircle style={{ width: "12px", height: "12px" }} />
                            Failed
                          </span>
                          {item.emailError && (
                            <div style={{ fontSize: "11px", color: "#f87171", marginTop: "4px", maxWidth: "200px" }}>
                              {item.emailError.slice(0, 70)}
                            </div>
                          )}
                        </div>
                      ) : item.emailStatus === "SKIPPED_CONVERTED" ? (
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: 600,
                            padding: "2px 8px",
                            borderRadius: "4px",
                            background: "rgba(59, 130, 246, 0.16)",
                            color: "#60a5fa",
                          }}
                        >
                          Skipped (Already Paid)
                        </span>
                      ) : item.emailStatus === "SKIPPED_COOLDOWN" ? (
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: 600,
                            padding: "2px 8px",
                            borderRadius: "4px",
                            background: "rgba(255,255,255,0.08)",
                            color: "rgba(255,255,255,0.65)",
                          }}
                        >
                          Skipped (Cooldown)
                        </span>
                      ) : (
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: 600,
                            padding: "2px 8px",
                            borderRadius: "4px",
                            background: "rgba(245, 184, 0, 0.14)",
                            color: "var(--gold)",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                          }}
                        >
                          <Clock style={{ width: "12px", height: "12px" }} />
                          Pending
                        </span>
                      )}
                    </td>

                    {/* Subscribed? */}
                    <td style={{ padding: "12px" }}>
                      {item.subscribed ? (
                        <div>
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 700,
                              padding: "3px 8px",
                              borderRadius: "4px",
                              background: "rgba(16, 185, 129, 0.18)",
                              color: "#34d399",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                            }}
                          >
                            <UserCheck style={{ width: "12px", height: "12px" }} />
                            Subscribed
                          </span>
                          {item.convertedAt && (
                            <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.55)", marginTop: "4px" }}>
                              {formatDateTime(item.convertedAt)}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span style={{ fontSize: "12px", color: "rgba(255,255,255,0.45)" }}>Not Subscribed</span>
                      )}
                    </td>

                    {/* Brevo Removed? */}
                    <td style={{ padding: "12px" }}>
                      {item.brevoRemoved ? (
                        <div>
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 700,
                              padding: "3px 8px",
                              borderRadius: "4px",
                              background: "rgba(59, 130, 246, 0.18)",
                              color: "#60a5fa",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                            }}
                          >
                            <CheckCircle2 style={{ width: "12px", height: "12px" }} />
                            Removed
                          </span>
                          {item.removedFromBrevoAt && (
                            <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.55)", marginTop: "4px" }}>
                              {formatDateTime(item.removedFromBrevoAt)}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: 600,
                            padding: "3px 8px",
                            borderRadius: "4px",
                            background: "rgba(255, 255, 255, 0.06)",
                            color: "rgba(255, 255, 255, 0.6)",
                          }}
                        >
                          {item.inBrevoList ? "In List 25 (Pending Removal)" : "Not Removed Yet"}
                        </span>
                      )}
                    </td>

                    {/* Manual Actions */}
                    <td style={{ padding: "12px", textAlign: "right" }}>
                      <div style={{ display: "flex", justifyContent: "flex-end", gap: "6px" }}>
                        {(item.emailStatus === "PENDING" || item.emailStatus === "FAILED") && !item.subscribed && (
                          <button
                            onClick={() => handleRetryAction(item.id, "send_email")}
                            disabled={retryingId === item.id}
                            title="Send recovery email now & remove from Brevo List 25"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              padding: "5px 10px",
                              borderRadius: "6px",
                              background: "rgba(245, 184, 0, 0.15)",
                              border: "1px solid rgba(245, 184, 0, 0.35)",
                              color: "var(--gold)",
                              fontSize: "11px",
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            <Send style={{ width: "12px", height: "12px" }} />
                            Send Email
                          </button>
                        )}

                        {!item.brevoRemoved && (
                          <button
                            onClick={() => handleRetryAction(item.id, "remove_brevo")}
                            disabled={retryingId === item.id}
                            title="Remove contact from Brevo List 25"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              padding: "5px 10px",
                              borderRadius: "6px",
                              background: "rgba(239, 68, 68, 0.12)",
                              border: "1px solid rgba(239, 68, 68, 0.3)",
                              color: "#f87171",
                              fontSize: "11px",
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            <Trash2 style={{ width: "12px", height: "12px" }} />
                            Remove Brevo
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}

              {!loading && filteredLogs.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ padding: "40px", textAlign: "center", color: "rgba(255,255,255,0.45)" }}>
                    No abandoned cart records match your current filter. Click &quot;Run Recovery Sweep Now&quot; to check for recent drop-offs.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
