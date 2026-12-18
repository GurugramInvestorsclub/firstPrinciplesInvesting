import { NextResponse } from "next/server"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import {
  fetchBrevoLists,
  getBrevoActiveMembersListId,
  getBrevoRegisteredUsersListId,
  getBrevoLeadsListId,
  getBrevoCancelledMembersListId,
  getCancelledSubscribersCountForBrevo,
  syncAllActiveTenureSubscribersToBrevo,
  syncAllRegisteredUsersToBrevo,
  syncAllLeadMagnetSubmissionsToBrevo,
  syncCancelledSubscribersToBrevo,
} from "@/lib/brevo-crm-service"
import { getEligibleSubscribersWithActiveTenure } from "@/lib/insights-subscription-service"
import { prisma } from "@/lib/prisma"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  const authenticated = await isAdminAuthenticated()
  if (!authenticated) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 })
  }

  try {
    const membersListId = getBrevoActiveMembersListId()
    const usersListId = getBrevoRegisteredUsersListId()
    const leadsListId = getBrevoLeadsListId()
    const cancelledListId = getBrevoCancelledMembersListId()

    const [lists, eligibleSubscribers, totalRegisteredUsers, totalLeads, totalCancelled] = await Promise.all([
      fetchBrevoLists(),
      getEligibleSubscribersWithActiveTenure(),
      prisma.user.count({ where: { email: { not: null } } }),
      prisma.leadMagnetSubmission.count(),
      getCancelledSubscribersCountForBrevo(),
    ])

    const membersList = lists.find((l) => l.id === membersListId)
    const usersList = lists.find((l) => l.id === usersListId)
    const leadsList = lists.find((l) => l.id === leadsListId)
    const cancelledList = cancelledListId > 0 ? lists.find((l) => l.id === cancelledListId) : undefined

    return NextResponse.json({
      success: true,
      data: {
        members: {
          configuredListId: membersListId,
          configuredListName: membersList?.name || `List #${membersListId}`,
          subscribersInBrevoList: membersList?.uniqueSubscribers ?? null,
          activeCountInDb: eligibleSubscribers.length,
        },
        registeredUsers: {
          configuredListId: usersListId,
          configuredListName: usersList?.name || `List #${usersListId}`,
          subscribersInBrevoList: usersList?.uniqueSubscribers ?? null,
          registeredCountInDb: totalRegisteredUsers,
        },
        leads: {
          configuredListId: leadsListId,
          configuredListName: leadsList?.name || `List #${leadsListId}`,
          subscribersInBrevoList: leadsList?.uniqueSubscribers ?? null,
          leadsCountInDb: totalLeads,
        },
        cancelledSubscribers: {
          configuredListId: cancelledListId,
          configuredListName: cancelledList?.name || (cancelledListId > 0 ? `List #${cancelledListId}` : "Not Configured (Select Below)"),
          subscribersInBrevoList: cancelledList?.uniqueSubscribers ?? null,
          cancelledCountInDb: totalCancelled,
        },
        availableLists: lists,
      },
    })
  } catch (error: any) {
    console.error("Failed to load Brevo sync status:", error)
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to load Brevo status" },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  const authenticated = await isAdminAuthenticated()
  if (!authenticated) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 })
  }

  try {
    let listId: number | undefined = undefined
    let syncType: "members" | "registered_users" | "leads" | "cancelled_subscribers" = "members"

    try {
      const body = await request.json()
      if (body?.listId && typeof body.listId === "number") {
        listId = body.listId
      }
      if (body?.type === "registered_users") {
        syncType = "registered_users"
      } else if (body?.type === "leads") {
        syncType = "leads"
      } else if (body?.type === "cancelled_subscribers") {
        syncType = "cancelled_subscribers"
      }
    } catch {
      // Body may be empty
    }

    if (syncType === "cancelled_subscribers") {
      const result = await syncCancelledSubscribersToBrevo(listId ? { listId } : undefined)
      return NextResponse.json({
        success: result.success,
        data: result,
      })
    } else if (syncType === "leads") {
      const result = await syncAllLeadMagnetSubmissionsToBrevo(listId ? { listId } : undefined)
      return NextResponse.json({
        success: result.success,
        data: result,
      })
    } else if (syncType === "registered_users") {
      const result = await syncAllRegisteredUsersToBrevo(listId ? { listId } : undefined)
      return NextResponse.json({
        success: result.success,
        data: result,
      })
    } else {
      const result = await syncAllActiveTenureSubscribersToBrevo(listId ? { listId } : undefined)
      return NextResponse.json({
        success: result.success,
        data: result,
      })
    }
  } catch (error: any) {
    console.error("Failed to run manual Brevo sync:", error)
    return NextResponse.json(
      { success: false, error: error?.message || "Brevo sync failed" },
      { status: 500 }
    )
  }
}
