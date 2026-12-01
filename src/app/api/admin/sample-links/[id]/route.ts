import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import { updateSampleLinkStatus } from "@/lib/sample-access/links"

export const dynamic = "force-dynamic"

export async function PATCH(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    if (!(await isAdminAuthenticated())) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { id } = await context.params
    const body = await req.json().catch(() => ({}))
    const action = body.action

    if (action !== "revoke" && action !== "pause" && action !== "resume") {
        return NextResponse.json(
            { error: "Invalid action. Expected revoke, pause, or resume." },
            { status: 400 }
        )
    }

    try {
        const updated = await updateSampleLinkStatus(id, action)
        return NextResponse.json({
            ok: true,
            link: {
                id: updated.id,
                pausedAt: updated.pausedAt,
                revokedAt: updated.revokedAt,
            },
        })
    } catch (err) {
        console.error("[Admin SampleLinks PATCH] Error:", err)
        return NextResponse.json({ error: "Failed to update link." }, { status: 500 })
    }
}
