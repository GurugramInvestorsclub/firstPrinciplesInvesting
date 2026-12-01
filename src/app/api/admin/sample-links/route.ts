import { NextRequest, NextResponse } from "next/server"
import { groq } from "next-sanity"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import { client } from "@/lib/sanity.client"
import { isSampleLinksEnabled } from "@/lib/sample-access/config"
import { listCampaignSummaries } from "@/lib/sample-access/attribution"
import {
    createCampaignSampleLink,
    createPersonalSampleLinks,
    PersonalRecipientInput,
} from "@/lib/sample-access/links"

export const dynamic = "force-dynamic"

const subscriberPostsDropdownQuery = groq`
  *[_type == "post" && access == "subscriber" && (!defined(approvalStatus) || approvalStatus != "pending")] | order(publishedAt desc) {
    title,
    "slug": slug.current
  }
`

function getSiteOrigin(req: NextRequest): string {
    const configured = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL
    if (configured) {
        return configured.replace(/\/$/, "")
    }
    return req.nextUrl.origin
}

export async function GET() {
    if (!(await isAdminAuthenticated())) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const enabled = isSampleLinksEnabled()
    const [campaigns, subscriberPosts] = await Promise.all([
        listCampaignSummaries(),
        client.fetch<Array<{ title: string; slug: string }>>(subscriberPostsDropdownQuery, {}, { cache: "no-store" }),
    ])

    return NextResponse.json({
        enabled,
        campaigns,
        subscriberPosts: subscriberPosts.filter((p) => Boolean(p.slug)),
    })
}

export async function POST(req: NextRequest) {
    if (!(await isAdminAuthenticated())) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    if (!isSampleLinksEnabled()) {
        return NextResponse.json(
            { error: "Sample Links feature is disabled (SAMPLE_LINKS_ENABLED=false)" },
            { status: 400 }
        )
    }

    try {
        const body = await req.json()
        const mode = body.mode === "personal" ? "personal" : "campaign"
        const postSlug = typeof body.postSlug === "string" ? body.postSlug.trim() : ""
        const postTitle = typeof body.postTitle === "string" ? body.postTitle.trim() : postSlug
        const campaign = typeof body.campaign === "string" ? body.campaign.trim() : ""
        const channel = typeof body.channel === "string" ? body.channel.trim() : "email"
        const restrictToAbandoned = Boolean(body.restrictToAbandoned)
        const expiresInDays = Number(body.expiresInDays)
        const accessHours = Number(body.accessHours)

        if (!postSlug || !campaign) {
            return NextResponse.json(
                { error: "Article and campaign name are required." },
                { status: 400 }
            )
        }

        if (!Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 90) {
            return NextResponse.json(
                { error: "Link validity (days) must be an integer between 1 and 90." },
                { status: 400 }
            )
        }

        if (!Number.isInteger(accessHours) || accessHours < 1 || accessHours > 720) {
            return NextResponse.json(
                { error: "Reader access window (hours) must be an integer between 1 and 720." },
                { status: 400 }
            )
        }

        const origin = getSiteOrigin(req)

        if (mode === "campaign") {
            const maxUnlocks = Number(body.maxUnlocks)
            if (!Number.isInteger(maxUnlocks) || maxUnlocks < 1 || maxUnlocks > 10000) {
                return NextResponse.json(
                    { error: "Unlock cap must be an integer between 1 and 10000." },
                    { status: 400 }
                )
            }

            const created = await createCampaignSampleLink({
                postSlug,
                postTitle,
                campaign,
                channel,
                restrictToAbandoned,
                expiresInDays,
                accessHours,
                maxUnlocks,
            })

            return NextResponse.json(
                {
                    campaign,
                    mode,
                    createdCount: 1,
                    links: [
                        {
                            id: created.id,
                            email: null,
                            name: null,
                            phone: null,
                            url: `${origin}/read/${created.rawToken}`,
                            expiresAt: created.expiresAt.toISOString(),
                        },
                    ],
                },
                { status: 201 }
            )
        }

        const recipients: PersonalRecipientInput[] = Array.isArray(body.recipients)
            ? body.recipients
            : []

        if (recipients.length === 0) {
            return NextResponse.json(
                { error: "Provide at least one recipient for personal links." },
                { status: 400 }
            )
        }

        const createdLinks = await createPersonalSampleLinks({
            postSlug,
            postTitle,
            campaign,
            channel,
            expiresInDays,
            accessHours,
            recipients,
        })

        if (createdLinks.length === 0) {
            return NextResponse.json(
                { error: "No valid email addresses found in recipients." },
                { status: 400 }
            )
        }

        return NextResponse.json(
            {
                campaign,
                mode,
                createdCount: createdLinks.length,
                links: createdLinks.map((l) => ({
                    id: l.id,
                    email: l.email,
                    name: l.name,
                    phone: l.phone,
                    url: `${origin}/read/${l.rawToken}`,
                    expiresAt: l.expiresAt.toISOString(),
                })),
            },
            { status: 201 }
        )
    } catch (err) {
        console.error("[Admin SampleLinks POST] Error:", err)
        return NextResponse.json({ error: "Failed to create sample links." }, { status: 500 })
    }
}
