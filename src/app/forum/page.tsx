import Link from "next/link"
import { ShieldCheck, Sparkles, ArrowRight, Compass } from "lucide-react"
import { ForumLayout } from "@/components/forum/ForumLayout"
import { isSuper30Enabled } from "@/lib/super30-config"
import { isSubscriptionsPaused } from "@/lib/subscription-pause-config"
import { auth } from "@/auth"
import { userHasInsightsAccess } from "@/lib/insights-subscription-service"

export const metadata = {
  title: "Community Forums | First Principles Investing",
  description: "Private investment research forums for Insights Subscribers.",
}

export default async function ForumHubPage() {
  const super30Enabled = isSuper30Enabled()
  const [subscriptionsPaused, session] = await Promise.all([
    isSubscriptionsPaused(),
    auth(),
  ])
  const hasSubscriptionAccess = session?.user?.id
    ? await userHasInsightsAccess(session.user.id)
    : false
  const showSubscribersForum = !subscriptionsPaused || hasSubscriptionAccess
  return (
    <ForumLayout>
      {/* Header */}
      <div style={{ textAlign: "center", marginBottom: "48px" }}>
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            padding: "5px 12px",
            borderRadius: "20px",
            background: "rgba(245, 184, 0, 0.12)",
            color: "var(--gold, #f5b800)",
            fontSize: "12px",
            fontWeight: 700,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            marginBottom: "14px",
          }}
        >
          <Compass style={{ width: "14px", height: "14px" }} />
          Research Knowledge Base
        </div>
        <h1
          style={{
            fontSize: "36px",
            fontWeight: 800,
            letterSpacing: "-0.03em",
            margin: 0,
            color: "var(--forum-text)",
          }}
        >
          Community Forums
        </h1>
        <p
          style={{
            fontSize: "15px",
            color: "var(--forum-text-muted)",
            maxWidth: "580px",
            margin: "10px auto 0",
            lineHeight: "1.6",
          }}
        >
          {super30Enabled
            ? "Structured investment discussions, business analysis, and thesis debate for Super 30 members and Insights subscribers."
            : "Structured investment discussions, business analysis, and thesis debate for Insights subscribers."}
        </p>
      </div>

      {/* Forum Cards Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "24px" }}>
        {/* Card 1: Super 30 Forum */}
        {super30Enabled && (
        <div
          style={{
            background: "var(--forum-surface)",
            border: "1px solid rgba(245, 184, 0, 0.35)",
            borderRadius: "14px",
            padding: "28px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            boxShadow: "var(--forum-shadow)",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px" }}>
              <div
                style={{
                  width: "42px",
                  height: "42px",
                  borderRadius: "10px",
                  background: "rgba(245, 184, 0, 0.15)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Sparkles style={{ width: "22px", height: "22px", color: "var(--gold, #f5b800)" }} />
              </div>
              <span
                style={{
                  fontSize: "11px",
                  padding: "3px 8px",
                  borderRadius: "4px",
                  background: "rgba(245, 184, 0, 0.15)",
                  color: "var(--gold, #f5b800)",
                  fontWeight: 700,
                  letterSpacing: "0.05em",
                }}
              >
                PASSCODE REQUIRED
              </span>
            </div>

            <h2 style={{ fontSize: "20px", fontWeight: 800, color: "var(--forum-text)", margin: 0, letterSpacing: "-0.01em" }}>
              SUPER 30 FORUM
            </h2>
            <p style={{ color: "var(--forum-text-muted)", fontSize: "13.5px", marginTop: "8px", lineHeight: "1.55" }}>
              Discuss businesses, sectors, earnings and investment ideas with the Super 30 cohort.
            </p>
          </div>

          <div style={{ marginTop: "28px" }}>
            <Link
              href="/forum/super30"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                width: "100%",
                padding: "12px 18px",
                borderRadius: "8px",
                background: "var(--gold, #f5b800)",
                color: "#000000",
                fontWeight: 700,
                fontSize: "13.5px",
                textDecoration: "none",
              }}
            >
              Open Super 30 Forum <ArrowRight style={{ width: "15px", height: "15px" }} />
            </Link>
          </div>
        </div>
        )}

        {/* Card 2: Subscribers Forum */}
        {showSubscribersForum && (
        <div
          style={{
            background: "var(--forum-surface)",
            border: "1px solid var(--forum-accent-border)",
            borderRadius: "14px",
            padding: "28px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            boxShadow: "var(--forum-shadow)",
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "16px" }}>
              <div
                style={{
                  width: "42px",
                  height: "42px",
                  borderRadius: "10px",
                  background: "var(--forum-accent-soft)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <ShieldCheck style={{ width: "22px", height: "22px", color: "var(--forum-accent)" }} />
              </div>
              <span
                style={{
                  fontSize: "11px",
                  padding: "3px 8px",
                  borderRadius: "4px",
                  background: "var(--forum-accent-soft)",
                  color: "var(--forum-accent)",
                  fontWeight: 700,
                  letterSpacing: "0.05em",
                }}
              >
                MEMBERS ONLY
              </span>
            </div>

            <h2 style={{ fontSize: "20px", fontWeight: 800, color: "var(--forum-text)", margin: 0, letterSpacing: "-0.01em" }}>
              SUBSCRIBERS FORUM
            </h2>
            <p style={{ color: "var(--forum-text-muted)", fontSize: "13.5px", marginTop: "8px", lineHeight: "1.55" }}>
              Exclusive research discussions for FPI Insights members.
            </p>
          </div>

          <div style={{ marginTop: "28px" }}>
            <Link
              href="/forum/subscribers"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                width: "100%",
                padding: "12px 18px",
                borderRadius: "8px",
                background: "var(--forum-accent-btn)",
                color: "#000000",
                fontWeight: 700,
                fontSize: "13.5px",
                textDecoration: "none",
              }}
            >
              Open Subscribers Forum <ArrowRight style={{ width: "15px", height: "15px" }} />
            </Link>
          </div>
        </div>
        )}
      </div>
    </ForumLayout>
  )
}
