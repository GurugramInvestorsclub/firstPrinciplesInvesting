"use client"

import { signIn } from "next-auth/react"
import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import Image from "next/image"
import Link from "next/link"
import { analytics } from "@/lib/analytics"

function LoginContent() {
    const [isLogin, setIsLogin] = useState(true)
    const [email, setEmail] = useState("")
    const [password, setPassword] = useState("")
    const [name, setName] = useState("")
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState("")
    const [notice, setNotice] = useState("")
    const [callbackUrl, setCallbackUrl] = useState("/dashboard")
    const router = useRouter()

    useEffect(() => {
        const params = new URLSearchParams(window.location.search)
        const paramCallback = params.get("callbackUrl")
        if (paramCallback && paramCallback.startsWith("/") && !paramCallback.startsWith("//") && !paramCallback.includes("\\")) {
            setCallbackUrl(paramCallback)
        }

        const errorState = params.get("error")
        if (errorState === "OAuthAccountNotLinked") {
            setError("An account with this email already exists using a different sign-in method. Please log in with your email and password.")
            return
        }

        const verificationState = params.get("verification")
        if (verificationState === "success") {
            setNotice("Email verified. You can sign in now.")
            setError("")
            setIsLogin(true)
            return
        }
        if (verificationState === "already_verified") {
            setNotice("Email already verified. Please sign in.")
            setError("")
            setIsLogin(true)
            return
        }
        if (verificationState === "invalid") {
            setError("Verification link is invalid or expired.")
            setNotice("")
            setIsLogin(true)
        }
    }, [])

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setLoading(true)
        setError("")
        setNotice("")

        if (isLogin) {
            const result = await signIn("credentials", {
                email,
                password,
                redirect: false,
            })

            if (result?.error) {
                setError("Invalid email or password")
                setLoading(false)
            } else {
                analytics.track("login_completed", { method: "credentials", user_type: "free" })
                router.push(callbackUrl)
            }
        } else {
            // Signup flow
            try {
                const response = await fetch("/api/signup", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ email, password, name }),
                })

                const data = await response.json()

                if (!response.ok) {
                    setError(data.error || "Something went wrong")
                    setLoading(false)
                } else {
                    analytics.track("signup_completed", { signup_method: "credentials", user_type: "free" })
                    setNotice(
                        data.message ||
                            "If your email can receive messages, a verification link has been sent."
                    )
                    setIsLogin(true)
                    setPassword("")
                    setLoading(false)
                }
            } catch {
                setError("An error occurred during signup")
                setLoading(false)
            }
        }
    }

    return (
        <main className="min-h-screen bg-bg-deep flex flex-col items-center justify-center px-4 relative overflow-hidden">
            {/* Background Glow */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] bg-gold/5 rounded-full blur-[120px] -z-10" />

            <div className="w-full max-w-md">
                <div className="text-center mb-8 animate-fade-in">
                    <div className="relative w-16 h-16 mx-auto mb-4">
                        <Link href="/">
                            <Image
                                src="/logo.png"
                                alt="Logo"
                                fill sizes="64px"
                                className="object-contain"
                            />
                        </Link>
                    </div>
                    <h1 className="text-3xl font-bold text-text-primary tracking-tight mb-2">
                        {isLogin ? "Welcome Back" : "Join the Club"}
                    </h1>
                    <p className="text-text-secondary">
                        {isLogin 
                            ? "Sign in to access your investment dashboard" 
                            : "Start your journey into first principles investing"}
                    </p>
                </div>

                <div className="bg-bg-primary/40 backdrop-blur-xl border border-white/10 rounded-3xl p-8 shadow-2xl overflow-hidden relative">
                        <form
                            onSubmit={handleSubmit}
                            className="space-y-4"
                        >
                            {!isLogin && (
                                <div>
                                    <label htmlFor="name" className="block text-sm font-medium text-text-secondary mb-2 px-1">
                                        Full Name
                                    </label>
                                    <input
                                        id="name"
                                        type="text"
                                        placeholder="John Doe"
                                        required
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-text-primary placeholder:text-text-secondary/50 focus:outline-none focus:ring-2 focus:ring-gold/50 transition-all"
                                    />
                                </div>
                            )}

                            <div>
                                <label htmlFor="email" className="block text-sm font-medium text-text-secondary mb-2 px-1">
                                    Email Address
                                </label>
                                <input
                                    id="email"
                                    type="email"
                                    placeholder="name@example.com"
                                    required
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-text-primary placeholder:text-text-secondary/50 focus:outline-none focus:ring-2 focus:ring-gold/50 transition-all"
                                />
                            </div>

                            <div>
                                <label htmlFor="password" className="block text-sm font-medium text-text-secondary mb-2 px-1">
                                    Password
                                </label>
                                <input
                                    id="password"
                                    type="password"
                                    placeholder="••••••••"
                                    required
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-text-primary placeholder:text-text-secondary/50 focus:outline-none focus:ring-2 focus:ring-gold/50 transition-all"
                                />
                            </div>
                            
                            {isLogin && (
                                <div className="flex justify-end px-1">
                                    <Link 
                                        href="/forgot-password" 
                                        className="text-xs text-text-secondary hover:text-gold transition-colors"
                                    >
                                        Forgot Password?
                                    </Link>
                                </div>
                            )}

                            {error && (
                                <p className="text-destructive text-sm px-1 py-1">
                                    {error}
                                </p>
                            )}
                            {notice && (
                                <p className="text-emerald-400 text-sm px-1 py-1">
                                    {notice}
                                </p>
                            )}

                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full bg-gold hover:bg-gold-muted text-bg-deep font-bold py-3 rounded-xl transition-all shadow-lg shadow-gold/10 disabled:opacity-50"
                            >
                                {loading ? "Processing..." : isLogin ? "Sign In" : "Create Account"}
                            </button>
                        </form>

                    <div className="relative my-8">
                        <div className="absolute inset-0 flex items-center">
                            <div className="w-full border-t border-white/10"></div>
                        </div>
                        <div className="relative flex justify-center text-xs uppercase">
                            <span className="bg-[#242424] px-2 text-text-secondary">Or continue with</span>
                        </div>
                    </div>

                    <button
                        onClick={() => {
                            analytics.track("login_completed", { method: "google", user_type: "free" })
                            signIn("google", { callbackUrl })
                        }}
                        className="w-full bg-white/5 hover:bg-white/10 border border-white/10 text-text-primary font-medium py-3 rounded-xl flex items-center justify-center gap-3 transition-all"
                    >
                        <svg className="w-5 h-5" viewBox="0 0 24 24">
                            <path
                                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                                fill="#4285F4"
                            />
                            <path
                                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                                fill="#34A853"
                            />
                            <path
                                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
                                fill="#FBBC05"
                            />
                            <path
                                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                                fill="#EA4335"
                            />
                        </svg>
                        Google
                    </button>

                    <div className="mt-6 text-center">
                        <button
                            onClick={() => setIsLogin(!isLogin)}
                            className="text-sm text-text-secondary hover:text-gold transition-colors"
                        >
                            {isLogin 
                                ? "Don't have an account? Sign up" 
                                : "Already have an account? Sign in"}
                        </button>
                    </div>
                </div>

                <p className="text-center mt-6 text-sm text-text-secondary px-4">
                    By signing in, you agree to our{" "}
                    <a href="/terms-of-service" className="text-gold hover:underline">Terms</a> and{" "}
                    <a href="/privacy-policy" className="text-gold hover:underline">Privacy Policy</a>
                </p>
            </div>
        </main>
    )
}

export default function LoginPage() {
    return <LoginContent />
}
