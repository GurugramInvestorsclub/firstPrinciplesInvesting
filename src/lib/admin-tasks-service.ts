import { prisma } from "@/lib/prisma"

export type AdminTaskStatus = "TODO" | "IN_PROGRESS" | "DONE"
export type AdminTaskPriority = "LOW" | "MEDIUM" | "HIGH"

export interface WeeklyReportTaskItem {
  id: string
  title: string
  priority: string
  assignee: string | null
  dueDate: string | null
  completedAt: string | null
  createdAt: string
}

export interface WeeklyReportTaskSummary {
  todoCount: number
  inProgressCount: number
  completedThisWeekCount: number
  todo: WeeklyReportTaskItem[]
  inProgress: WeeklyReportTaskItem[]
  completedThisWeek: WeeklyReportTaskItem[]
}

let tableInitialized = false

/**
 * Self-healing DDL check: creates admin_tasks table & indexes if missing.
 */
export async function ensureAdminTasksTableExists(): Promise<void> {
  if (tableInitialized) return
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "admin_tasks" (
        "id" TEXT NOT NULL,
        "title" TEXT NOT NULL,
        "notes" TEXT,
        "status" TEXT NOT NULL DEFAULT 'TODO',
        "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
        "assignee" TEXT,
        "due_date" TIMESTAMP(3),
        "started_at" TIMESTAMP(3),
        "completed_at" TIMESTAMP(3),
        "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "admin_tasks_pkey" PRIMARY KEY ("id")
      );
    `)
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "admin_tasks_status_idx" ON "admin_tasks"("status");`
    )
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "admin_tasks_completed_at_idx" ON "admin_tasks"("completed_at");`
    )
    await prisma.$executeRawUnsafe(
      `CREATE INDEX IF NOT EXISTS "admin_tasks_due_date_idx" ON "admin_tasks"("due_date");`
    )
    tableInitialized = true
  } catch (err) {
    console.warn("[AdminTasksService] Table check warning:", err)
  }
}

function serializeTaskItem(t: {
  id: string
  title: string
  priority: string
  assignee: string | null
  dueDate: Date | null
  completedAt: Date | null
  createdAt: Date
}): WeeklyReportTaskItem {
  return {
    id: t.id,
    title: t.title,
    priority: t.priority,
    assignee: t.assignee,
    dueDate: t.dueDate ? t.dueDate.toISOString() : null,
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
    createdAt: t.createdAt.toISOString(),
  }
}

/**
 * Fetches tasks for the Weekly Report:
 * - All open TODO tasks
 * - All active IN_PROGRESS tasks
 * - ONLY DONE tasks completed within [start, end] (never historical clutter)
 */
export async function getTasksForWeeklyReport(
  start: Date,
  end: Date
): Promise<WeeklyReportTaskSummary> {
  await ensureAdminTasksTableExists()

  const [todoTasks, inProgressTasks, completedThisWeekTasks] = await Promise.all([
    prisma.adminTask.findMany({
      where: { status: "TODO" },
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
    }),
    prisma.adminTask.findMany({
      where: { status: "IN_PROGRESS" },
      orderBy: [{ dueDate: "asc" }, { startedAt: "desc" }, { createdAt: "desc" }],
    }),
    prisma.adminTask.findMany({
      where: {
        status: "DONE",
        completedAt: {
          gte: start,
          lte: end,
        },
      },
      orderBy: { completedAt: "desc" },
    }),
  ])

  return {
    todoCount: todoTasks.length,
    inProgressCount: inProgressTasks.length,
    completedThisWeekCount: completedThisWeekTasks.length,
    todo: todoTasks.map(serializeTaskItem),
    inProgress: inProgressTasks.map(serializeTaskItem),
    completedThisWeek: completedThisWeekTasks.map(serializeTaskItem),
  }
}
