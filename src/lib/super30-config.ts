/**
 * Server-side visibility flag for all public Super 30 pages, navigation links, and promos.
 * Set NEXT_SUPER30_ENABLED=true in environment variables to relaunch.
 */
export function isSuper30Enabled(): boolean {
    return process.env.NEXT_SUPER30_ENABLED?.trim().toLowerCase() === "true"
}
