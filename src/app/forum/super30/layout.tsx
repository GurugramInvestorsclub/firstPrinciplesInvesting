import type { ReactNode } from "react"
import { notFound } from "next/navigation"
import { isSuper30Enabled } from "@/lib/super30-config"

export default function Super30ForumLayout({ children }: { children: ReactNode }) {
    if (!isSuper30Enabled()) {
        notFound()
    }
    return children
}
