"use client"

import React, { useState, useEffect, useCallback, useMemo } from "react"
import {
  CheckSquare,
  Plus,
  Clock,
  CheckCircle2,
  Play,
  RotateCcw,
  Trash2,
  Calendar,
  User,
  Edit3,
  AlertCircle,
  Loader2,
  ListTodo,
  Sparkles,
  X,
} from "lucide-react"

type TaskStatus = "TODO" | "IN_PROGRESS" | "DONE"
type TaskPriority = "LOW" | "MEDIUM" | "HIGH"

interface AdminTaskItem {
  id: string
  title: string
  notes: string | null
  status: TaskStatus
  priority: TaskPriority
  assignee: string | null
  dueDate: string | null
  startedAt: string | null
  completedAt: string | null
  createdAt: string
}

const cardStyle: React.CSSProperties = {
  background: "rgba(255, 255, 255, 0.03)",
  border: "1px solid rgba(255, 255, 255, 0.08)",
  borderRadius: "12px",
  padding: "18px",
}

export default function AdminTasksPage() {
  const [tasks, setTasks] = useState<AdminTaskItem[]>([])
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null)
  const [doneFilter, setDoneFilter] = useState<"THIS_WEEK" | "ALL">("THIS_WEEK")
  const [assigneeFilter, setAssigneeFilter] = useState<string>("ALL")
  const [notification, setNotification] = useState<{ message: string; type: "success" | "error" } | null>(null)

  // Quick-add form
  const [title, setTitle] = useState("")
  const [notes, setNotes] = useState("")
  const [priority, setPriority] = useState<TaskPriority>("MEDIUM")
  const [assignee, setAssignee] = useState("")
  const [dueDate, setDueDate] = useState("")
  const [initialStatus, setInitialStatus] = useState<"TODO" | "IN_PROGRESS">("TODO")

  // Edit modal
  const [editingTask, setEditingTask] = useState<AdminTaskItem | null>(null)
  const [editTitle, setEditTitle] = useState("")
  const [editNotes, setEditNotes] = useState("")
  const [editPriority, setEditPriority] = useState<TaskPriority>("MEDIUM")
  const [editAssignee, setEditAssignee] = useState("")
  const [editDueDate, setEditDueDate] = useState("")

  const showNotification = (message: string, type: "success" | "error" = "success") => {
    setNotification({ message, type })
    setTimeout(() => setNotification(null), 3500)
  }

  const fetchTasks = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/admin/tasks")
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load tasks")
      }
      setTasks(json.data || [])
    } catch (err) {
      showNotification(err instanceof Error ? err.message : "Failed to load tasks", "error")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchTasks()
  }, [fetchTasks])

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return

    setSubmitting(true)
    try {
      const res = await fetch("/api/admin/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          notes: notes.trim() || null,
          priority,
          assignee: assignee.trim() || null,
          dueDate: dueDate || null,
          status: initialStatus,
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to add task")
      }
      setTasks((prev) => [json.data, ...prev])
      setTitle("")
      setNotes("")
      setDueDate("")
      showNotification("Task added!")
    } catch (err) {
      showNotification(err instanceof Error ? err.message : "Failed to add task", "error")
    } finally {
      setSubmitting(false)
    }
  }

  const handleMoveStatus = async (task: AdminTaskItem, nextStatus: TaskStatus) => {
    setBusyTaskId(task.id)
    try {
      const res = await fetch(`/api/admin/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to update status")
      }
      setTasks((prev) => prev.map((t) => (t.id === task.id ? json.data : t)))
    } catch (err) {
      showNotification(err instanceof Error ? err.message : "Failed to update status", "error")
    } finally {
      setBusyTaskId(null)
    }
  }

  const handleDeleteTask = async (task: AdminTaskItem) => {
    if (!confirm(`Delete task "${task.title}"?`)) return
    setBusyTaskId(task.id)
    try {
      const res = await fetch(`/api/admin/tasks/${task.id}`, { method: "DELETE" })
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to delete task")
      }
      setTasks((prev) => prev.filter((t) => t.id !== task.id))
      showNotification("Task deleted")
    } catch (err) {
      showNotification(err instanceof Error ? err.message : "Failed to delete task", "error")
    } finally {
      setBusyTaskId(null)
    }
  }

  const openEditModal = (task: AdminTaskItem) => {
    setEditingTask(task)
    setEditTitle(task.title)
    setEditNotes(task.notes || "")
    setEditPriority(task.priority)
    setEditAssignee(task.assignee || "")
    setEditDueDate(task.dueDate ? task.dueDate.split("T")[0] : "")
  }

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingTask || !editTitle.trim()) return
    setBusyTaskId(editingTask.id)
    try {
      const res = await fetch(`/api/admin/tasks/${editingTask.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editTitle.trim(),
          notes: editNotes.trim() || null,
          priority: editPriority,
          assignee: editAssignee.trim() || null,
          dueDate: editDueDate || null,
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to update task")
      }
      setTasks((prev) => prev.map((t) => (t.id === editingTask.id ? json.data : t)))
      setEditingTask(null)
      showNotification("Task updated")
    } catch (err) {
      showNotification(err instanceof Error ? err.message : "Failed to update task", "error")
    } finally {
      setBusyTaskId(null)
    }
  }

  const assigneesList = useMemo(() => {
    const set = new Set<string>()
    tasks.forEach((t) => {
      if (t.assignee?.trim()) set.add(t.assignee.trim())
    })
    return Array.from(set).sort()
  }, [tasks])

  const filteredByAssignee = useMemo(() => {
    if (assigneeFilter === "ALL") return tasks
    if (assigneeFilter === "UNASSIGNED") return tasks.filter((t) => !t.assignee)
    return tasks.filter((t) => t.assignee === assigneeFilter)
  }, [tasks, assigneeFilter])

  const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000

  const todoTasks = useMemo(
    () => filteredByAssignee.filter((t) => t.status === "TODO"),
    [filteredByAssignee]
  )
  const inProgressTasks = useMemo(
    () => filteredByAssignee.filter((t) => t.status === "IN_PROGRESS"),
    [filteredByAssignee]
  )
  const doneTasks = useMemo(() => {
    const allDone = filteredByAssignee.filter((t) => t.status === "DONE")
    if (doneFilter === "ALL") return allDone
    return allDone.filter((t) => {
      if (!t.completedAt) return false
      return new Date(t.completedAt).getTime() >= sevenDaysAgoMs
    })
  }, [filteredByAssignee, doneFilter, sevenDaysAgoMs])

  const formatShortDate = (iso?: string | null) => {
    if (!iso) return null
    return new Date(iso).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
    })
  }

  const isOverdue = (task: AdminTaskItem) => {
    if (!task.dueDate || task.status === "DONE") return false
    const dueEnd = new Date(task.dueDate)
    dueEnd.setHours(23, 59, 59, 999)
    return Date.now() > dueEnd.getTime()
  }

  const priorityBadge = (p: TaskPriority) => {
    if (p === "HIGH") {
      return { label: "High", bg: "rgba(239, 68, 68, 0.16)", color: "#f87171" }
    }
    if (p === "LOW") {
      return { label: "Low", bg: "rgba(255, 255, 255, 0.08)", color: "rgba(255,255,255,0.65)" }
    }
    return { label: "Medium", bg: "rgba(245, 184, 0, 0.15)", color: "var(--gold)" }
  }

  const renderTaskCard = (task: AdminTaskItem) => {
    const pBadge = priorityBadge(task.priority)
    const overdue = isOverdue(task)
    const isBusy = busyTaskId === task.id

    return (
      <div
        key={task.id}
        style={{
          background: "rgba(18, 18, 20, 0.85)",
          border: overdue ? "1px solid rgba(239, 68, 68, 0.45)" : "1px solid rgba(255, 255, 255, 0.09)",
          borderRadius: "10px",
          padding: "14px",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
          opacity: isBusy ? 0.6 : 1,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px" }}>
          <div style={{ fontWeight: 600, fontSize: "14px", color: "#fff", lineHeight: 1.4 }}>
            {task.title}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "4px", flexShrink: 0 }}>
            <button
              onClick={() => openEditModal(task)}
              title="Edit task"
              style={{ background: "transparent", border: "none", color: "rgba(255,255,255,0.45)", cursor: "pointer", padding: "3px" }}
            >
              <Edit3 style={{ width: "13px", height: "13px" }} />
            </button>
            <button
              onClick={() => handleDeleteTask(task)}
              title="Delete task"
              style={{ background: "transparent", border: "none", color: "rgba(239,68,68,0.7)", cursor: "pointer", padding: "3px" }}
            >
              <Trash2 style={{ width: "13px", height: "13px" }} />
            </button>
          </div>
        </div>

        {task.notes && (
          <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.6)", lineHeight: 1.5 }}>
            {task.notes}
          </div>
        )}

        {/* Meta badges: Priority, Assignee, Due Date */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
          <span
            style={{
              fontSize: "10px",
              fontWeight: 700,
              padding: "2px 7px",
              borderRadius: "4px",
              background: pBadge.bg,
              color: pBadge.color,
              textTransform: "uppercase",
            }}
          >
            {pBadge.label}
          </span>

          {task.assignee && (
            <span
              style={{
                fontSize: "11px",
                padding: "2px 7px",
                borderRadius: "4px",
                background: "rgba(59, 130, 246, 0.14)",
                color: "#93c5fd",
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
              }}
            >
              <User style={{ width: "10px", height: "10px" }} />
              {task.assignee}
            </span>
          )}

          {task.dueDate && (
            <span
              style={{
                fontSize: "11px",
                padding: "2px 7px",
                borderRadius: "4px",
                background: overdue ? "rgba(239, 68, 68, 0.18)" : "rgba(255, 255, 255, 0.06)",
                color: overdue ? "#fca5a5" : "rgba(255,255,255,0.7)",
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
              }}
            >
              <Calendar style={{ width: "10px", height: "10px" }} />
              {overdue ? "Overdue: " : "Due "}
              {formatShortDate(task.dueDate)}
            </span>
          )}

          {task.status === "DONE" && task.completedAt && (
            <span style={{ fontSize: "11px", color: "#34d399" }}>
              Closed {formatShortDate(task.completedAt)}
            </span>
          )}
        </div>

        {/* 1-click transition buttons */}
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", paddingTop: "6px", borderTop: "1px solid rgba(255,255,255,0.06)" }}>
          {task.status === "TODO" && (
            <>
              <button
                onClick={() => handleMoveStatus(task, "IN_PROGRESS")}
                disabled={isBusy}
                style={{
                  fontSize: "11px",
                  fontWeight: 600,
                  padding: "4px 10px",
                  borderRadius: "6px",
                  background: "rgba(245, 184, 0, 0.14)",
                  border: "1px solid rgba(245, 184, 0, 0.35)",
                  color: "var(--gold)",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                <Play style={{ width: "11px", height: "11px" }} />
                Start Active
              </button>
              <button
                onClick={() => handleMoveStatus(task, "DONE")}
                disabled={isBusy}
                style={{
                  fontSize: "11px",
                  fontWeight: 600,
                  padding: "4px 10px",
                  borderRadius: "6px",
                  background: "rgba(16, 185, 129, 0.14)",
                  border: "1px solid rgba(16, 185, 129, 0.35)",
                  color: "#34d399",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                <CheckCircle2 style={{ width: "11px", height: "11px" }} />
                Mark Done
              </button>
            </>
          )}

          {task.status === "IN_PROGRESS" && (
            <>
              <button
                onClick={() => handleMoveStatus(task, "DONE")}
                disabled={isBusy}
                style={{
                  fontSize: "11px",
                  fontWeight: 600,
                  padding: "4px 10px",
                  borderRadius: "6px",
                  background: "rgba(16, 185, 129, 0.16)",
                  border: "1px solid rgba(16, 185, 129, 0.4)",
                  color: "#34d399",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                <CheckCircle2 style={{ width: "11px", height: "11px" }} />
                Mark Done
              </button>
              <button
                onClick={() => handleMoveStatus(task, "TODO")}
                disabled={isBusy}
                style={{
                  fontSize: "11px",
                  fontWeight: 500,
                  padding: "4px 10px",
                  borderRadius: "6px",
                  background: "rgba(255,255,255,0.05)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  color: "rgba(255,255,255,0.7)",
                  cursor: "pointer",
                }}
              >
                Move to To-Do
              </button>
            </>
          )}

          {task.status === "DONE" && (
            <button
              onClick={() => handleMoveStatus(task, "IN_PROGRESS")}
              disabled={isBusy}
              style={{
                fontSize: "11px",
                fontWeight: 600,
                padding: "4px 10px",
                borderRadius: "6px",
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.14)",
                color: "rgba(255,255,255,0.8)",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
              }}
            >
              <RotateCcw style={{ width: "11px", height: "11px" }} />
              Reopen
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px", maxWidth: "1400px", margin: "0 auto" }}>
      {notification && (
        <div
          style={{
            position: "fixed",
            bottom: "24px",
            right: "24px",
            background: notification.type === "success" ? "#10b981" : "#ef4444",
            color: "#fff",
            padding: "12px 20px",
            borderRadius: "8px",
            fontWeight: 600,
            fontSize: "14px",
            boxShadow: "0 10px 25px rgba(0,0,0,0.5)",
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          {notification.type === "success" ? (
            <CheckCircle2 style={{ width: "18px", height: "18px" }} />
          ) : (
            <AlertCircle style={{ width: "18px", height: "18px" }} />
          )}
          {notification.message}
        </div>
      )}

      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "16px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <div style={{ background: "rgba(245, 184, 0, 0.15)", padding: "10px", borderRadius: "10px" }}>
            <CheckSquare style={{ width: "24px", height: "24px", color: "var(--gold)" }} />
          </div>
          <div>
            <h1 style={{ fontSize: "26px", fontWeight: 700, color: "#fff", letterSpacing: "-0.02em", margin: 0 }}>
              Team Tasks &amp; Weekly Execution
            </h1>
            <p style={{ color: "rgba(255, 255, 255, 0.6)", fontSize: "14px", margin: "4px 0 0 0" }}>
              Open To-Do, Active tasks, and tasks closed this week are automatically included in the Monday Weekly Report.
            </p>
          </div>
        </div>

        {/* Assignee Filter */}
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span style={{ fontSize: "12px", color: "rgba(255,255,255,0.55)" }}>Filter by Assignee:</span>
          <select
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            style={{
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.14)",
              color: "#fff",
              padding: "7px 12px",
              borderRadius: "8px",
              fontSize: "13px",
              outline: "none",
            }}
          >
            <option value="ALL" style={{ background: "#141416" }}>All Assignees</option>
            <option value="UNASSIGNED" style={{ background: "#141416" }}>Unassigned</option>
            {assigneesList.map((a) => (
              <option key={a} value={a} style={{ background: "#141416" }}>{a}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Quick-Add Form */}
      <form onSubmit={handleAddTask} style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: "12px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: 700, color: "var(--gold)" }}>
          <Sparkles style={{ width: "15px", height: "15px" }} />
          Quick Add Task
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "10px" }}>
          <input
            type="text"
            required
            placeholder="What needs to be done? (e.g., Publish Q3 report, Follow up with..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            style={{
              gridColumn: "span 2",
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.14)",
              color: "#fff",
              padding: "10px 14px",
              borderRadius: "8px",
              fontSize: "14px",
              outline: "none",
            }}
          />

          <input
            type="text"
            placeholder="Assignee (e.g., Rahul, Rakshith)"
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            style={{
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.14)",
              color: "#fff",
              padding: "10px 12px",
              borderRadius: "8px",
              fontSize: "13px",
              outline: "none",
            }}
          />

          <input
            type="date"
            title="Due Date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            style={{
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.14)",
              color: "#fff",
              padding: "10px 12px",
              borderRadius: "8px",
              fontSize: "13px",
              outline: "none",
            }}
          />

          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as TaskPriority)}
            style={{
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.14)",
              color: "#fff",
              padding: "10px 12px",
              borderRadius: "8px",
              fontSize: "13px",
              outline: "none",
            }}
          >
            <option value="LOW" style={{ background: "#141416" }}>Low Priority</option>
            <option value="MEDIUM" style={{ background: "#141416" }}>Medium Priority</option>
            <option value="HIGH" style={{ background: "#141416" }}>High Priority</option>
          </select>

          <select
            value={initialStatus}
            onChange={(e) => setInitialStatus(e.target.value as "TODO" | "IN_PROGRESS")}
            style={{
              background: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.14)",
              color: "#fff",
              padding: "10px 12px",
              borderRadius: "8px",
              fontSize: "13px",
              outline: "none",
            }}
          >
            <option value="TODO" style={{ background: "#141416" }}>Column: To-Do</option>
            <option value="IN_PROGRESS" style={{ background: "#141416" }}>Column: Active</option>
          </select>
        </div>

        <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
          <input
            type="text"
            placeholder="Optional notes / context..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            style={{
              flex: 1,
              minWidth: "240px",
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.1)",
              color: "#fff",
              padding: "9px 12px",
              borderRadius: "8px",
              fontSize: "13px",
              outline: "none",
            }}
          />

          <button
            type="submit"
            disabled={submitting || !title.trim()}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "10px 20px",
              borderRadius: "8px",
              background: "var(--gold)",
              color: "#000",
              fontWeight: 700,
              fontSize: "13px",
              border: "none",
              cursor: submitting ? "not-allowed" : "pointer",
              opacity: submitting || !title.trim() ? 0.65 : 1,
            }}
          >
            {submitting ? <Loader2 className="animate-spin" style={{ width: "15px", height: "15px" }} /> : <Plus style={{ width: "16px", height: "16px" }} />}
            Add Task
          </button>
        </div>
      </form>

      {/* 3-Column Kanban Board */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "18px", alignItems: "start" }}>
        {/* Column 1: To-Do */}
        <div style={cardStyle}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px", paddingBottom: "10px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, fontSize: "15px", color: "#fff" }}>
              <ListTodo style={{ width: "18px", height: "18px", color: "#94a3b8" }} />
              To-Do List
            </div>
            <span style={{ fontSize: "12px", fontWeight: 700, padding: "2px 8px", borderRadius: "999px", background: "rgba(255,255,255,0.1)", color: "#fff" }}>
              {todoTasks.length}
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {loading && <div style={{ color: "rgba(255,255,255,0.45)", fontSize: "13px" }}>Loading...</div>}
            {!loading && todoTasks.length === 0 && (
              <div style={{ color: "rgba(255,255,255,0.4)", fontSize: "13px", padding: "20px 0", textAlign: "center" }}>
                No pending To-Do tasks.
              </div>
            )}
            {todoTasks.map(renderTaskCard)}
          </div>
        </div>

        {/* Column 2: Active / In Progress */}
        <div style={{ ...cardStyle, borderColor: "rgba(245, 184, 0, 0.25)" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px", paddingBottom: "10px", borderBottom: "1px solid rgba(245, 184, 0, 0.15)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, fontSize: "15px", color: "var(--gold)" }}>
              <Clock style={{ width: "18px", height: "18px", color: "var(--gold)" }} />
              Active (In Progress)
            </div>
            <span style={{ fontSize: "12px", fontWeight: 700, padding: "2px 8px", borderRadius: "999px", background: "rgba(245, 184, 0, 0.18)", color: "var(--gold)" }}>
              {inProgressTasks.length}
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {loading && <div style={{ color: "rgba(255,255,255,0.45)", fontSize: "13px" }}>Loading...</div>}
            {!loading && inProgressTasks.length === 0 && (
              <div style={{ color: "rgba(255,255,255,0.4)", fontSize: "13px", padding: "20px 0", textAlign: "center" }}>
                No tasks currently active.
              </div>
            )}
            {inProgressTasks.map(renderTaskCard)}
          </div>
        </div>

        {/* Column 3: Done */}
        <div style={{ ...cardStyle, borderColor: "rgba(16, 185, 129, 0.22)" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px", paddingBottom: "10px", borderBottom: "1px solid rgba(16, 185, 129, 0.15)", flexWrap: "wrap", gap: "8px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, fontSize: "15px", color: "#34d399" }}>
              <CheckCircle2 style={{ width: "18px", height: "18px", color: "#34d399" }} />
              Done
              <span style={{ fontSize: "12px", fontWeight: 700, padding: "2px 8px", borderRadius: "999px", background: "rgba(16, 185, 129, 0.18)", color: "#34d399" }}>
                {doneTasks.length}
              </span>
            </div>

            <div style={{ display: "flex", gap: "4px" }}>
              <button
                onClick={() => setDoneFilter("THIS_WEEK")}
                style={{
                  fontSize: "11px",
                  fontWeight: 600,
                  padding: "3px 8px",
                  borderRadius: "6px",
                  border: "none",
                  cursor: "pointer",
                  background: doneFilter === "THIS_WEEK" ? "rgba(16, 185, 129, 0.22)" : "rgba(255,255,255,0.06)",
                  color: doneFilter === "THIS_WEEK" ? "#34d399" : "rgba(255,255,255,0.6)",
                }}
              >
                This Week
              </button>
              <button
                onClick={() => setDoneFilter("ALL")}
                style={{
                  fontSize: "11px",
                  fontWeight: 600,
                  padding: "3px 8px",
                  borderRadius: "6px",
                  border: "none",
                  cursor: "pointer",
                  background: doneFilter === "ALL" ? "rgba(16, 185, 129, 0.22)" : "rgba(255,255,255,0.06)",
                  color: doneFilter === "ALL" ? "#34d399" : "rgba(255,255,255,0.6)",
                }}
              >
                All History
              </button>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {loading && <div style={{ color: "rgba(255,255,255,0.45)", fontSize: "13px" }}>Loading...</div>}
            {!loading && doneTasks.length === 0 && (
              <div style={{ color: "rgba(255,255,255,0.4)", fontSize: "13px", padding: "20px 0", textAlign: "center" }}>
                {doneFilter === "THIS_WEEK" ? "No tasks closed in the last 7 days." : "No completed tasks yet."}
              </div>
            )}
            {doneTasks.map(renderTaskCard)}
          </div>
        </div>
      </div>

      {/* Edit Modal */}
      {editingTask && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.75)",
            zIndex: 9998,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <form
            onSubmit={handleSaveEdit}
            style={{
              width: "100%",
              maxWidth: "480px",
              background: "#16161a",
              border: "1px solid rgba(245, 184, 0, 0.3)",
              borderRadius: "14px",
              padding: "22px",
              display: "flex",
              flexDirection: "column",
              gap: "14px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: "17px", fontWeight: 700, color: "#fff" }}>Edit Task</h3>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                style={{ background: "transparent", border: "none", color: "rgba(255,255,255,0.5)", cursor: "pointer" }}
              >
                <X style={{ width: "18px", height: "18px" }} />
              </button>
            </div>

            <input
              type="text"
              required
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="Task title"
              style={{
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.14)",
                color: "#fff",
                padding: "10px 12px",
                borderRadius: "8px",
                fontSize: "14px",
              }}
            />

            <textarea
              rows={3}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="Notes (optional)"
              style={{
                background: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.14)",
                color: "#fff",
                padding: "10px 12px",
                borderRadius: "8px",
                fontSize: "13px",
              }}
            />

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px" }}>
              <input
                type="text"
                value={editAssignee}
                onChange={(e) => setEditAssignee(e.target.value)}
                placeholder="Assignee"
                style={{
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.14)",
                  color: "#fff",
                  padding: "8px 10px",
                  borderRadius: "8px",
                  fontSize: "13px",
                }}
              />
              <input
                type="date"
                value={editDueDate}
                onChange={(e) => setEditDueDate(e.target.value)}
                style={{
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.14)",
                  color: "#fff",
                  padding: "8px 10px",
                  borderRadius: "8px",
                  fontSize: "13px",
                }}
              />
              <select
                value={editPriority}
                onChange={(e) => setEditPriority(e.target.value as TaskPriority)}
                style={{
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.14)",
                  color: "#fff",
                  padding: "8px 10px",
                  borderRadius: "8px",
                  fontSize: "13px",
                }}
              >
                <option value="LOW" style={{ background: "#141416" }}>Low</option>
                <option value="MEDIUM" style={{ background: "#141416" }}>Medium</option>
                <option value="HIGH" style={{ background: "#141416" }}>High</option>
              </select>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "4px" }}>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                style={{
                  padding: "8px 16px",
                  borderRadius: "8px",
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  color: "#fff",
                  fontSize: "13px",
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{
                  padding: "8px 18px",
                  borderRadius: "8px",
                  background: "var(--gold)",
                  border: "none",
                  color: "#000",
                  fontWeight: 700,
                  fontSize: "13px",
                  cursor: "pointer",
                }}
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
