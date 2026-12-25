import { isAdminAuthenticated } from "@/lib/admin-auth"
import {
  mapInsightsSubscriptionApiError,
  pauseAllSubscriptionsForAdmin,
} from "@/lib/insights-subscription-service"
import { revalidatePath } from "next/cache"
import { NextResponse } from "next/server"

export const runtime = "nodejs"
export const maxDuration = 60

export async function POST() {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json(
        { success: false, code: "UNAUTHORIZED", message: "Unauthorized" },
        { status: 401 }
      )
    }

    const result = await pauseAllSubscriptionsForAdmin()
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
