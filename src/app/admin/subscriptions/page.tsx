"use client"

import { CSSProperties, useCallback, useEffect, useState } from "react"
import BrevoSyncModal from "@/components/admin/BrevoSyncModal"

interface SubscriptionRow {
  id: string
  userId: string
  userName: string | null
  userEmail: string | null
  userPhone?: string | null
  secondaryEmails?: Array<{ id: string; email: string; createdAt: string }>
  planKey: "monthly" | "three_monthly" | "yearly"
  status: string
  cancelAtCycleEnd: boolean
  currentStartAt: string | null
  currentEndAt: string | null
  cancelRequestedAt: string | null
  cancelledAt: string | null
  endedAt: string | null
  razorpaySubscriptionId: string | null
  razorpayPlanId: string
  source?: string | null
  notes?: Record<string, any> | null
  paidCount?: number
  createdAt: string
  updatedAt: string
  auditLogs?: Array<{
    id: string
    action: string
    metadata: any
    createdAt: string
  }>
  charges?: Array<{
    id: string
    amount: number
    currency: string
    status: string
    chargedAt: string | null
    failureReason: string | null
    razorpayPaymentId: string | null
    razorpayInvoiceId: string | null
    createdAt?: string
  }>
  latestCharge: {
    amount: number
    currency: string
    status: string
    chargedAt: string | null
    failureReason: string | null
    razorpayPaymentId: string | null
    razorpayInvoiceId: string | null
  } | null
}

function getCancellationReasonDetails(row: SubscriptionRow): {
  title: string
  explanation: string
  type: "bank_mandate" | "dashboard" | "admin_revoked" | "payment_failure" | "expired" | "unknown"
} | null {
  const statusUpper = row.status.toUpperCase()
  if (
    statusUpper !== "CANCELLED" &&
    statusUpper !== "CANCEL_REQUESTED" &&
    statusUpper !== "HALTED" &&
    statusUpper !== "EXPIRED"
  ) {
    return null
  }

  const isManual = row.source === "manual_neft" || row.razorpayPlanId === "MANUAL_GRANT"
  const logs = row.auditLogs || []
  const hasWebhookCancel = logs.some(
    (l) => l.action.includes("WEBHOOK_SUBSCRIPTION_CANCELLED") || l.action.includes("CANCEL")
  )

  if (isManual) {
    if (statusUpper === "CANCELLED") {
      return {
        title: "Revoked manually by Admin",
        explanation: row.notes?.adminNotes
          ? `Manual offline access was revoked by admin. Notes: "${row.notes.adminNotes}"`
          : "Manual offline (NEFT) access was revoked by an admin from the dashboard.",
        type: "admin_revoked",
      }
    }
  }

  if (hasWebhookCancel && !row.cancelRequestedAt) {
    return {
      title: "Bank / UPI Autopay Mandate Revocation (Razorpay Webhook)",
      explanation:
        "Razorpay issued a subscription.cancelled event. The customer's UPI Autopay / Bank recurring payment mandate was paused, cancelled, or revoked directly inside their UPI app (Google Pay, PhonePe, Paytm) or issuing bank.",
      type: "bank_mandate",
    }
  }

  if (row.cancelRequestedAt || logs.some((l) => l.action === "SUBSCRIPTION_CANCEL_REQUESTED")) {
    return {
      title: "Requested by User via Website Dashboard",
      explanation: `User initiated a cycle-end cancellation from the website dashboard on ${formatDate(row.cancelRequestedAt || row.cancelledAt)}.`,
      type: "dashboard",
    }
  }

  if (statusUpper === "HALTED") {
    return {
      title: "Halted (Recurring Charge Failure)",
      explanation: row.latestCharge?.failureReason
        ? `Razorpay failed to capture recurring charge: ${row.latestCharge.failureReason}`
        : "Recurring auto-debit charge failed or exceeded authorization retry limits.",
      type: "payment_failure",
    }
  }

  if (statusUpper === "EXPIRED") {
    return {
      title: "Subscription Expired",
      explanation: "Subscription completed its total allocated plan billing cycles or reached expiration date.",
      type: "expired",
    }
  }

  return {
    title: "Cancelled via Razorpay Webhook Event",
    explanation: "Received subscription cancellation notification from the payment gateway.",
    type: "unknown",
  }
}

const tableCellStyle: CSSProperties = {
  padding: "14px 12px",
  borderBottom: "1px solid rgba(255,255,255,0.06)",
  verticalAlign: "top",
  fontSize: "13px",
}

