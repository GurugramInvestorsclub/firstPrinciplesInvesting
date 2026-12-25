import { Navbar } from "@/components/layout/Navbar"
import { Footer } from "@/components/layout/Footer"
import { client } from "@/lib/sanity.client"
import { singlePostQuery, eventsQuery, allSuper30ProgramsQuery } from "@/lib/sanity.queries"
import { Post, Event, Super30Program } from "@/lib/types"
import { RichText } from "@/components/sanity/RichText"
import { auth } from "@/auth"
import { getInsightsSubscriptionUiState, userHasInsightsAccess } from "@/lib/insights-subscription-service"
import { isSubscriptionsPaused } from "@/lib/subscription-pause-config"
import { InsightsSubscriptionCheckout } from "@/components/insights/InsightsSubscriptionCheckout"
import { CommentsSection, CommentType } from "@/components/insights/CommentsSection"
import { getComments } from "@/app/actions/comments"
import { getArticleRating } from "@/app/actions/ratings"
import { Suspense } from "react"
import { ArticleStarRating } from "@/components/insights/ArticleStarRating"
import { ShareButton } from "@/components/insights/ShareButton"
import { CopyProtection } from "@/components/insights/CopyProtection"
import { ArticleThemeWrapper, ArticleThemeToggleButton } from "@/components/insights/ArticleThemeWrapper"
import { extractHeadings } from "@/lib/toc"
import { TableOfContents } from "@/components/insights/TableOfContents"
import { EventPromoCarousel } from "@/components/insights/EventPromoCarousel"
import Link from "next/link"
import Image from "next/image"
import { urlForImage } from "@/lib/sanity.image"
import { notFound } from "next/navigation"
import { getStartOfTodayKolkata } from "@/lib/utils"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import { AdminPreviewToolbar } from "@/components/insights/AdminPreviewToolbar"
import { isSuper30Enabled } from "@/lib/super30-config"
import { ArticleUpdatesBlock } from "@/components/insights/ArticleUpdatesBlock"
import { ArticleDisclaimer } from "@/components/insights/ArticleDisclaimer"
import { GiftArticleUnlockCard } from "@/components/insights/GiftArticleUnlockCard"
import { PublicLeadGateCard } from "@/components/insights/PublicLeadGateCard"
import { cookies } from "next/headers"
import {
    GIFT_ACCESS_COOKIE_NAME,
    getGiftTokenPreview,
    memberPlanIncludesGifting,
    verifyGiftAccessCookieForSlug,
} from "@/lib/article-gift-service"
import {
    getPublicLeadGateStatus,
    PUBLIC_LEAD_GATE_COOKIE_NAME,
    verifyPublicLeadGateCookie,
} from "@/lib/public-lead-gate"
import { getArticleParagraphSpacingPx } from "@/lib/article-typography-settings"

export const dynamic = "force-dynamic"

interface Props {
    params: Promise<{
        slug: string
    }>
    searchParams: Promise<{
        gift?: string
    }>
}

