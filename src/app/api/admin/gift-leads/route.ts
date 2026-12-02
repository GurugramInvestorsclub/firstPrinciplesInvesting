import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import { prisma } from "@/lib/prisma"
import {
  ArticleGiftError,
  MAX_GIFT_REDEMPTIONS_PER_ARTICLE,
  ensureArticleGiftTablesExist,
  getGiftPeriodLimit,
  setGiftPeriodLimit,
} from "@/lib/article-gift-service"
import { getStartOfTodayKolkata } from "@/lib/utils"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    await ensureArticleGiftTablesExist()

    const { searchParams } = new URL(request.url)
    const query = (searchParams.get("q") || "").trim().toLowerCase()
    const slugFilter = (searchParams.get("slug") || "").trim()
    const daysFilter = (searchParams.get("days") || "").trim()

    let dateFrom: Date | undefined
    if (daysFilter === "today") {
      dateFrom = getStartOfTodayKolkata()
    } else if (daysFilter === "7" || daysFilter === "30") {
      const days = parseInt(daysFilter, 10)
      dateFrom = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
    }

    const where: Record<string, unknown> = {}
    if (slugFilter) {
      where.postSlug = slugFilter
    }
    if (dateFrom) {
      where.redeemedAt = { gte: dateFrom }
    }
    if (query) {
      where.OR = [
        { recipientEmail: { contains: query, mode: "insensitive" } },
        { recipientName: { contains: query, mode: "insensitive" } },
        { postSlug: { contains: query, mode: "insensitive" } },
        { giftLink: { postTitle: { contains: query, mode: "insensitive" } } },
        { giftLink: { creator: { email: { contains: query, mode: "insensitive" } } } },
        { giftLink: { creator: { name: { contains: query, mode: "insensitive" } } } },
      ]
    }

    const [redemptions, allLinks, periodLimit] = await Promise.all([
      prisma.articleGiftRedemption.findMany({
        where,
        include: {
          giftLink: {
            select: {
              id: true,
              postSlug: true,
              postTitle: true,
              planKey: true,
              monthKey: true,
              maxRedemptions: true,
              redemptionCount: true,
              expiresAt: true,
              isRevoked: true,
              createdAt: true,
              creator: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
            },
          },
        },
        orderBy: { redeemedAt: "desc" },
        take: 500,
      }),
      prisma.articleGiftLink.findMany({
        select: {
          id: true,
          postSlug: true,
          postTitle: true,
          isRevoked: true,
          expiresAt: true,
        },
      }),
      getGiftPeriodLimit(),
    ])

    const uniqueEmails = new Set(redemptions.map((r) => r.recipientEmail.toLowerCase())).size
    const nowMs = Date.now()
    const activeGiftLinks = allLinks.filter(
      (l) => !l.isRevoked && l.expiresAt.getTime() > nowMs
    ).length

    const slugTitles: Record<string, string> = {}
    for (const l of allLinks) {
      if (!slugTitles[l.postSlug]) {
        slugTitles[l.postSlug] = l.postTitle
      }
    }

    return NextResponse.json({
      success: true,
      data: redemptions,
      settings: {
        periodLimit,
        maxReadersPerArticle: MAX_GIFT_REDEMPTIONS_PER_ARTICLE,
      },
      stats: {
        totalRedemptions: redemptions.length,
        uniqueEmails,
        totalGiftLinks: allLinks.length,
        activeGiftLinks,
        availableSlugs: Object.keys(slugTitles),
        slugTitles,
      },
    })
  } catch (error) {
    console.error("[Admin Gift Leads GET Error]:", error)
    return NextResponse.json(
      { success: false, error: "Failed to fetch gift leads" },
      { status: 500 }
    )
  }
}

export async function PATCH(request: NextRequest) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    await ensureArticleGiftTablesExist()

    const body = await request.json().catch(() => ({}))
    const giftLinkId = typeof body?.giftLinkId === "string" ? body.giftLinkId.trim() : ""
    const isRevoked = Boolean(body?.isRevoked)

    if (!giftLinkId) {
      return NextResponse.json({ success: false, error: "giftLinkId is required" }, { status: 400 })
    }

    const updated = await prisma.articleGiftLink.update({
      where: { id: giftLinkId },
      data: { isRevoked },
      select: { id: true, isRevoked: true },
    })

    return NextResponse.json({ success: true, data: updated })
  } catch (error) {
    console.error("[Admin Gift Leads PATCH Error]:", error)
    return NextResponse.json(
      { success: false, error: "Failed to update gift link" },
      { status: 500 }
    )
  }
}

export async function PUT(request: NextRequest) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    const periodLimit = Number(body?.periodLimit ?? body?.monthlyLimit)

    const savedLimit = await setGiftPeriodLimit(periodLimit)

    return NextResponse.json({
      success: true,
      data: { periodLimit: savedLimit },
    })
  } catch (error) {
    if (error instanceof ArticleGiftError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status })
    }
    console.error("[Admin Gift Leads PUT Error]:", error)
    return NextResponse.json(
      { success: false, error: "Failed to update gift limit" },
      { status: 500 }
    )
  }
}
