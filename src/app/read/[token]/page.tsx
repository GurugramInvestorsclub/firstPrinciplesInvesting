import type { Metadata } from "next"
import Link from "next/link"
import Image from "next/image"
import { cookies, headers } from "next/headers"
import { notFound } from "next/navigation"
import { ArrowRight, Clock } from "lucide-react"
import { Navbar } from "@/components/layout/Navbar"
import { Footer } from "@/components/layout/Footer"
import { client } from "@/lib/sanity.client"
import { singlePostQuery } from "@/lib/sanity.queries"
import { urlForImage } from "@/lib/sanity.image"
import { Post } from "@/lib/types"
import { prisma } from "@/lib/prisma"
import { RichText } from "@/components/sanity/RichText"
import { CopyProtection } from "@/components/insights/CopyProtection"
import { ArticleThemeWrapper, ArticleThemeToggleButton } from "@/components/insights/ArticleThemeWrapper"
import { ArticleDisclaimer } from "@/components/insights/ArticleDisclaimer"
import { ArticleUpdatesBlock } from "@/components/insights/ArticleUpdatesBlock"
import { extractHeadings } from "@/lib/toc"
import { TableOfContents } from "@/components/insights/TableOfContents"
import { isSampleLinksEnabled, SAMPLE_CONSENT_TEXT } from "@/lib/sample-access/config"
import { getPreviewBlocks } from "@/lib/sample-access/preview"
import { recordLinkOpenIfHuman, resolveSampleLink } from "@/lib/sample-access/links"
import { SAMPLE_ACCESS_COOKIE_NAME, verifyAccessCookie } from "@/lib/sample-access/tokens"
import { SampleGateForm } from "./SampleGateForm"
import { SampleWatermark } from "./SampleWatermark"
import { getArticleParagraphSpacingPx } from "@/lib/article-typography-settings"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
    title: "Research Preview | First Principles Investing",
    robots: {
        index: false,
        follow: false,
    },
}

function UnavailableStateCard(props: { title: string; message: string; ctaHref: string; ctaLabel: string }) {
    return (
        <div className="flex flex-col min-h-screen bg-bg-deep text-text-primary">
            <Navbar />
            <main className="flex-1 flex items-center justify-center px-6 py-28">
                <div className="max-w-lg w-full rounded-3xl border border-gold/25 bg-white/[0.03] p-8 text-center space-y-4">
                    <h1 className="text-2xl font-bold text-white">{props.title}</h1>
                    <p className="text-sm text-white/70 leading-relaxed">{props.message}</p>
                    <div className="pt-2">
                        <Link
                            href={props.ctaHref}
                            className="inline-flex items-center gap-2 rounded-xl bg-gold hover:bg-[#E0A800] px-6 py-3 text-sm font-bold text-black transition"
                        >
                            <span>{props.ctaLabel}</span>
                            <ArrowRight className="w-4 h-4" />
                        </Link>
                    </div>
                </div>
            </main>
            <Footer />
        </div>
    )
}

