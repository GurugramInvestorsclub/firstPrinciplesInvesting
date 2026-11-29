"use client"

export function NoiseOverlay() {
    return (
        <div
            // Hidden below md: a full-viewport blended layer forces a repaint on every
            // scroll frame, which causes jank on phones (the 4% texture is barely visible there).
            className="pointer-events-none fixed inset-0 z-[100] opacity-[0.04] mix-blend-overlay hidden md:block"
            style={{
                backgroundImage: "url('/noise.svg')",
                backgroundRepeat: "repeat",
            }}
            aria-hidden="true"
        />
    )
}
