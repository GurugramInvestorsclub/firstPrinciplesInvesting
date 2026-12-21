import { Navbar } from "@/components/layout/Navbar"
import { Footer } from "@/components/layout/Footer"
import { client } from "@/lib/sanity.client"
import { allSuper30ProgramsQuery } from "@/lib/sanity.queries"
import { Super30Program } from "@/lib/types"
import Link from "next/link"
import { ArrowRight, Users, Calendar, Star } from "lucide-react"
import { urlForImage } from "@/lib/sanity.image"
import { notFound } from "next/navigation"
import { isSuper30Enabled } from "@/lib/super30-config"

export const revalidate = 60

export default async function Super30IndexPage() {
    if (!isSuper30Enabled()) {
        notFound()
    }
    const programs = await client.fetch<Super30Program[]>(allSuper30ProgramsQuery, {}, { next: { revalidate: 60 } })

    return (
        <div className="flex flex-col min-h-screen bg-[#0E0E11] text-text-primary selection:bg-gold/20 selection:text-gold super30-page">
            <Navbar />

            <main className="flex-1 pt-32 pb-24 md:pt-40 md:pb-32 relative z-10 w-[80%] mx-auto max-w-6xl">
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-gold/5 via-[#0b0b0c]/0 to-[#0b0b0c]/0 -z-10 pointer-events-none" />

                <div className="mb-16 md:mb-24">
                    <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-gold/10 border border-gold/20 text-gold text-sm font-semibold mb-6">
                        <Users className="w-4 h-4" />
                        Premium Cohorts
                    </div>
                    <h1 className="text-4xl md:text-6xl font-bold tracking-tight text-white mb-6">
                        Join our upcoming <span className="text-gold">Super-30 investing batch</span>
                    </h1>
                </div>

                {programs.length === 0 ? (
                    <div className="py-20 text-center border border-white/10 rounded-3xl bg-white/5">
                        <h3 className="text-2xl font-medium text-white mb-2">No active cohorts right now</h3>
                        <p className="text-gray-400">Join our newsletter to be notified when the next batch opens.</p>
                    </div>
                ) : (
                    <div className="grid gap-8 relative z-10">
                        {programs.map((program, index) => {
                            const deadlineDate = program.applicationDeadline ? new Date(program.applicationDeadline) : null
                            const isClosed = deadlineDate ? deadlineDate.getTime() < Date.now() : false
                            const isOpen = !program.isSoldOut && !isClosed
                            const isLatest = index === 0
                            const isClickable = isOpen || isLatest

                            const cardContent = (
                                <div className={`p-8 md:p-10 rounded-3xl bg-[#131315] border border-[#2E2E2E] transition-all duration-300 shadow-sm overflow-hidden relative ${
                                    isClickable 
                                        ? "hover:bg-[#18181b] hover:border-gold/30 hover:shadow-xl hover:shadow-gold/5 cursor-pointer group" 
                                        : "opacity-75 cursor-not-allowed"
                                }`}>
                                    <div className="absolute top-0 right-0 w-64 h-64 bg-gold/5 blur-3xl -translate-y-1/2 translate-x-1/3 group-hover:bg-gold/10 transition-colors duration-500 rounded-full pointer-events-none" />

                                    <div className="flex flex-col md:flex-row gap-8 justify-between relative z-10">
                                        <div className="flex-1">
                                            <div className="flex flex-wrap gap-3 mb-6">
                                                {program.batchName && (
                                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/10 text-white border border-white/10">
                                                        {program.batchName}
                                                    </span>
                                                )}
                                                {program.isSoldOut ? (
                                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
                                                        Sold Out
                                                    </span>
                                                ) : isClosed ? (
                                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-gray-500/10 text-gray-400 border border-gray-500/20">
                                                        Registration Closed
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                                        Registrations Open{program.seatsAvailable ? ` (${program.seatsAvailable} seats left)` : ''}
                                                    </span>
                                                )}
                                                {deadlineDate && !program.isSoldOut && !isClosed && (
                                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium text-gray-400 bg-white/5 border border-white/5">
                                                        <Calendar className="w-3.5 h-3.5" />
                                                        Apply by {deadlineDate.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                                                    </span>
                                                )}
                                            </div>

                                            <h2 className={`text-3xl md:text-4xl font-bold mb-4 text-white tracking-tight transition-colors duration-300 ${isClickable ? "group-hover:text-gold" : ""}`}>
                                                {program.title}
                                            </h2>
                                            
                                            {program.tagline && (
                                                <p className="text-xl md:text-2xl text-gold font-semibold mb-4 tracking-tight leading-snug">
                                                    {program.tagline}
                                                </p>
                                            )}

                                            {program.shortDescription && (
                                                <div className="border-l-2 border-gold/40 pl-4 py-1 bg-white/[0.01] rounded-r-xl max-w-3xl">
                                                    <p className="text-base md:text-lg text-gray-200/90 leading-relaxed font-light">
                                                        {program.shortDescription}
                                                    </p>
                                                </div>
                                            )}
                                        </div>

                                        <div className="shrink-0 flex items-center md:items-end justify-between md:flex-col mt-4 md:mt-0 pt-6 md:pt-0 border-t md:border-t-0 border-white/10">
                                            <div className="px-4 py-2.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.06] border border-gold/20 flex flex-col items-start md:items-end gap-1.5 backdrop-blur-md transition-all duration-300 shadow-md shadow-gold/5 mb-4 md:mb-6">
                                                <div className="flex items-center gap-2">
                                                    <div className="flex items-center gap-1">
                                                        {[...Array(5)].map((_, i) => (
                                                            <Star key={i} className="w-4 h-4 fill-gold text-gold drop-shadow-[0_0_6px_rgba(245,184,0,0.5)]" />
                                                        ))}
                                                    </div>
                                                    <span className="text-white font-extrabold text-sm tracking-tight">4.9</span>
                                                    <span className="text-gray-400 text-xs font-medium">/ 5.0</span>
                                                </div>
                                                <div className="flex items-center gap-1.5 text-xs text-gold/90 font-medium">
                                                    <Users className="w-3.5 h-3.5 text-gold shrink-0" />
                                                    <span>{program.investorsEducated || "50+ Investors Educated"}</span>
                                                </div>
                                            </div>
                                            {isClickable ? (
                                                <div className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-gold text-[#0b0b0c] font-bold text-sm group-hover:bg-gold-muted transition-all duration-300 shadow-md group-hover:shadow-gold/20">
                                                    Apply Now
                                                    <ArrowRight className="w-4 h-4 transform group-hover:translate-x-1 transition-transform duration-300" />
                                                </div>
                                            ) : (
                                                <div className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-white/5 text-gray-500 border border-white/10 font-medium text-sm cursor-not-allowed">
                                                    {program.isSoldOut ? "Sold Out" : "Registration Closed"}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )

                            return isClickable ? (
                                <Link href={`/super30/${program.slug.current}`} key={program._id} className="block group">
                                    {cardContent}
                                </Link>
                            ) : (
                                <div key={program._id} className="block">
                                    {cardContent}
                                </div>
                            )
                        })}
                    </div>
                )}
            </main>

            <Footer />
        </div>
    )
}
