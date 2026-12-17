import { NextRequest, NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import { prisma } from "@/lib/prisma"
import { ensureAdminTasksTableExists } from "@/lib/admin-tasks-service"

export const dynamic = "force-dynamic"

const VALID_STATUSES = new Set(["TODO", "IN_PROGRESS", "DONE"])
const VALID_PRIORITIES = new Set(["LOW", "MEDIUM", "HIGH"])

export async function GET() {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    await ensureAdminTasksTableExists()

    const tasks = await prisma.adminTask.findMany({
      orderBy: [{ createdAt: "desc" }],
    })

    return NextResponse.json({ success: true, data: tasks })
  } catch (error) {
    console.error("[Admin Tasks GET Error]:", error)
    return NextResponse.json(
      { success: false, error: "Failed to load tasks" },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    if (!(await isAdminAuthenticated())) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 })
    }

    await ensureAdminTasksTableExists()

    const body = await request.json().catch(() => ({}))
    const title = typeof body?.title === "string" ? body.title.trim() : ""
    const notes = typeof body?.notes === "string" && body.notes.trim() ? body.notes.trim() : null
    const rawStatus = typeof body?.status === "string" ? body.status.toUpperCase() : "TODO"
    const rawPriority = typeof body?.priority === "string" ? body.priority.toUpperCase() : "MEDIUM"
    const assignee =
      typeof body?.assignee === "string" && body.assignee.trim() ? body.assignee.trim() : null

    if (!title || title.length > 300) {
      return NextResponse.json(
        { success: false, error: "Task title is required (max 300 characters)." },
        { status: 400 }
      )
    }

    const status = VALID_STATUSES.has(rawStatus) ? rawStatus : "TODO"
    const priority = VALID_PRIORITIES.has(rawPriority) ? rawPriority : "MEDIUM"

    let dueDate: Date | null = null
    if (typeof body?.dueDate === "string" && body.dueDate.trim()) {
      const parsed = new Date(body.dueDate)
      if (!Number.isNaN(parsed.getTime())) {
        dueDate = parsed
      }
    }

    const now = new Date()
    const created = await prisma.adminTask.create({
      data: {
        title,
        notes,
        status,
        priority,
        assignee,
        dueDate,
        startedAt: status === "IN_PROGRESS" ? now : null,
        completedAt: status === "DONE" ? now : null,
      },
    })

    return NextResponse.json({ success: true, data: created }, { status: 201 })
  } catch (error) {
    console.error("[Admin Tasks POST Error]:", error)
    return NextResponse.json(
      { success: false, error: "Failed to create task" },
      { status: 500 }
    )
  }
}
