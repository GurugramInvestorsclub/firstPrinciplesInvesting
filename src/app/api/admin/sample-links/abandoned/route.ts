import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import { findAbandonedCheckoutUsers } from "@/lib/sample-access/abandoned"

export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
    if (!(await isAdminAuthenticated())) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const fromRaw = searchParams.get("from")
    const toRaw = searchParams.get("to")
    const postSlug = searchParams.get("postSlug")?.trim() || undefined

    const from = fromRaw ? new Date(fromRaw) : undefined
    const to = toRaw ? new Date(toRaw) : undefined

    const users = await findAbandonedCheckoutUsers({
        from: from && !isNaN(from.getTime()) ? from : undefined,
        to: to && !isNaN(to.getTime()) ? to : undefined,
        postSlug,
    })

    return NextResponse.json({ users })
}
