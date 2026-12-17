-- CreateTable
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

-- CreateIndex
CREATE INDEX IF NOT EXISTS "admin_tasks_status_idx" ON "admin_tasks"("status");
CREATE INDEX IF NOT EXISTS "admin_tasks_completed_at_idx" ON "admin_tasks"("completed_at");
CREATE INDEX IF NOT EXISTS "admin_tasks_due_date_idx" ON "admin_tasks"("due_date");
