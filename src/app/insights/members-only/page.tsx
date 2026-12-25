import { Navbar } from "@/components/layout/Navbar"
import { Footer } from "@/components/layout/Footer"
import { client } from "@/lib/sanity.client"
import { Post, Recording } from "@/lib/types"
import { InsightCard } from "@/components/cards/InsightCard"
import { SearchInput } from "@/components/ui/search-input"
import { getInsightsSubscriptionUiState, getCurrentInsightsMembershipForUser } from "@/lib/insights-subscription-service"
import { isSubscriptionsPaused } from "@/lib/subscription-pause-config"
import { InsightsSubscriptionCheckout } from "@/components/insights/InsightsSubscriptionCheckout"
import { RenewSubscriptionButton } from "@/components/dashboard/RenewSubscriptionButton"
import { RecordingsCarousel } from "@/components/insights/RecordingsCarousel"
import { DemergerTrackerCarousel } from "@/components/insights/DemergerTrackerCarousel"
import { NotesSection } from "@/components/insights/NotesSection"
import { getDemergerData, type DemergerRecord } from "@/lib/demergers"
import { getCachedArticleRatingsMap } from "@/lib/article-ratings"
import { Suspense, type ReactNode } from "react"
import { auth } from "@/auth"
import Link from "next/link"
import { groq } from "next-sanity"
import { redirect } from "next/navigation"
import { Lock, FileKey, AlertTriangle } from "lucide-react"

export const revalidate = 60

const subscriberPostsQuery = groq`
  *[_type == "post" && access == "subscriber" && (!defined(approvalStatus) || approvalStatus != "pending") && (!defined($search) || title match $search + "*" || excerpt match $search + "*")] | order(publishedAt desc) {
    title,
    slug,
    isFeatured,
    excerpt,
    access,
    mainImage,
    publishedAt
  }
`

const subscriberRecordingsQuery = groq`
  *[_type == "recording" && (!defined($search) || title match $search + "*" || description match $search + "*")] | order(date desc) {
    _id,
    title,
    date,
    recordingUrl,
    description,
    thumbnail,
    duration
  }
`

const subscriberNotesQuery = groq`
  *[_type == "note" && (!defined($search) || title match $search + "*")] | order(date desc) {
    _id,
    title,
    date,
    content
  }
`