export default function AdminSubscriptionsPage() {
  const [rows, setRows] = useState<SubscriptionRow[]>([])
  const [statusFilter, setStatusFilter] = useState<string>("ALL")
  const [startDate, setStartDate] = useState<string>("")
  const [endDate, setEndDate] = useState<string>("")
  const [enabled, setEnabled] = useState(false)
  const [checkoutReady, setCheckoutReady] = useState(false)
  const [webhookReady, setWebhookReady] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [reconcilingId, setReconcilingId] = useState<string | null>(null)

  // Manual Grant Modal State
  const [showGrantModal, setShowGrantModal] = useState(false)
  const [showBrevoSyncModal, setShowBrevoSyncModal] = useState(false)
  const [modalEmail, setModalEmail] = useState("")
  const [modalName, setModalName] = useState("")
  const [modalDurationPreset, setModalDurationPreset] = useState<"1_month" | "2_months" | "3_months" | "1_year">("3_months")
  const [modalPaymentMethod, setModalPaymentMethod] = useState("NEFT")
  const [modalUtrNumber, setModalUtrNumber] = useState("")
  const [modalAmountPaid, setModalAmountPaid] = useState("2999")
  const [modalAdminNotes, setModalAdminNotes] = useState("")
  const [modalSendEmail, setModalSendEmail] = useState(true)
  const [submittingGrant, setSubmittingGrant] = useState(false)

  // View Notes Modal State
  const [selectedNotesRow, setSelectedNotesRow] = useState<SubscriptionRow | null>(null)
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [resendingId, setResendingId] = useState<string | null>(null)

  // Edit Subscription Modal State
  const [editingRow, setEditingRow] = useState<SubscriptionRow | null>(null)
  const [editPaymentMethod, setEditPaymentMethod] = useState("NEFT")
  const [editUtrNumber, setEditUtrNumber] = useState("")
  const [editAmountPaid, setEditAmountPaid] = useState("")
  const [editEndAt, setEditEndAt] = useState("")
  const [editAdminNotes, setEditAdminNotes] = useState("")
  const [editResendEmail, setEditResendEmail] = useState(false)
  const [submittingEdit, setSubmittingEdit] = useState(false)

  // Extend Subscription Access Modal State
  const [extendingRow, setExtendingRow] = useState<SubscriptionRow | null>(null)
  const [extendDurationPreset, setExtendDurationPreset] = useState<"1_month" | "2_months" | "3_months" | "1_year" | "custom">("3_months")
  const [extendBaseFrom, setExtendBaseFrom] = useState<"current_end" | "today">("current_end")
  const [extendCustomDate, setExtendCustomDate] = useState("")
  const [extendPaymentMethod, setExtendPaymentMethod] = useState("UPI_DIRECT")
  const [extendAmountPaid, setExtendAmountPaid] = useState("2100")
  const [extendUtrNumber, setExtendUtrNumber] = useState("")
  const [extendAdminNotes, setExtendAdminNotes] = useState("")
  const [extendSendEmail, setExtendSendEmail] = useState(true)
  const [submittingExtend, setSubmittingExtend] = useState(false)

  // Razorpay Live Sync State
  const [syncingId, setSyncingId] = useState<string | null>(null)
  const [syncingAll, setSyncingAll] = useState(false)
  const [isFetchingPhones, setIsFetchingPhones] = useState(false)
  const [selectedChargesRow, setSelectedChargesRow] = useState<SubscriptionRow | null>(null)

  // Secondary Email State
  const [newSecondaryEmail, setNewSecondaryEmail] = useState("")
  const [submittingSecondary, setSubmittingSecondary] = useState(false)

  // SEBI Pause & Relaunch State
  const [pauseOverview, setPauseOverview] = useState<{
    pauseState: { isPaused: boolean; pausedAt: string | null; resumedAt: string | null }
    counts: {
      activeRazorpay: number
      authenticatedRazorpay: number
      cancelRequested: number
      pausedByAdmin: number
      pausedOther: number
      manualActive: number
    }
  } | null>(null)
  const [runningPauseBatch, setRunningPauseBatch] = useState(false)
  const [runningResumeBatch, setRunningResumeBatch] = useState(false)
  const [pauseBatchReport, setPauseBatchReport] = useState<string | null>(null)
  const [pauseBatchFailures, setPauseBatchFailures] = useState<
    Array<{ id: string; email: string | null; razorpaySubscriptionId: string | null; error: string }>
  >([])

  const handleAddSecondaryEmail = async (userId: string, emailToAdd: string) => {
    if (!emailToAdd.trim() || !emailToAdd.includes("@")) {
      window.alert("Please enter a valid email address.")
      return
    }

    setSubmittingSecondary(true)
    setActionMessage(null)

    try {
      const response = await fetch("/api/admin/subscriptions/secondary-emails", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          secondaryEmail: emailToAdd.trim(),
        }),
      })

      const payload = await response.json()
      if (!response.ok || !payload.success) {
        throw new Error(payload.message || payload.error || "Failed to add secondary email")
      }

      setActionMessage(payload.data?.message || `Granted access to ${emailToAdd.trim()}`)
      setNewSecondaryEmail("")
      await loadData()

      if (editingRow && editingRow.userId === userId) {
        setEditingRow({
          ...editingRow,
          secondaryEmails: [...(editingRow.secondaryEmails || []), payload.data.record],
        })
      }
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : "Failed to add secondary email")
    } finally {
      setSubmittingSecondary(false)
    }
  }

  const handleRemoveSecondaryEmail = async (secondaryId: string, emailToRemove: string) => {
    if (!window.confirm(`Revoke secondary access for ${emailToRemove}?`)) {
      return
    }

    setSubmittingSecondary(true)
    setActionMessage(null)

    try {
      const response = await fetch("/api/admin/subscriptions/secondary-emails", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: secondaryId }),
      })

      const payload = await response.json()
      if (!response.ok || !payload.success) {
        throw new Error(payload.message || payload.error || "Failed to remove secondary email")
      }

      setActionMessage(`Revoked access for ${emailToRemove}`)
      await loadData()

      if (editingRow) {
        setEditingRow({
          ...editingRow,
          secondaryEmails: (editingRow.secondaryEmails || []).filter((s) => s.id !== secondaryId),
        })
      }
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : "Failed to remove secondary email")
    } finally {
      setSubmittingSecondary(false)
    }
  }

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)

    try {
      const [response, pauseRes] = await Promise.all([
        fetch("/api/admin/subscriptions"),
        fetch("/api/admin/subscriptions/pause-status"),
      ])
      const payload = await response.json()

      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Failed to load subscriptions")
      }

      if (pauseRes.ok) {
        const pauseJson = await pauseRes.json().catch(() => null)
        if (pauseJson?.success && pauseJson.data) {
          setPauseOverview(pauseJson.data)
        }
      }

      setEnabled(Boolean(payload.data?.config?.enabled))
      setCheckoutReady(Boolean(payload.data?.config?.checkoutReady))
      setWebhookReady(Boolean(payload.data?.config?.webhookReady))
      setRows(payload.data?.rows ?? [])
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : "Failed to load subscriptions")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  const handleSyncSubscription = useCallback(
    async (row: SubscriptionRow) => {
      if (!row.razorpaySubscriptionId) {
        window.alert("Manual offline subscriptions cannot be synced from Razorpay.")
        return
      }

      setSyncingId(row.id)
      setActionMessage(null)

      try {
        const response = await fetch("/api/admin/subscriptions/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subscriptionId: row.id }),
        })
        const payload = await response.json()

        if (!response.ok || !payload.success) {
          throw new Error(payload.message || payload.error || "Failed to sync with Razorpay")
        }

        const { invoicesCount, newlySyncedCharges } = payload.data
        setActionMessage(
          `Synced ${row.userEmail || "subscription"} with Razorpay: ${invoicesCount} invoices checked (${newlySyncedCharges} newly recorded charges).`
        )
        await loadData()
      } catch (err) {
        setActionMessage(err instanceof Error ? err.message : "Sync failed")
      } finally {
        setSyncingId(null)
      }
    },
    [loadData]
  )

  const handleSyncAllSubscriptions = useCallback(async () => {
    if (
      !window.confirm(
        "Sync all Razorpay subscriptions now? This will check Razorpay for any updated renewal payments and invoices."
      )
    ) {
      return
    }

    setSyncingAll(true)
    setActionMessage(null)

    try {
      const response = await fetch("/api/admin/subscriptions/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ syncAll: true }),
      })
      const payload = await response.json()

      if (!response.ok || !payload.success) {
        throw new Error(payload.message || payload.error || "Failed to sync all subscriptions")
      }

      const { successCount, totalNewCharges, errors } = payload.data.summary
      let msg = `Bulk Razorpay sync complete! Checked ${successCount} subscriptions (${totalNewCharges} new charges captured).`
      if (errors && errors.length > 0) {
        msg += ` (${errors.length} failed)`
      }
      setActionMessage(msg)
      await loadData()
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : "Bulk sync failed")
    } finally {
      setSyncingAll(false)
    }
  }, [loadData])

  const handleFetchAllPhones = useCallback(async () => {
    if (
      !window.confirm(
        "Fetch and backfill mobile numbers for all subscribers?\n\nThis will scan workshop registrations and Razorpay payments/subscriptions to automatically populate missing mobile numbers for all users."
      )
    ) {
      return
    }

    setIsFetchingPhones(true)
    setActionMessage("Fetching subscriber mobile numbers from workshop registrations and Razorpay...")

    try {
      const response = await fetch("/api/admin/subscriptions/fetch-phones", {
        method: "POST",
      })
      const payload = await response.json()

      if (!response.ok || !payload.success) {
        throw new Error(payload.message || payload.error || "Failed to fetch mobile numbers")
      }

      const { totalUpdated, matchedFromRegistrations, fetchedFromRazorpay, totalSubscribers, alreadyHadPhone } = payload.data
      setActionMessage(
        `✓ Mobile number sync complete: ${totalUpdated} subscriber phone numbers updated (${matchedFromRegistrations} from registrations, ${fetchedFromRazorpay} from Razorpay). Total with phone: ${alreadyHadPhone + totalUpdated} of ${totalSubscribers}.`
      )
      await loadData()
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : "Failed to fetch mobile numbers")
    } finally {
      setIsFetchingPhones(false)
    }
  }, [loadData])

  const reconcilePayment = useCallback(
    async (row: SubscriptionRow) => {
      const initialPaymentId = row.latestCharge?.razorpayPaymentId ?? ""
      const razorpayPaymentId = window.prompt("Razorpay payment ID", initialPaymentId)

      if (!razorpayPaymentId?.trim()) {
        return
      }

      if (!window.confirm("Reconcile this captured Razorpay payment and enable the subscription?")) {
        return
      }

      setReconcilingId(row.id)
      setActionMessage(null)

      try {
        const response = await fetch("/api/admin/subscriptions/manual-activate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            subscriptionId: row.id,
            razorpayPaymentId: razorpayPaymentId.trim(),
          }),
        })
        const payload = await response.json()

        if (!response.ok || !payload.success) {
          throw new Error(payload.message || payload.error || "Unable to reconcile payment")
        }

        setActionMessage("Payment reconciled and subscription updated.")
        await loadData()
      } catch (reconcileError) {
        setActionMessage(
          reconcileError instanceof Error ? reconcileError.message : "Unable to reconcile payment"
        )
      } finally {
        setReconcilingId(null)
      }
    },
    [loadData]
  )

  const handleGrantManualAccess = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!modalEmail.trim() || !modalEmail.includes("@")) {
      window.alert("Please enter a valid user email address.")
      return
    }

    setSubmittingGrant(true)
    setActionMessage(null)

    try {
      const response = await fetch("/api/admin/subscriptions/manual-grant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: modalEmail.trim(),
          name: modalName.trim() || null,
          durationPreset: modalDurationPreset,
          paymentMethod: modalPaymentMethod,
          utrNumber: modalUtrNumber.trim() || null,
          amountPaid: modalAmountPaid ? Number(modalAmountPaid) : null,
          adminNotes: modalAdminNotes.trim() || null,
          sendEmailNotification: modalSendEmail,
        }),
      })

      const payload = await response.json()
      if (!response.ok || !payload.success) {
        throw new Error(payload.message || payload.error || "Failed to grant manual access")
      }

      const durationLabel =
        modalDurationPreset === "1_year"
          ? "1-Year"
          : modalDurationPreset === "2_months"
          ? "2-Month"
          : modalDurationPreset === "1_month"
          ? "1-Month"
          : "3-Month"

      setActionMessage(
        `Successfully granted ${durationLabel} Insights access to ${modalEmail.trim()}!`
      )
      setShowGrantModal(false)
      setModalEmail("")
      setModalName("")
      setModalUtrNumber("")
      setModalAdminNotes("")
      await loadData()
    } catch (grantErr) {
      setActionMessage(grantErr instanceof Error ? grantErr.message : "Failed to grant manual access")
    } finally {
      setSubmittingGrant(false)
    }
  }

  const handleRevokeManualAccess = async (row: SubscriptionRow) => {
    const confirmRevoke = window.confirm(
      `Are you sure you want to revoke manual access for ${row.userEmail || row.userName || row.id}?`
    )
    if (!confirmRevoke) return

    setRevokingId(row.id)
    setActionMessage(null)

    try {
      const response = await fetch("/api/admin/subscriptions/manual-revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subscriptionId: row.id,
          adminNotes: "Revoked by admin from dashboard",
        }),
      })

      const payload = await response.json()
      if (!response.ok || !payload.success) {
        throw new Error(payload.message || payload.error || "Failed to revoke access")
      }

      setActionMessage(`Revoked access for ${row.userEmail || row.id}`)
      await loadData()
    } catch (revokeErr) {
      setActionMessage(revokeErr instanceof Error ? revokeErr.message : "Failed to revoke access")
    } finally {
      setRevokingId(null)
    }
  }

  const handleResendEmail = async (row: SubscriptionRow) => {
    const targetEmail = row.userEmail || row.userName || row.id
    if (!window.confirm(`Resend membership confirmation email to ${targetEmail}?`)) {
      return
    }

    setResendingId(row.id)
    setActionMessage(null)

    try {
      const response = await fetch("/api/admin/subscriptions/resend-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscriptionId: row.id }),
      })

      const payload = await response.json()
      if (!response.ok || !payload.success) {
        throw new Error(payload.message || payload.error || "Failed to resend confirmation email")
      }

      setActionMessage(payload.data?.message || `Confirmation email sent to ${targetEmail}`)
      await loadData()
    } catch (resendErr) {
      setActionMessage(resendErr instanceof Error ? resendErr.message : "Failed to resend email")
    } finally {
      setResendingId(null)
    }
  }

  const openEditModal = (row: SubscriptionRow) => {
    setEditingRow(row)
    const isManual = row.source === "manual_neft" || row.razorpayPlanId === "MANUAL_GRANT"
    const currentMethod = row.notes?.paymentMethod || (isManual ? "NEFT" : "RAZORPAY")
    setEditPaymentMethod(currentMethod)

    const currentUtr = row.notes?.utrNumber || (row.latestCharge?.razorpayPaymentId && !row.latestCharge.razorpayPaymentId.startsWith("NEFT_") && !row.latestCharge.razorpayPaymentId.startsWith("MANUAL_") ? row.latestCharge.razorpayPaymentId : "")
    setEditUtrNumber(currentUtr)

    const currentAmount = row.notes?.amountPaid !== undefined && row.notes?.amountPaid !== null
      ? String(row.notes.amountPaid)
      : row.latestCharge
        ? String((row.latestCharge.amount / 100).toFixed(0))
        : ""
    setEditAmountPaid(currentAmount)

    setEditEndAt(row.currentEndAt ? getLocalDateString(row.currentEndAt) : "")
    setEditAdminNotes(row.notes?.adminNotes || "")
    setEditResendEmail(false)
  }

  const handleSaveEditDetails = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingRow) return

    setSubmittingEdit(true)
    setActionMessage(null)

    try {
      const response = await fetch("/api/admin/subscriptions/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subscriptionId: editingRow.id,
          paymentMethod: editPaymentMethod,
          utrNumber: editUtrNumber.trim() || null,
          amountPaid: editAmountPaid ? Number(editAmountPaid) : null,
          currentEndAt: editEndAt ? editEndAt : null,
          adminNotes: editAdminNotes.trim() || null,
          resendEmail: editResendEmail,
        }),
      })

      const payload = await response.json()
      if (!response.ok || !payload.success) {
        throw new Error(payload.message || payload.error || "Failed to update subscription details")
      }

      setActionMessage(`Updated subscription details for ${editingRow.userEmail || editingRow.id}!`)
      setEditingRow(null)
      await loadData()
    } catch (editErr) {
      setActionMessage(editErr instanceof Error ? editErr.message : "Failed to update subscription details")
    } finally {
      setSubmittingEdit(false)
    }
  }

  const openExtendAccessModal = (row: SubscriptionRow) => {
    setExtendingRow(row)
    const isYearly = row.planKey === "yearly"
    setExtendDurationPreset(isYearly ? "1_year" : "3_months")

    const isFuture = Boolean(row.currentEndAt && new Date(row.currentEndAt).getTime() > Date.now())
    setExtendBaseFrom(isFuture ? "current_end" : "today")

    const defaultAmount = row.latestCharge
      ? String((row.latestCharge.amount / 100).toFixed(0))
      : isYearly
        ? "9999"
        : "2100"
    setExtendAmountPaid(defaultAmount)

    const base = isFuture && row.currentEndAt ? new Date(row.currentEndAt) : new Date()
    const target = new Date(base)
    if (isYearly) {
      target.setFullYear(target.getFullYear() + 1)
    } else {
      target.setMonth(target.getMonth() + 3)
    }
    setExtendCustomDate(getLocalDateString(target.toISOString()))

    setExtendPaymentMethod("UPI_DIRECT")
    setExtendUtrNumber("")
    setExtendAdminNotes("")
    setExtendSendEmail(true)
  }

  const getCalculatedExtendEndAt = (): Date => {
    if (!extendingRow) return new Date()
    const now = new Date()
    const isFuture = Boolean(extendingRow.currentEndAt && new Date(extendingRow.currentEndAt).getTime() > now.getTime())
    const base = extendBaseFrom === "current_end" && isFuture && extendingRow.currentEndAt
      ? new Date(extendingRow.currentEndAt)
      : now

    if (extendDurationPreset === "custom" && extendCustomDate) {
      const parsed = new Date(extendCustomDate)
      if (!isNaN(parsed.getTime())) return parsed
    }

    const next = new Date(base)
    if (extendDurationPreset === "1_year") {
      next.setFullYear(next.getFullYear() + 1)
    } else if (extendDurationPreset === "2_months") {
      next.setMonth(next.getMonth() + 2)
    } else if (extendDurationPreset === "1_month") {
      next.setMonth(next.getMonth() + 1)
    } else {
      next.setMonth(next.getMonth() + 3)
    }
    return next
  }

  const handleConfirmExtendAccess = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!extendingRow) return

    setSubmittingExtend(true)
    setActionMessage(null)

    try {
      const response = await fetch("/api/admin/subscriptions/extend-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subscriptionId: extendingRow.id,
          durationPreset: extendDurationPreset,
          customEndAt: extendDurationPreset === "custom" ? extendCustomDate : undefined,
          baseFrom: extendBaseFrom,
          paymentMethod: extendPaymentMethod,
          utrNumber: extendUtrNumber.trim() || null,
          amountPaid: extendAmountPaid ? Number(extendAmountPaid) : null,
          adminNotes: extendAdminNotes.trim() || null,
          sendEmailNotification: extendSendEmail,
        }),
      })

      const payload = await response.json()
      if (!response.ok || !payload.success) {
        throw new Error(payload.message || payload.error || "Failed to extend subscription access")
      }

      const targetName = extendingRow.userName || extendingRow.userEmail || extendingRow.id
      const calculatedEnd = getCalculatedExtendEndAt()
      setActionMessage(
        `Successfully extended access for ${targetName} until ${formatDate(calculatedEnd.toISOString())}!`
      )
      setExtendingRow(null)
      await loadData()
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : "Failed to extend access")
    } finally {
      setSubmittingExtend(false)
    }
  }

  const uniqueStatuses = Array.from(new Set(rows.map((row) => row.status)))

  const filteredRows = rows.filter((row) => {
    if (statusFilter !== "ALL" && row.status.toUpperCase() !== statusFilter.toUpperCase()) {
      return false
    }

    if (startDate || endDate) {
      const rowLocalDate = getLocalDateString(row.createdAt)
      if (startDate && rowLocalDate < startDate) return false
      if (endDate && rowLocalDate > endDate) return false
    }

    return true
  })

  const exportToCsv = useCallback(() => {
    if (filteredRows.length === 0) {
      window.alert("No records to export.")
      return
    }

    const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`

    const csvContent =
      "\uFEFF" +
      [
        ["User Name", "Email", "Phone", "Billing Window Start", "Billing Window End"].map(escapeCsv).join(","),
        ...filteredRows.map((row) =>
          [
            row.userName || "Unknown",
            row.userEmail || "No email",
            row.userPhone || "",
            formatDate(row.currentStartAt),
            formatDate(row.currentEndAt),
          ]
            .map(escapeCsv)
            .join(",")
        ),
      ].join("\n")

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.setAttribute("href", url)
    link.setAttribute("download", `subscriptions_${statusFilter.toLowerCase()}.csv`)
    link.style.visibility = "hidden"
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }, [filteredRows, statusFilter])

  const handlePauseAllSubscriptions = async () => {
    const activeCount = pauseOverview?.counts.activeRazorpay ?? 0
    const manualCount = pauseOverview?.counts.manualActive ?? 0
    const confirmed = window.confirm(
      `Activate SEBI Pause Mode?\n\n` +
        `• Immediately hides all subscription/member content, pricing, and CTAs for non-subscribers across the entire site.\n` +
        `• Pauses ${activeCount} active Razorpay subscription(s) via Razorpay Pause API (autopay mandates are preserved).\n` +
        `• Preserves full member access for all ${activeCount + manualCount} existing members.\n\n` +
        `Continue?`
    )
    if (!confirmed) return

    setRunningPauseBatch(true)
    setPauseBatchReport(null)
    setPauseBatchFailures([])
    setActionMessage(null)

    try {
      const response = await fetch("/api/admin/subscriptions/pause-all", { method: "POST" })
      const rawText = await response.text()
      let payload: any = null
      try {
        payload = rawText ? JSON.parse(rawText) : null
      } catch {
        throw new Error(`Server error (${response.status}): ${rawText.slice(0, 140) || "Invalid JSON response"}`)
      }
      if (!response.ok || !payload?.success) {
        throw new Error(payload?.message || payload?.error || `Failed to pause subscriptions (${response.status})`)
      }

      const d = payload.data
      setPauseBatchReport(
        `Paused ${d.pausedRazorpay} Razorpay autopay(s), preserved ${d.preservedManual} manual grant(s), ` +
          `${d.alreadyPaused} already paused, skipped ${d.skippedAuthenticated} authenticated & ${d.skippedCancelRequested} cancel-requested.`
      )
      setPauseBatchFailures(d.failed || [])
      await loadData()
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : "Failed to pause subscriptions")
    } finally {
      setRunningPauseBatch(false)
    }
  }

  const handleResumeAllSubscriptions = async () => {
    const pausedCount = pauseOverview?.counts.pausedByAdmin ?? 0
    const confirmed = window.confirm(
      `Relaunch Subscriptions?\n\n` +
        `• Resumes ${pausedCount} admin-paused Razorpay subscription(s) via Razorpay Resume API (restores autopay billing).\n` +
        `• Extends manual NEFT grants by the pause duration.\n` +
        `• Restores /membership, Insights CTAs, and subscriber content visibility site-wide.\n\n` +
        `Continue?`
    )
    if (!confirmed) return

    setRunningResumeBatch(true)
    setPauseBatchReport(null)
    setPauseBatchFailures([])
    setActionMessage(null)

    try {
      const response = await fetch("/api/admin/subscriptions/resume-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ extendManualGrants: true }),
      })
      const rawText = await response.text()
      let payload: any = null
      try {
        payload = rawText ? JSON.parse(rawText) : null
      } catch {
        throw new Error(`Server error (${response.status}): ${rawText.slice(0, 140) || "Invalid JSON response"}`)
      }
      if (!response.ok || !payload?.success) {
        throw new Error(payload?.message || payload?.error || `Failed to resume subscriptions (${response.status})`)
      }

      const d = payload.data
      setPauseBatchReport(
        `Relaunched! Resumed ${d.resumedRazorpay} Razorpay autopay(s) and extended ${d.extendedManual} manual grant(s).`
      )
      setPauseBatchFailures(d.failed || [])
      await loadData()
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : "Failed to resume subscriptions")
    } finally {
      setRunningResumeBatch(false)
    }
  }

  return (
    <div style={{ display: "grid", gap: "24px" }}>
      <section
        style={{
          padding: "24px",
          borderRadius: "20px",
          border: "1px solid rgba(255,255,255,0.08)",
          background: "rgba(255,255,255,0.03)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "16px" }}>
          <div>
            <h1 style={{ fontSize: "28px", fontWeight: 700, marginBottom: "8px" }}>Insights Subscriptions</h1>
            <p style={{ color: "var(--text-secondary)", lineHeight: 1.7 }}>
              Review premium Insights memberships, current billing windows, and manually grant or manage offline (NEFT) access.
            </p>
          </div>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              onClick={handleSyncAllSubscriptions}
              disabled={syncingAll}
              style={{
                padding: "10px 18px",
                borderRadius: "10px",
                border: "1px solid rgba(16, 185, 129, 0.4)",
                background: "rgba(16, 185, 129, 0.12)",
                color: "#6ee7b7",
                fontWeight: 700,
                fontSize: "13px",
                cursor: syncingAll ? "wait" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                boxShadow: "0 2px 8px rgba(16, 185, 129, 0.15)",
                opacity: syncingAll ? 0.7 : 1,
              }}
              title="Polls Razorpay for all subscribers to automatically fetch and record newly captured renewal charges"
            >
              {syncingAll ? "🔄 Syncing Razorpay..." : "🔄 Sync All from Razorpay"}
            </button>
            <button
              type="button"
              onClick={() => setShowBrevoSyncModal(true)}
              style={{
                padding: "10px 18px",
                borderRadius: "10px",
                border: "1px solid rgba(0, 146, 255, 0.4)",
                background: "rgba(0, 146, 255, 0.12)",
                color: "#60A5FA",
                fontWeight: 700,
                fontSize: "13px",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                boxShadow: "0 2px 8px rgba(0, 146, 255, 0.15)",
              }}
            >
              🔄 Sync Brevo CRM List
            </button>
            <button
              type="button"
              onClick={handleFetchAllPhones}
              disabled={isFetchingPhones}
              style={{
                padding: "10px 18px",
                borderRadius: "10px",
                border: "1px solid rgba(16, 185, 129, 0.4)",
                background: "rgba(16, 185, 129, 0.12)",
                color: "#6ee7b7",
                fontWeight: 700,
                fontSize: "13px",
                cursor: isFetchingPhones ? "not-allowed" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                boxShadow: "0 2px 8px rgba(16, 185, 129, 0.15)",
                opacity: isFetchingPhones ? 0.6 : 1,
              }}
            >
              {isFetchingPhones ? "📞 Fetching Mobile Numbers..." : "📞 Fetch All Mobile Numbers"}
            </button>
            <button
              type="button"
              onClick={() => setShowGrantModal(true)}
              style={{
                padding: "10px 18px",
                borderRadius: "10px",
                border: "1px solid #FFC72C",
                background: "linear-gradient(180deg, #FFD54F 0%, #FFC72C 100%)",
                color: "#000",
                fontWeight: 700,
                fontSize: "13px",
                cursor: "pointer",
                boxShadow: "0 2px 8px rgba(255,199,44,0.25)",
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              + Grant Manual Access (NEFT)
            </button>
          </div>
        </div>
        <div style={{ marginTop: "16px", display: "flex", gap: "12px", flexWrap: "wrap" }}>
          <span
            style={{
              padding: "6px 10px",
              borderRadius: "999px",
              background: enabled ? "rgba(16,185,129,0.12)" : "rgba(245,158,11,0.12)",
              color: enabled ? "#6ee7b7" : "#fcd34d",
              fontSize: "12px",
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.08em",
            }}
          >
            {enabled ? "Feature Enabled" : "Feature Disabled"}
          </span>
          <span
            style={{
              padding: "6px 10px",
              borderRadius: "999px",
              background: checkoutReady ? "rgba(16,185,129,0.12)" : "rgba(148,163,184,0.12)",
              color: checkoutReady ? "#6ee7b7" : "#cbd5e1",
              fontSize: "12px",
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.08em",
            }}
          >
            {checkoutReady ? "Checkout Ready" : "Checkout Not Ready"}
          </span>
          <span
            style={{
              padding: "6px 10px",
              borderRadius: "999px",
              background: webhookReady ? "rgba(16,185,129,0.12)" : "rgba(148,163,184,0.12)",
              color: webhookReady ? "#6ee7b7" : "#cbd5e1",
              fontSize: "12px",
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.08em",
            }}
          >
            {webhookReady ? "Webhook Ready" : "Webhook Not Ready"}
          </span>
        </div>
        {actionMessage ? (
          <div
            style={{
              marginTop: "16px",
              padding: "10px 14px",
              borderRadius: "8px",
              background: actionMessage.toLowerCase().includes("unable") || actionMessage.toLowerCase().includes("fail")
                ? "rgba(239,68,68,0.12)"
                : "rgba(16,185,129,0.12)",
              border: actionMessage.toLowerCase().includes("unable") || actionMessage.toLowerCase().includes("fail")
                ? "1px solid rgba(239,68,68,0.3)"
                : "1px solid rgba(16,185,129,0.3)",
              color: actionMessage.toLowerCase().includes("unable") || actionMessage.toLowerCase().includes("fail")
                ? "#fca5a5"
                : "#6ee7b7",
              fontSize: "13px",
              fontWeight: 600,
            }}
          >
            {actionMessage}
          </div>
        ) : null}
      </section>

      {/* SEBI RA Pause & Relaunch Control Panel */}
      <section
        style={{
          padding: "22px 24px",
          borderRadius: "20px",
          border: pauseOverview?.pauseState.isPaused
            ? "1px solid rgba(245, 158, 11, 0.45)"
            : "1px solid rgba(255,255,255,0.08)",
          background: pauseOverview?.pauseState.isPaused
            ? "rgba(245, 158, 11, 0.06)"
            : "rgba(255,255,255,0.02)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "16px" }}>
          <div style={{ maxWidth: "680px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginBottom: "6px" }}>
              <h2 style={{ fontSize: "18px", fontWeight: 700, margin: 0 }}>
                SEBI RA Pause &amp; Relaunch Control
              </h2>
              <span
                style={{
                  padding: "4px 10px",
                  borderRadius: "999px",
                  fontSize: "11px",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  background: pauseOverview?.pauseState.isPaused
                    ? "rgba(245, 158, 11, 0.2)"
                    : "rgba(16, 185, 129, 0.15)",
                  color: pauseOverview?.pauseState.isPaused ? "#fcd34d" : "#6ee7b7",
                }}
              >
                {pauseOverview?.pauseState.isPaused ? "PAUSED MODE ACTIVE" : "LIVE MODE"}
              </span>
            </div>
            <p style={{ color: "var(--text-secondary)", fontSize: "13px", lineHeight: 1.6, margin: 0 }}>
              {pauseOverview?.pauseState.isPaused
                ? "Subscriptions and member-only content are hidden from non-subscribers. Existing members retain full access and Razorpay autopay mandates remain paused until relaunch."
                : "Pauses all active Razorpay autopay subscriptions without cancelling mandates, preserves existing members' access, and hides all subscription content from non-subscribers."}
            </p>
            {pauseOverview && (
              <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", marginTop: "12px", fontSize: "12px", color: "#cbd5e1" }}>
                <span>Active Razorpay: <strong>{pauseOverview.counts.activeRazorpay}</strong></span>
                <span>Admin-Paused: <strong>{pauseOverview.counts.pausedByAdmin}</strong></span>
                <span>Manual Grants: <strong>{pauseOverview.counts.manualActive}</strong></span>
                <span>Authenticated (Skipped): <strong>{pauseOverview.counts.authenticatedRazorpay}</strong></span>
                <span>Cancel Requested: <strong>{pauseOverview.counts.cancelRequested}</strong></span>
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
            {!pauseOverview?.pauseState.isPaused ? (
              <button
                type="button"
                onClick={handlePauseAllSubscriptions}
                disabled={runningPauseBatch || loading}
                style={{
                  padding: "10px 18px",
                  borderRadius: "10px",
                  border: "1px solid rgba(245, 158, 11, 0.5)",
                  background: "rgba(245, 158, 11, 0.16)",
                  color: "#fcd34d",
                  fontWeight: 700,
                  fontSize: "13px",
                  cursor: runningPauseBatch ? "wait" : "pointer",
                  opacity: runningPauseBatch ? 0.7 : 1,
                }}
              >
                {runningPauseBatch ? "Pausing Subscriptions..." : "⏸ Pause Subscriptions & Hide Site UI"}
              </button>
            ) : (
              <>
                {pauseOverview.counts.activeRazorpay > 0 && (
                  <button
                    type="button"
                    onClick={handlePauseAllSubscriptions}
                    disabled={runningPauseBatch || runningResumeBatch || loading}
                    style={{
                      padding: "10px 18px",
                      borderRadius: "10px",
                      border: "1px solid rgba(245, 158, 11, 0.5)",
                      background: "rgba(245, 158, 11, 0.16)",
                      color: "#fcd34d",
                      fontWeight: 700,
                      fontSize: "13px",
                      cursor: runningPauseBatch ? "wait" : "pointer",
                      opacity: runningPauseBatch ? 0.7 : 1,
                    }}
                  >
                    {runningPauseBatch
                      ? "Pausing Remaining..."
                      : `⏸ Pause Remaining Active (${pauseOverview.counts.activeRazorpay})`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResumeAllSubscriptions}
                  disabled={runningResumeBatch || runningPauseBatch || loading}
                  style={{
                    padding: "10px 18px",
                    borderRadius: "10px",
                    border: "1px solid rgba(16, 185, 129, 0.5)",
                    background: "rgba(16, 185, 129, 0.18)",
                    color: "#6ee7b7",
                    fontWeight: 700,
                    fontSize: "13px",
                    cursor: runningResumeBatch ? "wait" : "pointer",
                    opacity: runningResumeBatch ? 0.7 : 1,
                  }}
                >
                {runningResumeBatch ? "Relaunching..." : "▶ Relaunch & Resume All Autopays"}
              </button>
              </>
            )}
          </div>
        </div>

        {pauseBatchReport && (
          <div
            style={{
              marginTop: "14px",
              padding: "10px 14px",
              borderRadius: "8px",
              background: "rgba(16,185,129,0.12)",
              border: "1px solid rgba(16,185,129,0.3)",
              color: "#6ee7b7",
              fontSize: "13px",
            }}
          >
            {pauseBatchReport}
          </div>
        )}

        {pauseBatchFailures.length > 0 && (
          <div
            style={{
              marginTop: "10px",
              padding: "12px 14px",
              borderRadius: "8px",
              background: "rgba(239,68,68,0.1)",
              border: "1px solid rgba(239,68,68,0.3)",
              color: "#fca5a5",
              fontSize: "12px",
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: "6px" }}>
              Attention Needed ({pauseBatchFailures.length} subscription{pauseBatchFailures.length === 1 ? "" : "s"}):
            </div>
            <ul style={{ margin: 0, paddingLeft: "18px", display: "grid", gap: "4px" }}>
              {pauseBatchFailures.map((f) => (
                <li key={f.id}>
                  <strong>{f.email || f.id}</strong> ({f.razorpaySubscriptionId || "no-id"}): {f.error}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section
        style={{
          borderRadius: "20px",
          border: "1px solid rgba(255,255,255,0.08)",
          background: "rgba(255,255,255,0.03)",
          overflow: "hidden",
        }}
      >
        {loading ? (
          <div style={{ padding: "32px", color: "var(--text-secondary)" }}>Loading subscriptions...</div>
        ) : error ? (
          <div style={{ padding: "32px", color: "#fca5a5" }}>{error}</div>
        ) : rows.length === 0 ? (
          <div style={{ padding: "32px", color: "var(--text-secondary)" }}>
            No Insights subscriptions recorded yet.
          </div>
        ) : (
          <>
            <div
              style={{
                padding: "16px 24px",
                borderBottom: "1px solid rgba(255,255,255,0.08)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "12px",
              }}
            >
              <h2 style={{ fontSize: "16px", fontWeight: 600, margin: 0 }}>
                Records ({filteredRows.length} shown of {rows.length})
              </h2>
              <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <label htmlFor="status-filter" style={{ fontSize: "13px", color: "var(--text-secondary)" }}>
                    Status:
                  </label>
                  <select
                    id="status-filter"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    style={{
                      background: "rgba(255,255,255,0.06)",
                      border: "1px solid rgba(255,255,255,0.12)",
                      borderRadius: "8px",
                      color: "#fff",
                      padding: "6px 12px",
                      fontSize: "13px",
                      cursor: "pointer",
                      outline: "none",
                    }}
                  >
                    <option value="ALL">All Statuses</option>
                    {uniqueStatuses.sort().map((status) => (
                      <option key={status} value={status}>
                        {status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <label htmlFor="start-date" style={{ fontSize: "13px", color: "var(--text-secondary)" }}>
                    From:
                  </label>
                  <input
                    type="date"
                    id="start-date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    style={{
                      background: "rgba(255,255,255,0.06)",
                      border: "1px solid rgba(255,255,255,0.12)",
                      borderRadius: "8px",
                      color: "#fff",
                      padding: "5px 12px",
                      fontSize: "13px",
                      outline: "none",
                      colorScheme: "dark",
                    }}
                  />
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <label htmlFor="end-date" style={{ fontSize: "13px", color: "var(--text-secondary)" }}>
                    To:
                  </label>
                  <input
                    type="date"
                    id="end-date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    style={{
                      background: "rgba(255,255,255,0.06)",
                      border: "1px solid rgba(255,255,255,0.12)",
                      borderRadius: "8px",
                      color: "#fff",
                      padding: "5px 12px",
                      fontSize: "13px",
                      outline: "none",
                      colorScheme: "dark",
                    }}
                  />
                </div>

                {(startDate || endDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate("")
                      setEndDate("")
                    }}
                    style={{
                      padding: "6px 12px",
                      borderRadius: "8px",
                      border: "1px solid rgba(255,255,255,0.15)",
                      background: "rgba(255,255,255,0.06)",
                      color: "#e2e8f0",
                      fontSize: "13px",
                      cursor: "pointer",
                      outline: "none",
                      transition: "all 0.2s",
                    }}
                    onMouseOver={(e) => {
                      e.currentTarget.style.background = "rgba(255,255,255,0.12)"
                    }}
                    onMouseOut={(e) => {
                      e.currentTarget.style.background = "rgba(255,255,255,0.06)"
                    }}
                  >
                    Clear Dates
                  </button>
                )}

                <button
                  type="button"
                  onClick={exportToCsv}
                  style={{
                    marginLeft: "4px",
                    padding: "6px 12px",
                    borderRadius: "8px",
                    border: "1px solid rgba(250,204,21,0.35)",
                    background: "rgba(250,204,21,0.12)",
                    color: "#fde68a",
                    fontWeight: 600,
                    fontSize: "13px",
                    cursor: "pointer",
                    outline: "none",
                    transition: "all 0.2s",
                  }}
                  onMouseOver={(e) => {
                    e.currentTarget.style.background = "rgba(250,204,21,0.2)"
                  }}
                  onMouseOut={(e) => {
                    e.currentTarget.style.background = "rgba(250,204,21,0.12)"
                  }}
                >
                  Export to Excel
                </button>
                <button
                  type="button"
                  onClick={handleFetchAllPhones}
                  disabled={isFetchingPhones}
                  style={{
                    marginLeft: "8px",
                    padding: "6px 12px",
                    borderRadius: "8px",
                    border: "1px solid rgba(16,185,129,0.35)",
                    background: "rgba(16,185,129,0.12)",
                    color: "#6ee7b7",
                    fontWeight: 600,
                    fontSize: "13px",
                    cursor: isFetchingPhones ? "not-allowed" : "pointer",
                    outline: "none",
                    transition: "all 0.2s",
                    opacity: isFetchingPhones ? 0.6 : 1,
                  }}
                  onMouseOver={(e) => {
                    e.currentTarget.style.background = "rgba(16,185,129,0.2)"
                  }}
                  onMouseOut={(e) => {
                    e.currentTarget.style.background = "rgba(16,185,129,0.12)"
                  }}
                >
                  {isFetchingPhones ? "Fetching Phones..." : "📞 Fetch Mobile Numbers"}
                </button>
              </div>
            </div>

            {filteredRows.length === 0 ? (
              <div style={{ padding: "48px 32px", color: "var(--text-secondary)", textAlign: "center" }}>
                No subscriptions match the selected filters.
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "1220px" }}>
                  <thead>
                    <tr style={{ background: "rgba(255,255,255,0.03)", textAlign: "left" }}>
                      <th style={tableCellStyle}>User</th>
                      <th style={tableCellStyle}>Plan</th>
                      <th style={tableCellStyle}>Status</th>
                      <th style={tableCellStyle}>Purchases</th>
                      <th style={tableCellStyle}>Billing Window</th>
                      <th style={tableCellStyle}>Last Charge</th>
                      <th style={tableCellStyle}>Provider IDs</th>
                      <th style={tableCellStyle}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map((row) => {
                      const canReconcile = canReconcileSubscription(row)
                      const isReconciling = reconcilingId === row.id
                      const isManual = row.source === "manual_neft" || row.razorpayPlanId === "MANUAL_GRANT"
                      const isRevoking = revokingId === row.id

                      return (
                        <tr key={row.id}>
                          <td style={tableCellStyle}>
                            <div style={{ fontWeight: 600 }}>{row.userName || "Unknown"}</div>
                            <div style={{ color: "var(--text-secondary)", marginTop: "4px" }}>{row.userEmail || "No email"}</div>
                            {row.userPhone ? (
                              <div style={{ marginTop: "6px", display: "flex", alignItems: "center", gap: "6px" }}>
                                <span style={{ fontSize: "12px", fontFamily: "monospace", color: "var(--text-primary)" }}>
                                  {row.userPhone}
                                </span>
                                <a
                                  href={`https://wa.me/${row.userPhone.replace(/[^0-9]/g, "")}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Chat on WhatsApp"
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    width: "20px",
                                    height: "20px",
                                    borderRadius: "4px",
                                    background: "rgba(37, 211, 102, 0.15)",
                                    color: "#25D366",
                                    textDecoration: "none",
                                    fontSize: "11px",
                                  }}
                                >
                                  💬
                                </a>
                                <a
                                  href={`tel:${row.userPhone}`}
                                  title="Call phone"
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    width: "20px",
                                    height: "20px",
                                    borderRadius: "4px",
                                    background: "rgba(245, 184, 0, 0.15)",
                                    color: "var(--gold)",
                                    textDecoration: "none",
                                    fontSize: "11px",
                                  }}
                                >
                                  📞
                                </a>
                              </div>
                            ) : null}
                            {row.secondaryEmails && row.secondaryEmails.length > 0 ? (
                              <div style={{ marginTop: "6px", display: "flex", flexDirection: "column", gap: "3px" }}>
                                {row.secondaryEmails.map((sec) => (
                                  <span
                                    key={sec.id}
                                    style={{
                                      fontSize: "11px",
                                      color: "#6ee7b7",
                                      background: "rgba(16,185,129,0.12)",
                                      border: "1px solid rgba(16,185,129,0.3)",
                                      borderRadius: "4px",
                                      padding: "2px 6px",
                                      display: "inline-block",
                                      width: "fit-content",
                                    }}
                                  >
                                    + Granted: {sec.email}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                          </td>
                          <td style={tableCellStyle}>
                            <div style={{ textTransform: "capitalize", fontWeight: 600 }}>{row.planKey}</div>
                            {isManual ? (
                              <div style={{ marginTop: "6px" }}>
                                <span
                                  style={{
                                    display: "inline-block",
                                    padding: "3px 8px",
                                    borderRadius: "6px",
                                    background: "rgba(59,130,246,0.15)",
                                    color: "#93c5fd",
                                    border: "1px solid rgba(59,130,246,0.3)",
                                    fontSize: "11px",
                                    fontWeight: 700,
                                    letterSpacing: "0.04em",
                                  }}
                                >
                                  MANUAL (NEFT)
                                </span>
                              </div>
                            ) : null}
                            <div style={{ color: "var(--text-secondary)", marginTop: "4px" }}>
                              Created {formatDate(row.createdAt)}
                            </div>
                          </td>
                          <td style={tableCellStyle}>
                            <div style={{ textTransform: "capitalize", fontWeight: 600 }}>{row.status.replace(/_/g, " ")}</div>
                            {row.status.toLowerCase() === "pending" ? (() => {
                              const hasCaptured = (row.paidCount ?? 0) > 0 || row.latestCharge?.status === "captured"
                              if (!hasCaptured) {
                                return (
                                  <div style={{ marginTop: "4px" }}>
                                    <span
                                      style={{
                                        fontSize: "11px",
                                        color: "#9ca3af",
                                        background: "rgba(255,255,255,0.06)",
                                        border: "1px solid rgba(255,255,255,0.12)",
                                        borderRadius: "4px",
                                        padding: "2px 6px",
                                        display: "inline-block",
                                      }}
                                    >
                                      Initial Payment Pending
                                    </span>
                                  </div>
                                )
                              }

                              const anchorStr = row.currentStartAt || row.updatedAt
                              const anchorTime = anchorStr ? new Date(anchorStr).getTime() : 0
                              const graceEnd = anchorTime + 7 * 24 * 60 * 60 * 1000
                              const msRemaining = graceEnd - Date.now()
                              const daysRemaining = Math.max(0, Math.ceil(msRemaining / (1000 * 60 * 60 * 24)))
                              const isGraceActive = msRemaining > 0

                              return (
                                <div style={{ marginTop: "6px" }}>
                                  {isGraceActive ? (
                                    <span
                                      style={{
                                        fontSize: "11px",
                                        fontWeight: 600,
                                        color: "#60a5fa",
                                        background: "rgba(59,130,246,0.15)",
                                        border: "1px solid rgba(59,130,246,0.3)",
                                        borderRadius: "4px",
                                        padding: "2px 6px",
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: "4px",
                                      }}
                                      title={`7-day renewal grace period active until ${formatDate(new Date(graceEnd).toISOString())}. Articles access is granted.`}
                                    >
                                      🛡️ Grace Active ({daysRemaining}d left)
                                    </span>
                                  ) : (
                                    <span
                                      style={{
                                        fontSize: "11px",
                                        fontWeight: 600,
                                        color: "#f87171",
                                        background: "rgba(239,68,68,0.15)",
                                        border: "1px solid rgba(239,68,68,0.3)",
                                        borderRadius: "4px",
                                        padding: "2px 6px",
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: "4px",
                                      }}
                                      title={`7-day renewal grace period expired on ${formatDate(new Date(graceEnd).toISOString())}. Articles access is blocked.`}
                                    >
                                      ⚠️ Grace Expired
                                    </span>
                                  )}
                                </div>
                              )
                            })() : null}
                            {(() => {
                              const reason = getCancellationReasonDetails(row)
                              if (!reason) return null
                              return (
                                <div style={{ marginTop: "6px" }}>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedNotesRow(row)}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "4px",
                                      padding: "3px 8px",
                                      borderRadius: "6px",
                                      background: reason.type === "bank_mandate" ? "rgba(245,158,11,0.15)" : "rgba(239,68,68,0.15)",
                                      color: reason.type === "bank_mandate" ? "#fcd34d" : "#fca5a5",
                                      border: reason.type === "bank_mandate" ? "1px solid rgba(245,158,11,0.3)" : "1px solid rgba(239,68,68,0.3)",
                                      fontSize: "11px",
                                      fontWeight: 600,
                                      cursor: "pointer",
                                      textAlign: "left",
                                    }}
                                    title={`${reason.title}: ${reason.explanation}`}
                                  >
                                    ℹ️ {reason.title}
                                  </button>
                                </div>
                              )
                            })()}
                            {row.cancelAtCycleEnd ? (
                              <div style={{ color: "#fcd34d", marginTop: "6px" }}>Cycle-end cancellation requested</div>
                            ) : null}
                            {row.cancelRequestedAt ? (
                              <div style={{ color: "var(--text-secondary)", marginTop: "6px" }}>
                                Requested {formatDate(row.cancelRequestedAt)}
                              </div>
                            ) : null}
                          </td>
                          <td style={tableCellStyle}>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                              <div style={{ fontWeight: 700, fontSize: "14px", color: "var(--gold)" }}>
                                {row.paidCount ?? (row.status.toLowerCase() === "active" ? 1 : 0)}
                              </div>
                              {row.charges && row.charges.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => setSelectedChargesRow(row)}
                                  style={{
                                    padding: "2px 7px",
                                    borderRadius: "6px",
                                    background: "rgba(250,204,21,0.12)",
                                    border: "1px solid rgba(250,204,21,0.3)",
                                    color: "#fde68a",
                                    fontSize: "11px",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                  }}
                                  title="View payment & renewal invoice history"
                                >
                                  💳 History ({row.charges.length})
                                </button>
                              ) : null}
                            </div>
                            <div style={{ color: "var(--text-secondary)", fontSize: "11px", marginTop: "2px" }}>
                              {(row.paidCount ?? (row.status.toLowerCase() === "active" ? 1 : 0)) === 0
                                ? "No Payment"
                                : (row.paidCount ?? 1) === 1
                                ? "Initial Purchase"
                                : `Renewed ${(row.paidCount ?? 1) - 1}x`}
                            </div>
                          </td>
                          <td style={tableCellStyle}>
                            <div>Start: {formatDate(row.currentStartAt)}</div>
                            <div style={{ marginTop: "6px" }}>End: {formatDate(row.currentEndAt)}</div>
                            {row.cancelledAt ? (
                              <div style={{ marginTop: "6px" }}>Cancelled: {formatDate(row.cancelledAt)}</div>
                            ) : null}
                            {row.endedAt ? (
                              <div style={{ marginTop: "6px" }}>Ended: {formatDate(row.endedAt)}</div>
                            ) : null}
                          </td>
                          <td style={tableCellStyle}>
                            {row.latestCharge ? (
                              <>
                                <div>
                                  {row.latestCharge.currency} {(row.latestCharge.amount / 100).toFixed(2)}
                                </div>
                                <div style={{ marginTop: "6px", textTransform: "capitalize" }}>
                                  {row.latestCharge.status}
                                </div>
                                {row.latestCharge.chargedAt ? (
                                  <div style={{ color: "var(--text-secondary)", marginTop: "6px" }}>
                                    {formatDate(row.latestCharge.chargedAt)}
                                  </div>
                                ) : null}
                                {row.latestCharge.failureReason ? (
                                  <div style={{ color: "#fca5a5", marginTop: "6px" }}>
                                    {row.latestCharge.failureReason}
                                  </div>
                                ) : null}
                              </>
                            ) : (
                              <span style={{ color: "var(--text-secondary)" }}>No charge recorded yet</span>
                            )}
                          </td>
                          <td style={tableCellStyle}>
                            {isManual ? (
                              <>
                                <div style={{ color: "#93c5fd", fontWeight: 600 }}>Manual Offline Grant</div>
                                {row.notes?.utrNumber ? (
                                  <div style={{ color: "var(--text-secondary)", marginTop: "4px" }}>
                                    UTR: <code style={{ color: "#FFC72C" }}>{row.notes.utrNumber}</code>
                                  </div>
                                ) : null}
                                {row.notes?.paymentMethod ? (
                                  <div style={{ color: "var(--text-secondary)", marginTop: "4px" }}>
                                    Method: {row.notes.paymentMethod}
                                  </div>
                                ) : null}
                              </>
                            ) : (
                              <>
                                <div style={{ wordBreak: "break-all" }}>{row.razorpaySubscriptionId || "No subscription ID"}</div>
                                <div style={{ color: "var(--text-secondary)", marginTop: "6px", wordBreak: "break-all" }}>
                                  {row.razorpayPlanId}
                                </div>
                                {row.latestCharge?.razorpayPaymentId ? (
                                  <div style={{ color: "var(--text-secondary)", marginTop: "6px", wordBreak: "break-all" }}>
                                    Payment: {row.latestCharge.razorpayPaymentId}
                                  </div>
                                ) : null}
                              </>
                            )}
                          </td>
                          <td style={tableCellStyle}>
                            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                              {row.razorpaySubscriptionId ? (
                                <button
                                  type="button"
                                  onClick={() => handleSyncSubscription(row)}
                                  disabled={syncingId === row.id}
                                  style={{
                                    padding: "6px 10px",
                                    borderRadius: "6px",
                                    border: "1px solid rgba(16,185,129,0.35)",
                                    background: "rgba(16,185,129,0.12)",
                                    color: "#6ee7b7",
                                    fontWeight: 600,
                                    fontSize: "12px",
                                    cursor: syncingId === row.id ? "wait" : "pointer",
                                    opacity: syncingId === row.id ? 0.7 : 1,
                                  }}
                                  title="Poll Razorpay to sync this subscription and capture new invoices"
                                >
                                  {syncingId === row.id ? "Syncing..." : "🔄 Sync Razorpay"}
                                </button>
                              ) : null}

                              {canReconcile ? (
                                <button
                                  type="button"
                                  onClick={() => reconcilePayment(row)}
                                  disabled={isReconciling}
                                  style={{
                                    padding: "6px 10px",
                                    borderRadius: "6px",
                                    border: "1px solid rgba(250,204,21,0.35)",
                                    background: "rgba(250,204,21,0.12)",
                                    color: "#fde68a",
                                    fontWeight: 600,
                                    fontSize: "12px",
                                    cursor: isReconciling ? "wait" : "pointer",
                                    opacity: isReconciling ? 0.7 : 1,
                                  }}
                                >
                                  {isReconciling ? "Reconciling..." : "Reconcile Payment"}
                                </button>
                              ) : null}

                              <button
                                type="button"
                                onClick={() => openExtendAccessModal(row)}
                                style={{
                                  padding: "6px 10px",
                                  borderRadius: "6px",
                                  border: "1px solid rgba(16,185,129,0.35)",
                                  background: "rgba(16,185,129,0.12)",
                                  color: "#6ee7b7",
                                  fontWeight: 600,
                                  fontSize: "12px",
                                  cursor: "pointer",
                                }}
                                title="Extend membership access for manual or offline payment"
                              >
                                ➕ Extend Access
                              </button>

                              <button
                                type="button"
                                onClick={() => setSelectedNotesRow(row)}
                                style={{
                                  padding: "6px 10px",
                                  borderRadius: "6px",
                                  border: "1px solid rgba(255,255,255,0.15)",
                                  background: "rgba(255,255,255,0.06)",
                                  color: "#e2e8f0",
                                  fontSize: "12px",
                                  cursor: "pointer",
                                }}
                              >
                                {isManual ? "View Offline Details" : "View Details"}
                              </button>

                              <button
                                type="button"
                                onClick={() => openEditModal(row)}
                                style={{
                                  padding: "6px 10px",
                                  borderRadius: "6px",
                                  border: "1px solid rgba(59,130,246,0.35)",
                                  background: "rgba(59,130,246,0.12)",
                                  color: "#93c5fd",
                                  fontWeight: 600,
                                  fontSize: "12px",
                                  cursor: "pointer",
                                }}
                              >
                                Edit Details
                              </button>

                              <button
                                type="button"
                                onClick={() => handleResendEmail(row)}
                                disabled={resendingId === row.id}
                                style={{
                                  padding: "6px 10px",
                                  borderRadius: "6px",
                                  border: "1px solid rgba(250,204,21,0.35)",
                                  background: "rgba(250,204,21,0.12)",
                                  color: "#fde68a",
                                  fontWeight: 600,
                                  fontSize: "12px",
                                  cursor: resendingId === row.id ? "wait" : "pointer",
                                  opacity: resendingId === row.id ? 0.7 : 1,
                                }}
                              >
                                {resendingId === row.id ? "Sending..." : "Resend Email"}
                              </button>

                              {isManual && row.status === "active" ? (
                                <button
                                  type="button"
                                  onClick={() => handleRevokeManualAccess(row)}
                                  disabled={isRevoking}
                                  style={{
                                    padding: "6px 10px",
                                    borderRadius: "6px",
                                    border: "1px solid rgba(239,68,68,0.35)",
                                    background: "rgba(239,68,68,0.12)",
                                    color: "#fca5a5",
                                    fontWeight: 600,
                                    fontSize: "12px",
                                    cursor: isRevoking ? "wait" : "pointer",
                                    opacity: isRevoking ? 0.7 : 1,
                                  }}
                                >
                                  {isRevoking ? "Revoking..." : "Revoke Access"}
                                </button>
                              ) : null}

                              {!canReconcile && !row.notes && (!isManual || row.status !== "active") ? (
                                <span style={{ color: "var(--text-secondary)" }}>-</span>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      {/* Grant Manual Access Modal */}
      {showGrantModal ? (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "rgba(0,0,0,0.75)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <div
            style={{
              background: "#121216",
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: "16px",
              width: "100%",
              maxWidth: "520px",
              padding: "28px",
              boxShadow: "0 20px 40px rgba(0,0,0,0.8)",
              color: "#fff",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
              <h2 style={{ fontSize: "20px", fontWeight: 700, margin: 0 }}>Grant Manual Access (NEFT / Offline)</h2>
              <button
                type="button"
                onClick={() => setShowGrantModal(false)}
                style={{
                  background: "none",
                  border: "none",
                  color: "#9ca3af",
                  fontSize: "20px",
                  cursor: "pointer",
                }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleGrantManualAccess} style={{ display: "grid", gap: "16px" }}>
              <div>
                <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                  User Email Address *
                </label>
                <input
                  type="email"
                  required
                  placeholder="customer@example.com"
                  value={modalEmail}
                  onChange={(e) => setModalEmail(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px 14px",
                    borderRadius: "8px",
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.15)",
                    color: "#fff",
                    fontSize: "14px",
                    outline: "none",
                  }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                  User Full Name (Optional)
                </label>
                <input
                  type="text"
                  placeholder="Rahul Sharma"
                  value={modalName}
                  onChange={(e) => setModalName(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px 14px",
                    borderRadius: "8px",
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.15)",
                    color: "#fff",
                    fontSize: "14px",
                    outline: "none",
                  }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                  Select Preset Duration *
                </label>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "6px" }}>
                  <button
                    type="button"
                    onClick={() => {
                      setModalDurationPreset("1_month")
                      setModalAmountPaid("0.01")
                      setModalPaymentMethod("FREE_GRANT")
                    }}
                    style={{
                      padding: "10px 4px",
                      borderRadius: "10px",
                      border: modalDurationPreset === "1_month" ? "2px solid #FFC72C" : "1px solid rgba(255,255,255,0.15)",
                      background: modalDurationPreset === "1_month" ? "rgba(255,199,44,0.12)" : "rgba(255,255,255,0.04)",
                      color: modalDurationPreset === "1_month" ? "#FFC72C" : "#ccc",
                      fontWeight: 700,
                      cursor: "pointer",
                      fontSize: "12px",
                      textAlign: "center",
                    }}
                  >
                    1 Month Free<br />
                    <span style={{ fontSize: "10px", fontWeight: 400, opacity: 0.8 }}>₹0 (Complimentary)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setModalDurationPreset("2_months")
                      setModalAmountPaid("0.01")
                      setModalPaymentMethod("FREE_GRANT")
                    }}
                    style={{
                      padding: "10px 4px",
                      borderRadius: "10px",
                      border: modalDurationPreset === "2_months" ? "2px solid #FFC72C" : "1px solid rgba(255,255,255,0.15)",
                      background: modalDurationPreset === "2_months" ? "rgba(255,199,44,0.12)" : "rgba(255,255,255,0.04)",
                      color: modalDurationPreset === "2_months" ? "#FFC72C" : "#ccc",
                      fontWeight: 700,
                      cursor: "pointer",
                      fontSize: "12px",
                      textAlign: "center",
                    }}
                  >
                    2 Months Free<br />
                    <span style={{ fontSize: "10px", fontWeight: 400, opacity: 0.8 }}>₹0 (Complimentary)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setModalDurationPreset("3_months")
                      setModalAmountPaid("2999")
                      if (modalPaymentMethod === "FREE_GRANT") setModalPaymentMethod("NEFT")
                    }}
                    style={{
                      padding: "10px 4px",
                      borderRadius: "10px",
                      border: modalDurationPreset === "3_months" ? "2px solid #FFC72C" : "1px solid rgba(255,255,255,0.15)",
                      background: modalDurationPreset === "3_months" ? "rgba(255,199,44,0.12)" : "rgba(255,255,255,0.04)",
                      color: modalDurationPreset === "3_months" ? "#FFC72C" : "#ccc",
                      fontWeight: 700,
                      cursor: "pointer",
                      fontSize: "12px",
                      textAlign: "center",
                    }}
                  >
                    3 Months Pass<br />
                    <span style={{ fontSize: "10px", fontWeight: 400, opacity: 0.8 }}>₹2,999</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setModalDurationPreset("1_year")
                      setModalAmountPaid("9999")
                      if (modalPaymentMethod === "FREE_GRANT") setModalPaymentMethod("NEFT")
                    }}
                    style={{
                      padding: "10px 4px",
                      borderRadius: "10px",
                      border: modalDurationPreset === "1_year" ? "2px solid #FFC72C" : "1px solid rgba(255,255,255,0.15)",
                      background: modalDurationPreset === "1_year" ? "rgba(255,199,44,0.12)" : "rgba(255,255,255,0.04)",
                      color: modalDurationPreset === "1_year" ? "#FFC72C" : "#ccc",
                      fontWeight: 700,
                      cursor: "pointer",
                      fontSize: "12px",
                      textAlign: "center",
                    }}
                  >
                    1 Year Pass<br />
                    <span style={{ fontSize: "10px", fontWeight: 400, opacity: 0.8 }}>₹9,999</span>
                  </button>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                    Payment Method
                  </label>
                  <select
                    value={modalPaymentMethod}
                    onChange={(e) => setModalPaymentMethod(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      background: "#1f1f24",
                      border: "1px solid rgba(255,255,255,0.15)",
                      color: "#fff",
                      fontSize: "14px",
                      outline: "none",
                    }}
                  >
                    <option value="FREE_GRANT">Free / Complimentary (₹0)</option>
                    <option value="SUPER30_BONUS">Super30 Cohort Bonus</option>
                    <option value="NEFT">NEFT</option>
                    <option value="RTGS">RTGS</option>
                    <option value="IMPS">IMPS</option>
                    <option value="UPI_DIRECT">UPI Direct Transfer</option>
                    <option value="BANK_TRANSFER">Direct Bank Transfer</option>
                    <option value="CASH">Cash / Offline</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                    Amount Paid (₹)
                  </label>
                  <input
                    type="number"
                    placeholder="2999"
                    value={modalAmountPaid}
                    onChange={(e) => setModalAmountPaid(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      background: "rgba(255,255,255,0.06)",
                      border: "1px solid rgba(255,255,255,0.15)",
                      color: "#fff",
                      fontSize: "14px",
                      outline: "none",
                    }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                  UTR / Bank Transaction Reference Number
                </label>
                <input
                  type="text"
                  placeholder="e.g. UTR1234567890"
                  value={modalUtrNumber}
                  onChange={(e) => setModalUtrNumber(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px 14px",
                    borderRadius: "8px",
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.15)",
                    color: "#fff",
                    fontSize: "14px",
                    outline: "none",
                  }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                  Internal Admin Notes
                </label>
                <input
                  type="text"
                  placeholder="e.g. Received via HDFC Bank transfer on Aug 3"
                  value={modalAdminNotes}
                  onChange={(e) => setModalAdminNotes(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px 14px",
                    borderRadius: "8px",
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.15)",
                    color: "#fff",
                    fontSize: "14px",
                    outline: "none",
                  }}
                />
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "4px" }}>
                <input
                  type="checkbox"
                  id="send-email-check"
                  checked={modalSendEmail}
                  onChange={(e) => setModalSendEmail(e.target.checked)}
                  style={{ width: "16px", height: "16px", cursor: "pointer" }}
                />
                <label htmlFor="send-email-check" style={{ fontSize: "13px", color: "#d1d5db", cursor: "pointer" }}>
                  Send confirmation welcome email to customer
                </label>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "12px", marginTop: "12px" }}>
                <button
                  type="button"
                  onClick={() => setShowGrantModal(false)}
                  style={{
                    padding: "10px 18px",
                    borderRadius: "8px",
                    border: "1px solid rgba(255,255,255,0.15)",
                    background: "rgba(255,255,255,0.06)",
                    color: "#ccc",
                    fontSize: "13px",
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingGrant}
                  style={{
                    padding: "10px 20px",
                    borderRadius: "8px",
                    border: "1px solid #FFC72C",
                    background: "linear-gradient(180deg, #FFD54F 0%, #FFC72C 100%)",
                    color: "#000",
                    fontWeight: 700,
                    fontSize: "13px",
                    cursor: submittingGrant ? "wait" : "pointer",
                    opacity: submittingGrant ? 0.7 : 1,
                  }}
                >
                  {submittingGrant ? "Granting Access..." : "Grant Access Now"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* View Details Modal */}
      {selectedNotesRow ? (() => {
        const isManualRow = selectedNotesRow.source === "manual_neft" || selectedNotesRow.razorpayPlanId === "MANUAL_GRANT"
        const isRazorpayRow = Boolean(selectedNotesRow.razorpaySubscriptionId || selectedNotesRow.latestCharge?.razorpayPaymentId)
        
        const paymentMethodDisplay = selectedNotesRow.notes?.paymentMethod
          ? selectedNotesRow.notes.paymentMethod
          : isManualRow
            ? "NEFT (Manual Grant)"
            : isRazorpayRow
              ? "Razorpay (Card / UPI / Netbanking)"
              : "Online Payment"

        const utrDisplay = selectedNotesRow.notes?.utrNumber
          ? selectedNotesRow.notes.utrNumber
          : selectedNotesRow.latestCharge?.razorpayPaymentId
            ? selectedNotesRow.latestCharge.razorpayPaymentId
            : selectedNotesRow.razorpaySubscriptionId
              ? selectedNotesRow.razorpaySubscriptionId
              : "-"

        const utrLabel = isManualRow ? "UTR / Ref Number" : "Payment / Ref ID"

        return (
          <div
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 9999,
              background: "rgba(0,0,0,0.75)",
              backdropFilter: "blur(4px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "16px",
            }}
          >
            <div
              style={{
                background: "#121216",
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: "16px",
                width: "100%",
                maxWidth: "480px",
                padding: "24px",
                color: "#fff",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
                <h2 style={{ fontSize: "18px", fontWeight: 700, margin: 0 }}>
                  {isManualRow ? "Offline Grant & Note Details" : "Subscription Payment & Details"}
                </h2>
                <button
                  type="button"
                  onClick={() => setSelectedNotesRow(null)}
                  style={{ background: "none", border: "none", color: "#9ca3af", fontSize: "18px", cursor: "pointer" }}
                >
                  ✕
                </button>
              </div>

              <div style={{ background: "rgba(255,255,255,0.04)", borderRadius: "10px", padding: "16px", fontSize: "13px", lineHeight: "1.8" }}>
                <div><strong>User Email:</strong> {selectedNotesRow.userEmail || "-"}</div>
                <div><strong>User Name:</strong> {selectedNotesRow.userName || "-"}</div>
                <div>
                  <strong>Phone:</strong>{" "}
                  {selectedNotesRow.userPhone ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", marginLeft: "4px" }}>
                      <span style={{ fontFamily: "monospace" }}>{selectedNotesRow.userPhone}</span>
                      <a
                        href={`https://wa.me/${selectedNotesRow.userPhone.replace(/[^0-9]/g, "")}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: "#25D366", textDecoration: "underline", fontSize: "12px" }}
                      >
                        WhatsApp
                      </a>
                      <a
                        href={`tel:${selectedNotesRow.userPhone}`}
                        style={{ color: "var(--gold)", textDecoration: "underline", fontSize: "12px" }}
                      >
                        Call
                      </a>
                    </span>
                  ) : (
                    "-"
                  )}
                </div>
                <div><strong>Payment Method:</strong> <span style={{ color: isManualRow ? "#93c5fd" : "#6ee7b7", fontWeight: 600 }}>{paymentMethodDisplay}</span></div>
                <div><strong>{utrLabel}:</strong> <code style={{ color: "#FFC72C" }}>{utrDisplay}</code></div>
                <div><strong>Amount Paid:</strong> ₹{selectedNotesRow.notes?.amountPaid || (selectedNotesRow.latestCharge ? (selectedNotesRow.latestCharge.amount / 100).toFixed(0) : "-")}</div>
                {selectedNotesRow.notes?.adminNotes ? (
                  <div><strong>Admin Notes:</strong> {selectedNotesRow.notes.adminNotes}</div>
                ) : null}
                <div><strong>Granted / Created At:</strong> {selectedNotesRow.notes?.grantedAt ? formatDate(selectedNotesRow.notes.grantedAt) : formatDate(selectedNotesRow.createdAt)}</div>
                <div><strong>Valid Until:</strong> {formatDate(selectedNotesRow.currentEndAt)}</div>
                {selectedNotesRow.secondaryEmails && selectedNotesRow.secondaryEmails.length > 0 ? (
                  <div style={{ marginTop: "6px", paddingTop: "6px", borderTop: "1px dashed rgba(255,255,255,0.1)" }}>
                    <strong>Granted Secondary Emails:</strong>
                    <ul style={{ margin: "4px 0 0 0", paddingLeft: "18px", color: "#6ee7b7" }}>
                      {selectedNotesRow.secondaryEmails.map((sec) => (
                        <li key={sec.id}>{sec.email}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              {(() => {
                const cancellationReason = getCancellationReasonDetails(selectedNotesRow)
                if (!cancellationReason) return null

                return (
                  <div
                    style={{
                      marginTop: "14px",
                      padding: "14px 16px",
                      borderRadius: "10px",
                      background: cancellationReason.type === "bank_mandate" ? "rgba(245,158,11,0.08)" : "rgba(239,68,68,0.08)",
                      border: cancellationReason.type === "bank_mandate" ? "1px solid rgba(245,158,11,0.25)" : "1px solid rgba(239,68,68,0.25)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" }}>
                      <span style={{ fontSize: "16px" }}>⚠️</span>
                      <h4 style={{ margin: 0, fontSize: "14px", fontWeight: 700, color: cancellationReason.type === "bank_mandate" ? "#fcd34d" : "#fca5a5" }}>
                        Cancellation Reason: {cancellationReason.title}
                      </h4>
                    </div>
                    <p style={{ margin: 0, fontSize: "12px", color: "#e2e8f0", lineHeight: "1.6" }}>
                      {cancellationReason.explanation}
                    </p>
                    {selectedNotesRow.cancelledAt ? (
                      <div style={{ marginTop: "8px", fontSize: "11px", color: "#9ca3af" }}>
                        <strong>Cancelled On:</strong> {formatDate(selectedNotesRow.cancelledAt)}
                      </div>
                    ) : null}
                  </div>
                )
              })()}

              {selectedNotesRow.auditLogs && selectedNotesRow.auditLogs.length > 0 ? (
                <div style={{ marginTop: "14px", paddingTop: "12px", borderTop: "1px dashed rgba(255,255,255,0.1)" }}>
                  <div style={{ fontSize: "12px", fontWeight: 700, color: "#9ca3af", marginBottom: "8px" }}>
                    AUDIT & EVENT TIMELINE
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px", maxHeight: "150px", overflowY: "auto", paddingRight: "4px" }}>
                    {selectedNotesRow.auditLogs.map((log) => (
                      <div
                        key={log.id}
                        style={{
                          fontSize: "11px",
                          background: "rgba(255,255,255,0.03)",
                          border: "1px solid rgba(255,255,255,0.06)",
                          borderRadius: "6px",
                          padding: "6px 10px",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", color: "#d1d5db", fontWeight: 600 }}>
                          <span>{log.action.replace(/_/g, " ")}</span>
                          <span style={{ color: "#9ca3af", fontWeight: 400 }}>{formatDate(log.createdAt)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginTop: "20px" }}>
                <div style={{ display: "flex", gap: "10px" }}>
                  <button
                    type="button"
                    onClick={() => {
                      const rowToExtend = selectedNotesRow
                      setSelectedNotesRow(null)
                      openExtendAccessModal(rowToExtend)
                    }}
                    style={{
                      padding: "8px 14px",
                      borderRadius: "8px",
                      border: "1px solid rgba(16,185,129,0.4)",
                      background: "rgba(16,185,129,0.15)",
                      color: "#6ee7b7",
                      fontWeight: 700,
                      fontSize: "13px",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                    }}
                  >
                    ➕ Extend Access
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const rowToEdit = selectedNotesRow
                      setSelectedNotesRow(null)
                      openEditModal(rowToEdit)
                    }}
                    style={{
                      padding: "8px 14px",
                      borderRadius: "8px",
                      border: "1px solid rgba(59,130,246,0.4)",
                      background: "rgba(59,130,246,0.15)",
                      color: "#93c5fd",
                      fontWeight: 700,
                      fontSize: "13px",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                    }}
                  >
                    ✏️ Edit Details
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const rowToResend = selectedNotesRow
                      setSelectedNotesRow(null)
                      handleResendEmail(rowToResend)
                    }}
                    disabled={resendingId === selectedNotesRow.id}
                    style={{
                      padding: "8px 14px",
                      borderRadius: "8px",
                      border: "1px solid #FFC72C",
                      background: "rgba(255,199,44,0.15)",
                      color: "#FFC72C",
                      fontWeight: 700,
                      fontSize: "13px",
                      cursor: resendingId === selectedNotesRow.id ? "wait" : "pointer",
                      opacity: resendingId === selectedNotesRow.id ? 0.7 : 1,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                    }}
                  >
                    {resendingId === selectedNotesRow.id ? "Sending Email..." : "✉️ Resend Email"}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedNotesRow(null)}
                  style={{
                    padding: "8px 16px",
                    borderRadius: "8px",
                    border: "1px solid rgba(255,255,255,0.15)",
                    background: "rgba(255,255,255,0.08)",
                    color: "#fff",
                    fontSize: "13px",
                    cursor: "pointer",
                  }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )
      })() : null}

      {/* Payment & Renewal History Modal */}
      {selectedChargesRow ? (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "rgba(0,0,0,0.75)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <div
            style={{
              background: "#121216",
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: "16px",
              width: "100%",
              maxWidth: "680px",
              maxHeight: "90vh",
              display: "flex",
              flexDirection: "column",
              color: "#fff",
              overflow: "hidden",
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                padding: "20px 24px",
                borderBottom: "1px solid rgba(255,255,255,0.08)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <h2 style={{ fontSize: "18px", fontWeight: 700, margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
                  💳 Payment & Renewal History
                </h2>
                <div style={{ fontSize: "12px", color: "var(--text-secondary)", marginTop: "4px" }}>
                  {selectedChargesRow.userName || "Subscriber"} ({selectedChargesRow.userEmail})
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedChargesRow(null)}
                style={{ background: "none", border: "none", color: "#9ca3af", fontSize: "20px", cursor: "pointer" }}
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: "20px 24px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "16px" }}>
              {/* Summary Bar */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "12px",
                  padding: "12px 16px",
                  background: "rgba(255,255,255,0.04)",
                  borderRadius: "10px",
                  border: "1px solid rgba(255,255,255,0.08)",
                }}
              >
                <div>
                  <div style={{ fontSize: "11px", color: "var(--text-secondary)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    Razorpay Subscription
                  </div>
                  <code style={{ fontSize: "13px", color: "#FFC72C", fontWeight: 600 }}>
                    {selectedChargesRow.razorpaySubscriptionId || "Manual / Offline Grant"}
                  </code>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  {selectedChargesRow.razorpaySubscriptionId ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await handleSyncSubscription(selectedChargesRow)
                        // Refresh selectedChargesRow from updated state
                        const updated = rows.find((r) => r.id === selectedChargesRow.id)
                        if (updated) setSelectedChargesRow(updated)
                      }}
                      disabled={syncingId === selectedChargesRow.id}
                      style={{
                        padding: "6px 12px",
                        borderRadius: "8px",
                        border: "1px solid rgba(16,185,129,0.35)",
                        background: "rgba(16,185,129,0.12)",
                        color: "#6ee7b7",
                        fontWeight: 600,
                        fontSize: "12px",
                        cursor: syncingId === selectedChargesRow.id ? "wait" : "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                      }}
                    >
                      {syncingId === selectedChargesRow.id ? "Syncing..." : "🔄 Sync Live from Razorpay"}
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Charges List */}
              {(!selectedChargesRow.charges || selectedChargesRow.charges.length === 0) ? (
                <div style={{ padding: "32px", textAlign: "center", color: "var(--text-secondary)", fontSize: "13px" }}>
                  No recorded invoice charges found in the database.
                  {selectedChargesRow.razorpaySubscriptionId ? (
                    <div style={{ marginTop: "8px" }}>
                      Click <strong>"Sync Live from Razorpay"</strong> above to poll all past and current invoices.
                    </div>
                  ) : null}
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  <div style={{ fontSize: "12px", fontWeight: 700, color: "var(--text-secondary)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    Invoices & Charges Recorded ({selectedChargesRow.charges.length})
                  </div>
                  {selectedChargesRow.charges.map((charge, idx) => {
                    const isCaptured = charge.status.toLowerCase() === "captured"
                    const isFailed = charge.status.toLowerCase() === "failed"
                    // Determine cycle label (charges are ordered descending by createdAt)
                    const cycleNum = selectedChargesRow.charges!.length - idx
                    const isRenewal = cycleNum > 1

                    return (
                      <div
                        key={charge.id}
                        style={{
                          padding: "16px",
                          borderRadius: "12px",
                          background: isCaptured
                            ? "rgba(16,185,129,0.04)"
                            : isFailed
                              ? "rgba(239,68,68,0.04)"
                              : "rgba(255,255,255,0.03)",
                          border: isCaptured
                            ? "1px solid rgba(16,185,129,0.2)"
                            : isFailed
                              ? "1px solid rgba(239,68,68,0.2)"
                              : "1px solid rgba(255,255,255,0.08)",
                          display: "flex",
                          flexDirection: "column",
                          gap: "10px",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <span
                              style={{
                                padding: "3px 8px",
                                borderRadius: "6px",
                                background: isRenewal ? "rgba(250,204,21,0.15)" : "rgba(59,130,246,0.15)",
                                color: isRenewal ? "#fde68a" : "#93c5fd",
                                border: isRenewal ? "1px solid rgba(250,204,21,0.3)" : "1px solid rgba(59,130,246,0.3)",
                                fontSize: "11px",
                                fontWeight: 700,
                              }}
                            >
                              {isRenewal ? `Cycle #${cycleNum} (Renewal)` : `Cycle #1 (Initial)`}
                            </span>
                            <span
                              style={{
                                padding: "3px 8px",
                                borderRadius: "6px",
                                background: isCaptured
                                  ? "rgba(16,185,129,0.15)"
                                  : isFailed
                                    ? "rgba(239,68,68,0.15)"
                                    : "rgba(245,158,11,0.15)",
                                color: isCaptured ? "#6ee7b7" : isFailed ? "#fca5a5" : "#fcd34d",
                                border: isCaptured
                                  ? "1px solid rgba(16,185,129,0.3)"
                                  : isFailed
                                    ? "1px solid rgba(239,68,68,0.3)"
                                    : "1px solid rgba(245,158,11,0.3)",
                                fontSize: "11px",
                                fontWeight: 700,
                                textTransform: "uppercase",
                              }}
                            >
                              {charge.status}
                            </span>
                          </div>

                          <div style={{ fontSize: "16px", fontWeight: 700, color: "#fff" }}>
                            {charge.currency} {(charge.amount / 100).toFixed(2)}
                          </div>
                        </div>

                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                            gap: "8px",
                            fontSize: "12px",
                            color: "var(--text-secondary)",
                            paddingTop: "6px",
                            borderTop: "1px solid rgba(255,255,255,0.06)",
                          }}
                        >
                          <div>
                            <strong>Paid / Charged:</strong>{" "}
                            <span style={{ color: "#e2e8f0" }}>{formatDate(charge.chargedAt || charge.createdAt || null)}</span>
                          </div>
                          {charge.razorpayPaymentId ? (
                            <div>
                              <strong>Payment ID:</strong>{" "}
                              <code style={{ color: "#6ee7b7" }}>{charge.razorpayPaymentId}</code>
                            </div>
                          ) : null}
                          {charge.razorpayInvoiceId ? (
                            <div>
                              <strong>Invoice ID:</strong>{" "}
                              <code style={{ color: "#93c5fd" }}>{charge.razorpayInvoiceId}</code>
                            </div>
                          ) : null}
                          {charge.failureReason ? (
                            <div style={{ color: "#fca5a5", gridColumn: "1 / -1" }}>
                              <strong>Failure Reason:</strong> {charge.failureReason}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div
              style={{
                padding: "16px 24px",
                borderTop: "1px solid rgba(255,255,255,0.08)",
                display: "flex",
                justifyContent: "flex-end",
              }}
            >
              <button
                type="button"
                onClick={() => setSelectedChargesRow(null)}
                style={{
                  padding: "8px 18px",
                  borderRadius: "8px",
                  border: "1px solid rgba(255,255,255,0.15)",
                  background: "rgba(255,255,255,0.08)",
                  color: "#fff",
                  fontSize: "13px",
                  cursor: "pointer",
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Edit Subscription Details Modal */}
      {editingRow ? (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "rgba(0,0,0,0.75)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <div
            style={{
              background: "#121216",
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: "16px",
              width: "100%",
              maxWidth: "520px",
              padding: "28px",
              boxShadow: "0 20px 40px rgba(0,0,0,0.8)",
              color: "#fff",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
              <div>
                <h2 style={{ fontSize: "20px", fontWeight: 700, margin: 0 }}>Edit Subscription Details</h2>
                <p style={{ color: "#9ca3af", fontSize: "13px", margin: "4px 0 0 0" }}>
                  {editingRow.userEmail || editingRow.userName || editingRow.id}
                  {editingRow.userPhone ? ` • ${editingRow.userPhone}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                style={{ background: "none", border: "none", color: "#9ca3af", fontSize: "20px", cursor: "pointer" }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveEditDetails} style={{ display: "grid", gap: "16px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                    Payment Method
                  </label>
                  <select
                    value={editPaymentMethod}
                    onChange={(e) => setEditPaymentMethod(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      background: "#1f1f24",
                      border: "1px solid rgba(255,255,255,0.15)",
                      color: "#fff",
                      fontSize: "14px",
                      outline: "none",
                    }}
                  >
                    <option value="NEFT">NEFT</option>
                    <option value="RTGS">RTGS</option>
                    <option value="IMPS">IMPS</option>
                    <option value="UPI_DIRECT">UPI Direct Transfer</option>
                    <option value="BANK_TRANSFER">Direct Bank Transfer</option>
                    <option value="CASH">Cash / Offline</option>
                    <option value="RAZORPAY">Razorpay (Online)</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                    Amount Paid (₹)
                  </label>
                  <input
                    type="number"
                    placeholder="2999"
                    value={editAmountPaid}
                    onChange={(e) => setEditAmountPaid(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      background: "rgba(255,255,255,0.06)",
                      border: "1px solid rgba(255,255,255,0.15)",
                      color: "#fff",
                      fontSize: "14px",
                      outline: "none",
                    }}
                  />
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                  UTR / Transaction Reference Number
                </label>
                <input
                  type="text"
                  placeholder="e.g. UTR1234567890"
                  value={editUtrNumber}
                  onChange={(e) => setEditUtrNumber(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px 14px",
                    borderRadius: "8px",
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.15)",
                    color: "#fff",
                    fontSize: "14px",
                    outline: "none",
                  }}
                />
              </div>

              <div>
                <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                  Access Valid Until (Expiry Date)
                </label>
                <input
                  type="date"
                  value={editEndAt}
                  onChange={(e) => setEditEndAt(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px 14px",
                    borderRadius: "8px",
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.15)",
                    color: "#fff",
                    fontSize: "14px",
                    outline: "none",
                    colorScheme: "dark",
                  }}
                />
              </div>

              {/* Granted Secondary Access Emails Section */}
              <div style={{ borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: "14px", marginTop: "4px" }}>
                <label style={{ display: "block", fontSize: "13px", color: "#6ee7b7", fontWeight: 600, marginBottom: "8px" }}>
                  Grant Access to Additional / Secondary Email(s)
                </label>
                
                {editingRow.secondaryEmails && editingRow.secondaryEmails.length > 0 ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginBottom: "12px" }}>
                    {editingRow.secondaryEmails.map((sec) => (
                      <div
                        key={sec.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          background: "rgba(16,185,129,0.08)",
                          border: "1px solid rgba(16,185,129,0.25)",
                          padding: "6px 12px",
                          borderRadius: "8px",
                          fontSize: "13px",
                        }}
                      >
                        <span>{sec.email}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveSecondaryEmail(sec.id, sec.email)}
                          disabled={submittingSecondary}
                          style={{
                            background: "rgba(239,68,68,0.15)",
                            border: "1px solid rgba(239,68,68,0.3)",
                            color: "#fca5a5",
                            borderRadius: "6px",
                            padding: "3px 8px",
                            fontSize: "11px",
                            cursor: "pointer",
                          }}
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p style={{ fontSize: "12px", color: "#9ca3af", marginBottom: "10px" }}>
                    No secondary emails linked yet. Add an email below to allow them to access this subscription.
                  </p>
                )}

                <div style={{ display: "flex", gap: "8px" }}>
                  <input
                    type="email"
                    placeholder="another.email@example.com"
                    value={newSecondaryEmail}
                    onChange={(e) => setNewSecondaryEmail(e.target.value)}
                    style={{
                      flex: 1,
                      padding: "8px 12px",
                      borderRadius: "8px",
                      background: "rgba(255,255,255,0.06)",
                      border: "1px solid rgba(255,255,255,0.15)",
                      color: "#fff",
                      fontSize: "13px",
                      outline: "none",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => handleAddSecondaryEmail(editingRow.userId, newSecondaryEmail)}
                    disabled={submittingSecondary || !newSecondaryEmail.trim()}
                    style={{
                      padding: "8px 14px",
                      borderRadius: "8px",
                      border: "1px solid #10b981",
                      background: "rgba(16,185,129,0.2)",
                      color: "#6ee7b7",
                      fontWeight: 600,
                      fontSize: "12px",
                      cursor: submittingSecondary || !newSecondaryEmail.trim() ? "not-allowed" : "pointer",
                      opacity: submittingSecondary || !newSecondaryEmail.trim() ? 0.6 : 1,
                    }}
                  >
                    + Grant Access
                  </button>
                </div>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                  Internal Admin Notes
                </label>
                <input
                  type="text"
                  placeholder="e.g. Corrected UTR number and extended validity"
                  value={editAdminNotes}
                  onChange={(e) => setEditAdminNotes(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "10px 14px",
                    borderRadius: "8px",
                    background: "rgba(255,255,255,0.06)",
                    border: "1px solid rgba(255,255,255,0.15)",
                    color: "#fff",
                    fontSize: "14px",
                    outline: "none",
                  }}
                />
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "4px" }}>
                <input
                  type="checkbox"
                  id="resend-on-edit-check"
                  checked={editResendEmail}
                  onChange={(e) => setEditResendEmail(e.target.checked)}
                  style={{ width: "16px", height: "16px", cursor: "pointer" }}
                />
                <label htmlFor="resend-on-edit-check" style={{ fontSize: "13px", color: "#d1d5db", cursor: "pointer" }}>
                  Resend updated confirmation email to customer upon saving
                </label>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "12px", marginTop: "12px" }}>
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  style={{
                    padding: "10px 18px",
                    borderRadius: "8px",
                    border: "1px solid rgba(255,255,255,0.15)",
                    background: "rgba(255,255,255,0.06)",
                    color: "#ccc",
                    fontSize: "13px",
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingEdit}
                  style={{
                    padding: "10px 20px",
                    borderRadius: "8px",
                    border: "1px solid #FFC72C",
                    background: "linear-gradient(180deg, #FFD54F 0%, #FFC72C 100%)",
                    color: "#000",
                    fontWeight: 700,
                    fontSize: "13px",
                    cursor: submittingEdit ? "wait" : "pointer",
                    opacity: submittingEdit ? 0.7 : 1,
                  }}
                >
                  {submittingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Extend Subscription Access Modal */}
      {extendingRow ? (() => {
        const isFuture = Boolean(extendingRow.currentEndAt && new Date(extendingRow.currentEndAt).getTime() > Date.now())
        const calculatedEnd = getCalculatedExtendEndAt()

        return (
          <div
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 9999,
              background: "rgba(0,0,0,0.8)",
              backdropFilter: "blur(6px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "16px",
            }}
          >
            <div
              style={{
                background: "#141418",
                border: "1px solid rgba(16,185,129,0.35)",
                borderRadius: "16px",
                width: "100%",
                maxWidth: "560px",
                maxHeight: "90vh",
                overflowY: "auto",
                padding: "28px",
                boxShadow: "0 24px 48px rgba(0,0,0,0.9), 0 0 30px rgba(16,185,129,0.15)",
                color: "#fff",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "20px" }}>
                <div>
                  <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "4px 10px", borderRadius: "6px", background: "rgba(16,185,129,0.15)", border: "1px solid rgba(16,185,129,0.3)", color: "#6ee7b7", fontSize: "11px", fontWeight: 700, textTransform: "uppercase", marginBottom: "8px" }}>
                    <span>➕ Manual / Offline Access Extension</span>
                  </div>
                  <h2 style={{ fontSize: "20px", fontWeight: 700, margin: 0, color: "#fff" }}>Extend Membership Access</h2>
                  <p style={{ color: "#9ca3af", fontSize: "13px", margin: "4px 0 0 0" }}>
                    {extendingRow.userName ? `${extendingRow.userName} (${extendingRow.userEmail})` : extendingRow.userEmail || extendingRow.id}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setExtendingRow(null)}
                  style={{ background: "none", border: "none", color: "#9ca3af", fontSize: "22px", cursor: "pointer", padding: "4px" }}
                >
                  ✕
                </button>
              </div>

              {/* Status and Current Expiry Summary Card */}
              <div
                style={{
                  background: "rgba(255,255,255,0.03)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: "10px",
                  padding: "12px 16px",
                  marginBottom: "18px",
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "12px",
                  fontSize: "12px",
                }}
              >
                <div>
                  <span style={{ color: "#9ca3af", display: "block", marginBottom: "2px" }}>Current Status</span>
                  <span style={{ fontWeight: 700, color: extendingRow.status.toLowerCase() === "active" ? "#6ee7b7" : "#fcd34d", textTransform: "uppercase" }}>
                    {extendingRow.status}
                  </span>
                </div>
                <div>
                  <span style={{ color: "#9ca3af", display: "block", marginBottom: "2px" }}>Current Period End</span>
                  <span style={{ fontWeight: 600, color: "#e2e8f0" }}>
                    {extendingRow.currentEndAt ? formatDate(extendingRow.currentEndAt) : "No end date (expired)"}
                  </span>
                </div>
              </div>

              <form onSubmit={handleConfirmExtendAccess} style={{ display: "grid", gap: "16px" }}>
                {/* Base Date Selector (if current end is in the future) */}
                {isFuture ? (
                  <div>
                    <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                      Extend Base Point
                    </label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                      <button
                        type="button"
                        onClick={() => setExtendBaseFrom("current_end")}
                        style={{
                          padding: "8px 12px",
                          borderRadius: "8px",
                          border: extendBaseFrom === "current_end" ? "1px solid #10b981" : "1px solid rgba(255,255,255,0.12)",
                          background: extendBaseFrom === "current_end" ? "rgba(16,185,129,0.2)" : "rgba(255,255,255,0.04)",
                          color: extendBaseFrom === "current_end" ? "#6ee7b7" : "#9ca3af",
                          fontSize: "12px",
                          fontWeight: 600,
                          cursor: "pointer",
                          textAlign: "left",
                        }}
                      >
                        ✓ From Current Expiry
                        <span style={{ display: "block", fontSize: "10px", color: "#9ca3af", fontWeight: 400 }}>
                          Adds time on top of existing valid period
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setExtendBaseFrom("today")}
                        style={{
                          padding: "8px 12px",
                          borderRadius: "8px",
                          border: extendBaseFrom === "today" ? "1px solid #10b981" : "1px solid rgba(255,255,255,0.12)",
                          background: extendBaseFrom === "today" ? "rgba(16,185,129,0.2)" : "rgba(255,255,255,0.04)",
                          color: extendBaseFrom === "today" ? "#6ee7b7" : "#9ca3af",
                          fontSize: "12px",
                          fontWeight: 600,
                          cursor: "pointer",
                          textAlign: "left",
                        }}
                      >
                        ✓ From Today ({new Date().toLocaleDateString("en-IN", { month: "short", day: "numeric" })})
                        <span style={{ display: "block", fontSize: "10px", color: "#9ca3af", fontWeight: 400 }}>
                          Starts renewal period from today
                        </span>
                      </button>
                    </div>
                  </div>
                ) : null}

                {/* Duration Presets */}
                <div>
                  <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "8px" }}>
                    Extension Duration
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))", gap: "8px" }}>
                    {[
                      { key: "1_month", label: "+1 Month" },
                      { key: "2_months", label: "+2 Months" },
                      { key: "3_months", label: "+3 Months (Quarter)" },
                      { key: "1_year", label: "+1 Year (Annual)" },
                      { key: "custom", label: "Custom Date" },
                    ].map((p) => {
                      const isSelected = extendDurationPreset === p.key
                      return (
                        <button
                          key={p.key}
                          type="button"
                          onClick={() => setExtendDurationPreset(p.key as any)}
                          style={{
                            padding: "9px 8px",
                            borderRadius: "8px",
                            border: isSelected ? "1px solid #10b981" : "1px solid rgba(255,255,255,0.12)",
                            background: isSelected ? "rgba(16,185,129,0.22)" : "rgba(255,255,255,0.04)",
                            color: isSelected ? "#6ee7b7" : "#d1d5db",
                            fontSize: "12px",
                            fontWeight: isSelected ? 700 : 500,
                            cursor: "pointer",
                            transition: "all 0.15s ease",
                          }}
                        >
                          {p.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Custom Date Input (if Custom selected) */}
                {extendDurationPreset === "custom" ? (
                  <div>
                    <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                      Select Custom Expiry Date
                    </label>
                    <input
                      type="date"
                      required
                      value={extendCustomDate}
                      onChange={(e) => setExtendCustomDate(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 14px",
                        borderRadius: "8px",
                        background: "rgba(255,255,255,0.06)",
                        border: "1px solid rgba(255,255,255,0.15)",
                        color: "#fff",
                        fontSize: "14px",
                        outline: "none",
                        colorScheme: "dark",
                      }}
                    />
                  </div>
                ) : null}

                {/* Live Calculated New Expiry Banner */}
                <div
                  style={{
                    background: "rgba(16,185,129,0.1)",
                    border: "1px solid rgba(16,185,129,0.3)",
                    borderRadius: "10px",
                    padding: "12px 16px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "10px",
                  }}
                >
                  <div>
                    <span style={{ fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.5px", color: "#a7f3d0", fontWeight: 700, display: "block" }}>
                      ✨ New Access Valid Until
                    </span>
                    <span style={{ fontSize: "15px", fontWeight: 700, color: "#fff", marginTop: "2px", display: "block" }}>
                      {formatDate(calculatedEnd.toISOString())}
                    </span>
                  </div>
                  <span
                    style={{
                      background: "rgba(16,185,129,0.2)",
                      border: "1px solid rgba(16,185,129,0.4)",
                      padding: "4px 8px",
                      borderRadius: "6px",
                      color: "#6ee7b7",
                      fontSize: "11px",
                      fontWeight: 700,
                    }}
                  >
                    Status: ACTIVE
                  </span>
                </div>

                {/* Payment Method & Amount */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                  <div>
                    <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                      Payment Method
                    </label>
                    <select
                      value={extendPaymentMethod}
                      onChange={(e) => setExtendPaymentMethod(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 14px",
                        borderRadius: "8px",
                        background: "#1f1f24",
                        border: "1px solid rgba(255,255,255,0.15)",
                        color: "#fff",
                        fontSize: "14px",
                        outline: "none",
                      }}
                    >
                      <option value="UPI_DIRECT">UPI Direct Transfer (GPay/PhonePe/Paytm)</option>
                      <option value="NEFT">NEFT / RTGS</option>
                      <option value="IMPS">IMPS</option>
                      <option value="BANK_TRANSFER">Direct Bank Transfer</option>
                      <option value="CASH">Cash / Offline</option>
                      <option value="RAZORPAY">Razorpay (Direct / Manual)</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                      Amount Received (₹)
                    </label>
                    <input
                      type="number"
                      placeholder="2100"
                      value={extendAmountPaid}
                      onChange={(e) => setExtendAmountPaid(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 14px",
                        borderRadius: "8px",
                        background: "rgba(255,255,255,0.06)",
                        border: "1px solid rgba(255,255,255,0.15)",
                        color: "#fff",
                        fontSize: "14px",
                        outline: "none",
                      }}
                    />
                  </div>
                </div>

                {/* UTR / Transaction Reference */}
                <div>
                  <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                    UTR / Transaction Reference (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. UPI Ref #, Bank UTR, or Payment Reference"
                    value={extendUtrNumber}
                    onChange={(e) => setExtendUtrNumber(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      background: "rgba(255,255,255,0.06)",
                      border: "1px solid rgba(255,255,255,0.15)",
                      color: "#fff",
                      fontSize: "14px",
                      outline: "none",
                    }}
                  />
                </div>

                {/* Admin Notes */}
                <div>
                  <label style={{ display: "block", fontSize: "13px", color: "#9ca3af", marginBottom: "6px" }}>
                    Admin Notes (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Received via UPI directly from member"
                    value={extendAdminNotes}
                    onChange={(e) => setExtendAdminNotes(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "8px",
                      background: "rgba(255,255,255,0.06)",
                      border: "1px solid rgba(255,255,255,0.15)",
                      color: "#fff",
                      fontSize: "14px",
                      outline: "none",
                    }}
                  />
                </div>

                {/* Send Email Checkbox */}
                <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "2px" }}>
                  <input
                    type="checkbox"
                    id="extend-email-check"
                    checked={extendSendEmail}
                    onChange={(e) => setExtendSendEmail(e.target.checked)}
                    style={{ width: "16px", height: "16px", cursor: "pointer" }}
                  />
                  <label htmlFor="extend-email-check" style={{ fontSize: "13px", color: "#d1d5db", cursor: "pointer" }}>
                    Send renewal &amp; access extension confirmation email to member
                  </label>
                </div>

                {/* Modal Actions */}
                <div style={{ display: "flex", justifyContent: "flex-end", gap: "12px", marginTop: "14px", borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: "16px" }}>
                  <button
                    type="button"
                    onClick={() => setExtendingRow(null)}
                    style={{
                      padding: "10px 18px",
                      borderRadius: "8px",
                      border: "1px solid rgba(255,255,255,0.15)",
                      background: "rgba(255,255,255,0.06)",
                      color: "#ccc",
                      fontSize: "13px",
                      cursor: "pointer",
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingExtend}
                    style={{
                      padding: "10px 22px",
                      borderRadius: "8px",
                      border: "1px solid #10b981",
                      background: "linear-gradient(180deg, #10b981 0%, #059669 100%)",
                      color: "#fff",
                      fontWeight: 700,
                      fontSize: "13px",
                      cursor: submittingExtend ? "wait" : "pointer",
                      opacity: submittingExtend ? 0.7 : 1,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      boxShadow: "0 4px 14px rgba(16,185,129,0.35)",
                    }}
                  >
                    {submittingExtend ? "Extending Access..." : "✓ Confirm & Extend Access"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )
      })() : null}

      <BrevoSyncModal
        isOpen={showBrevoSyncModal}
        onClose={() => setShowBrevoSyncModal(false)}
        onSyncComplete={loadData}
      />
    </div>
  )
}

function canReconcileSubscription(row: SubscriptionRow) {
  if (!row.razorpaySubscriptionId) {
    return false
  }

  if (!row.latestCharge) {
    return true
  }

  return (
    row.latestCharge.status !== "captured" ||
    row.latestCharge.failureReason === "PAYMENT_NOT_CAPTURED"
  )
}

function formatDate(value: string | null) {
  if (!value) {
    return "-"
  }

  return new Date(value).toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
}

function getLocalDateString(dateStr: string) {
  const d = new Date(dateStr)
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

