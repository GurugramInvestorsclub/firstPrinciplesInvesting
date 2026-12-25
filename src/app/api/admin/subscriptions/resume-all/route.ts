import { isAdminAuthenticated } from "@/lib/admin-auth"
import {
  mapInsightsSubscriptionApiError,
  resumeAllSubscriptionsForAdmin,
} from "@/lib/insights-subscription-service"
import { revalidatePath } from "next/cache"
import { NextRequest, NextResponse } from "next/server"

export const runtime = "nodejs"
export const maxDuration = 60

export async function POST(request: NextRequest) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json(
        { success: false, code: "UNAUTHORIZED", message: "Unauthorized" },
        { status: 401 }
      )
    }

    const body = await request.json().catch(() => ({}))
    const extendManualGrants = body?.extendManualGrants !== false

    const result = await resumeAllSubscriptionsForAdmin({ extendManualGrants })
    revalidatePath("/", "layout")

    return NextResponse.json({
      success: true,
      data: result,
    })
  } catch (error) {
    const mapped = mapInsightsSubscriptionApiError(error)
    return NextResponse.json(
      { success: false, code: mapped.code, message: mapped.message },
      { status: mapped.status }
    )
  }
}
