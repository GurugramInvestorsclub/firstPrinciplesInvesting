"use client"

import { useCallback, useEffect, useState, use } from "react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Key } from "lucide-react"
import { isSuper30Enabled } from "@/lib/super30-config"
import { ForumLayout } from "@/components/forum/ForumLayout"
import { DiscussionDetail, TopicDetailData } from "@/components/forum/DiscussionDetail"
import { ForumSkeleton } from "@/components/forum/ForumSkeleton"

export default function Super30TopicDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  if (!isSuper30Enabled()) {
    notFound()
  }
  const resolvedParams = use(params)
  const { slug } = resolvedParams

  const [topic, setTopic] = useState<TopicDetailData | null>(null)
  const [authorized, setAuthorized] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(true)

  const loadTopic = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/forum/topics/${slug}`)
      const json = await res.json()
      if (res.ok && json.success) {
        setAuthorized(json.authorized)
        setTopic(json.topic)
      }
    } catch {
      // Keep state clean on error
    } finally {
      setLoading(false)
    }
  }, [slug])

  useEffect(() => {
    loadTopic()
  }, [loadTopic])

  const handlePostReply = async (content: string) => {
    const res = await fetch(`/api/forum/topics/${slug}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    })

    const json = await res.json()
    if (!res.ok || !json.success) {
      throw new Error(json.error || "Failed to post reply")
    }

    loadTopic()
  }

  return (
    <ForumLayout>
      {loading && <ForumSkeleton />}

      {!loading && authorized === false && (
        <div
          style={{
            background: "var(--forum-surface)",
            border: "1px solid rgba(245, 184, 0, 0.35)",
            borderRadius: "14px",
            padding: "48px 32px",
            textAlign: "center",
            boxShadow: "var(--forum-shadow)",
          }}
        >
          <Key style={{ width: "32px", height: "32px", color: "var(--gold, #f5b800)", margin: "0 auto 16px" }} />
          <h2 style={{ fontSize: "22px", fontWeight: 800, color: "var(--forum-text)", margin: "0 0 10px 0" }}>
            Super 30 Passcode Required
          </h2>
          <p style={{ color: "var(--forum-text-muted)", fontSize: "14px", maxWidth: "480px", margin: "0 auto 24px" }}>
            Please unlock the Super 30 Forum with your invitation passcode to view this research discussion.
          </p>
          <Link
            href="/forum/super30"
            style={{
              display: "inline-flex",
              padding: "12px 24px",
              borderRadius: "8px",
              background: "var(--gold, #f5b800)",
              color: "#000000",
              fontWeight: 700,
              textDecoration: "none",
            }}
          >
            Enter Super 30 Passcode →
          </Link>
        </div>
      )}

      {!loading && authorized === true && topic && (
        <DiscussionDetail
          topic={topic}
          forumType="SUPER_30"
          backPath="/forum/super30"
          backLabel="Back to Super 30 Forum"
          onPostReply={handlePostReply}
          accentColor="var(--gold, #f5b800)"
        />
      )}
    </ForumLayout>
  )
}
