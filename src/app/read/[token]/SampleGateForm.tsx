"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Lock, Mail, Phone, ShieldCheck, Loader2, ArrowRight, KeyRound } from "lucide-react"
import { requestSampleCode, unlockPersonal, verifySampleCode } from "./actions"

interface SampleGateFormProps {
    token: string
    kind: "PERSONAL" | "CAMPAIGN"
    postSlug: string
    invitedEmail?: string | null
    invitedPhone?: string | null
    restrictToAbandoned?: boolean
    accessHours: number
    consentText: string
    utmQuery: string
}

export function SampleGateForm({
    token,
    kind,
    postSlug,
    invitedEmail,
    invitedPhone,
    restrictToAbandoned = false,
    accessHours,
    consentText,
    utmQuery,
}: SampleGateFormProps) {
    const router = useRouter()
    const isPersonal = kind === "PERSONAL"

    const [email, setEmail] = useState(invitedEmail || "")
    const [phone, setPhone] = useState(invitedPhone || "")
    const [consent, setConsent] = useState(false)
    const [website, setWebsite] = useState("") // honeypot
    const [step, setStep] = useState<"details" | "verify">("details")
    const [code, setCode] = useState("")
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [info, setInfo] = useState<string | null>(null)

    const articleHref = `/insights/${encodeURIComponent(postSlug)}${utmQuery}`

    async function handlePersonalSubmit(e: React.FormEvent) {
        e.preventDefault()
        setError(null)
        setLoading(true)

        try {
            const res = await unlockPersonal({ token, phone, consent, website })
            if (!res.ok) {
                setError(res.error)
                return
            }
            router.refresh()
        } catch {
            setError("Something went wrong. Please try again.")
        } finally {
            setLoading(false)
        }
    }

    async function handleRequestCode(e: React.FormEvent) {
        e.preventDefault()
        setError(null)
        setInfo(null)
        setLoading(true)

        try {
            const res = await requestSampleCode({
                token,
                email,
                phone,
                consent,
                website,
            })
            if (!res.ok) {
                setError(res.error)
                return
            }
            setStep("verify")
            setInfo(
                restrictToAbandoned
                    ? "If this email is eligible for this preview, a 6-digit code has been sent to your inbox. Please check spam if you don't see it."
                    : "We've sent a 6-digit verification code to your email. Please enter it below."
            )
        } catch {
            setError("Something went wrong. Please try again.")
        } finally {
            setLoading(false)
        }
    }

    async function handleVerifyCode(e: React.FormEvent) {
        e.preventDefault()
        setError(null)
        setLoading(true)

        try {
            const res = await verifySampleCode({
                token,
                email,
                phone,
                consent,
                code,
            })
            if (!res.ok) {
                setError(res.error)
                return
            }
            router.refresh()
        } catch {
            setError("Something went wrong. Please try again.")
        } finally {
            setLoading(false)
        }
    }

    return (
        <section className="mt-10 rounded-3xl border border-gold/30 bg-[radial-gradient(circle_at_top_right,rgba(245,184,0,0.12),transparent_45%),rgba(255,255,255,0.03)] p-6 md:p-8 shadow-xl">
            <div className="space-y-3 mb-6">
                <div className="inline-flex items-center gap-2 text-xs font-mono font-semibold uppercase tracking-[0.2em] text-gold">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Complimentary {accessHours}-Hour Preview</span>
                </div>
                <h2 className="text-2xl font-bold text-white">
                    {step === "verify"
                        ? "Enter your 6-digit verification code"
                        : "Unlock the full research memo"}
                </h2>
                <p className="text-sm leading-relaxed text-white/70">
                    {isPersonal
                        ? "Confirm your Indian mobile number below to unlock immediate temporary access to this members-only report."
                        : restrictToAbandoned
                          ? "Enter the email address you used when starting checkout and your Indian mobile number to receive a 6-digit access code."
                          : "Enter your email and Indian mobile number to receive a 6-digit access code and read the complete report."}
                </p>
            </div>

            {error && (
                <div className="mb-5 p-3.5 rounded-xl border border-red-500/30 bg-red-500/10 text-red-200 text-xs">
                    {error}
                </div>
            )}

            {info && (
                <div className="mb-5 p-3.5 rounded-xl border border-gold/30 bg-gold/10 text-amber-100 text-xs leading-relaxed">
                    {info}
                </div>
            )}

            {step === "details" ? (
                <form
                    onSubmit={isPersonal ? handlePersonalSubmit : handleRequestCode}
                    className="space-y-4"
                >
                    {/* Honeypot field */}
                    <input
                        type="text"
                        name="website"
                        value={website}
                        onChange={(e) => setWebsite(e.target.value)}
                        tabIndex={-1}
                        autoComplete="off"
                        className="hidden"
                        aria-hidden="true"
                    />

                    <div>
                        <label className="block text-xs font-mono uppercase tracking-wider text-white/70 mb-1.5">
                            Email Address
                        </label>
                        <div className="relative">
                            <Mail className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                            <input
                                type="email"
                                required
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                readOnly={isPersonal}
                                disabled={isPersonal}
                                placeholder="you@example.com"
                                className={`w-full rounded-xl border border-white/15 bg-black/40 pl-10 pr-4 py-3 text-sm text-white placeholder:text-white/30 outline-none focus:border-gold ${
                                    isPersonal ? "opacity-75 cursor-not-allowed" : ""
                                }`}
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-mono uppercase tracking-wider text-white/70 mb-1.5">
                            Indian Mobile Number
                        </label>
                        <div className="relative">
                            <Phone className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                            <input
                                type="tel"
                                required
                                value={phone}
                                onChange={(e) => setPhone(e.target.value)}
                                placeholder="+91 98765 43210"
                                className="w-full rounded-xl border border-white/15 bg-black/40 pl-10 pr-4 py-3 text-sm text-white placeholder:text-white/30 outline-none focus:border-gold"
                            />
                        </div>
                    </div>

                    <label className="flex items-start gap-3 pt-1 cursor-pointer text-xs text-white/75 leading-relaxed">
                        <input
                            type="checkbox"
                            checked={consent}
                            onChange={(e) => setConsent(e.target.checked)}
                            required
                            className="mt-0.5 h-4 w-4 rounded border-white/25 bg-black/40 accent-[#F5B800] shrink-0"
                        />
                        <span>
                            {consentText}{" "}
                            <Link
                                href="/privacy-policy"
                                target="_blank"
                                className="text-gold underline hover:opacity-80"
                            >
                                Privacy Policy
                            </Link>
                        </span>
                    </label>

                    <button
                        type="submit"
                        disabled={loading}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-gold hover:bg-[#E0A800] text-black font-bold text-sm px-6 py-3 transition disabled:opacity-60 cursor-pointer"
                    >
                        {loading ? (
                            <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>{isPersonal ? "Unlocking..." : "Sending Code..."}</span>
                            </>
                        ) : (
                            <>
                                <span>{isPersonal ? "Unlock Full Article" : "Send Verification Code"}</span>
                                <ArrowRight className="w-4 h-4" />
                            </>
                        )}
                    </button>
                </form>
            ) : (
                <form onSubmit={handleVerifyCode} className="space-y-4">
                    <div>
                        <label className="block text-xs font-mono uppercase tracking-wider text-white/70 mb-1.5">
                            6-Digit Email Code
                        </label>
                        <div className="relative">
                            <KeyRound className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]{6}"
                                maxLength={6}
                                required
                                value={code}
                                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                placeholder="123456"
                                autoFocus
                                className="w-full rounded-xl border border-white/15 bg-black/40 pl-10 pr-4 py-3 text-base font-mono tracking-[0.35em] text-white placeholder:text-white/30 outline-none focus:border-gold"
                            />
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                        <button
                            type="submit"
                            disabled={loading || code.length !== 6}
                            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gold hover:bg-[#E0A800] text-black font-bold text-sm px-6 py-3 transition disabled:opacity-60 cursor-pointer"
                        >
                            {loading ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>Verifying...</span>
                                </>
                            ) : (
                                <>
                                    <ShieldCheck className="w-4 h-4" />
                                    <span>Verify &amp; Unlock Article</span>
                                </>
                            )}
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                setStep("details")
                                setCode("")
                                setError(null)
                                setInfo(null)
                            }}
                            className="text-xs text-white/60 hover:text-white underline cursor-pointer"
                        >
                            Change email or resend code
                        </button>
                    </div>
                </form>
            )}

            <p className="mt-6 pt-4 border-t border-white/10 text-xs text-white/50">
                Already an Insights member?{" "}
                <Link href={articleHref} className="text-gold hover:underline">
                    Sign in on the article page
                </Link>
                .
            </p>
        </section>
    )
}
