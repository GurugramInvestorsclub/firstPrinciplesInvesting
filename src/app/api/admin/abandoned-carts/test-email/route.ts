import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import { sendAbandonedCartRecoveryEmail } from "@/lib/abandoned-cart-email"

export const dynamic = "force-dynamic"

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function POST(request: NextRequest) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const body = await request.json().catch(() => null)
    const rawEmail = typeof body?.email === "string" ? body.email.trim().toLowerCase() : ""
    const rawName = typeof body?.name === "string" ? body.name.trim() : null

    if (!rawEmail || !EMAIL_REGEX.test(rawEmail)) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid recipient email address." },
        { status: 400 }
      )
    }

    const result = await sendAbandonedCartRecoveryEmail({
      email: rawEmail,
      name: rawName || null,
    })

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error || "Failed to send test email." },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      provider: result.provider,
      message: `Test email sent to ${rawEmail}${result.provider ? ` via ${result.provider}` : ""}.`,
    })
  } catch (error) {
    console.error("[Admin Abandoned Carts Test Email Error]:", error)
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to send test email",
      },
      { status: 500 }
    )
  }
}
