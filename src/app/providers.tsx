"use client"

import * as React from "react"
import { ThemeProvider as NextThemesProvider } from "next-themes"
import { SessionProvider } from "next-auth/react"

const Super30Context = React.createContext<boolean>(false)
const SubscriptionsPausedContext = React.createContext<boolean>(false)

export function useSuper30Enabled(): boolean {
    return React.useContext(Super30Context)
}

export function useSubscriptionsPaused(): boolean {
    return React.useContext(SubscriptionsPausedContext)
}

export function ThemeProvider({
    children,
    super30Enabled = false,
    subscriptionsPaused = false,
    ...props
}: React.ComponentProps<typeof NextThemesProvider> & {
    super30Enabled?: boolean
    subscriptionsPaused?: boolean
}) {
    return (
        <SessionProvider>
            <Super30Context.Provider value={super30Enabled}>
                <SubscriptionsPausedContext.Provider value={subscriptionsPaused}>
                    <NextThemesProvider {...props}>{children}</NextThemesProvider>
                </SubscriptionsPausedContext.Provider>
            </Super30Context.Provider>
        </SessionProvider>
    )
}
