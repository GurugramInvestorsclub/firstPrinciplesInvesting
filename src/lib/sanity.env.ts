// Plain Sanity config constants with no library imports.
// Kept separate from sanity.client.ts so browser code (e.g. image URL helpers)
// can read them without pulling the full Sanity client into the client bundle.
export const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID || "no-sanity-project-id"
export const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET || "production"
export const apiVersion = process.env.NEXT_PUBLIC_SANITY_API_VERSION || "2023-05-03"
