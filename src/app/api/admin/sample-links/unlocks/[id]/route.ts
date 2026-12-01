import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import { prisma } from "@/lib/prisma"

export const dynamic = "force-dynamic"

export async function DELETE(
    _req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    if (!(await isAdminAuthenticated())) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const { id } = await context.params
    try {
        await prisma.sampleUnlock.delete({
            where: { id },
        })
        return NextResponse.json({ ok: true })
    } catch (err) {
        console.error("[Admin SampleUnlocks DELETE] Error:", err)
        return NextResponse.json({ error: "Failed to delete unlock record." }, { status: 500 })
    }
}