export default async function SampleReadPage({
    params,
}: {
    params: Promise<{ token: string }>
}) {
    if (!isSampleLinksEnabled()) {
        notFound()
    }

    const { token } = await params
    const { link, state } = await resolveSampleLink(token)

    if (!link || state === "invalid") {
        return (
            <UnavailableStateCard
                title="This link isn't valid."
                message="Please check the link you received or explore our membership plans."
                ctaHref="/membership"
                ctaLabel="Explore Membership"
            />
        )
    }

    const utmParams = new URLSearchParams({
        utm_source: "sample",
        utm_medium: link.channel || "email",
        utm_campaign: link.campaign,
    })
    const utmQuery = `?${utmParams.toString()}`
    const subscribeHref = `/insights/${encodeURIComponent(link.postSlug)}${utmQuery}`

    if (state === "expired" || state === "revoked" || state === "paused") {
        return (
            <UnavailableStateCard
                title="This preview link has expired."
                message="This temporary preview is no longer active. Subscribe to First Principles Investing for full access to all deep-dives."
                ctaHref={`/membership${utmQuery}`}
                ctaLabel="Explore Membership"
            />
        )
    }

    const [post, cookieStore, reqHeaders, paragraphSpacingPx] = await Promise.all([
        client.fetch<Post | null>(singlePostQuery, { slug: link.postSlug }, { cache: "no-store" }),
        cookies(),
        headers(),
        getArticleParagraphSpacingPx(),
    ])

    if (!post || post.approvalStatus === "pending" || post.access !== "subscriber") {
        return (
            <UnavailableStateCard
                title="This link isn't valid."
                message="This article preview is currently unavailable."
                ctaHref="/insights"
                ctaLabel="Browse Insights"
            />
        )
    }

    // Check if visitor already holds a valid fpi_sample cookie for this link + post
    const rawCookie = cookieStore.get(SAMPLE_ACCESS_COOKIE_NAME)?.value
    const verifiedCookie = verifyAccessCookie(rawCookie, link.postSlug)

    let unlockedEmail: string | null = null
    let unlockExpiresAt: Date | null = null
    let accessWindowExpired = false

    if (verifiedCookie.valid) {
        const unlockRow = await prisma.sampleUnlock.findUnique({
            where: { id: verifiedCookie.unlockId },
            select: {
                id: true,
                linkId: true,
                email: true,
                accessExpiresAt: true,
            },
        })

        if (unlockRow && unlockRow.linkId === link.id) {
            if (unlockRow.accessExpiresAt.getTime() > Date.now()) {
                unlockedEmail = unlockRow.email
                unlockExpiresAt = unlockRow.accessExpiresAt
            } else {
                accessWindowExpired = true
            }
        }
    }

    const isUnlocked = Boolean(unlockedEmail)

    if (!isUnlocked && state === "cap_reached") {
        return (
            <UnavailableStateCard
                title="This preview has reached its limit."
                message="All complimentary preview spots for this link have been claimed. Subscribe to read the full research report."
                ctaHref={subscribeHref}
                ctaLabel="Subscribe to Read"
            />
        )
    }

    if (!isUnlocked && accessWindowExpired) {
        return (
            <UnavailableStateCard
                title="Your preview access has ended."
                message="Your temporary reading window has expired. Subscribe to keep full access to this report and our complete archive."
                ctaHref={subscribeHref}
                ctaLabel="Subscribe to Keep Reading"
            />
        )
    }

    // Record human open (skip bots/link-preview crawlers)
    const userAgent = reqHeaders.get("user-agent")
    void recordLinkOpenIfHuman(link, userAgent)

    const visibleBlocks = isUnlocked ? post.body : getPreviewBlocks(post)
    const headings = extractHeadings(visibleBlocks)

    return (
        <ArticleThemeWrapper className="flex flex-col min-h-screen">
            <CopyProtection />
            <Navbar />

            <main className="flex-1 blog-main-container">
                {headings.length > 1 && <TableOfContents headings={headings} variant="desktop" />}

                <article className="container max-w-3xl px-4 sm:px-8 pt-24 pb-12 md:pt-28 md:pb-20 mx-auto blog-article-container">
                    {isUnlocked && unlockExpiresAt && (
                        <div className="mb-6 rounded-xl border border-gold/30 bg-gold/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs font-mono text-amber-100">
                            <span className="inline-flex items-center gap-2">
                                <Clock className="w-3.5 h-3.5 text-gold" />
                                Preview access active until{" "}
                                {unlockExpiresAt.toLocaleString("en-IN", {
                                    day: "numeric",
                                    month: "short",
                                    hour: "numeric",
                                    minute: "2-digit",
                                    timeZone: "Asia/Kolkata",
                                })}{" "}
                                IST
                            </span>
                            <Link href={subscribeHref} className="text-gold font-bold hover:underline">
                                Subscribe to keep reading &rarr;
                            </Link>
                        </div>
                    )}

                    <header className="mb-12 text-left">
                        <div className="flex items-center justify-between gap-4 mb-4">
                            <h1 className="text-4xl md:text-5xl font-bold tracking-tight leading-tight">
                                {post.title}
                            </h1>
                        </div>
                        <div className="flex flex-wrap items-center justify-between text-sm text-muted-foreground mb-6 gap-2">
                            <span>
                                Published:{" "}
                                {post.publishedAt
                                    ? new Date(post.publishedAt).toLocaleDateString("en-US", {
                                          year: "numeric",
                                          month: "long",
                                          day: "numeric",
                                          timeZone: "Asia/Kolkata",
                                      })
                                    : "Date not available"}
                            </span>
                            <ArticleThemeToggleButton />
                        </div>

                        <ArticleDisclaimer disclaimer={post.disclaimer} className="my-6" />
                        <ArticleUpdatesBlock updates={post.updates} />

                        {headings.length > 1 && (
                            <div className="min-[1320px]:hidden">
                                <TableOfContents headings={headings} variant="mobile" />
                            </div>
                        )}
                    </header>

                    {post.mainImage && (
                        <div className="aspect-video w-full rounded-2xl border-2 border-[#F5B800] shadow-[0_0_25px_rgba(245,184,0,0.3)] mb-12 relative overflow-hidden bg-[#12110F]">
                            <Image
                                src={urlForImage(post.mainImage).width(1200).height(675).url()}
                                alt={post.title}
                                fill
                                className="object-cover"
                                priority
                            />
                        </div>
                    )}

                    <div className="relative">
                        {isUnlocked && unlockedEmail && <SampleWatermark email={unlockedEmail} />}
                        {visibleBlocks && visibleBlocks.length > 0 && (
                            <div className="prose prose-lg dark:prose-invert mx-auto [&>:last-child]:mb-0 text-justify relative z-[2]">
                                <RichText value={visibleBlocks} paragraphSpacingPx={paragraphSpacingPx} />
                            </div>
                        )}
                    </div>

                    {!isUnlocked ? (
                        <SampleGateForm
                            token={token}
                            kind={link.kind}
                            postSlug={link.postSlug}
                            invitedEmail={link.invitedEmail}
                            invitedPhone={link.invitedPhone}
                            restrictToAbandoned={link.restrictToAbandoned}
                            accessHours={link.accessHours}
                            consentText={SAMPLE_CONSENT_TEXT}
                            utmQuery={utmQuery}
                        />
                    ) : (
                        <section className="mt-12 rounded-3xl border border-gold/25 bg-[radial-gradient(circle_at_top_right,rgba(245,184,0,0.12),transparent_45%),rgba(255,255,255,0.03)] p-6 md:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="space-y-1">
                                <p className="text-xs font-mono uppercase tracking-[0.2em] text-gold">
                                    Enjoying this deep-dive?
                                </p>
                                <h2 className="text-xl font-bold text-white">
                                    Get every members-only research memo &amp; archive
                                </h2>
                            </div>
                            <Link
                                href={subscribeHref}
                                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gold hover:bg-[#E0A800] px-6 py-3 text-sm font-bold text-black transition shrink-0"
                            >
                                <span>Subscribe Now</span>
                                <ArrowRight className="w-4 h-4" />
                            </Link>
                        </section>
                    )}

                    <ArticleDisclaimer disclaimer={post.disclaimer} className="mt-8 mb-10" />
                </article>
            </main>

            <Footer />
        </ArticleThemeWrapper>
    )
}
