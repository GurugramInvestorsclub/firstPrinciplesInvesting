"use client"

import Link from "next/link"
import Image from "next/image"
import { usePathname } from "next/navigation"
import { useEffect, useState, useRef } from "react"
import { cn } from "@/lib/utils"
import { Menu, X } from "lucide-react"
import { useSession } from "next-auth/react"
import { useSuper30Enabled, useSubscriptionsPaused } from "@/app/providers"
import { LinkPendingBar } from "@/components/ui/link-pending"

export function Navbar() {
    const { data: session } = useSession()
    const pathname = usePathname()
    const [scrolled, setScrolled] = useState(false)
    const [hidden, setHidden] = useState(false)
    const [mobileOpen, setMobileOpen] = useState(false)
    const lastScrollY = useRef(0)

    const super30Enabled = useSuper30Enabled()
    const subscriptionsPaused = useSubscriptionsPaused()
    const [hasMemberAccess, setHasMemberAccess] = useState(false)

    useEffect(() => {
        if (!subscriptionsPaused || !session?.user?.id) {
            setHasMemberAccess(false)
            return
        }
        let cancelled = false
        fetch("/api/subscriptions/me")
            .then((res) => (res.ok ? res.json() : null))
            .then((json) => {
                if (!cancelled && json?.success) {
                    setHasMemberAccess(Boolean(json?.data?.membership?.hasAccess))
                }
            })
            .catch(() => {})
        return () => {
            cancelled = true
        }
    }, [subscriptionsPaused, session?.user?.id])

    const showMembersNav = !subscriptionsPaused || hasMemberAccess
    const navLinks = [
        { href: "/insights", label: "Insights" },
        ...(showMembersNav ? [{ href: "/insights/members-only", label: "Members" }] : []),
        ...(showMembersNav ? [{ href: "/events", label: "Events" }] : []),
        ...(super30Enabled ? [{ href: "/super30", label: "Super 30" }] : []),
        { href: "/ask", label: "Ask" },
        { href: "/about", label: "About" },
    ]

    const isLinkActive = (href: string) => {
        if (!pathname) return false
        if (href === "/insights") {
            return pathname.startsWith("/insights") && !pathname.startsWith("/insights/members-only")
        }
        return pathname.startsWith(href)
    }

    // Desktop auth link
    const authLink = session ? { href: "/dashboard", label: "Dashboard" } : { href: "/login", label: "Login" }

    // Close mobile menu on route change
    useEffect(() => {
        setMobileOpen(false)
    }, [pathname])

    useEffect(() => {
        function handleScroll() {
            const currentY = window.scrollY
            const isScrolled = currentY > 50

            setScrolled(isScrolled)

            // Hide when scrolling down past hero, show when scrolling up
            if (currentY > 400) {
                setHidden(currentY > lastScrollY.current)
            } else {
                setHidden(false)
            }

            lastScrollY.current = currentY
        }

        window.addEventListener("scroll", handleScroll, { passive: true })
        return () => window.removeEventListener("scroll", handleScroll)
    }, [])

    // Lock body scroll when mobile menu is open
    useEffect(() => {
        if (mobileOpen) {
            document.body.style.overflow = "hidden"
        } else {
            document.body.style.overflow = ""
        }
        return () => { document.body.style.overflow = "" }
    }, [mobileOpen])

    return (
        <header
            className={cn(
                "fixed top-[10px] left-0 right-0 z-50 flex flex-col items-center transition-all duration-500",
                hidden && !mobileOpen && "translate-y-[-80px] opacity-0"
            )}
        >
            {/* Main navbar bar */}
            <div
                className={cn(
                    "w-[92%] md:w-[80%] h-14 md:h-16 rounded-full border shadow-lg flex items-center justify-between px-4 md:px-6 max-w-7xl mx-auto transition-all duration-500",
                    scrolled || mobileOpen
                        ? "border-[#2E2E2E] bg-bg-deep/90 backdrop-blur-xl"
                        : "border-white/10 bg-transparent backdrop-blur-sm"
                )}
            >
                <Link href="/" className="font-bold text-lg tracking-tight hover:opacity-80 transition-opacity flex items-center gap-2">
                    <div className="relative w-10 h-10">
                        <Image
                            src="/logo.png"
                            alt="First Principles Investing Logo"
                            fill sizes="40px"
                            className="object-contain"
                            priority
                        />
                    </div>
                    <span className="text-text-primary hidden sm:inline">First Principles <span className="text-gold">Investing</span></span>
                    <span className="text-text-primary sm:hidden">FP <span className="text-gold">Investing</span></span>
                </Link>

                {/* Desktop nav */}
                <nav className="hidden md:flex items-center gap-8">
                    {navLinks.map((link) => (
                        <Link
                            key={link.href}
                            href={link.href}
                            className={cn(
                                "text-sm font-medium transition-colors hover:text-gold",
                                isLinkActive(link.href) ? "text-gold" : "text-text-secondary"
                            )}
                        >
                            {link.label}
                            <LinkPendingBar />
                        </Link>
                    ))}
                    <Link
                        href={authLink.href}
                        className={cn(
                            "text-sm font-semibold px-5 py-2 rounded-full transition-all",
                            session
                                ? "bg-white/5 border border-white/10 text-text-primary hover:bg-white/10"
                                : "bg-gold text-bg-deep hover:bg-gold-muted shadow-lg shadow-gold/10"
                        )}
                    >
                        {authLink.label}
                    </Link>
                </nav>

                {/* Mobile burger button */}
                <button
                    onClick={() => setMobileOpen((v) => !v)}
                    className="md:hidden flex items-center justify-center w-10 h-10 rounded-full text-text-primary hover:bg-white/10 transition-colors"
                    aria-label={mobileOpen ? "Close menu" : "Open menu"}
                    aria-expanded={mobileOpen}
                >
                    {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                </button>
            </div>

            {/* Mobile menu panel */}
            <div
                className={cn(
                    "md:hidden w-[92%] max-w-7xl mx-auto overflow-hidden transition-all duration-300 ease-in-out",
                    mobileOpen ? "max-h-[400px] opacity-100 mt-2" : "max-h-0 opacity-0 mt-0"
                )}
            >
                <nav className="rounded-2xl border border-[#2E2E2E] bg-bg-deep/95 backdrop-blur-xl shadow-2xl py-4 px-6 flex flex-col gap-1">
                    {navLinks.map((link) => (
                        <Link
                            key={link.href}
                            href={link.href}
                            onClick={() => setMobileOpen(false)}
                            className={cn(
                                "text-base font-medium py-3 px-4 rounded-xl transition-all duration-200",
                                isLinkActive(link.href)
                                    ? "text-gold bg-gold/10"
                                    : "text-text-secondary hover:text-text-primary hover:bg-white/5"
                            )}
                        >
                            {link.label}
                            <LinkPendingBar />
                        </Link>
                    ))}
                    <div className="h-px bg-white/10 my-2" />
                    <Link
                        href={authLink.href}
                        onClick={() => setMobileOpen(false)}
                        className={cn(
                            "text-base font-bold py-3 px-4 rounded-xl transition-all text-center",
                            session
                                ? "text-text-primary bg-white/5"
                                : "text-bg-deep bg-gold"
                        )}
                    >
                        {authLink.label}
                    </Link>
                </nav>
            </div>

            {/* Backdrop overlay when mobile menu is open */}
            {mobileOpen && (
                <div
                    className="md:hidden fixed inset-0 top-0 bg-black/50 backdrop-blur-sm -z-10"
                    onClick={() => setMobileOpen(false)}
                />
            )}
        </header>
    )
}
