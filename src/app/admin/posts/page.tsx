import { client } from "@/lib/sanity.client"
import { adminAllPostsQuery } from "@/lib/sanity.queries"
import { PostsAdminClient, AdminPostItem } from "./PostsAdminClient"
import { isAdminAuthenticated } from "@/lib/admin-auth"
import { getAllActivePublicLeadGates } from "@/lib/public-lead-gate"
import { getArticleParagraphSpacingPx } from "@/lib/article-typography-settings"
import { redirect } from "next/navigation"

export const dynamic = "force-dynamic"
export const revalidate = 0

export default async function AdminPostsPage() {
    if (!(await isAdminAuthenticated())) {
        redirect("/admin/login")
    }

    const [posts, activeGates, paragraphSpacingPx] = await Promise.all([
        client.fetch<AdminPostItem[]>(adminAllPostsQuery, {}, { cache: "no-store" }),
        getAllActivePublicLeadGates(),
        getArticleParagraphSpacingPx(),
    ])

    return (
        <PostsAdminClient
            posts={posts || []}
            initialActiveGates={activeGates}
            initialParagraphSpacingPx={paragraphSpacingPx}
        />
    )
}
