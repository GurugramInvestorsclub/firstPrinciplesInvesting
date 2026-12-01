import { Post } from "@/lib/types"

export function getPreviewBlocks(post: Post) {
    if (post.previewBody && post.previewBody.length > 0) {
        return post.previewBody
    }

    if (!post.body || post.body.length === 0) {
        return []
    }

    const previewCount = Math.max(1, Math.ceil(post.body.length * 0.1))
    return post.body.slice(0, previewCount)
}
