import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import {
  disablePublicLeadGate,
  enablePublicLeadGate,
  isValidPostSlug,
} from "@/lib/public-lead-gate"

export const dynamic = "force-dynamic"

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const { slug } = await params
    const normalizedSlug = decodeURIComponent(slug).trim().toLowerCase()
    if (!isValidPostSlug(normalizedSlug)) {
      return NextResponse.json({ success: false, error: "Invalid article slug" }, { status: 400 })
    }

    let hours = 24
    try {
      const body = await request.json()
      if (typeof body?.hours === "number" && body.hours >= 1 && body.hours <= 168) {
        hours = body.hours
      }
    } catch {
      // Optional JSON body
    }

    const expiresAt = await enablePublicLeadGate(normalizedSlug, hours)

    return NextResponse.json({
      success: true,
      slug: normalizedSlug,
      expiresAt,
    })
  } catch (error) {
    console.error("[Admin PublicGate POST Error]:", error)
    return NextResponse.json(
      { success: false, error: "Failed to enable 24h free access" },
      { status: 500 }
    )
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const { slug } = await params
    const normalizedSlug = decodeURIComponent(slug).trim().toLowerCase()
    if (!isValidPostSlug(normalizedSlug)) {
      return NextResponse.json({ success: false, error: "Invalid article slug" }, { status: 400 })
    }

    await disablePublicLeadGate(normalizedSlug)

    return NextResponse.json({
      success: true,
      slug: normalizedSlug,
    })
  } catch (error) {
    console.error("[Admin PublicGate DELETE Error]:", error)
    return NextResponse.json(
      { success: false, error: "Failed to disable 24h free access" },
      { status: 500 }
    )
  }
}
