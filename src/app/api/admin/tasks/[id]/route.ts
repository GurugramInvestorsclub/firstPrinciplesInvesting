import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import { prisma } from "@/lib/prisma"
import { ensureAdminTasksTableExists } from "@/lib/admin-tasks-service"

export const dynamic = "force-dynamic"

const VALID_STATUSES = new Set(["TODO", "IN_PROGRESS", "DONE"])
const VALID_PRIORITIES = new Set(["LOW", "MEDIUM", "HIGH"])

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    await ensureAdminTasksTableExists()

    const { id } = await params
    const existing = await prisma.adminTask.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ success: false, error: "Task not found" }, { status: 404 })
    }

    const body = await request.json().catch(() => ({}))
    const updateData: Record<string, unknown> = {}

    if (typeof body?.title === "string") {
      const trimmed = body.title.trim()
      if (!trimmed || trimmed.length > 300) {
        return NextResponse.json({ success: false, error: "Invalid task title" }, { status: 400 })
      }
      updateData.title = trimmed
    }

    if (body?.notes !== undefined) {
      updateData.notes =
        typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null
    }

    if (body?.assignee !== undefined) {
      updateData.assignee =
        typeof body.assignee === "string" && body.assignee.trim() ? body.assignee.trim() : null
    }

    if (body?.dueDate !== undefined) {
      if (!body.dueDate) {
        updateData.dueDate = null
      } else if (typeof body.dueDate === "string") {
        const parsed = new Date(body.dueDate)
        if (!Number.isNaN(parsed.getTime())) {
          updateData.dueDate = parsed
        }
      }
    }

    if (typeof body?.priority === "string") {
      const p = body.priority.toUpperCase()
      if (VALID_PRIORITIES.has(p)) {
        updateData.priority = p
      }
    }

    if (typeof body?.status === "string") {
      const nextStatus = body.status.toUpperCase()
      if (!VALID_STATUSES.has(nextStatus)) {
        return NextResponse.json({ success: false, error: "Invalid task status" }, { status: 400 })
      }
      updateData.status = nextStatus

      const now = new Date()
      if (nextStatus === "IN_PROGRESS") {
        if (!existing.startedAt) updateData.startedAt = now
        updateData.completedAt = null
      } else if (nextStatus === "DONE") {
        updateData.completedAt = now
      } else if (nextStatus === "TODO") {
        updateData.completedAt = null
      }
    }

    const updated = await prisma.adminTask.update({
      where: { id },
      data: updateData,
    })

    return NextResponse.json({ success: true, data: updated })
  } catch (error) {
    console.error("[Admin Tasks PATCH Error]:", error)
    return NextResponse.json(
      { success: false, error: "Failed to update task" },
      { status: 500 }
    )
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    await ensureAdminTasksTableExists()

    const { id } = await params
    await prisma.adminTask.delete({ where: { id } })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("[Admin Tasks DELETE Error]:", error)
    return NextResponse.json(
      { success: false, error: "Failed to delete task" },
      { status: 500 }
    )
  }
}
