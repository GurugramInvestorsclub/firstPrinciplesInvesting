import { prisma } from "@/lib/prisma"

export const SUBSCRIPTIONS_PAUSE_MODE_KEY = "subscriptions_pause_mode"
export const SUBSCRIPTIONS_PAUSED_AT_KEY = "subscriptions_paused_at"
export const SUBSCRIPTIONS_RESUMED_AT_KEY = "subscriptions_resumed_at"

export interface SubscriptionPauseState {
  isPaused: boolean
  pausedAt: Date | null
  resumedAt: Date | null
}

let tableInitialized = false

async function ensureAppSettingsTableExists(): Promise<void> {
  if (tableInitialized) return
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "app_settings" (
        "key" TEXT NOT NULL,
        "value" TEXT NOT NULL,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
      );
    `)
    tableInitialized = true
  } catch (err) {
    console.error("[SubscriptionPauseConfig] Error ensuring app_settings table exists:", err)
  }
}

function parseIsoDate(value: string | undefined): Date | null {
  if (!value) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

/**
 * Reads the global SEBI/admin subscription pause state from AppSetting.
 */
export async function getSubscriptionPauseState(): Promise<SubscriptionPauseState> {
  await ensureAppSettingsTableExists()
  try {
    const rows = await prisma.appSetting.findMany({
      where: {
        key: {
          in: [
            SUBSCRIPTIONS_PAUSE_MODE_KEY,
            SUBSCRIPTIONS_PAUSED_AT_KEY,
            SUBSCRIPTIONS_RESUMED_AT_KEY,
          ],
        },
      },
      select: {
        key: true,
        value: true,
      },
    })

    const map = new Map(rows.map((r) => [r.key, r.value]))
    const isPaused = map.get(SUBSCRIPTIONS_PAUSE_MODE_KEY)?.trim().toLowerCase() === "true"

    return {
      isPaused,
      pausedAt: parseIsoDate(map.get(SUBSCRIPTIONS_PAUSED_AT_KEY)),
      resumedAt: parseIsoDate(map.get(SUBSCRIPTIONS_RESUMED_AT_KEY)),
    }
  } catch (err) {
    console.error("[SubscriptionPauseConfig] Failed to read pause state:", err)
    return {
      isPaused: false,
      pausedAt: null,
      resumedAt: null,
    }
  }
}

export async function isSubscriptionsPaused(): Promise<boolean> {
  const state = await getSubscriptionPauseState()
  return state.isPaused
}

/**
 * Updates the global subscription pause mode in AppSetting.
 */
export async function setSubscriptionPauseMode(
  paused: boolean,
  at: Date = new Date()
): Promise<SubscriptionPauseState> {
  await ensureAppSettingsTableExists()

  const iso = at.toISOString()
  await prisma.$transaction([
    prisma.appSetting.upsert({
      where: { key: SUBSCRIPTIONS_PAUSE_MODE_KEY },
      update: { value: paused ? "true" : "false" },
      create: { key: SUBSCRIPTIONS_PAUSE_MODE_KEY, value: paused ? "true" : "false" },
    }),
    prisma.appSetting.upsert({
      where: {
        key: paused ? SUBSCRIPTIONS_PAUSED_AT_KEY : SUBSCRIPTIONS_RESUMED_AT_KEY,
      },
      update: { value: iso },
      create: {
        key: paused ? SUBSCRIPTIONS_PAUSED_AT_KEY : SUBSCRIPTIONS_RESUMED_AT_KEY,
        value: iso,
      },
    }),
  ])

  return getSubscriptionPauseState()
}
