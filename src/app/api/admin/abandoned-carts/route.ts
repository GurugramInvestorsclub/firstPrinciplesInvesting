import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import {
  getAbandonedCartDashboardData,
  runAbandonedCartRecoverySweep,
} from "@/lib/abandoned-cart-service"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    const data = await getAbandonedCartDashboardData()
    return NextResponse.json({ success: true, data })
  } catch (error) {
    console.error("[Admin Abandoned Carts GET Error]:", error)
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to load abandoned carts",
      },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    let graceMinutes: number | undefined
    let lookbackDays: number | undefined
    try {
      const body = await request.json()
      if (typeof body?.graceMinutes === "number") graceMinutes = body.graceMinutes
      if (typeof body?.lookbackDays === "number") lookbackDays = body.lookbackDays
    } catch {
      // Optional JSON body
    }

    const sweepResult = await runAbandonedCartRecoverySweep({
      graceMinutes,
      lookbackDays,
    })

    const dashboardData = await getAbandonedCartDashboardData()

    return NextResponse.json({
      success: true,
      sweepResult,
      data: dashboardData,
    })
  } catch (error) {
    console.error("[Admin Abandoned Carts POST Error]:", error)
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Failed to run abandoned cart sweep",
      },
      { status: 500 }
    )
  }
}
