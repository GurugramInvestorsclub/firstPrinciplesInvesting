"use client"

import { useEffect } from "react"

export function SmoothScroll() {
    useEffect(() => {
        // Respect reduced motion preference
        const prefersReducedMotion = window.matchMedia(
            "(prefers-reduced-motion: reduce)"
        ).matches
        if (prefersReducedMotion) return

        // Lenis only smooths mouse-wheel scrolling. On touch devices it does nothing
        // useful but still runs a requestAnimationFrame loop, so skip it there.
        const isTouchOnly = window.matchMedia("(hover: none) and (pointer: coarse)").matches
        if (isTouchOnly) return

        let lenis: { raf: (time: number) => void; destroy: () => void } | null = null
        let rafId = 0
        let cancelled = false

        async function initLenis() {
            const Lenis = (await import("@studio-freight/lenis")).default
            if (cancelled) return
            lenis = new Lenis({
                duration: 1.1,
                easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
                orientation: "vertical" as const,
                smoothWheel: true,
            })

            function raf(time: number) {
                lenis?.raf(time)
                rafId = requestAnimationFrame(raf)
            }
            rafId = requestAnimationFrame(raf)
        }

        initLenis()

        return () => {
            cancelled = true
            cancelAnimationFrame(rafId)
            lenis?.destroy()
            lenis = null
        }
    }, [])

    return null
}
