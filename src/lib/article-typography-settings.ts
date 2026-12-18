import { prisma } from "@/lib/prisma"

export const DEFAULT_PARAGRAPH_SPACING_PX = 10
export const MIN_PARAGRAPH_SPACING_PX = 4
export const MAX_PARAGRAPH_SPACING_PX = 40
export const ARTICLE_PARAGRAPH_SPACING_SETTING_KEY = "article_paragraph_spacing_px"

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
    console.error("[ArticleTypographySettings] Error ensuring app_settings table exists:", err)
  }
}

export function clampParagraphSpacingPx(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PARAGRAPH_SPACING_PX
  return Math.min(MAX_PARAGRAPH_SPACING_PX, Math.max(MIN_PARAGRAPH_SPACING_PX, Math.round(value)))
}

/**
 * Reads the global article paragraph spacing in pixels (default: 10px, range: 4-40px).
 */
export async function getArticleParagraphSpacingPx(): Promise<number> {
  await ensureAppSettingsTableExists()
  try {
    const setting = await prisma.appSetting.findUnique({
      where: { key: ARTICLE_PARAGRAPH_SPACING_SETTING_KEY },
      select: { value: true },
    })
    const parsed = setting ? parseInt(setting.value, 10) : NaN
    if (
      Number.isInteger(parsed) &&
      parsed >= MIN_PARAGRAPH_SPACING_PX &&
      parsed <= MAX_PARAGRAPH_SPACING_PX
    ) {
      return parsed
    }
  } catch {
    // Graceful fallback to default
  }
  return DEFAULT_PARAGRAPH_SPACING_PX
}

/**
 * Persists the global article paragraph spacing in pixels (4-40px).
 */
export async function setArticleParagraphSpacingPx(px: number): Promise<number> {
  if (
    !Number.isInteger(px) ||
    px < MIN_PARAGRAPH_SPACING_PX ||
    px > MAX_PARAGRAPH_SPACING_PX
  ) {
    throw new Error(
      `Paragraph spacing must be a whole number between ${MIN_PARAGRAPH_SPACING_PX} and ${MAX_PARAGRAPH_SPACING_PX} pixels.`
    )
  }

  await ensureAppSettingsTableExists()
  await prisma.appSetting.upsert({
    where: { key: ARTICLE_PARAGRAPH_SPACING_SETTING_KEY },
    update: { value: String(px) },
    create: { key: ARTICLE_PARAGRAPH_SPACING_SETTING_KEY, value: String(px) },
  })
  return px
}