export default async function MembersOnlyArchivePage({
    searchParams,
}: {
    searchParams: Promise<{ search?: string }>
}) {
    const { search } = await searchParams
    const session = await auth()

    // Redirect to login if the user is not authenticated
    if (!session?.user?.id) {
        redirect(`/login?callbackUrl=${encodeURIComponent("/insights/members-only")}`)
    }

    const subscriptionUi = getInsightsSubscriptionUiState()
    const paywallReady =
        subscriptionUi.enabled && subscriptionUi.checkoutReady && subscriptionUi.webhookReady

    // Lower sections start loading now but are streamed in, so they never hold up the research notes.
    // They are only rendered inside the members branch below, after access has been confirmed.
    const demergersPromise = settle(getDemergerData().then((data) => data.records))
    const recordingsPromise = settle(
        client.fetch<Recording[]>(subscriberRecordingsQuery, { search: search || null }, { next: { revalidate: 60 } })
    )
    const notesPromise = settle(
        client.fetch<any[]>(subscriberNotesQuery, { search: search || null }, { next: { revalidate: 60 } })
    )

    const [premiumPosts, ratingsMap, insightsMembership, subscriptionsPaused] = await Promise.all([
        client.fetch<Post[]>(subscriberPostsQuery, { search: search || null }, { next: { revalidate: 60 } }),
        getCachedArticleRatingsMap(),
        getCurrentInsightsMembershipForUser(session.user.id),
        isSubscriptionsPaused(),
    ])

    const hasSubscriptionAccess = Boolean(paywallReady && insightsMembership?.hasAccess)

    if (subscriptionsPaused && !hasSubscriptionAccess) {
        redirect("/insights")
    }

    const isPendingRenewal = insightsMembership?.status === "PENDING"
    const isHalted = insightsMembership?.status === "HALTED"
    const isRenewalRequired = isPendingRenewal || isHalted

    return (
        <div className="flex flex-col min-h-screen bg-bg-deep text-text-primary selection:bg-gold/20 selection:text-gold">
            <Navbar />

            <main className="flex-1 w-full overflow-hidden pt-32 pb-24">
                <div className="container max-w-7xl mx-auto px-6">
                    {/* Back to insights link */}
                    <div className="mb-12">
                        <Link href="/insights" className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-text-secondary hover:text-gold transition-colors">
                            &larr; Back to Insights
                        </Link>
                    </div>

                    {/* Header with Search */}
                    <div className="flex flex-col md:flex-row md:items-end justify-between gap-8 mb-12 pb-8 border-b border-white/5">
                        <div>
                            <span className="text-[10px] font-mono uppercase tracking-[0.4em] text-gold/80 block mb-3">MEMBERS PORTAL</span>
                            <h1 className="text-3xl md:text-5xl font-sans font-bold tracking-tight text-white">Premium Research Notes</h1>
                        </div>
                        {hasSubscriptionAccess && (
                            <div className="w-full md:w-[320px]">
                                <SearchInput className="w-full bg-transparent border-white/10" />
                            </div>
                        )}
                    </div>

                    {/* Pending or Halted Renewal Action Banner */}
                    {isRenewalRequired && (
                        <div className="mb-12 p-5 rounded-2xl border border-amber-500/40 bg-amber-500/10 text-amber-200 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                            <div className="space-y-1">
                                <div className="flex items-center gap-2 font-bold font-mono text-xs uppercase tracking-wider text-amber-400">
                                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                                    <span>{isHalted ? "Renewal Halted — Action Required" : "Quarterly Renewal Action Required"}</span>
                                </div>
                                <p className="text-xs text-neutral-300 max-w-2xl leading-relaxed">
                                    {isHalted
                                        ? "Automatic renewal retries on your card were exhausted by your bank. Renew your quarterly subscription below to restore uninterrupted access to research notes & models."
                                        : "Automatic renewal on your card was declined. Grace period access is currently active. Renew your quarterly subscription below to keep uninterrupted access to research notes & models."}
                                </p>
                            </div>
                            <RenewSubscriptionButton
                                userName={session.user.name ?? undefined}
                                userEmail={session.user.email ?? undefined}
                                userPhone={(session.user as any)?.phone ?? undefined}
                                buttonText="Renew Subscription (₹2,100)"
                            />
                        </div>
                    )}

                    {/* Non-members view: Access locked & subscription form */}
                    {!hasSubscriptionAccess ? (
                        <div className="max-w-4xl mx-auto mb-20 space-y-16">
                            <div className="p-8 md:p-12 rounded-2xl border border-gold/20 bg-gradient-to-br from-gold/[0.03] to-transparent text-center space-y-6">
                                <div className="inline-flex items-center justify-center p-4 rounded-full bg-gold/10 border border-gold/25 text-gold mb-2">
                                    <Lock className="w-6 h-6" />
                                </div>
                                <h2 className="text-2xl md:text-4xl font-sans font-bold text-white tracking-tight">Access Locked</h2>
                                <p className="text-white/70 max-w-2xl mx-auto leading-relaxed text-sm md:text-base">
                                    This portal houses our high-conviction fundamental equity research deep-dives, demerger tracker, valuation models, and session recordings archive. Unlock full access by starting a quarterly membership below.
                                </p>
                                <div className="max-w-md mx-auto pt-6 text-left">
                                    <InsightsSubscriptionCheckout
                                        callbackUrl="/insights/members-only"
                                        userName={session.user.name}
                                        userEmail={session.user.email}
                                        userPhone={(session.user as any)?.phone ?? undefined}
                                        plans={subscriptionUi.plans}
                                    />
                                </div>
                            </div>

                            {/* Demerger Tracker Carousel Preview */}
                            <Suspense fallback={<SectionSkeleton />}>
                                <StreamedSection name="Demerger tracker" promise={demergersPromise}>
                                    {(records) => <DemergerTrackerCarousel records={records} isLocked={true} />}
                                </StreamedSection>
                            </Suspense>

                            {/* Locked research notes preview */}
                            <div className="space-y-6">
                                <div className="flex items-center gap-2 pb-4 border-b border-white/5">
                                    <FileKey className="w-4 h-4 text-white/40" />
                                    <h3 className="text-sm font-mono uppercase tracking-wider text-white/50">Exclusive Research Archive Preview</h3>
                                </div>
                                {premiumPosts.length > 0 ? (
                                    <div className="grid gap-x-8 gap-y-16 md:grid-cols-2 lg:grid-cols-3 opacity-40 pointer-events-none select-none">
                                        {premiumPosts.map((post) => (
                                            <div key={post.slug.current} className="blur-[1px]">
                                                <InsightCard post={post} showSubscriberBadge={paywallReady} hasSubscriptionAccess={false} ratingStats={ratingsMap[post.slug.current]} />
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-sm text-white/40 text-center py-12">No premium posts configured in Sanity.</p>
                                )}
                            </div>
                        </div>
                    ) : (
                        // Active subscribers view: Premium Research Notes, Demergers Carousel & Recordings Carousel
                        <div className="space-y-20">
                            {search && (
                                <div className="mb-8">
                                    <div className="text-base text-text-secondary font-sans">
                                        <Suspense fallback={<p>Searching&hellip;</p>}>
                                            <SearchSummary
                                                postsCount={premiumPosts.length}
                                                recordingsPromise={recordingsPromise}
                                                notesPromise={notesPromise}
                                                demergersPromise={demergersPromise}
                                                search={search}
                                            />
                                        </Suspense>
                                    </div>
                                </div>
                            )}

                            {/* Section 1: Premium Research Notes */}
                            <section className="space-y-8">
                                {premiumPosts.length > 0 ? (
                                    <div className="grid gap-x-8 gap-y-16 md:grid-cols-2 lg:grid-cols-3">
                                        {premiumPosts.map((post) => (
                                            <InsightCard key={post.slug.current} post={post} showSubscriberBadge={paywallReady} hasSubscriptionAccess={true} ratingStats={ratingsMap[post.slug.current]} />
                                        ))}
                                    </div>
                                ) : (
                                    <div className="py-16 text-center border border-white/10 rounded-xl bg-white/[0.01]">
                                        <p className="text-base text-text-secondary font-sans">No premium research memos found.</p>
                                    </div>
                                )}
                            </section>

                            {/* Section 2: Demerger Tracker Carousel (Members Only) */}
                            <Suspense fallback={<SectionSkeleton />}>
                                <StreamedSection name="Demerger tracker" promise={demergersPromise}>
                                    {(records) => <DemergerTrackerCarousel records={filterDemergers(records, search)} />}
                                </StreamedSection>
                            </Suspense>

                            {/* Section 3: Recordings Archive Carousel (Members Only) */}
                            <Suspense fallback={<SectionSkeleton />}>
                                <StreamedSection name="Recordings" promise={recordingsPromise}>
                                    {(recordings) => <RecordingsCarousel recordings={recordings} />}
                                </StreamedSection>
                            </Suspense>

                            {/* Section 4: Notes (Members Only) */}
                            <Suspense fallback={<SectionSkeleton />}>
                                <StreamedSection name="Notes" promise={notesPromise}>
                                    {(notes) => <NotesSection notes={notes} />}
                                </StreamedSection>
                            </Suspense>
                        </div>
                    )}
                </div>
            </main>

            <Footer />
        </div>
    )
}

/** Turns a failed load into null, so one broken source cannot take down the whole page. */
async function settle<T>(promise: Promise<T>): Promise<T | null> {
    try {
        return await promise
    } catch (err) {
        console.error("Members page section failed to load:", err)
        return null
    }
}

async function StreamedSection<T>({
    name,
    promise,
    children,
}: {
    name: string
    promise: Promise<T | null>
    children: (data: T) => ReactNode
}) {
    const data = await promise
    if (data === null) {
        return (
            <p className="pt-16 border-t border-white/5 text-sm text-text-secondary">
                {name} could not be loaded. Please refresh the page to try again.
            </p>
        )
    }
    return children(data)
}

async function SearchSummary({
    postsCount,
    recordingsPromise,
    notesPromise,
    demergersPromise,
    search,
}: {
    postsCount: number
    recordingsPromise: Promise<Recording[] | null>
    notesPromise: Promise<any[] | null>
    demergersPromise: Promise<DemergerRecord[] | null>
    search: string
}) {
    const [recordings, notes, demergers] = await Promise.all([recordingsPromise, notesPromise, demergersPromise])
    return resultsSummary(
        postsCount,
        recordings?.length ?? 0,
        notes?.length ?? 0,
        filterDemergers(demergers ?? [], search).length,
        search
    )
}

function SectionSkeleton() {
    return (
        <div aria-hidden="true" className="pt-16 border-t border-white/5 space-y-8 animate-pulse">
            <div className="h-11 w-64 rounded-xl bg-white/5" />
            <div className="h-56 rounded-2xl bg-white/5" />
        </div>
    )
}

function filterDemergers(records: DemergerRecord[], search?: string) {
    if (!search) return records
    const s = search.toLowerCase()
    return records.filter(
        (item) =>
            item.companyName.toLowerCase().includes(s) ||
            item.demergedEntity.toLowerCase().includes(s) ||
            (item.symbol && item.symbol.toLowerCase().includes(s)) ||
            (item.sector && item.sector.toLowerCase().includes(s))
    )
}

function resultsSummary(postsCount: number, recordingsCount: number, notesCount: number, demergersCount: number, search: string) {
    const total = postsCount + recordingsCount + notesCount + demergersCount
    if (total === 0) {
        return <p>No results found for <span className="font-semibold text-white">&quot;{search}&quot;</span></p>
    }
    return (
        <p>
            Showing {total} result{total === 1 ? "" : "s"} ({postsCount} report{postsCount === 1 ? "" : "s"}, {notesCount} note{notesCount === 1 ? "" : "s"}, {recordingsCount} recording{recordingsCount === 1 ? "" : "s"}, {demergersCount} demerger{demergersCount === 1 ? "" : "s"}) for <span className="font-semibold text-white">&quot;{search}&quot;</span>
        </p>
    )
}

