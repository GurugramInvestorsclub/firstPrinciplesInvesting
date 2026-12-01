import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import { buildCampaignReport } from "@/lib/sample-access/attribution"

export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
    if (!(await isAdminAuthenticated())) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const campaign = new URL(req.url).searchParams.get("campaign")?.trim()
    if (!campaign) {
        return NextResponse.json({ error: "campaign query parameter is required" }, { status: 400 })
    }

    const report = await buildCampaignReport(campaign)
    if (!report) {
        return NextResponse.json({ error: "Campaign not found" }, { status: 404 })
    }

    return NextResponse.json({ report })
}
