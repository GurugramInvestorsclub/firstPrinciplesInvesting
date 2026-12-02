import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"
import { client } from "@/lib/sanity.client"
import { singlePostQuery } from "@/lib/sanity.queries"
import { Post } from "@/lib/types"
import {
  ArticleGiftError,
  createOrGetArticleGiftLink,
  getArticleGiftUnlockInfo,
  getGiftLinkStatusForArticle,
  isValidSlug,
} from "@/lib/article-gift-service"
import { trackServerEvent } from "@/lib/analytics/server"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const slug = searchParams.get("slug") || ""
    if (!isValidSlug(slug)) {
      return NextResponse.json({ success: false, error: "Invalid article slug" }, { status: 400 })
    }

    const status = await getGiftLinkStatusForArticle(session.user.id, slug)
    return NextResponse.json({ success: true, data: status })
  } catch (error) {
    if (error instanceof ArticleGiftError) {
      return NextResponse.json({ success: false, code: error.code, error: error.message }, { status: error.status })
    }
    console.error("[Insights Gift GET Error]:", error)
    return NextResponse.json({ success: false, error: "Failed to check gift status" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Please sign in to gift articles" }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    const slug = typeof body?.slug === "string" ? body.slug.trim() : ""

    if (!isValidSlug(slug)) {
      return NextResponse.json({ success: false, error: "Invalid article slug" }, { status: 400 })
    }

    // Verify the post actually exists in Sanity and is a subscriber-only article
    const post = await client.fetch<Post | null>(singlePostQuery, { slug }, { next: { revalidate: 60 } })
    if (!post || post.approvalStatus === "pending") {
      return NextResponse.json({ success: false, error: "Article not found" }, { status: 404 })
    }
    if (post.access !== "subscriber") {
      return NextResponse.json(
        { success: false, error: "Only subscriber-only articles require a gift link" },
        { status: 400 }
      )
    }

    const unlockInfo = getArticleGiftUnlockInfo(post.publishedAt)
    if (!unlockInfo.canShare) {
      const unlockLabel = unlockInfo.unlocksAt
        ? new Date(unlockInfo.unlocksAt).toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
            timeZone: "Asia/Kolkata",
          })
        : `in ${unlockInfo.daysRemaining} day(s)`
      return NextResponse.json(
        {
          success: false,
          code: "SHARE_LOCKED_WINDOW",
          error: `Sharing unlocks 5 days after publication (available ${unlockLabel}).`,
          unlocksAt: unlockInfo.unlocksAt,
          daysRemaining: unlockInfo.daysRemaining,
        },
        { status: 403 }
      )
    }

    const result = await createOrGetArticleGiftLink({
      userId: session.user.id,
      postSlug: slug,
      postTitle: post.title,
    })

    trackServerEvent({
      distinctId: session.user.id,
      event: "article_gift_created" as never,
      properties: {
        post_slug: slug,
        period_used: result.periodUsed,
      } as never,
    }).catch(() => {})

    return NextResponse.json({ success: true, data: result })
  } catch (error) {
    if (error instanceof ArticleGiftError) {
      return NextResponse.json({ success: false, code: error.code, error: error.message }, { status: error.status })
    }
    console.error("[Insights Gift POST Error]:", error)
    return NextResponse.json({ success: false, error: "Failed to create gift link" }, { status: 500 })
  }
}
