"use client"

import React, { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Unlock, Clock, ArrowRight, Loader2, AlertCircle } from "lucide-react"
import { useArticleTheme } from "@/components/insights/ArticleThemeWrapper"

interface PublicLeadGateCardProps {
  slug: string
  title: string
  expiresAt: string
  callbackUrl: string
  defaultName?: string | null
  defaultEmail?: string | null
}

export function PublicLeadGateCard({
  slug,
  title,
  expiresAt,
  callbackUrl,
  defaultName,
  defaultEmail,
}: PublicLeadGateCardProps) {
  const router = useRouter()
  const { theme } = useArticleTheme()
  const isLight = theme === "light"
  const [name, setName] = useState(defaultName || "")
  const [email, setEmail] = useState(defaultEmail || "")
  const [website, setWebsite] = useState("") // honeypot
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const expiresFormatted = new Date(expiresAt).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)

    try {
      const res = await fetch("/api/insights/public-unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug,
          title,
          name: name.trim(),
          email: email.trim(),
          website,
        }),
      })

      const data = await res.json()
      if (!res.ok || !data.success) {
        setError(data.error || "Unable to unlock article. Please check your details.")
        return
      }

      router.refresh()
    } catch {
      setError("Network error. Please try again.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section
      className={`rounded-3xl border p-6 md:p-8 shadow-2xl transition-colors ${
        isLight
          ? "border-amber-300/80 bg-white shadow-slate-200/70 text-slate-900"
          : "border-gold/30 bg-[radial-gradient(circle_at_top_right,rgba(245,184,0,0.14),transparent_45%),rgba(255,255,255,0.03)] text-white"
      }`}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-[0.15em] ${
              isLight
                ? "border-amber-300 bg-amber-100 text-amber-900"
                : "border-gold/30 bg-gold/10 text-gold"
            }`}
          >
            <Unlock className="h-3.5 w-3.5" />
            24-Hour Free Access
          </span>
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
              isLight ? "text-slate-600" : "text-white/60"
            }`}
          >
            <Clock className={`h-3.5 w-3.5 ${isLight ? "text-amber-600" : "text-gold/80"}`} />
            Ends {expiresFormatted} IST
          </span>
        </div>

        <h2 className={`text-2xl font-bold ${isLight ? "text-slate-900" : "text-white"}`}>
          Unlock This Full Deep-Dive Free for 24 Hours
        </h2>
        <p className={`text-sm leading-6 ${isLight ? "text-slate-600" : "text-white/70"}`}>
          Enter your name and email below to read the complete research memo right away.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        {/* Honeypot anti-bot field */}
        <div className="hidden" aria-hidden="true">
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="public-unlock-name"
              className={`block text-xs font-semibold mb-1.5 ${
                isLight ? "text-slate-800" : "text-white/75"
              }`}
            >
              Full Name
            </label>
            <input
              id="public-unlock-name"
              type="text"
              required
              minLength={2}
              maxLength={120}
              placeholder="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={`w-full rounded-xl border px-4 py-3 text-sm focus:outline-none transition-colors ${
                isLight
                  ? "border-slate-300 bg-slate-50 text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:bg-white"
                  : "border-white/15 bg-black/40 text-white placeholder:text-white/35 focus:border-gold"
              }`}
            />
          </div>

          <div>
            <label
              htmlFor="public-unlock-email"
              className={`block text-xs font-semibold mb-1.5 ${
                isLight ? "text-slate-800" : "text-white/75"
              }`}
            >
              Email Address
            </label>
            <input
              id="public-unlock-email"
              type="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={`w-full rounded-xl border px-4 py-3 text-sm focus:outline-none transition-colors ${
                isLight
                  ? "border-slate-300 bg-slate-50 text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:bg-white"
                  : "border-white/15 bg-black/40 text-white placeholder:text-white/35 focus:border-gold"
              }`}
            />
          </div>
        </div>

        {error && (
          <div
            className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              isLight
                ? "border-red-300 bg-red-50 text-red-700"
                : "border-red-500/30 bg-red-500/10 text-red-300"
            }`}
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gold px-6 py-3.5 text-sm font-bold text-black transition hover:brightness-105 disabled:opacity-60 cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Unlocking Article...
              </>
            ) : (
              <>
                Unlock Full Article Free
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>

          <Link
            href={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`}
            className={`text-xs font-medium transition-colors ${
              isLight
                ? "text-slate-600 hover:text-amber-700"
                : "text-white/60 hover:text-gold"
            }`}
          >
            Already a member? Log in &rarr;
          </Link>
        </div>
      </form>
    </section>
  )
}
