import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import { retryAbandonedCartAction } from "@/lib/abandoned-cart-service"

export const dynamic = "force-dynamic"

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const { id } = await params
    const body = await request.json()
    const action = body?.action

    if (action !== "send_email" && action !== "remove_brevo") {
      return NextResponse.json(
        { success: false, error: "Invalid action. Expected 'send_email' or 'remove_brevo'." },
        { status: 400 }
      )
    }

    const result = await retryAbandonedCartAction(id, action)
    return NextResponse.json(result, { status: result.success ? 200 : 400 })
  } catch (error) {
    console.error("[Admin Abandoned Cart Retry Error]:", error)
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Retry action failed",
      },
      { status: 500 }
    )
  }
}
