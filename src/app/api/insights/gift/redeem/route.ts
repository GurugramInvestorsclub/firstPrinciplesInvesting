import { NextRequest, NextResponse } from "next/server"
import {
  ArticleGiftError,
  GIFT_ACCESS_COOKIE_NAME,
  redeemArticleGiftToken,
} from "@/lib/article-gift-service"
import { trackServerEvent } from "@/lib/analytics/server"

export const dynamic = "force-dynamic"

// Lightweight in-memory rate limiter per IP to prevent token probing or email spam
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000 // 10 minutes
const RATE_LIMIT_MAX_ATTEMPTS = 20
const ipAttemptMap = new Map<string, { count: number; resetAt: number }>()

function checkRateLimit(ip: string): boolean {
  const now = Date.now()
  const entry = ipAttemptMap.get(ip)
  if (!entry || entry.resetAt <= now) {
    ipAttemptMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS })
    return true
  }
  if (entry.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    return false
  }
  entry.count += 1
  return true
}

function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for")
  if (forwarded) {
    return forwarded.split(",")[0].trim()
  }
  return request.headers.get("x-real-ip") || "unknown"
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request)
    if (!checkRateLimit(ip)) {
      return NextResponse.json(
        { success: false, code: "RATE_LIMITED", error: "Too many attempts. Please try again in a few minutes." },
        { status: 429 }
      )
    }

    const body = await request.json().catch(() => ({}))
    const token = typeof body?.token === "string" ? body.token.trim() : ""
    const postSlug = typeof body?.slug === "string" ? body.slug.trim() : ""
    const email = typeof body?.email === "string" ? body.email : ""
    const name = typeof body?.name === "string" ? body.name : null
    const userAgent = request.headers.get("user-agent") || null

    const result = await redeemArticleGiftToken({
      token,
      postSlug,
      recipientEmail: email,
      recipientName: name,
      ip,
      userAgent,
    })

    trackServerEvent({
      distinctId: email.trim().toLowerCase(),
      event: "article_gift_redeemed" as never,
      properties: {
        post_slug: postSlug,
        slots_remaining: result.slotsRemaining,
      } as never,
    }).catch(() => {})

    const response = NextResponse.json({
      success: true,
      data: {
        granted: true,
        creatorFirstName: result.creatorFirstName,
        slotsRemaining: result.slotsRemaining,
      },
    })

    // Set HttpOnly signed cookie scoped specifically to this article's path
    response.cookies.set(GIFT_ACCESS_COOKIE_NAME, result.signedCookieValue, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: `/insights/${postSlug}`,
      expires: result.expiresAt,
    })

    return response
  } catch (error) {
    if (error instanceof ArticleGiftError) {
      return NextResponse.json(
        { success: false, code: error.code, error: error.message },
        { status: error.status }
      )
    }
    console.error("[Insights Gift Redeem POST Error]:", error)
    return NextResponse.json(
      { success: false, error: "Failed to unlock gifted article" },
      { status: 500 }
    )
  }
}
