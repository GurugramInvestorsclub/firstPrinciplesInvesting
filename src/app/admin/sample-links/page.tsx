"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Plus, Copy, Download, Check, Loader2, ExternalLink, AlertTriangle, X } from "lucide-react"

interface CampaignSummary {
    campaign: string
    postSlug: string
    postTitle: string
    kind: "PERSONAL" | "CAMPAIGN"
    restrictToAbandoned: boolean
    linksCount: number
    openedCount: number
    unlockedCount: number
    subscribedCount: number
    conversionPct: number
    revenueInr: number
    createdAt: string
    status: "active" | "paused" | "revoked" | "expired"
}

interface SubscriberPost {
    title: string
    slug: string
}

interface AbandonedCandidate {
    userId: string
    name: string | null
    email: string
    phone: string | null
    abandonedAt: string
    planKey: string
}

interface CreatedLinkItem {
    id: string
    email: string | null
    name: string | null
    phone: string | null
    url: string
    expiresAt: string
}

export default function AdminSampleLinksPage() {
    const [loading, setLoading] = useState(true)
    const [enabled, setEnabled] = useState(false)
    const [campaigns, setCampaigns] = useState<CampaignSummary[]>([])
    const [posts, setPosts] = useState<SubscriberPost[]>([])
    const [error, setError] = useState<string | null>(null)

    const [drawerOpen, setDrawerOpen] = useState(false)
    const [mode, setMode] = useState<"campaign" | "personal">("campaign")
    const [postSlug, setPostSlug] = useState("")
    const [campaignName, setCampaignName] = useState("")
    const [channel, setChannel] = useState("email")
    const [restrictToAbandoned, setRestrictToAbandoned] = useState(true)
    const [expiresInDays, setExpiresInDays] = useState(7)
    const [accessHours, setAccessHours] = useState(72)
    const [maxUnlocks, setMaxUnlocks] = useState(100)

    const [abandonedFrom, setAbandonedFrom] = useState("")
    const [abandonedTo, setAbandonedTo] = useState("")
    const [abandonedList, setAbandonedList] = useState<AbandonedCandidate[]>([])
    const [selectedEmails, setSelectedEmails] = useState<Set<string>>(new Set())
    const [loadingAbandoned, setLoadingAbandoned] = useState(false)
    const [csvText, setCsvText] = useState("")

    const [submitting, setSubmitting] = useState(false)
    const [createdLinks, setCreatedLinks] = useState<CreatedLinkItem[] | null>(null)
    const [copiedAll, setCopiedAll] = useState(false)

    async function loadData() {
        setLoading(true)
        setError(null)
        try {
            const res = await fetch("/api/admin/sample-links")
            const data = await res.json()
            if (!res.ok) throw new Error(data.error || "Failed to load sample links")
            setEnabled(Boolean(data.enabled))
            setCampaigns(data.campaigns || [])
            setPosts(data.subscriberPosts || [])
            if (!postSlug && data.subscriberPosts?.[0]?.slug) {
                setPostSlug(data.subscriberPosts[0].slug)
            }
        } catch (err: any) {
            setError(err?.message || "Failed to load sample links")
        } finally {
            setLoading(false)
        }
    }

    useEffect(() => {
        loadData()
    }, [])

    async function loadAbandonedCheckouts() {
        setLoadingAbandoned(true)
        try {
            const params = new URLSearchParams()
            if (abandonedFrom) params.set("from", abandonedFrom)
            if (abandonedTo) params.set("to", abandonedTo)
            if (postSlug) params.set("postSlug", postSlug)
            const res = await fetch(`/api/admin/sample-links/abandoned?${params.toString()}`)
            const data = await res.json()
            if (!res.ok) throw new Error(data.error || "Failed to fetch abandoned checkouts")
            const users: AbandonedCandidate[] = data.users || []
            setAbandonedList(users)
            setSelectedEmails(new Set(users.map((u) => u.email)))
        } catch (err: any) {
            setError(err?.message || "Failed to load abandoned checkouts")
        } finally {
            setLoadingAbandoned(false)
        }
    }

    function parseCsvRecipients() {
        const lines = csvText
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
        return lines.map((line) => {
            const [email, name, phone] = line.split(",").map((p) => p.trim())
            return { email, name: name || null, phone: phone || null, source: "csv" }
        })
    }

    async function handleCreate(e: React.FormEvent) {
        e.preventDefault()
        setError(null)
        setSubmitting(true)

        try {
            const selectedPost = posts.find((p) => p.slug === postSlug)
            let recipients: Array<{
                email: string
                name?: string | null
                phone?: string | null
                userId?: string | null
                source?: string | null
            }> = []

            if (mode === "personal") {
                const fromAbandoned = abandonedList
                    .filter((u) => selectedEmails.has(u.email))
                    .map((u) => ({
                        email: u.email,
                        name: u.name,
                        phone: u.phone,
                        userId: u.userId,
                        source: "abandoned_checkout",
                    }))
                const fromCsv = csvText.trim() ? parseCsvRecipients() : []
                recipients = [...fromAbandoned, ...fromCsv]
            }

            const res = await fetch("/api/admin/sample-links", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    mode,
                    postSlug,
                    postTitle: selectedPost?.title || postSlug,
                    campaign: campaignName,
                    channel,
                    restrictToAbandoned: mode === "campaign" ? restrictToAbandoned : false,
                    expiresInDays: Number(expiresInDays),
                    accessHours: Number(accessHours),
                    maxUnlocks: mode === "campaign" ? Number(maxUnlocks) : 1,
                    recipients,
                }),
            })

            const data = await res.json()
            if (!res.ok) throw new Error(data.error || "Failed to create links")

            setCreatedLinks(data.links || [])
            setDrawerOpen(false)
            await loadData()
        } catch (err: any) {
            setError(err?.message || "Failed to create links")
        } finally {
            setSubmitting(false)
        }
    }

    function downloadCreatedCsv() {
        if (!createdLinks || createdLinks.length === 0) return
        const header = "name,email,phone,link,expires_at"
        const rows = createdLinks.map((l) =>
            [l.name || "", l.email || "", l.phone || "", l.url, l.expiresAt]
                .map((v) => `"${String(v).replace(/"/g, '""')}"`)
                .join(",")
        )
        const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8;" })
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = `sample-links-${campaignName || "export"}.csv`
        a.click()
        URL.revokeObjectURL(url)
    }

    function copyAllLinks() {
        if (!createdLinks) return
        const text = createdLinks
            .map((l) => (l.email ? `${l.email}: ${l.url}` : l.url))
            .join("\n")
        navigator.clipboard.writeText(text)
        setCopiedAll(true)
        setTimeout(() => setCopiedAll(false), 2000)
    }

    return (
        <div className="max-w-7xl mx-auto px-6 py-10 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-white">Sample Article Links</h1>
                    <p className="text-sm text-neutral-400 mt-1">
                        Create gated preview links for members-only reports and track subscription conversions.
                    </p>
                </div>
                <button
                    onClick={() => setDrawerOpen(true)}
                    disabled={!enabled}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#F5B800] hover:bg-[#E0A800] text-black font-bold text-sm px-5 py-2.5 transition disabled:opacity-40 cursor-pointer"
                >
                    <Plus className="w-4 h-4" />
                    <span>New Campaign / Link</span>
                </button>
            </div>

            {!loading && !enabled && (
                <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-200 text-sm flex items-center gap-3">
                    <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                    <span>
                        Sample Links is currently <strong>disabled</strong>. Set{" "}
                        <code className="font-mono bg-black/40 px-1.5 py-0.5 rounded">
                            SAMPLE_LINKS_ENABLED=true
                        </code>{" "}
                        in your environment variables to enable link creation and{" "}
                        <code className="font-mono bg-black/40 px-1.5 py-0.5 rounded">/read/[token]</code>.
                    </span>
                </div>
            )}

            {error && (
                <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-200 text-sm">
                    {error}
                </div>
            )}

            {/* One-time Created Links Modal/Banner */}
            {createdLinks && createdLinks.length > 0 && (
                <div className="p-6 rounded-2xl border border-[#F5B800]/40 bg-[#F5B800]/5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h2 className="text-lg font-bold text-white">
                                Generated Links ({createdLinks.length})
                            </h2>
                            <p className="text-xs text-amber-200/80">
                                Save or copy these links now. Only hashed tokens are stored in the database, so raw URLs cannot be re-exported later.
                            </p>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                onClick={copyAllLinks}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/40 px-3 py-1.5 text-xs font-medium text-white hover:border-[#F5B800] cursor-pointer"
                            >
                                {copiedAll ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                                <span>{copiedAll ? "Copied!" : "Copy All"}</span>
                            </button>
                            <button
                                onClick={downloadCreatedCsv}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B800] px-3 py-1.5 text-xs font-bold text-black hover:bg-[#E0A800] cursor-pointer"
                            >
                                <Download className="w-3.5 h-3.5" />
                                <span>Download CSV</span>
                            </button>
                            <button
                                onClick={() => setCreatedLinks(null)}
                                className="p-1.5 text-neutral-400 hover:text-white cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                    </div>
                    <div className="max-h-56 overflow-y-auto space-y-2 text-xs font-mono">
                        {createdLinks.map((l) => (
                            <div
                                key={l.id}
                                className="flex items-center justify-between gap-3 bg-black/40 border border-white/10 rounded-lg px-3 py-2"
                            >
                                <span className="truncate text-neutral-200">
                                    {l.email ? `${l.email} → ` : ""}
                                    {l.url}
                                </span>
                                <button
                                    onClick={() => navigator.clipboard.writeText(l.url)}
                                    className="text-[#F5B800] hover:underline shrink-0 cursor-pointer"
                                >
                                    Copy
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Campaigns Table */}
            <div className="rounded-2xl border border-white/10 bg-[#141418] overflow-x-auto">
                <table className="w-full text-left text-sm">
                    <thead className="border-b border-white/10 text-xs font-mono uppercase text-neutral-400">
                        <tr>
                            <th className="p-4">Campaign</th>
                            <th className="p-4">Article</th>
                            <th className="p-4">Type</th>
                            <th className="p-4">Links</th>
                            <th className="p-4">Opened</th>
                            <th className="p-4">Unlocked</th>
                            <th className="p-4">Subscribed</th>
                            <th className="p-4">Conv %</th>
                            <th className="p-4">Revenue</th>
                            <th className="p-4">Status</th>
                            <th className="p-4"></th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 text-neutral-200">
                        {loading ? (
                            <tr>
                                <td colSpan={11} className="p-8 text-center text-neutral-400">
                                    Loading campaigns...
                                </td>
                            </tr>
                        ) : campaigns.length === 0 ? (
                            <tr>
                                <td colSpan={11} className="p-8 text-center text-neutral-400">
                                    No sample campaigns created yet.
                                </td>
                            </tr>
                        ) : (
                            campaigns.map((c) => (
                                <tr key={c.campaign} className="hover:bg-white/[0.02]">
                                    <td className="p-4 font-semibold text-white">{c.campaign}</td>
                                    <td className="p-4 text-xs text-neutral-300 max-w-[200px] truncate">
                                        {c.postTitle}
                                    </td>
                                    <td className="p-4 text-xs">
                                        <span className="px-2 py-0.5 rounded bg-white/10 font-mono">
                                            {c.kind}
                                        </span>
                                        {c.restrictToAbandoned && (
                                            <span className="ml-1.5 px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono">
                                                Abandoned-Only
                                            </span>
                                        )}
                                    </td>
                                    <td className="p-4 font-mono">{c.linksCount}</td>
                                    <td className="p-4 font-mono">{c.openedCount}</td>
                                    <td className="p-4 font-mono">{c.unlockedCount}</td>
                                    <td className="p-4 font-mono text-emerald-400 font-bold">
                                        {c.subscribedCount}
                                    </td>
                                    <td className="p-4 font-mono">{c.conversionPct}%</td>
                                    <td className="p-4 font-mono">
                                        ₹{c.revenueInr.toLocaleString("en-IN")}
                                    </td>
                                    <td className="p-4 text-xs uppercase font-mono">{c.status}</td>
                                    <td className="p-4 text-right">
                                        <Link
                                            href={`/admin/sample-links/${encodeURIComponent(c.campaign)}`}
                                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#F5B800] hover:underline"
                                        >
                                            <span>View</span>
                                            <ExternalLink className="w-3.5 h-3.5" />
                                        </Link>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {/* Create Campaign Drawer */}
            {drawerOpen && (
                <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs">
                    <div className="absolute inset-0" onClick={() => setDrawerOpen(false)} />
                    <form
                        onSubmit={handleCreate}
                        className="relative w-full max-w-xl bg-[#141418] border-l border-white/10 p-6 sm:p-8 overflow-y-auto z-10 space-y-5"
                    >
                        <div className="flex items-center justify-between pb-4 border-b border-white/10">
                            <h2 className="text-lg font-bold text-white">New Sample Link Campaign</h2>
                            <button
                                type="button"
                                onClick={() => setDrawerOpen(false)}
                                className="p-1.5 text-neutral-400 hover:text-white cursor-pointer"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <div>
                            <label className="block text-xs font-mono uppercase text-neutral-400 mb-1.5">
                                Members-Only Article
                            </label>
                            <select
                                value={postSlug}
                                onChange={(e) => setPostSlug(e.target.value)}
                                required
                                className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2.5 text-sm text-white"
                            >
                                {posts.map((p) => (
                                    <option key={p.slug} value={p.slug}>
                                        {p.title}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-mono uppercase text-neutral-400 mb-1.5">
                                    Campaign Name
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={campaignName}
                                    onChange={(e) => setCampaignName(e.target.value)}
                                    placeholder="abandoned-nov-2026"
                                    className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2.5 text-sm text-white"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-mono uppercase text-neutral-400 mb-1.5">
                                    Channel
                                </label>
                                <select
                                    value={channel}
                                    onChange={(e) => setChannel(e.target.value)}
                                    className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2.5 text-sm text-white"
                                >
                                    <option value="email">Email</option>
                                    <option value="whatsapp">WhatsApp</option>
                                    <option value="other">Other</option>
                                </select>
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-mono uppercase text-neutral-400 mb-1.5">
                                Link Type
                            </label>
                            <div className="grid grid-cols-2 gap-3">
                                <button
                                    type="button"
                                    onClick={() => setMode("campaign")}
                                    className={`p-3 rounded-xl border text-left text-xs cursor-pointer ${
                                        mode === "campaign"
                                            ? "border-[#F5B800] bg-[#F5B800]/10 text-white"
                                            : "border-white/10 bg-black/30 text-neutral-400"
                                    }`}
                                >
                                    <div className="font-bold">Shared Link (Email OTP)</div>
                                    <div className="mt-1 opacity-80">1 URL for email templates</div>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setMode("personal")}
                                    className={`p-3 rounded-xl border text-left text-xs cursor-pointer ${
                                        mode === "personal"
                                            ? "border-[#F5B800] bg-[#F5B800]/10 text-white"
                                            : "border-white/10 bg-black/30 text-neutral-400"
                                    }`}
                                >
                                    <div className="font-bold">Personal Links (1-to-1)</div>
                                    <div className="mt-1 opacity-80">Unique URL per recipient</div>
                                </button>
                            </div>
                        </div>

                        {mode === "campaign" && (
                            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-white/10 bg-black/30 cursor-pointer text-xs text-neutral-200">
                                <input
                                    type="checkbox"
                                    checked={restrictToAbandoned}
                                    onChange={(e) => setRestrictToAbandoned(e.target.checked)}
                                    className="mt-0.5 h-4 w-4 accent-[#F5B800]"
                                />
                                <span>
                                    <strong>Restrict to abandoned checkouts only</strong> — only emails with a{" "}
                                    <code className="font-mono">CREATED</code>/<code className="font-mono">EXPIRED</code>{" "}
                                    checkout (and no active subscription) can receive an OTP.
                                </span>
                            </label>
                        )}

                        <div className="grid grid-cols-3 gap-3">
                            <div>
                                <label className="block text-xs font-mono uppercase text-neutral-400 mb-1.5">
                                    Link Valid (Days)
                                </label>
                                <input
                                    type="number"
                                    min={1}
                                    max={90}
                                    required
                                    value={expiresInDays}
                                    onChange={(e) => setExpiresInDays(Number(e.target.value))}
                                    className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm text-white"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-mono uppercase text-neutral-400 mb-1.5">
                                    Access (Hours)
                                </label>
                                <input
                                    type="number"
                                    min={1}
                                    max={720}
                                    required
                                    value={accessHours}
                                    onChange={(e) => setAccessHours(Number(e.target.value))}
                                    className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm text-white"
                                />
                            </div>
                            {mode === "campaign" && (
                                <div>
                                    <label className="block text-xs font-mono uppercase text-neutral-400 mb-1.5">
                                        Unlock Cap
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={10000}
                                        required
                                        value={maxUnlocks}
                                        onChange={(e) => setMaxUnlocks(Number(e.target.value))}
                                        className="w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-sm text-white"
                                    />
                                </div>
                            )}
                        </div>

                        {mode === "personal" && (
                            <div className="space-y-4 pt-2 border-t border-white/10">
                                <div className="flex items-end gap-2">
                                    <div className="flex-1">
                                        <label className="block text-[10px] font-mono uppercase text-neutral-400 mb-1">
                                            From
                                        </label>
                                        <input
                                            type="date"
                                            value={abandonedFrom}
                                            onChange={(e) => setAbandonedFrom(e.target.value)}
                                            className="w-full rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white"
                                        />
                                    </div>
                                    <div className="flex-1">
                                        <label className="block text-[10px] font-mono uppercase text-neutral-400 mb-1">
                                            To
                                        </label>
                                        <input
                                            type="date"
                                            value={abandonedTo}
                                            onChange={(e) => setAbandonedTo(e.target.value)}
                                            className="w-full rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white"
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={loadAbandonedCheckouts}
                                        disabled={loadingAbandoned}
                                        className="rounded-lg border border-[#F5B800]/40 bg-[#F5B800]/10 px-3 py-1.5 text-xs font-semibold text-[#F5B800] cursor-pointer"
                                    >
                                        {loadingAbandoned ? "Loading..." : "Load Abandoned"}
                                    </button>
                                </div>

                                {abandonedList.length > 0 && (
                                    <div className="max-h-40 overflow-y-auto border border-white/10 rounded-xl p-2 space-y-1 text-xs">
                                        {abandonedList.map((u) => (
                                            <label key={u.userId} className="flex items-center gap-2 p-1 hover:bg-white/5 rounded cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={selectedEmails.has(u.email)}
                                                    onChange={(e) => {
                                                        const next = new Set(selectedEmails)
                                                        if (e.target.checked) next.add(u.email)
                                                        else next.delete(u.email)
                                                        setSelectedEmails(next)
                                                    }}
                                                />
                                                <span className="truncate text-neutral-200">
                                                    {u.email} {u.name ? `(${u.name})` : ""}
                                                </span>
                                            </label>
                                        ))}
                                    </div>
                                )}

                                <div>
                                    <label className="block text-xs font-mono uppercase text-neutral-400 mb-1.5">
                                        Or Paste CSV (email,name,phone)
                                    </label>
                                    <textarea
                                        rows={3}
                                        value={csvText}
                                        onChange={(e) => setCsvText(e.target.value)}
                                        placeholder="alice@example.com,Alice,9876543210"
                                        className="w-full rounded-xl border border-white/15 bg-black/40 p-3 text-xs font-mono text-white"
                                    />
                                </div>
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={submitting}
                            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#F5B800] hover:bg-[#E0A800] text-black font-bold text-sm py-3 cursor-pointer disabled:opacity-50"
                        >
                            {submitting ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>Creating...</span>
                                </>
                            ) : (
                                <span>Create Sample Link(s)</span>
                            )}
                        </button>
                    </form>
                </div>
            )}
        </div>
    )
}
