"use client"

import type { ReactNode } from "react"
import { createPortal } from "react-dom"
import { useLinkStatus } from "next/link"
import { Loader2 } from "lucide-react"

/**
 * Slim progress bar at the top of the screen while the surrounding <Link> is
 * navigating. Must be rendered inside a <Link>. Purely visual.
 * Portalled to <body> so transformed or clipped parents cannot hide it.
 */
export function LinkPendingBar() {
    const { pending } = useLinkStatus()
    if (!pending) return null

    return createPortal(
        <span className="link-pending-bar" role="progressbar" aria-label="Loading page" />,
        document.body
    )
}

/** Swaps the link's icon for a spinner while the surrounding <Link> is navigating. */
export function LinkPendingIcon({ children }: { children: ReactNode }) {
    const { pending } = useLinkStatus()
    return pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : children
}
