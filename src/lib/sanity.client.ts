import { createClient } from 'next-sanity'
import { apiVersion, dataset, projectId } from './sanity.env'

export { apiVersion, dataset, projectId }

// Dedicated server-side read token for private datasets.
// When SANITY_API_READ_TOKEN is set, queries run authenticated against the private dataset.
// If unset, it gracefully falls back to unauthenticated CDN queries for backward compatibility.
const readToken = process.env.SANITY_API_READ_TOKEN || process.env.SANITY_API_TOKEN

export const client = createClient({
  projectId,
  dataset,
  apiVersion,
  useCdn: !readToken,
  token: readToken || undefined,
})

export function getSanityWriteClient() {
  const token = process.env.SANITY_API_WRITE_TOKEN || process.env.SANITY_API_TOKEN
  if (!token) {
    return null
  }
  return createClient({
    projectId,
    dataset,
    apiVersion,
    token,
    useCdn: false,
  })
}