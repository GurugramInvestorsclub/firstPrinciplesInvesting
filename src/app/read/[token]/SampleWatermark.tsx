"use client"

interface SampleWatermarkProps {
    email: string
}

export function SampleWatermark({ email }: SampleWatermarkProps) {
    const label = `${email} · Preview Access`
    return (
        <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 overflow-hidden z-[1] opacity-[0.045]"
        >
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-16 -rotate-12 scale-125 py-12">
                {Array.from({ length: 18 }).map((_, idx) => (
                    <span
                        key={idx}
                        className="text-xs font-mono tracking-wider text-white whitespace-nowrap text-center"
                    >
                        {label}
                    </span>
                ))}
            </div>
        </div>
    )
}
