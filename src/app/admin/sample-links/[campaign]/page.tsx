"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { ArrowLeft, Download, Pause, Play, Ban, Trash2 } from "lucide-react"
import type { CampaignReport } from "@/lib/sample-access/attribution"

export default function AdminSampleCampaignDetailPage() {
    const params = useParams<{ campaign: string }>()
    const campaign = decodeURIComponent(params.campaign)

    const [report, setReport] = useState<CampaignReport | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [deletedNotice, setDeletedNotice] = useState(false)

    async function loadReport() {
        setLoading(true)
        setError(null)
        try {
            const res = await fetch(
                `/api/admin/sample-links/report?campaign=${encodeURIComponent(campaign)}`
            )
            const data = await res.json()
            if (!res.ok) throw new Error(data.error || "Failed to load report")
            setReport(data.report)
        } catch (err: any) {
            setError(err?.message || "Failed to load campaign report")
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        loadReport()
    }, [campaign])

    async function handleLinkAction(id: string, action: "pause" | "resume" | "revoke") {
        if (action === "revoke" && !window.confirm("Revoke this link? Current cookie holders will lose access immediately.")) {
            return
        }
        await fetch(`/api/admin/sample-links/${encodeURIComponent(id)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action }),
        })
        await loadReport()
    }

    async function handleDeleteUnlock(unlockId: string) {
        if (!window.confirm("Delete this unlock record from the database (DPDP request)?")) {
            return
        }
        const res = await fetch(`/api/admin/sample-links/unlocks/${encodeURIComponent(unlockId)}`, {
            method: "DELETE",
        })
        if (res.ok) {
            setDeletedNotice(true)
            await loadReport()
        }
    }

    if (loading) {
        return <div className="max-w-7xl mx-auto px-6 py-10 text-neutral-400">Loading campaign...</div>
    }

    if (error || !report) {
        return (
            <div className="max-w-7xl mx-auto px-6 py-10 space-y-4">
                <Link href="/admin/sample-links" className="text-xs text-[#F5B800] hover:underline">
                    &larr; Back to Sample Links
                </Link>
                <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-200 text-sm">
                    {error || "Campaign not found"}
                </div>
            </div>
        )
    }

    const { metrics } = report

    return (
        <div className="max-w-7xl mx-auto px-6 py-10 space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                    <Link
                        href="/admin/sample-links"
                        className="inline-flex items-center gap-1.5 text-xs font-mono text-neutral-400 hover:text-[#F5B800]"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Back to Sample Links</span>
                    </Link>
                    <h1 className="text-2xl font-bold text-white">{report.campaign}</h1>
                    <p className="text-xs text-neutral-400">
                        Article: <span className="text-neutral-200">{report.postTitle}</span> &bull;{" "}
                        {report.attributionDays}-day attribution window
                    </p>
                </div>
                <a
                    href={`/api/admin/sample-links/export?campaign=${encodeURIComponent(report.campaign)}`}
                    className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/40 hover:border-[#F5B800] px-4 py-2 text-xs font-bold text-white"
                >
                    <Download className="w-4 h-4 text-[#F5B800]" />
                    <span>Export Unlocks CSV</span>
                </a>
            </div>

            {deletedNotice && (
                <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs">
                    Unlock record deleted from Postgres. Remember to delete this contact in Brevo if requested under DPDP.
                </div>
            )}

            {/* Funnel Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4">
                {[
                    { label: "Links", value: metrics.sent },
                    { label: "Opened", value: metrics.opened },
                    { label: "Unlocked", value: metrics.unlocked },
                    { label: "Matched User", value: metrics.matched },
                    { label: "Subscribed", value: metrics.subscribed, highlight: true },
                    { label: "Conversion", value: `${metrics.conversionPct}%` },
                    { label: "Revenue", value: `₹${metrics.revenueInr.toLocaleString("en-IN")}`, highlight: true },
                ].map((card) => (
                    <div
                        key={card.label}
                        className="p-4 rounded-2xl border border-white/10 bg-[#141418] space-y-1"
                    >
                        <div className="text-[10px] font-mono uppercase text-neutral-400">{card.label}</div>
                        <div className={`text-xl font-bold ${card.highlight ? "text-[#F5B800]" : "text-white"}`}>
                            {card.value}
                        </div>
                    </div>
                ))}
            </div>

            {metrics.medianDaysToConvert !== null && (
                <p className="text-xs font-mono text-neutral-400">
                    Median time to convert: <span className="text-white font-bold">{metrics.medianDaysToConvert} days</span>
                </p>
            )}

            {/* Links Table */}
            <div className="space-y-3">
                <h2 className="text-lg font-bold text-white">Links ({report.links.length})</h2>
                <div className="rounded-2xl border border-white/10 bg-[#141418] overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="border-b border-white/10 font-mono uppercase text-neutral-400">
                            <tr>
                                <th className="p-3.5">Type / Recipient</th>
                                <th className="p-3.5">Opens</th>
                                <th className="p-3.5">Unlocks</th>
                                <th className="p-3.5">Expires</th>
                                <th className="p-3.5">Status</th>
                                <th className="p-3.5 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5 text-neutral-200">
                            {report.links.map((l) => (
                                <tr key={l.id}>
                                    <td className="p-3.5">
                                        <span className="font-mono font-bold text-white">{l.kind}</span>
                                        {l.restrictToAbandoned && (
                                            <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono">
                                                Abandoned-Only
                                            </span>
                                        )}
                                        {l.invitedEmail && <div className="text-neutral-400 mt-0.5">{l.invitedEmail}</div>}
                                    </td>
                                    <td className="p-3.5 font-mono">{l.openCount}</td>
                                    <td className="p-3.5 font-mono">
                                        {l.unlockCount} / {l.maxUnlocks}
                                    </td>
                                    <td className="p-3.5 font-mono">
                                        {new Date(l.expiresAt).toLocaleDateString("en-IN")}
                                    </td>
                                    <td className="p-3.5 font-mono uppercase">{l.status}</td>
                                    <td className="p-3.5 text-right space-x-2">
                                        {l.status === "paused" ? (
                                            <button
                                                onClick={() => handleLinkAction(l.id, "resume")}
                                                className="inline-flex items-center gap-1 text-emerald-400 hover:underline cursor-pointer"
                                            >
                                                <Play className="w-3 h-3" /> Resume
                                            </button>
                                        ) : l.status === "active" ? (
                                            <button
                                                onClick={() => handleLinkAction(l.id, "pause")}
                                                className="inline-flex items-center gap-1 text-amber-400 hover:underline cursor-pointer"
                                            >
                                                <Pause className="w-3 h-3" /> Pause
                                            </button>
                                        ) : null}
                                        {l.status !== "revoked" && (
                                            <button
                                                onClick={() => handleLinkAction(l.id, "revoke")}
                                                className="inline-flex items-center gap-1 text-red-400 hover:underline cursor-pointer"
                                            >
                                                <Ban className="w-3 h-3" /> Revoke
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Unlocks & Attribution Table */}
            <div className="space-y-3">
                <h2 className="text-lg font-bold text-white">Unlocks &amp; Conversions ({report.unlocks.length})</h2>
                <div className="rounded-2xl border border-white/10 bg-[#141418] overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="border-b border-white/10 font-mono uppercase text-neutral-400">
                            <tr>
                                <th className="p-3.5">Email</th>
                                <th className="p-3.5">Phone</th>
                                <th className="p-3.5">Unlocked At</th>
                                <th className="p-3.5">Matched Account</th>
                                <th className="p-3.5">Converted At</th>
                                <th className="p-3.5">Revenue</th>
                                <th className="p-3.5 text-right">DPDP</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5 text-neutral-200">
                            {report.unlocks.length === 0 ? (
                                <tr>
                                    <td colSpan={7} className="p-6 text-center text-neutral-400">
                                        No unlocks recorded yet.
                                    </td>
                                </tr>
                            ) : (
                                report.unlocks.map((u) => (
                                    <tr key={u.id}>
                                        <td className="p-3.5 font-medium text-white">{u.email}</td>
                                        <td className="p-3.5 font-mono">{u.phone}</td>
                                        <td className="p-3.5 font-mono">
                                            {new Date(u.unlockedAt).toLocaleString("en-IN")}
                                        </td>
                                        <td className="p-3.5 font-mono text-neutral-400">
                                            {u.matchedUserEmail || "—"}
                                        </td>
                                        <td className="p-3.5 font-mono text-emerald-400">
                                            {u.convertedAt ? new Date(u.convertedAt).toLocaleDateString("en-IN") : "—"}
                                        </td>
                                        <td className="p-3.5 font-mono">
                                            {u.revenueInr > 0 ? `₹${u.revenueInr.toLocaleString("en-IN")}` : "—"}
                                        </td>
                                        <td className="p-3.5 text-right">
                                            <button
                                                onClick={() => handleDeleteUnlock(u.id)}
                                                className="inline-flex items-center gap-1 text-red-400 hover:underline cursor-pointer"
                                                title="Delete unlock record"
                                            >
                                                <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    )
}
