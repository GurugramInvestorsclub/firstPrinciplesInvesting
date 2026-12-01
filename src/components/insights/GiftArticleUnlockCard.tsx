"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Gift, Lock, ArrowRight, CheckCircle2, AlertCircle } from "lucide-react"

interface GiftArticleUnlockCardProps {
  slug: string
  token: string
  valid: boolean
  reason?: "NOT_FOUND" | "EXPIRED" | "REVOKED" | "LIMIT_REACHED" | "SLUG_MISMATCH"
  creatorFirstName?: string
  slotsRemaining?: number
  maxRedemptions?: number
  defaultEmail?: string | null
  defaultName?: string | null
}

export function GiftArticleUnlockCard({
  slug,
  token,
  valid,
  reason,
  creatorFirstName = "A Member",
  slotsRemaining = 0,
  maxRedemptions = 3,
  defaultEmail,
  defaultName,
}: GiftArticleUnlockCardProps) {
  const router = useRouter()
  const [email, setEmail] = useState(defaultEmail || "")
  const [name, setName] = useState(defaultName || "")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [unlocked, setUnlocked] = useState(false)

  if (!valid) {
    const reasonMessage =
      reason === "LIMIT_REACHED"
        ? `This gift link has reached its maximum limit of ${maxRedemptions} readers.`
        : reason === "EXPIRED"
        ? "This gift link has expired."
        : reason === "REVOKED"
        ? "This gift link is no longer active."
        : "This gift link is invalid."

    return (
      <div className="mb-6 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-amber-200 flex items-start gap-3">
        <AlertCircle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold text-amber-100">{reasonMessage}</p>
          <p className="text-xs text-amber-200/80 mt-1">
            You can still unlock this full research memo and the complete Insights archive by subscribing below.
          </p>
        </div>
      </div>
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const trimmedEmail = email.trim().toLowerCase()
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("Please enter a valid email address.")
      return
    }

    setLoading(true)
    try {
      const res = await fetch("/api/insights/gift/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          slug,
          email: trimmedEmail,
          name: name.trim() || undefined,
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        setError(json.error || "Unable to unlock this article.")
        setLoading(false)
        return
      }

      setUnlocked(true)
      router.refresh()
    } catch {
      setError("Network error. Please try again.")
      setLoading(false)
    }
  }

  return (
    <div className="mb-8 rounded-3xl border border-[#F5B800]/40 bg-[radial-gradient(circle_at_top_right,rgba(245,184,0,0.16),transparent_55%),rgba(20,20,18,0.92)] p-6 md:p-8 shadow-[0_0_30px_rgba(245,184,0,0.12)]">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F5B800]/15 border border-[#F5B800]/30 px-3 py-1 text-xs font-semibold text-[#F5B800]">
          <Gift className="h-3.5 w-3.5" />
          Gifted Article Access
        </span>
        <span className="text-xs font-medium text-white/60">
          {slotsRemaining} of {maxRedemptions} free reads remaining
        </span>
      </div>

      <h2 className="text-xl md:text-2xl font-bold text-white mb-2">
        {creatorFirstName} gifted you access to this research memo
      </h2>
      <p className="text-sm text-white/70 mb-5 leading-relaxed">
        Enter your email address below to bypass the paywall and read the full analysis for free.
      </p>

      {unlocked ? (
        <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm py-2">
          <CheckCircle2 className="h-5 w-5" />
          Article unlocked! Loading full content...
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="Your name (optional)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-[#F5B800] focus:outline-none"
            />
            <input
              type="email"
              required
              placeholder="Your email address *"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={254}
              className="w-full rounded-xl border border-white/15 bg-black/40 px-4 py-3 text-sm text-white placeholder:text-white/40 focus:border-[#F5B800] focus:outline-none"
            />
          </div>

          {error && (
            <p className="text-xs text-red-400 flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#F5B800] px-6 py-3 text-sm font-bold text-black transition hover:brightness-105 disabled:opacity-60 cursor-pointer"
          >
            {loading ? (
              "Unlocking..."
            ) : (
              <>
                <Lock className="h-4 w-4" />
                Unlock Full Article
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>
      )}
    </div>
  )
}
