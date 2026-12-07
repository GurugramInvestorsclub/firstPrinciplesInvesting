"use client"

import React, { ReactNode, useEffect, useState } from "react"
import { Sun, Moon } from "lucide-react"

interface ForumLayoutProps {
  children: ReactNode
}

export function ForumLayout({ children }: ForumLayoutProps) {
  const [theme, setTheme] = useState<"light" | "dark">("light")
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    const saved = localStorage.getItem("fpi-forum-theme") as "light" | "dark" | null
    if (saved === "light" || saved === "dark") {
      setTheme(saved)
    }

    const handleThemeChange = () => {
      const current = localStorage.getItem("fpi-forum-theme") as "light" | "dark" | null
      if (current === "light" || current === "dark") {
        setTheme(current)
      }
    }

    window.addEventListener("fpi-forum-theme-change", handleThemeChange)
    return () => window.removeEventListener("fpi-forum-theme-change", handleThemeChange)
  }, [])

  const toggleTheme = () => {
    const nextTheme = theme === "light" ? "dark" : "light"
    setTheme(nextTheme)
    localStorage.setItem("fpi-forum-theme", nextTheme)
    window.dispatchEvent(new Event("fpi-forum-theme-change"))
  }

  return (
    <div
      className={theme === "light" ? "forum-theme-light" : "forum-theme-dark"}
      style={{
        minHeight: "100vh",
        background: "var(--forum-bg)",
        color: "var(--forum-text)",
        fontFamily: 'var(--font-geist-sans), -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        padding: "40px 20px 80px",
        transition: "background-color 0.25s ease, color 0.25s ease",
      }}
    >
      <div style={{ maxWidth: "1040px", margin: "0 auto" }}>
        {children}
      </div>

      {mounted && (
        <div className="fixed bottom-6 right-6 z-40">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "light" ? "Dark" : "Light"} Mode`}
            title={`Switch to ${theme === "light" ? "Dark" : "Light"} Mode`}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-full shadow-xl backdrop-blur-xl border transition-all duration-300 cursor-pointer group ${
              theme === "light"
                ? "bg-white/95 border-slate-300 text-slate-900 hover:bg-slate-100 shadow-slate-400/30"
                : "bg-[#1E1E1E]/95 border-white/10 text-neutral-200 hover:bg-[#2E2E2E] shadow-black/80"
            }`}
          >
            {theme === "light" ? (
              <>
                <Moon className="w-4 h-4 text-amber-600 fill-amber-500/20" />
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-800 group-hover:text-black">
                  Dark Mode
                </span>
              </>
            ) : (
              <>
                <Sun className="w-4 h-4 text-gold fill-gold/20" />
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-neutral-200 group-hover:text-white">
                  Light Mode
                </span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  )
}
