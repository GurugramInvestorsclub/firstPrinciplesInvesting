import { unstable_cache } from "next/cache"
import { prisma } from "@/lib/prisma"

export type ArticleRatingsMap = Record<string, { averageRating: number; totalRatings: number }>

/** Average rating and count per article. Throws if the query fails. */
export async function queryArticleRatingsMap(slugs?: string[]): Promise<ArticleRatingsMap> {
    const where = slugs && slugs.length > 0 ? { postSlug: { in: slugs } } : undefined
    const ratings = await prisma.articleRating.groupBy({
        by: ["postSlug"],
        where,
        _avg: { rating: true },
        _count: { rating: true },
    })

    const map: ArticleRatingsMap = {}
    for (const item of ratings) {
        if (item._count.rating && item._count.rating > 0) {
            const rawAvg = item._avg.rating || 0
            map[item.postSlug] = {
                averageRating: Math.round(rawAvg * 10) / 10,
                totalRatings: item._count.rating,
            }
        }
    }
    return map
}

// Public aggregate data only (no user information), so one shared copy is safe.
// Failures throw inside the cache, so an empty result is never stored for an outage.
const cachedRatingsMap = unstable_cache(() => queryArticleRatingsMap(), ["article-ratings-map"], {
    revalidate: 60,
})

export async function getCachedArticleRatingsMap(): Promise<ArticleRatingsMap> {
    try {
        return await cachedRatingsMap()
    } catch (err) {
        console.error("Error fetching article ratings map:", err)
        return {}
    }
}
