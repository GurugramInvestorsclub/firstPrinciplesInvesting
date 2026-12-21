"use client"

import * as React from "react"
import { ThemeProvider as NextThemesProvider } from "next-themes"
import { SessionProvider } from "next-auth/react"

const Super30Context = React.createContext<boolean>(false)

export function useSuper30Enabled(): boolean {
    return React.useContext(Super30Context)
}

export function ThemeProvider({
    children,
    super30Enabled = false,
    ...props
}: React.ComponentProps<typeof NextThemesProvider> & { super30Enabled?: boolean }) {
    return (
        <SessionProvider>
            <Super30Context.Provider value={super30Enabled}>
                <NextThemesProvider {...props}>{children}</NextThemesProvider>
            </Super30Context.Provider>
        </SessionProvider>
    )
}
