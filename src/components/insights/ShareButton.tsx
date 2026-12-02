"use client"

import { useState, useEffect } from "react"
import { Share2, Check, Gift, Copy, X, Link2, AlertCircle } from "lucide-react"

interface GiftStatus {
  eligible: boolean
  periodUsed: number
  periodLimit: number
  giftLink: {
    token: string
    postSlug: string
    maxRedemptions: number
    redemptionCount: number
    remainingSlots: number
    expiresAt: string
    isRevoked: boolean
  } | null
}

export function ShareButton({
  title,
  text,
  className = "",
  slug,
  canGift = false,
}: {
  title: string
  text?: string
  className?: string
  slug?: string
  canGift?: boolean
}) {
  const [isMounted, setIsMounted] = useState(false)
  const [copied, setCopied] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [giftStatus, setGiftStatus] = useState<GiftStatus | null>(null)
  const [loadingGift, setLoadingGift] = useState(false)
  const [giftError, setGiftError] = useState<string | null>(null)
  const [giftCopied, setGiftCopied] = useState(false)

  useEffect(() => {
    setIsMounted(true)
  }, [])

  useEffect(() => {
    if (!menuOpen || !canGift || !slug || giftStatus) return
    let active = true
    setLoadingGift(true)
    fetch(`/api/insights/gift?slug=${encodeURIComponent(slug)}`)
      .then((res) => res.json())
      .then((json) => {
        if (active && json.success && json.data) {
          setGiftStatus(json.data)
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingGift(false)
      })
    return () => {
      active = false
    }
  }, [menuOpen, canGift, slug, giftStatus])

  if (!isMounted) return null

  const handleStandardShare = async () => {
    const url = window.location.href

    if (navigator.share) {
      try {
        await navigator.share({
          title,
          text: text || title,
          url,
        })
      } catch {
        // User aborted share
      }
    } else {
      try {
        await navigator.clipboard.writeText(url)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      } catch {
        // Ignore clipboard errors
      }
    }
  }

  const handleCreateOrCopyGiftLink = async () => {
    if (!slug) return
    setGiftError(null)
    setLoadingGift(true)
    try {
      const res = await fetch("/api/insights/gift", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        setGiftError(json.error || "Could not generate gift link.")
        return
      }
      setGiftStatus(json.data)
      const token = json.data?.giftLink?.token
      if (token) {
        const giftUrl = `${window.location.origin}/insights/${slug}?gift=${encodeURIComponent(token)}`
        await navigator.clipboard.writeText(giftUrl)
        setGiftCopied(true)
        setTimeout(() => setGiftCopied(false), 2500)
      }
    } catch {
      setGiftError("Network error while creating gift link.")
    } finally {
      setLoadingGift(false)
    }
  }

  const getGiftUrl = () => {
    if (!slug || !giftStatus?.giftLink?.token) return ""
    return `${window.location.origin}/insights/${slug}?gift=${encodeURIComponent(giftStatus.giftLink.token)}`
  }

  const handleNativeGiftShare = async () => {
    const giftUrl = getGiftUrl()
    if (!giftUrl) return
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Gifted Insight: ${title}`,
          text: `I'm sharing this First Principles Investing research memo with you (free access):`,
          url: giftUrl,
        })
      } catch {
        // Aborted
      }
    } else {
      await navigator.clipboard.writeText(giftUrl)
      setGiftCopied(true)
      setTimeout(() => setGiftCopied(false), 2500)
    }
  }

  return (
    <>
      {canGift && menuOpen && (
        <div className="fixed bottom-36 right-6 z-50 w-80 max-w-[calc(100vw-3rem)] rounded-2xl border border-[#F5B800]/30 bg-[#141412]/95 p-4 text-white shadow-2xl backdrop-blur-md">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5 mb-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#F5B800]">
              <Gift className="h-4 w-4" />
              Share & Gift Article
            </div>
            <button
              onClick={() => setMenuOpen(false)}
              className="rounded-lg p-1 text-white/50 hover:bg-white/10 hover:text-white cursor-pointer"
              aria-label="Close share menu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-3">
            <div className="rounded-xl border border-[#F5B800]/20 bg-[#F5B800]/5 p-3 space-y-3">
              {giftStatus && (() => {
                const used = giftStatus.periodUsed
                const limit = giftStatus.periodLimit
                const ratio = limit > 0 ? used / limit : 1
                const pct = Math.min(100, Math.max(0, ratio * 100))

                const colorClasses =
                  used >= limit
                    ? { text: "text-red-400", fill: "bg-red-500", track: "bg-red-500/20" }
                    : ratio >= 0.5
                    ? { text: "text-[#F5B800]", fill: "bg-[#F5B800]", track: "bg-[#F5B800]/20" }
                    : { text: "text-emerald-400", fill: "bg-emerald-500", track: "bg-emerald-500/20" }

                return (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-white/70 font-medium">Articles shared</span>
                      <span className={`font-semibold tabular-nums ${colorClasses.text}`}>
                        {used}/{limit}
                      </span>
                    </div>
                    <div
                      className={`h-2 w-full rounded-full overflow-hidden ${colorClasses.track}`}
                      role="progressbar"
                      aria-valuenow={used}
                      aria-valuemin={0}
                      aria-valuemax={limit}
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${colorClasses.fill}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                )
              })()}

              {giftStatus?.giftLink ? (
                <div className="flex gap-2">
                  <button
                    onClick={handleCreateOrCopyGiftLink}
                    disabled={loadingGift || giftStatus.giftLink.remainingSlots === 0}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#F5B800] px-3 py-2 text-xs font-bold text-black hover:brightness-105 disabled:opacity-50 cursor-pointer"
                  >
                    {giftCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy Gift Link
                      </>
                    )}
                  </button>
                  <button
                    onClick={handleNativeGiftShare}
                    disabled={giftStatus.giftLink.remainingSlots === 0}
                    className="inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/5 px-2.5 py-2 text-xs text-white hover:bg-white/10 disabled:opacity-50 cursor-pointer"
                    title="Share Gift Link"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  onClick={handleCreateOrCopyGiftLink}
                  disabled={loadingGift}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#F5B800] px-3 py-2 text-xs font-bold text-black hover:brightness-105 disabled:opacity-60 cursor-pointer"
                >
                  <Gift className="h-3.5 w-3.5" />
                  {loadingGift ? "Generating..." : "Create & Copy Gift Link"}
                </button>
              )}

              {giftError && (
                <p className="text-[11px] text-red-400 flex items-start gap-1">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  {giftError}
                </p>
              )}
            </div>

            <button
              onClick={handleStandardShare}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Link2 className="h-3.5 w-3.5" />}
              {copied ? "Standard Link Copied" : "Copy Standard Article URL"}
            </button>
          </div>
        </div>
      )}

      <button
        onClick={canGift ? () => setMenuOpen((prev) => !prev) : handleStandardShare}
        className={`fixed bottom-20 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-gold text-black shadow-xl hover:bg-gold/90 transition-all hover:scale-105 active:scale-95 border-2 border-black/10 cursor-pointer ${className}`}
        title={canGift ? "Share or Gift this article" : "Share this article"}
        aria-label={canGift ? "Share or Gift this article" : "Share this article"}
      >
        {copied ? (
          <Check className="h-6 w-6" />
        ) : canGift ? (
          <Gift className="h-6 w-6" />
        ) : (
          <Share2 className="h-6 w-6 ml-[-2px]" />
        )}
      </button>
    </>
  )
}
