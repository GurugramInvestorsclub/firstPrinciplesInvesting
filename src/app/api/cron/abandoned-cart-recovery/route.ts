import { NextResponse } from "next/server"
import { runAbandonedCartRecoverySweep } from "@/lib/abandoned-cart-service"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get("Authorization")
    const cronSecret = process.env.CRON_SECRET

    if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const result = await runAbandonedCartRecoverySweep()

    return NextResponse.json({
      success: true,
      data: result,
    })
  } catch (error) {
    console.error("[Cron Abandoned Cart Recovery Error]:", error)
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Internal Server Error",
      },
      { status: 500 }
    )
  }
}
