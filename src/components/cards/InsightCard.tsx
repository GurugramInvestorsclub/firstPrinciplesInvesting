import Link from "next/link"
import Image from "next/image"
import { ArrowRight, Lock, Unlock, Star } from "lucide-react"
import { Post } from "@/lib/types"
import { urlForImage } from "@/lib/sanity.image"
import { LinkPendingBar, LinkPendingIcon } from "@/components/ui/link-pending"

interface InsightCardProps {
    post: Post
    showSubscriberBadge?: boolean
    hasSubscriptionAccess?: boolean
    ratingStats?: { averageRating: number; totalRatings: number }
}

export function InsightCard({ post, showSubscriberBadge, hasSubscriptionAccess, ratingStats }: InsightCardProps) {
    const isSubscriber = post.access === "subscriber"

    return (
        <div
            data-gsap="grid-card"
            className="insight-card group flex h-full flex-col justify-between overflow-hidden rounded-xl transition-all duration-[250ms] ease-in-out"
        >
            <div className="relative aspect-[16/9] w-full overflow-hidden bg-neutral-950">
                {post.mainImage && (
                    <Image
                        src={urlForImage(post.mainImage).width(800).height(450).fit("crop").url()}
                        alt={post.title}
                        fill
                        sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw"
                        className={`object-cover transition-all duration-500 ${
                            isSubscriber
                                ? "blur-[14px] scale-110 brightness-[0.8] select-none"
                                : "group-hover:scale-[1.03]"
                        }`}
                        loading="lazy"
                    />
                )}

                {/* Rating badge overlay if article has ratings */}
                {ratingStats && ratingStats.totalRatings > 0 ? (
                    <div className="absolute top-3 left-3 z-20 pointer-events-none">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/80 border border-gold/40 text-gold text-[10px] font-mono font-bold backdrop-blur-md shadow-lg">
                            <Star className="w-3 h-3 fill-gold text-gold" />
                            <span>{ratingStats.averageRating.toFixed(1)}</span>
                            <span className="text-white/40 text-[9px] font-normal">({ratingStats.totalRatings})</span>
                        </span>
                    </div>
                ) : null}

                {/* Subtle lock/unlock overlay badge for members-only post thumbnails */}
                {isSubscriber && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/25 pointer-events-none z-10">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/60 border border-gold/30 text-gold text-[10px] font-mono font-bold uppercase tracking-wider backdrop-blur-md shadow-lg">
                            {hasSubscriptionAccess ? (
                                <Unlock className="w-3 h-3 text-gold" />
                            ) : (
                                <Lock className="w-3 h-3 text-gold" />
                            )}
                            <span>Members Memo</span>
                        </span>
                    </div>
                )}
            </div>

            <div className="flex flex-grow flex-col space-y-4 p-6">
                <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                        <span className="insight-date block text-xs font-mono-code uppercase tracking-wider">
                            {new Date(post.publishedAt).toLocaleDateString("en-US", {
                                year: "numeric",
                                month: "short",
                                day: "numeric",
                                timeZone: "Asia/Kolkata",
                            })}
                        </span>
                        {showSubscriberBadge && isSubscriber ? (
                            <span className="rounded-full border border-gold/25 bg-gold/10 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-gold">
                                Members
                            </span>
                        ) : null}
                    </div>

                    <h3 className="insight-title text-xl font-heading font-bold leading-tight tracking-tight transition-colors duration-[250ms]">
                        <Link
                            href={`/insights/${post.slug.current}`}
                            className="insight-title-link hover:underline underline-offset-4"
                        >
                            {post.title}
                            <LinkPendingBar />
                        </Link>
                    </h3>

                    <p className="insight-excerpt text-sm leading-relaxed line-clamp-3">
                        {post.excerpt}
                    </p>
                </div>

                <div className="insight-cta-divider mt-auto pt-4">
                    <Link
                        href={`/insights/${post.slug.current}`}
                        className="insight-cta flex items-center justify-between text-xs font-bold uppercase tracking-[0.15em] transition-colors duration-[250ms]"
                    >
                        <span>
                            {showSubscriberBadge && isSubscriber
                                ? (hasSubscriptionAccess ? "Read Now" : "Open Teaser")
                                : "Access Note"}
                        </span>
                        <LinkPendingIcon>
                            <ArrowRight className="insight-arrow h-3.5 w-3.5 transition-transform duration-[250ms]" />
                        </LinkPendingIcon>
                        <LinkPendingBar />
                    </Link>
                </div>
            </div>
        </div>
    )
}
