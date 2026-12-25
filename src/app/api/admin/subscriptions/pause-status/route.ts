import { isAdminAuthenticated } from "@/lib/admin-auth"
import {
  getAdminSubscriptionPauseOverview,
  mapInsightsSubscriptionApiError,
} from "@/lib/insights-subscription-service"
import { NextResponse } from "next/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json(
        { success: false, code: "UNAUTHORIZED", message: "Unauthorized" },
        { status: 401 }
      )
    }

    const overview = await getAdminSubscriptionPauseOverview()
    return NextResponse.json({
      success: true,
      data: overview,
    })
  } catch (error) {
    const mapped = mapInsightsSubscriptionApiError(error)
    return NextResponse.json(
      { success: false, code: mapped.code, message: mapped.message },
      { status: mapped.status }
    )
  }
}
