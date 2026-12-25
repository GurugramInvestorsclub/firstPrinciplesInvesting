import { Navbar } from "@/components/layout/Navbar"
import { Footer } from "@/components/layout/Footer"
import { CinematicHero } from "@/components/homepage/CinematicHero"
import { Manifesto } from "@/components/homepage/Manifesto"
import { Method } from "@/components/homepage/Method"
import { ProofStats } from "@/components/homepage/ProofStats"
import { RecentInsights } from "@/components/homepage/RecentInsights"
import { UpcomingEvents } from "@/components/homepage/UpcomingEvents"
import { Testimonials } from "@/components/homepage/Testimonials"
import { LogoMarquee } from "@/components/events/LogoMarquee"
import { MembershipPromoSection } from "@/components/homepage/MembershipPromoSection"
import { ActiveSuper30Section } from "@/components/homepage/ActiveSuper30Section"
import { ActiveWebinarSection } from "@/components/homepage/ActiveWebinarSection"
import { client } from "@/lib/sanity.client"
import { recentPostsQuery, upcomingEventsHomeQuery, testimonialsQuery, allSuper30ProgramsQuery, activeWebinarQuery } from "@/lib/sanity.queries"
import { Testimonial, Super30Program, Event } from "@/lib/types"
import { getStartOfTodayKolkata } from "@/lib/utils"
import { isSuper30Enabled } from "@/lib/super30-config"
import { isSubscriptionsPaused } from "@/lib/subscription-pause-config"

export const revalidate = 60 // revalidate every minute

export default async function Home() {
  const startOfDay = getStartOfTodayKolkata().toISOString()
  const super30Enabled = isSuper30Enabled()
  const [posts, events, testimonials, super30Programs, activeWebinar, subscriptionsPaused] = await Promise.all([
    client.fetch(recentPostsQuery, {}, { next: { revalidate: 60 } }),
    client.fetch(upcomingEventsHomeQuery, { startOfDay }, { next: { revalidate: 60 } }),
    client.fetch<Testimonial[]>(testimonialsQuery, {}, { next: { revalidate: 60 } }),
    super30Enabled
      ? client.fetch<Super30Program[]>(allSuper30ProgramsQuery, {}, { next: { revalidate: 60 } }).catch(() => [])
      : Promise.resolve([]),
    client.fetch<Event | null>(activeWebinarQuery, { startOfDay }, { next: { revalidate: 60 } }).catch(() => null),
    isSubscriptionsPaused(),
  ])

  const activeSuper30 = super30Enabled && super30Programs && super30Programs.length > 0 ? super30Programs[0] : undefined

  return (
    <div className="flex flex-col min-h-screen">
      <Navbar />
      <main className="flex-1">
        <CinematicHero />
        <LogoMarquee />
        <Manifesto />
        <Method />
        <ProofStats />
        <ActiveWebinarSection event={activeWebinar ?? undefined} />
        {super30Enabled && <ActiveSuper30Section program={activeSuper30} />}
        {!subscriptionsPaused && <MembershipPromoSection />}
        <Testimonials testimonials={testimonials} />
        <UpcomingEvents events={events} />
        <RecentInsights posts={posts} />
      </main>
      <Footer />
    </div>
  )
}

