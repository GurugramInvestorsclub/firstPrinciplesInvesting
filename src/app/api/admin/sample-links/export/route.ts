import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import { buildCampaignReport } from "@/lib/sample-access/attribution"

export const dynamic = "force-dynamic"

function csvEscape(val: string | number | null | undefined): string {
    const str = val === null || val === undefined ? "" : String(val)
    if (/[",\n\r]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`
    }
    return str
}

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

    const header = [
        "Campaign",
        "Article",
        "Email",
        "Phone",
        "Unlocked At",
        "Access Expires At",
        "Matched User ID",
        "Matched User Email",
        "Converted At",
        "Revenue (INR)",
    ].join(",")

    const rows = report.unlocks.map((u) =>
        [
            csvEscape(report.campaign),
            csvEscape(report.postSlug),
            csvEscape(u.email),
            csvEscape(u.phone),
            csvEscape(u.unlockedAt),
            csvEscape(u.accessExpiresAt),
            csvEscape(u.matchedUserId),
            csvEscape(u.matchedUserEmail),
            csvEscape(u.convertedAt),
            csvEscape(u.revenueInr),
        ].join(",")
    )

    const csv = [header, ...rows].join("\n")
    const safeFilename = campaign.replace(/[^a-zA-Z0-9_-]/g, "_")

    return new NextResponse(csv, {
        status: 200,
        headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="sample-unlocks-${safeFilename}.csv"`,
        },
    })
}
