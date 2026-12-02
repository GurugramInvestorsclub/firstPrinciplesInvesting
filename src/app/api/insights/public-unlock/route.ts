import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { consumeRateLimit, getClientIp } from "@/lib/rate-limit"
import { isDisposableDomain, normalizeEmail } from "@/lib/sample-access/email"
import { addLeadToBrevoList } from "@/lib/brevo-crm-service"
import {
  getPublicLeadGateStatus,
  isValidPostSlug,
  PUBLIC_LEAD_GATE_COOKIE_NAME,
  signPublicLeadGateCookie,
} from "@/lib/public-lead-gate"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request.headers)
    const rateCheck = await consumeRateLimit({
      scope: "public_article_unlock",
      identifier: ip,
      maxRequests: 20,
      windowSeconds: 15 * 60,
    })

    if (!rateCheck.allowed) {
      return NextResponse.json(
        { success: false, error: "Too many requests. Please try again in a few minutes." },
        { status: 429 }
      )
    }

    const body = await request.json().catch(() => ({}))

    // Honeypot bot check
    if (typeof body?.website === "string" && body.website.trim().length > 0) {
      return NextResponse.json({ success: false, error: "Invalid submission" }, { status: 400 })
    }

    const rawSlug = typeof body?.slug === "string" ? body.slug.trim().toLowerCase() : ""
    const rawName = typeof body?.name === "string" ? body.name.trim() : ""
    const rawEmail = typeof body?.email === "string" ? body.email : ""
    const title = typeof body?.title === "string" ? body.title.trim() : ""

    if (!isValidPostSlug(rawSlug)) {
      return NextResponse.json({ success: false, error: "Invalid article identifier." }, { status: 400 })
    }

    if (!rawName || rawName.length < 2 || rawName.length > 120) {
      return NextResponse.json({ success: false, error: "Please enter your full name." }, { status: 400 })
    }

    const email = normalizeEmail(rawEmail)
    if (!email) {
      return NextResponse.json({ success: false, error: "Please enter a valid email address." }, { status: 400 })
    }

    if (isDisposableDomain(email)) {
      return NextResponse.json(
        { success: false, error: "Please use a valid personal or work email address." },
        { status: 400 }
      )
    }

    // Verify 24-hour free access is currently active for this article
    const gateStatus = await getPublicLeadGateStatus(rawSlug)
    if (!gateStatus.active || !gateStatus.expiresAt) {
      return NextResponse.json(
        { success: false, error: "The 24-hour free access window for this article has ended." },
        { status: 403 }
      )
    }

    const leadSlug = `free-read:${rawSlug}`

    // Persist lead into LeadMagnetSubmission so it appears in /admin/leads
    await prisma.leadMagnetSubmission.upsert({
      where: {
        email_slug: {
          email,
          slug: leadSlug,
        },
      },
      update: {
        name: rawName,
        source: "24h_free_access",
      },
      create: {
        name: rawName,
        email,
        slug: leadSlug,
        source: "24h_free_access",
      },
    })

    // Sync contact to Brevo CRM Leads list (non-blocking)
    addLeadToBrevoList({
      name: rawName,
      email,
      slug: leadSlug,
      submittedAt: new Date(),
    }).catch((err) => {
      console.warn("[PublicUnlock] Brevo lead sync warning (non-fatal):", err)
    })

    const signedCookie = signPublicLeadGateCookie({
      slug: rawSlug,
      expiresAt: gateStatus.expiresAt,
    })

    if (!signedCookie) {
      return NextResponse.json(
        { success: false, error: "Unable to issue access session. Please try again." },
        { status: 500 }
      )
    }

    const expiresDate = new Date(gateStatus.expiresAt)
    const response = NextResponse.json({
      success: true,
      expiresAt: gateStatus.expiresAt,
    })

    response.cookies.set(PUBLIC_LEAD_GATE_COOKIE_NAME, signedCookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/insights",
      expires: expiresDate,
    })

    return response
  } catch (error) {
    console.error("[PublicUnlock POST Error]:", error)
    return NextResponse.json(
      { success: false, error: "Something went wrong. Please try again." },
      { status: 500 }
    )
  }
}
