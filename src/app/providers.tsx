"use client"

import * as React from "react"
import { ThemeProvider as NextThemesProvider } from "next-themes"
import { SessionProvider } from "next-auth/react"

export function ThemeProvider({
    children,
    ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
    return (
        // Don't re-fetch /api/auth/session every time the tab regains focus.
        // Sign-in/out still update immediately; server pages check auth on their own.
        <SessionProvider refetchOnWindowFocus={false}>
            <NextThemesProvider {...props}>{children}</NextThemesProvider>
        </SessionProvider>
    )
}