export default async function InsightPage({ params, searchParams }: Props) {
    const { slug } = await params
    const resolvedSearchParams = await searchParams
    const giftToken = typeof resolvedSearchParams?.gift === "string" ? resolvedSearchParams.gift.trim() : ""
    const cookieStore = await cookies()
    const giftCookieValue = cookieStore.get(GIFT_ACCESS_COOKIE_NAME)?.value
    const publicGateCookieValue = cookieStore.get(PUBLIC_LEAD_GATE_COOKIE_NAME)?.value
    const subscriptionUi = getInsightsSubscriptionUiState()
    const paywallReady =
        subscriptionUi.enabled && subscriptionUi.checkoutReady && subscriptionUi.webhookReady

    const startOfDay = getStartOfTodayKolkata().toISOString()

    // The access check only needs the session, so it starts as soon as that is known.
    const sessionPromise = auth()
    const accessPromise = sessionPromise.then((currentSession) =>
        paywallReady && currentSession?.user?.id
            ? userHasInsightsAccess(currentSession.user.id)
            : false
    )

    // Comments and ratings are streamed in after the article.
    // Both helpers report failures in their result and never reject.
    const commentsPromise = getComments(slug)
    const ratingPromise = sessionPromise
        .catch(() => null)
        .then((currentSession) => getArticleRating(slug, currentSession?.user?.id))

    // Everything that decides what the reader may see is awaited here, before any content is rendered.
    const super30Enabled = isSuper30Enabled()
    const [post, session, hasSubscriptionAccess, upcomingEvents, super30Programs, isAdmin, publicGateStatus, paragraphSpacingPx, subscriptionsPaused] = await Promise.all([
        client.fetch<Post | null>(singlePostQuery, { slug }, { next: { revalidate: 60 } }),
        sessionPromise,
        accessPromise,
        client.fetch<Event[]>(eventsQuery, { startOfDay }, { next: { revalidate: 60 } }),
        super30Enabled
            ? client.fetch<Super30Program[]>(allSuper30ProgramsQuery, {}, { next: { revalidate: 60 } })
            : Promise.resolve([]),
        isAdminAuthenticated(),
        getPublicLeadGateStatus(slug),
        getArticleParagraphSpacingPx(),
        isSubscriptionsPaused(),
    ])

    if (!post) {
        notFound()
    }

    // Live preview enforcement: If post is pending approval, it is strictly visible ONLY to admins.
    const isPendingApproval = post.approvalStatus === "pending"
    if (isPendingApproval && !isAdmin) {
        notFound()
    }

    const isSubscriberOnly = post.access === "subscriber"

    let hasGiftAccess = false
    let giftCreatorFirstName: string | undefined
    let giftPreview: Awaited<ReturnType<typeof getGiftTokenPreview>> | null = null
    let hasPublicLeadAccess = false

    if (isSubscriberOnly && !hasSubscriptionAccess) {
        if (giftCookieValue) {
            const cookieResult = await verifyGiftAccessCookieForSlug(giftCookieValue, slug)
            if (cookieResult.granted) {
                hasGiftAccess = true
                giftCreatorFirstName = cookieResult.creatorFirstName
            }
        }

        if (!hasGiftAccess && giftToken) {
            giftPreview = await getGiftTokenPreview(giftToken, slug)
        }

        if (!hasGiftAccess && publicGateStatus.active) {
            hasPublicLeadAccess = verifyPublicLeadGateCookie(publicGateCookieValue, slug)
        }
    }

    const giftCheckUserId = isSubscriberOnly && hasSubscriptionAccess ? session?.user?.id : undefined

    const shouldLockContent = isSubscriberOnly && !hasSubscriptionAccess && !hasGiftAccess && !hasPublicLeadAccess

    if (subscriptionsPaused && shouldLockContent && !isAdmin) {
        notFound()
    }
    const previewBody = getPreviewBlocks(post)
    const callbackUrl = `/insights/${slug}`

    const activeBody = shouldLockContent ? previewBody : post.body
    const headings = extractHeadings(activeBody)

    return (
        <ArticleThemeWrapper className="flex flex-col min-h-screen">
            {isAdmin && isPendingApproval && (
                <AdminPreviewToolbar post={post} slug={slug} />
            )}
            {isSubscriberOnly && <CopyProtection />}
            <Navbar />
            <main className="flex-1 blog-main-container">
                {/* Desktop Left Sidebar Table of Contents (Claude / Gemini style) */}
                {headings.length > 1 && (
                    <TableOfContents headings={headings} variant="desktop" />
                )}

                {/* Desktop Fixed Right Sidebar Event Promo Carousel */}
                <EventPromoCarousel events={upcomingEvents} super30Programs={super30Programs} />


                <article className="container max-w-3xl px-4 sm:px-8 pt-24 pb-12 md:pt-28 md:pb-20 mx-auto blog-article-container">
                    <header className="mb-12 text-left">
                        <div className="flex items-center justify-between gap-4 mb-4">
                            <h1 className="text-4xl md:text-5xl font-bold tracking-tight leading-tight">
                                {post.title}
                            </h1>
                        </div>
                        <div className="flex flex-wrap items-center justify-between text-sm text-muted-foreground mb-6 gap-2">
                            <span>
                                Published: {post.publishedAt ? `${new Date(post.publishedAt).toLocaleDateString("en-US", {
                                    year: "numeric",
                                    month: "long",
                                    day: "numeric",
                                    timeZone: "Asia/Kolkata",
                                })} at ${new Date(post.publishedAt).toLocaleTimeString("en-US", {
                                    hour: "numeric",
                                    minute: "2-digit",
                                    hour12: true,
                                    timeZone: "Asia/Kolkata",
                                })}` : "Date not available"}
                            </span>
                            <div className="flex items-center gap-3">
                                <Suspense fallback={<div aria-hidden="true" className="h-[26px] w-28 rounded-full border border-gold/20 bg-gold/5 animate-pulse" />}>
                                    <StreamedRating ratingPromise={ratingPromise} slug={slug} hasAccess={hasSubscriptionAccess} variant="header" />
                                </Suspense>
                                <ArticleThemeToggleButton />
                            </div>
                        </div>

                        {/* Disclaimer Section */}
                        <ArticleDisclaimer disclaimer={post.disclaimer} className="my-6" />
                        
                        {/* Article Updates Block */}
                        <ArticleUpdatesBlock updates={post.updates} />

                        {hasGiftAccess && (
                            <div className="my-5 rounded-2xl border border-[#F5B800]/30 bg-[#F5B800]/10 px-4 py-3 text-xs sm:text-sm text-amber-100 flex flex-wrap items-center justify-between gap-2">
                                <span>
                                    🎁 You are reading a gifted insight shared by <strong>{giftCreatorFirstName || "a member"}</strong>.
                                </span>
                                <Link href="/membership" className="font-semibold text-[#F5B800] hover:underline">
                                    Get full archive access &rarr;
                                </Link>
                            </div>
                        )}

                        {/* Mobile / Tablet Collapsible Table of Contents */}
                        {headings.length > 1 && (
                            <div className="min-[1320px]:hidden">
                                <TableOfContents headings={headings} variant="mobile" />
                            </div>
                        )}

                        </header>

                        {post.mainImage && (
                            <div className="aspect-video w-full rounded-2xl border-2 border-[#F5B800] shadow-[0_0_25px_rgba(245,184,0,0.3)] mb-12 relative overflow-hidden bg-[#12110F] transition-all duration-300 hover:shadow-[0_0_35px_rgba(245,184,0,0.45)]">
                                <Image
                                    src={urlForImage(post.mainImage).width(1200).height(675).url()}
                                    alt={post.title}
                                    fill
                                    className="object-cover"
                                    priority
                                />
                            </div>
                        )}

                        {(shouldLockContent ? previewBody : post.body) && (
                            <div className="prose prose-lg dark:prose-invert mx-auto [&>:last-child]:mb-0 text-justify">
                                <RichText
                                    value={shouldLockContent ? previewBody : post.body}
                                    paragraphSpacingPx={paragraphSpacingPx}
                                />
                            </div>
                        )}

                        {shouldLockContent ? (
                            <div className="mt-10">
                                {giftToken && giftPreview && (
                                    <GiftArticleUnlockCard
                                        slug={slug}
                                        token={giftToken}
                                        valid={giftPreview.valid}
                                        reason={giftPreview.reason}
                                        creatorFirstName={giftPreview.creatorFirstName}
                                        slotsRemaining={giftPreview.slotsRemaining}
                                        maxRedemptions={giftPreview.maxRedemptions}
                                        defaultEmail={session?.user?.email}
                                        defaultName={session?.user?.name}
                                    />
                                )}
                                {publicGateStatus.active && publicGateStatus.expiresAt && !giftPreview ? (
                                    <PublicLeadGateCard
                                        slug={slug}
                                        title={post.title}
                                        expiresAt={publicGateStatus.expiresAt}
                                        callbackUrl={callbackUrl}
                                        defaultName={session?.user?.name}
                                        defaultEmail={session?.user?.email}
                                    />
                                ) : (
                                <section className="article-paywall-card rounded-3xl border border-gold/20 bg-[radial-gradient(circle_at_top_right,rgba(245,184,0,0.12),transparent_45%),rgba(255,255,255,0.03)] p-6 md:p-8">
                                <div className="space-y-3">
                                    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold/80">
                                        Subscriber Insight
                                    </p>
                                    <h2 className="text-2xl font-bold text-white">
                                        {post.paywallHeadline ?? "Unlock the full memo with an Insights membership"}
                                    </h2>
                                    <p className="text-sm leading-7 text-white/70">
                                        Read the complete analysis, future member-only notes, and the full archive with a recurring Insights membership.
                                    </p>
                                </div>

                                <div className="mt-6">
                                    {session?.user?.id ? (
                                        paywallReady ? (
                                            <InsightsSubscriptionCheckout
                                                callbackUrl={callbackUrl}
                                                userName={session.user.name}
                                                userEmail={session.user.email}
                                                userPhone={(session.user as any)?.phone ?? undefined}
                                                plans={subscriptionUi.plans}
                                            />
                                        ) : (
                                            <p className="text-sm text-white/80">
                                                Subscriptions are currently being updated. Please check back shortly.
                                            </p>
                                        )
                                    ) : (
                                        <div className="space-y-4">
                                            <p className="text-sm text-white/80">
                                                Sign in to start a membership and unlock the rest of this memo.
                                            </p>
                                            <Link
                                                href={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`}
                                                className="inline-flex items-center justify-center rounded-xl bg-gold px-5 py-3 text-sm font-bold text-black transition hover:brightness-105"
                                            >
                                                {post.paywallCtaText ?? "Log In To Subscribe"}
                                            </Link>
                                        </div>
                                    )}
                                </div>
                            </section>
                                )}
                            </div>
                        ) : null}

                        {/* Bottom Disclaimer Section */}
                        <ArticleDisclaimer disclaimer={post.disclaimer} className="mt-6 mb-10" />

                        {/* Interactive 5-Star Rating Card */}
                        <Suspense fallback={<div aria-hidden="true" className="my-10 h-36 rounded-2xl border border-gold/20 bg-gold/5 animate-pulse" />}>
                            <StreamedRating ratingPromise={ratingPromise} slug={slug} hasAccess={hasSubscriptionAccess} variant="interactive" />
                        </Suspense>

                        <Suspense fallback={<div aria-hidden="true" className="mt-16 h-48 rounded-2xl bg-gold/5 animate-pulse" />}>
                            <StreamedComments commentsPromise={commentsPromise} slug={slug} currentUserId={session?.user?.id} />
                        </Suspense>
                    </article>
                {/* Hidden until gifting is known, so an early tap cannot trigger the wrong action */}
                <Suspense fallback={null}>
                    <StreamedShareButton post={post} slug={slug} giftCheckUserId={giftCheckUserId} />
                </Suspense>
            </main>
            <Footer />
        </ArticleThemeWrapper>
    )
}

async function StreamedRating({
    ratingPromise,
    slug,
    hasAccess,
    variant,
}: {
    ratingPromise: ReturnType<typeof getArticleRating>
    slug: string
    hasAccess: boolean
    variant: "header" | "interactive"
}) {
    const { stats } = await ratingPromise
    return <ArticleStarRating postSlug={slug} initialStats={stats} hasAccess={hasAccess} variant={variant} />
}

async function StreamedComments({
    commentsPromise,
    slug,
    currentUserId,
}: {
    commentsPromise: ReturnType<typeof getComments>
    slug: string
    currentUserId?: string
}) {
    const result = await commentsPromise
    const initialComments = (result.success ? result.comments : []) as CommentType[]
    return <CommentsSection postSlug={slug} initialComments={initialComments} currentUserId={currentUserId} />
}

async function StreamedShareButton({
    post,
    slug,
    giftCheckUserId,
}: {
    post: Post
    slug: string
    giftCheckUserId?: string
}) {
    let canGift = false
    if (giftCheckUserId) {
        try {
            canGift = await memberPlanIncludesGifting(giftCheckUserId)
        } catch (err) {
            console.error("Failed to check gift eligibility:", err)
        }
    }
    return (
        <ShareButton
            title={post.title}
            text={post.excerpt || ""}
            slug={slug}
            canGift={canGift}
            publishedAt={post.publishedAt}
        />
    )
}

function getPreviewBlocks(post: Post) {
    if (post.previewBody && post.previewBody.length > 0) {
        return post.previewBody
    }

    if (!post.body || post.body.length === 0) {
        return []
    }

    const previewCount = Math.max(1, Math.ceil(post.body.length * 0.1))
    return post.body.slice(0, previewCount)
}
