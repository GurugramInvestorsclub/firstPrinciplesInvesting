"use client"

import { useEffect, useState, useCallback } from "react"
import Link from "next/link"
import {
  Gift,
  Download,
  RefreshCw,
  Search,
  Mail,
  Users,
  Copy,
  Check,
  ExternalLink,
  ShieldOff,
  ShieldCheck,
  Link2,
  SlidersHorizontal,
} from "lucide-react"

interface GiftLeadItem {
  id: string
  postSlug: string
  recipientEmail: string
  recipientName: string | null
  redeemedAt: string
  giftLink: {
    id: string
    postSlug: string
    postTitle: string
    planKey: string
    monthKey: string
    maxRedemptions: number
    redemptionCount: number
    expiresAt: string
    isRevoked: boolean
    createdAt: string
    creator: {
      id: string
      name: string | null
      email: string | null
    }
  }
}

interface GiftLeadsStats {
  totalRedemptions: number
  uniqueEmails: number
  totalGiftLinks: number
  activeGiftLinks: number
  availableSlugs: string[]
  slugTitles: Record<string, string>
}

export default function AdminGiftLeadsPage() {
  const [items, setItems] = useState<GiftLeadItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [selectedSlug, setSelectedSlug] = useState("")
  const [selectedDays, setSelectedDays] = useState("")
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null)
  const [updatingLinkId, setUpdatingLinkId] = useState<string | null>(null)
  const [periodLimit, setPeriodLimit] = useState<number>(4)
  const [limitInput, setLimitInput] = useState<string>("4")
  const [savingLimit, setSavingLimit] = useState(false)
  const [limitFeedback, setLimitFeedback] = useState<string | null>(null)
  const [stats, setStats] = useState<GiftLeadsStats>({
    totalRedemptions: 0,
    uniqueEmails: 0,
    totalGiftLinks: 0,
    activeGiftLinks: 0,
    availableSlugs: [],
    slugTitles: {},
  })

  const fetchGiftLeads = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams()
      if (search.trim()) params.set("q", search.trim())
      if (selectedSlug) params.set("slug", selectedSlug)
      if (selectedDays) params.set("days", selectedDays)

      const qs = params.toString()
      const res = await fetch(`/api/admin/gift-leads${qs ? `?${qs}` : ""}`)
      const json = await res.json()

      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load gift leads")
      }

      setItems(json.data || [])
      if (json.stats) {
        setStats(json.stats)
      }
      if (json.settings?.periodLimit) {
        setPeriodLimit(json.settings.periodLimit)
        setLimitInput(String(json.settings.periodLimit))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load gift leads")
    } finally {
      setLoading(false)
    }
  }, [search, selectedSlug, selectedDays])

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchGiftLeads()
    }, 200)
    return () => clearTimeout(timer)
  }, [fetchGiftLeads])

  const handleCopyEmail = async (email: string) => {
    try {
      await navigator.clipboard.writeText(email)
      setCopiedEmail(email)
      setTimeout(() => setCopiedEmail(null), 1800)
    } catch {
      // Ignore clipboard errors
    }
  }

  const handleToggleRevoke = async (giftLinkId: string, currentlyRevoked: boolean) => {
    setUpdatingLinkId(giftLinkId)
    try {
      const res = await fetch("/api/admin/gift-leads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ giftLinkId, isRevoked: !currentlyRevoked }),
      })
      const json = await res.json()
      if (res.ok && json.success) {
        await fetchGiftLeads()
      }
    } finally {
      setUpdatingLinkId(null)
    }
  }

  const handleSavePeriodLimit = async (newLimitVal?: number) => {
    const targetLimit = newLimitVal ?? parseInt(limitInput, 10)
    if (!Number.isInteger(targetLimit) || targetLimit < 1 || targetLimit > 20) {
      setLimitFeedback("Enter a whole number between 1 and 20.")
      return
    }
    setSavingLimit(true)
    setLimitFeedback(null)
    try {
      const res = await fetch("/api/admin/gift-leads", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ periodLimit: targetLimit }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        setLimitFeedback(json.error || "Failed to save limit.")
        return
      }
      setPeriodLimit(json.data.periodLimit)
      setLimitInput(String(json.data.periodLimit))
      setLimitFeedback(`Saved! Members can now gift ${json.data.periodLimit} articles per subscription period.`)
      setTimeout(() => setLimitFeedback(null), 3500)
    } catch {
      setLimitFeedback("Network error saving limit.")
    } finally {
      setSavingLimit(false)
    }
  }

  const handleExportCsv = () => {
    const escapeCsv = (val: unknown) => {
      const str = String(val ?? "")
      if (str.includes(",") || str.includes('"') || str.includes("\n")) {
        return `"${str.replace(/"/g, '""')}"`
      }
      return str
    }

    const headers = [
      "Recipient Email",
      "Recipient Name",
      "Article Title",
      "Article Slug",
      "Gifted By Name",
      "Gifted By Email",
      "Member Plan",
      "Slots Used",
      "Redeemed At",
      "Link Status",
    ]

    const rows = items.map((item) => {
      const link = item.giftLink
      const isExpired = new Date(link.expiresAt).getTime() <= Date.now()
      const status = link.isRevoked
        ? "Revoked"
        : isExpired
        ? "Expired"
        : link.redemptionCount >= link.maxRedemptions
        ? "Limit Reached"
        : "Active"

      return [
        item.recipientEmail,
        item.recipientName || "",
        link.postTitle,
        item.postSlug,
        link.creator?.name || "",
        link.creator?.email || "",
        link.planKey,
        `${link.redemptionCount}/${link.maxRedemptions}`,
        new Date(item.redeemedAt).toISOString(),
        status,
      ].map(escapeCsv)
    })

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.map(escapeCsv).join(","), ...rows.map((r) => r.join(","))].join("\n")

    const link = document.createElement("a")
    link.setAttribute("href", encodeURI(csvContent))
    link.setAttribute("download", `fpi-gift-leads-${new Date().toISOString().split("T")[0]}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "16px" }}>
        <div>
          <h1 style={{ fontSize: "24px", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <Gift style={{ width: "24px", height: "24px", color: "#F5B800" }} />
            Gifted Article Leads
          </h1>
          <p style={{ color: "rgba(255,255,255,0.6)", fontSize: "14px", margin: "6px 0 0 0" }}>
            Emails captured from non-members unlocking gifted paywalled articles shared by Quarterly & Yearly subscribers.
          </p>
        </div>

        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
          <button
            onClick={fetchGiftLeads}
            disabled={loading}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "9px 14px",
              borderRadius: "8px",
              border: "1px solid rgba(255,255,255,0.12)",
              background: "rgba(255,255,255,0.05)",
              color: "#fff",
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            <RefreshCw style={{ width: "14px", height: "14px" }} />
            Refresh
          </button>

          <button
            onClick={handleExportCsv}
            disabled={items.length === 0}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "9px 16px",
              borderRadius: "8px",
              border: "none",
              background: "#F5B800",
              color: "#000",
              fontSize: "13px",
              fontWeight: 600,
              cursor: items.length === 0 ? "not-allowed" : "pointer",
              opacity: items.length === 0 ? 0.5 : 1,
            }}
          >
            <Download style={{ width: "14px", height: "14px" }} />
            Export CSV
          </button>
        </div>
      </div>

      {/* Subscription Period Gift Quota Configuration */}
      <div style={{ background: "rgba(245, 184, 0, 0.06)", border: "1px solid rgba(245, 184, 0, 0.25)", borderRadius: "12px", padding: "16px 18px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <SlidersHorizontal style={{ width: "18px", height: "18px", color: "#F5B800" }} />
          <div>
            <div style={{ fontSize: "14px", fontWeight: 600, color: "#fff" }}>
              Gift Quota per Subscription Period:{" "}
              <span style={{ color: "#F5B800" }}>{periodLimit} articles / subscription</span>
            </div>
            <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.6)" }}>
              Applies to active Quarterly &amp; Yearly members for their current subscription period.
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          {[2, 4, 6].map((preset) => (
            <button
              key={preset}
              onClick={() => handleSavePeriodLimit(preset)}
              disabled={savingLimit}
              style={{
                padding: "6px 12px",
                borderRadius: "7px",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
                border: periodLimit === preset ? "1px solid #F5B800" : "1px solid rgba(255,255,255,0.14)",
                background: periodLimit === preset ? "rgba(245, 184, 0, 0.2)" : "rgba(255,255,255,0.05)",
                color: periodLimit === preset ? "#F5B800" : "#fff",
              }}
            >
              {preset} / sub
            </button>
          ))}
          <input
            type="number"
            min={1}
            max={20}
            value={limitInput}
            onChange={(e) => setLimitInput(e.target.value)}
            style={{
              width: "64px",
              padding: "6px 8px",
              borderRadius: "7px",
              border: "1px solid rgba(255,255,255,0.14)",
              background: "rgba(0,0,0,0.4)",
              color: "#fff",
              fontSize: "12px",
              textAlign: "center",
            }}
          />
          <button
            onClick={() => handleSavePeriodLimit()}
            disabled={savingLimit}
            style={{
              padding: "6px 14px",
              borderRadius: "7px",
              border: "none",
              background: "#F5B800",
              color: "#000",
              fontSize: "12px",
              fontWeight: 700,
              cursor: "pointer",
              opacity: savingLimit ? 0.6 : 1,
            }}
          >
            {savingLimit ? "Saving..." : "Save"}
          </button>
          {limitFeedback && (
            <span style={{ fontSize: "12px", color: "#10b981", fontWeight: 500 }}>
              {limitFeedback}
            </span>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "16px" }}>
        <div style={{ background: "rgba(26,26,26,0.8)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "12px", padding: "18px" }}>
          <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", textTransform: "uppercase", fontWeight: 600, display: "flex", alignItems: "center", gap: "6px" }}>
            <Mail style={{ width: "14px", height: "14px", color: "#F5B800" }} />
            Emails Captured
          </div>
          <div style={{ fontSize: "28px", fontWeight: 700, color: "#fff", marginTop: "6px" }}>
            {stats.totalRedemptions}
          </div>
        </div>

        <div style={{ background: "rgba(26,26,26,0.8)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "12px", padding: "18px" }}>
          <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", textTransform: "uppercase", fontWeight: 600, display: "flex", alignItems: "center", gap: "6px" }}>
            <Users style={{ width: "14px", height: "14px", color: "#10b981" }} />
            Unique Recipient Emails
          </div>
          <div style={{ fontSize: "28px", fontWeight: 700, color: "#10b981", marginTop: "6px" }}>
            {stats.uniqueEmails}
          </div>
        </div>

        <div style={{ background: "rgba(26,26,26,0.8)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "12px", padding: "18px" }}>
          <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", textTransform: "uppercase", fontWeight: 600, display: "flex", alignItems: "center", gap: "6px" }}>
            <Link2 style={{ width: "14px", height: "14px", color: "#60a5fa" }} />
            Gift Links Generated
          </div>
          <div style={{ fontSize: "28px", fontWeight: 700, color: "#fff", marginTop: "6px" }}>
            {stats.totalGiftLinks}
          </div>
        </div>

        <div style={{ background: "rgba(26,26,26,0.8)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "12px", padding: "18px" }}>
          <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.5)", textTransform: "uppercase", fontWeight: 600, display: "flex", alignItems: "center", gap: "6px" }}>
            <Gift style={{ width: "14px", height: "14px", color: "#F5B800" }} />
            Active Links
          </div>
          <div style={{ fontSize: "28px", fontWeight: 700, color: "#F5B800", marginTop: "6px" }}>
            {stats.activeGiftLinks}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", alignItems: "center", background: "rgba(26,26,26,0.8)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "12px", padding: "14px 16px" }}>
        <div style={{ position: "relative", flex: "1 1 240px" }}>
          <Search style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", width: "15px", height: "15px", color: "rgba(255,255,255,0.4)" }} />
          <input
            type="text"
            placeholder="Search recipient email, member, or article..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              width: "100%",
              padding: "9px 12px 9px 36px",
              borderRadius: "8px",
              border: "1px solid rgba(255,255,255,0.12)",
              background: "rgba(0,0,0,0.35)",
              color: "#fff",
              fontSize: "13px",
              outline: "none",
            }}
          />
        </div>

        <select
          value={selectedSlug}
          onChange={(e) => setSelectedSlug(e.target.value)}
          style={{
            padding: "9px 12px",
            borderRadius: "8px",
            border: "1px solid rgba(255,255,255,0.12)",
            background: "rgba(0,0,0,0.35)",
            color: "#fff",
            fontSize: "13px",
          }}
        >
          <option value="">All Articles</option>
          {stats.availableSlugs.map((slug) => (
            <option key={slug} value={slug}>
              {stats.slugTitles[slug] || slug}
            </option>
          ))}
        </select>

        <select
          value={selectedDays}
          onChange={(e) => setSelectedDays(e.target.value)}
          style={{
            padding: "9px 12px",
            borderRadius: "8px",
            border: "1px solid rgba(255,255,255,0.12)",
            background: "rgba(0,0,0,0.35)",
            color: "#fff",
            fontSize: "13px",
          }}
        >
          <option value="">All Time</option>
          <option value="today">Today</option>
          <option value="7">Last 7 Days</option>
          <option value="30">Last 30 Days</option>
        </select>
      </div>

      {/* Table */}
      <div style={{ background: "rgba(26,26,26,0.8)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: "14px", overflow: "hidden" }}>
        {error ? (
          <div style={{ padding: "24px", color: "#ef4444", fontSize: "14px" }}>{error}</div>
        ) : loading ? (
          <div style={{ padding: "36px", textAlign: "center", color: "rgba(255,255,255,0.5)", fontSize: "14px" }}>
            Loading captured gift leads...
          </div>
        ) : items.length === 0 ? (
          <div style={{ padding: "48px 24px", textAlign: "center", color: "rgba(255,255,255,0.5)", fontSize: "14px" }}>
            No gifted article unlocks recorded yet.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead>
                <tr style={{ background: "rgba(255,255,255,0.03)", borderBottom: "1px solid rgba(255,255,255,0.08)", textAlign: "left", color: "rgba(255,255,255,0.55)", fontSize: "11px", textTransform: "uppercase" }}>
                  <th style={{ padding: "12px 16px" }}>Recipient Lead</th>
                  <th style={{ padding: "12px 16px" }}>Article Shared</th>
                  <th style={{ padding: "12px 16px" }}>Gifted By (Member)</th>
                  <th style={{ padding: "12px 16px", textAlign: "center" }}>Slots</th>
                  <th style={{ padding: "12px 16px" }}>Unlocked At</th>
                  <th style={{ padding: "12px 16px" }}>Link Status</th>
                  <th style={{ padding: "12px 16px", textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const link = item.giftLink
                  const isExpired = new Date(link.expiresAt).getTime() <= Date.now()
                  const statusLabel = link.isRevoked
                    ? "Revoked"
                    : isExpired
                    ? "Expired"
                    : link.redemptionCount >= link.maxRedemptions
                    ? "Limit Reached"
                    : "Active"

                  const statusColor = link.isRevoked
                    ? "#ef4444"
                    : isExpired
                    ? "#94a3b8"
                    : link.redemptionCount >= link.maxRedemptions
                    ? "#f59e0b"
                    : "#10b981"

                  return (
                    <tr key={item.id} style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                      <td style={{ padding: "12px 16px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <div>
                            <div style={{ fontWeight: 600, color: "#fff" }}>
                              {item.recipientEmail}
                            </div>
                            {item.recipientName && (
                              <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)" }}>
                                {item.recipientName}
                              </div>
                            )}
                          </div>
                          <button
                            onClick={() => handleCopyEmail(item.recipientEmail)}
                            title="Copy email"
                            style={{ background: "transparent", border: "none", color: "rgba(255,255,255,0.45)", cursor: "pointer", padding: "4px" }}
                          >
                            {copiedEmail === item.recipientEmail ? (
                              <Check style={{ width: "13px", height: "13px", color: "#10b981" }} />
                            ) : (
                              <Copy style={{ width: "13px", height: "13px" }} />
                            )}
                          </button>
                        </div>
                      </td>

                      <td style={{ padding: "12px 16px", maxWidth: "240px" }}>
                        <div style={{ fontWeight: 500, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {link.postTitle}
                        </div>
                        <Link
                          href={`/insights/${item.postSlug}`}
                          target="_blank"
                          style={{ fontSize: "11px", color: "#F5B800", display: "inline-flex", alignItems: "center", gap: "4px", textDecoration: "none", marginTop: "2px" }}
                        >
                          /insights/{item.postSlug}
                          <ExternalLink style={{ width: "10px", height: "10px" }} />
                        </Link>
                      </td>

                      <td style={{ padding: "12px 16px" }}>
                        <div style={{ fontWeight: 500, color: "#fff" }}>
                          {link.creator?.name || "Member"}
                        </div>
                        <div style={{ fontSize: "11px", color: "rgba(255,255,255,0.5)" }}>
                          {link.creator?.email} &bull;{" "}
                          <span style={{ color: "#60a5fa" }}>{link.planKey}</span>
                        </div>
                      </td>

                      <td style={{ padding: "12px 16px", textAlign: "center", fontWeight: 600, color: "#fff" }}>
                        {link.redemptionCount} / {link.maxRedemptions}
                      </td>

                      <td style={{ padding: "12px 16px", color: "rgba(255,255,255,0.7)", fontSize: "12px" }}>
                        {new Date(item.redeemedAt).toLocaleString("en-IN", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                          timeZone: "Asia/Kolkata",
                        })}
                      </td>

                      <td style={{ padding: "12px 16px" }}>
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: 600,
                            padding: "3px 8px",
                            borderRadius: "4px",
                            background: `${statusColor}20`,
                            color: statusColor,
                            border: `1px solid ${statusColor}40`,
                          }}
                        >
                          {statusLabel}
                        </span>
                      </td>

                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        <button
                          onClick={() => handleToggleRevoke(link.id, link.isRevoked)}
                          disabled={updatingLinkId === link.id}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            padding: "5px 10px",
                            borderRadius: "6px",
                            border: "1px solid rgba(255,255,255,0.12)",
                            background: link.isRevoked ? "rgba(16,185,129,0.12)" : "rgba(239,68,68,0.12)",
                            color: link.isRevoked ? "#10b981" : "#ef4444",
                            fontSize: "11px",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          {link.isRevoked ? (
                            <>
                              <ShieldCheck style={{ width: "12px", height: "12px" }} />
                              Restore
                            </>
                          ) : (
                            <>
                              <ShieldOff style={{ width: "12px", height: "12px" }} />
                              Revoke
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
