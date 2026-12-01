# Sample Article Access — Implementation Plan

Give selected people (starting with abandoned-checkout users) temporary access to one
members-only article in exchange for their email and mobile number, and measure how many
go on to subscribe.

**Status:** Plan, not started · **Estimated effort:** 8–12 working days · **Risk to existing features:** Low (additive only)

---

## 1. Goals and non-goals

### Goals
1. Admin can create **sample links** for any members-only (`access == "subscriber"`) article.
2. A visitor with a valid link unlocks the full article by submitting **email + mobile + consent**.
3. Access is **temporary, per-article and hard to abuse**.
4. Admin can see, per campaign: **sent → opened → unlocked → subscribed**, with revenue.
5. Readers who unlock are added to a **Brevo list** for a follow-up sequence.
6. Admin can generate **personal links in bulk from abandoned Insights checkouts**.

### Non-goals (v1)
- SMS/WhatsApp OTP for phone verification (needs DLT registration and per-SMS cost; revisit later).
- Discount codes on sample links (can be layered on later using the existing coupon system).
- Member-to-friend "gift links" (same infrastructure could support it later).

---

## 2. Guardrails: what must NOT change

The feature is built entirely alongside existing code. These files and behaviours are **read-only** for this project:

| Area | Files (do not modify) | Why |
|---|---|---|
| Article paywall | `src/app/insights/[slug]/page.tsx` | Sample access is served from a separate route (`/read/[token]`), so paywall logic is untouched |
| Insights subscriptions | `src/lib/insights-subscription-service.ts` | Only **read** by the conversion report |
| Payments / checkout | `src/lib/payment-service.ts`, `src/app/api/subscriptions/**`, `src/app/api/create-order`, `src/app/api/verify-payment`, `src/app/api/guest-checkout/**` | No checkout changes; attribution is computed afterwards |
| Webhooks | `src/app/api/webhook/**` | Untouched |
| Auth | `src/auth.ts`, `src/auth.config.ts`, `src/middleware.ts` | Existing `/admin` + `/api/admin` protection is reused as-is |
| Security headers | `next.config.ts` | No CSP change is needed (no new third-party origins) |

Allowed edits to existing files are limited to **additions**:
- `prisma/schema.prisma`: two new models + one relation field on `User` (additive migration).
- `src/lib/email-service.ts`: one new function for the access-code email.
- `src/lib/brevo-crm-service.ts`: one new function for the sample-readers list.
- `src/components/admin/AdminNavbar.tsx`: one new nav entry.
- `public/robots.txt`: one new `Disallow: /read/` line.
- `.env.example`: new optional env vars.

---

## 3. User flows

### 3.1 Admin — create links
1. `/admin/sample-links` → **New campaign**.
2. Pick an article (dropdown of members-only, approved posts from Sanity).
3. Enter campaign name (e.g. `abandoned-nov-2026`), channel (`email` / `whatsapp` / `other`).
4. Choose link type:
   - **Personal links**: either "Generate from abandoned checkouts" (date range, preview list) or paste/upload a CSV of `email[,name,phone]`. One link per person.
   - **Campaign link**: a single shareable link with an **unlock cap** (e.g. 200).
5. Set **link expiry** (default 7 days) and **reader access window** (default 72 hours).
6. Save → copy links, or **download CSV** (`name, email, phone, link`) to hand to the email/WhatsApp team.

### 3.2 Reader — personal link
1. Opens `https://…/read/<token>`.
2. Sees title, cover image, first ~10% preview, and a form with **email pre-filled and locked**, phone pre-filled if known, and a consent checkbox.
3. Confirms phone + consent → full article unlocked immediately (possession of the personal link proves the invite).
4. Article shows a faint watermark with their email and "Subscribe to keep reading" CTAs.

### 3.3 Reader — campaign link
1. Opens `/read/<token>` → preview + form: **email, mobile, consent**, hidden honeypot field.
2. Submits → receives a **6-digit code by email** (valid 10 minutes, max 5 attempts).
3. Enters code → full article unlocked for the access window.

### 3.4 Link states shown to the reader
| State | Message |
|---|---|
| Unknown token | "This link isn't valid." (generic, no detail) |
| Expired / revoked / paused | "This preview link has expired." + CTA to `/membership` |
| Cap reached | "This preview has reached its limit." + CTA |
| Already unlocked (valid cookie) | Article shown directly |
| Access window over | "Your preview access has ended." + CTA to subscribe |

---

## 4. Data model (Prisma, additive migration)

```prisma
model SampleLink {
  id              String         @id @default(cuid())
  tokenHash       String         @unique @map("token_hash")      // HMAC-SHA256 of raw token; raw token never stored
  postSlug        String         @map("post_slug")
  postTitle       String         @map("post_title")              // snapshot for admin lists
  campaign        String
  channel         String?                                         // email | whatsapp | other
  kind            SampleLinkKind
  invitedEmail    String?        @map("invited_email")           // personal links only (lowercased)
  invitedName     String?        @map("invited_name")
  invitedPhone    String?        @map("invited_phone")           // E.164, e.g. +919876543210
  invitedUserId   String?        @map("invited_user_id")
  source          String?                                         // abandoned_checkout | csv | manual
  expiresAt       DateTime       @map("expires_at")
  accessHours     Int            @default(72) @map("access_hours")
  maxUnlocks      Int            @default(1) @map("max_unlocks")  // 1 for personal links
  unlockCount     Int            @default(0) @map("unlock_count")
  openCount       Int            @default(0) @map("open_count")
  firstOpenedAt   DateTime?      @map("first_opened_at")
  pausedAt        DateTime?      @map("paused_at")               // auto-pause on suspicious activity
  revokedAt       DateTime?      @map("revoked_at")
  createdBy       String?        @map("created_by")
  createdAt       DateTime       @default(now()) @map("created_at")
  invitedUser     User?          @relation(fields: [invitedUserId], references: [id], onDelete: SetNull)
  unlocks         SampleUnlock[]

  @@index([campaign])
  @@index([postSlug])
  @@index([invitedEmail])
  @@map("sample_links")
}

model SampleUnlock {
  id              String     @id @default(cuid())
  linkId          String     @map("link_id")
  postSlug        String     @map("post_slug")
  email           String                                          // lowercased
  phone           String                                          // E.164
  emailVerifiedAt DateTime?  @map("email_verified_at")           // set for campaign links after OTP
  consentAt       DateTime   @map("consent_at")
  consentText     String     @map("consent_text")                // exact wording shown
  ipHash          String     @map("ip_hash")
  userAgentHash   String?    @map("user_agent_hash")
  unlockedAt      DateTime   @default(now()) @map("unlocked_at")
  accessExpiresAt DateTime   @map("access_expires_at")
  link            SampleLink @relation(fields: [linkId], references: [id], onDelete: Cascade)

  @@unique([linkId, email])
  @@index([email])
  @@index([phone])
  @@index([postSlug, unlockedAt])
  @@map("sample_unlocks")
}

enum SampleLinkKind {
  PERSONAL @map("personal")
  CAMPAIGN @map("campaign")
}
```

Plus one back-relation on `User`: `sampleLinks SampleLink[]` (no column change on the `users` table).

**Email OTP storage:** reuse the existing NextAuth `VerificationToken` table (as `src/lib/signup-verification.ts` already does) with identifier `sample-otp:<linkId>:<email>` and an HMAC-hashed 6-digit code. Attempt counting uses `consumeRateLimit` with scope `sample-otp-verify`. No extra table needed.

**Migration:** `prisma/migrations/<timestamp>_sample_article_access/` — creates two tables, one enum, indexes. No existing columns altered; safe to deploy before the code.

---

## 5. Files to add

```
src/lib/sample-access/
  tokens.ts           # createRawToken(), hashToken(), signAccessCookie(), verifyAccessCookie()
  phone.ts            # normalizeIndianMobile(): "+91XXXXXXXXXX" | null
  email.ts            # normalizeEmail(), isDisposableDomain()
  disposable-domains.ts  # small static blocklist (mailinator, 10minutemail, etc.)
  links.ts            # resolveLink(rawToken) -> { link, state }, createLinks(), revoke/pause
  abandoned.ts        # findAbandonedCheckoutUsers(range) (read-only Prisma query)
  attribution.ts      # buildCampaignReport(campaign) (read-only)
  preview.ts          # getPreviewBlocks(post) — copy of the helper in insights/[slug] (kept separate on purpose)

src/app/read/[token]/
  page.tsx            # server component; noindex; renders gate or article
  actions.ts          # server actions: unlockPersonal(), requestSampleCode(), verifySampleCode()
  SampleGateForm.tsx  # client form (email, phone, consent, honeypot, code step)
  SampleWatermark.tsx # faint repeating email watermark over the article body

src/app/admin/sample-links/
  page.tsx            # campaigns list + create form
  [campaign]/page.tsx # campaign detail: funnel stats, links, unlocks, revoke/pause, CSV export

src/app/api/admin/sample-links/
  route.ts            # GET list, POST create (personal bulk / campaign)
  abandoned/route.ts  # GET preview of abandoned-checkout users for a date range
  [id]/route.ts       # PATCH revoke | pause | resume
  export/route.ts     # GET CSV of links for a campaign (raw tokens only available at creation — see §6.1)
  report/route.ts     # GET funnel + attribution for a campaign

prisma/migrations/<timestamp>_sample_article_access/migration.sql
```

---

## 6. Key implementation details

### 6.1 Tokens and the access cookie
- **Link token:** `crypto.randomBytes(24).toString("base64url")` (32 chars). Store only `HMAC-SHA256(SAMPLE_LINK_SECRET, token)`.
  - Because only the hash is stored, links can be copied/exported **only at creation time**. The create endpoint returns raw links once; the admin UI offers "Download CSV" immediately. (If re-export is required later, store an encrypted copy instead — decide in §11.)
- **Access cookie:** `fpi_sample` — `httpOnly`, `secure`, `sameSite=lax`, `path=/read`, value = `v1.<unlockId>.<postSlug>.<expUnix>.<hmac>`; same HMAC pattern as the admin session token in `src/lib/admin-auth.ts`.
  - On every `/read/[token]` request: verify HMAC, `exp > now`, slug matches the link's post, then confirm the `SampleUnlock` row still exists and the link is not revoked (so revoking takes effect immediately).
- **Secret:** `SAMPLE_LINK_SECRET` (≥32 chars), falling back to `AUTH_SECRET` like the other helpers.

### 6.2 `/read/[token]` page
- `export const dynamic = "force-dynamic"`; `metadata.robots = { index: false, follow: false }`.
- Fetch the post server-side with the existing Sanity client and `singlePostQuery`. Refuse links when the post is missing, `approvalStatus == "pending"`, or `access != "subscriber"`.
- Without a valid cookie: render **only** the preview blocks (`previewBody` or first ~10% of `body`) — the full body is never sent to the browser before unlock.
- With a valid cookie: render the full body with existing components (`RichText`, `ArticleDisclaimer`, `CopyProtection`) plus `SampleWatermark` and CTAs.
- Increment `openCount` / set `firstOpenedAt` on first view (fire-and-forget).
- Reuses the site `Navbar`/`Footer` so it looks native.

### 6.3 Server actions (public)
| Action | Checks | Result |
|---|---|---|
| `unlockPersonal(token, phone, consent)` | link valid & PERSONAL; rate limit; phone valid; consent true; honeypot empty | create `SampleUnlock` (email = invited email), set cookie |
| `requestSampleCode(token, email, phone, consent)` | link valid & CAMPAIGN; under cap; rate limits; email valid & not disposable; phone valid; consent; honeypot | store hashed code in `VerificationToken`, send email via new `sendSampleAccessCodeEmail()` |
| `verifySampleCode(token, email, code)` | code matches & not expired; ≤5 attempts; cap re-checked in a transaction | create `SampleUnlock` (`emailVerifiedAt = now`), increment `unlockCount`, set cookie |

All writes that touch `unlockCount` run in a transaction with a row lock so the cap cannot be exceeded under concurrency.

Generic error messages to the public ("Something went wrong, please try again") — never reveal whether an email exists as a user.

### 6.4 Rate limits (existing `consumeRateLimit`)
| Scope | Identifier | Limit |
|---|---|---|
| `sample-submit-ip` | IP + UA | 10 per 10 min |
| `sample-code-email` | email | 3 codes per hour |
| `sample-otp-verify` | link + email | 5 attempts per code |
| `sample-link-unlocks` | link id | 60 unlocks per hour (campaign links) |

### 6.5 Auto-pause
After each unlock on a CAMPAIGN link: if the link got **≥20 unlocks from ≥15 distinct `ipHash` values in the last hour**, set `pausedAt` and log a warning. Admin can resume from the campaign page. Thresholds configurable via env.

### 6.6 Phone and email normalisation
- Phone: strip non-digits; accept `XXXXXXXXXX` (starts 6–9) or `91XXXXXXXXXX`; store `+91XXXXXXXXXX`. Reject others with "Please enter a valid Indian mobile number".
- Email: trim + lowercase; reject disposable domains; one unlock per email per link (`@@unique([linkId, email])`).

### 6.7 Abandoned-checkout list (read-only query)
Users who:
- have an `InsightsSubscription` with status `CREATED` or `EXPIRED` and **no captured charge**, created within the chosen date range; and
- have **no** current Insights access (checked with the existing `userHasInsightsAccess` — read-only); and
- haven't already received a sample link for the same article.

Returns `userId, name, email, phone, abandonedAt, planKey`. Admin previews the list, deselects anyone, then generates personal links.

### 6.8 Conversion attribution (read-only)
For each `SampleUnlock` (and each personal `SampleLink`):
1. **Match a user:** `invitedUserId` → else `User.email == unlock.email` → else `UserSecondaryEmail.email == unlock.email` → else `User.phone` normalised `== unlock.phone`.
2. **Converted** if that user has an `InsightsSubscriptionCharge` with status `CAPTURED` and `chargedAt` between `unlockedAt` and `unlockedAt + 30 days` (window configurable). Revenue = sum of those first charges.
3. Report per campaign:

| Metric | Definition |
|---|---|
| Links sent | personal links created / 1 for campaign links |
| Opened | personal links with `firstOpenedAt` / campaign `openCount` |
| Unlocked | `SampleUnlock` rows |
| Account matched | unlocks matched to a `User` |
| Subscribed | matched users with a captured charge in the window |
| Conversion % | subscribed ÷ unlocked (and ÷ sent for personal) |
| Revenue | sum of attributed first charges |
| Median days to convert | `chargedAt − unlockedAt` |

CTA links on the sample page carry `utm_source=sample&utm_medium=<channel>&utm_campaign=<campaign>` so GA4 shows the same funnel independently.

### 6.9 Brevo follow-up
- New env `BREVO_SAMPLE_READERS_LIST_ID`; new function `addSampleReaderToBrevoList({ email, phone, name, campaign, postSlug, unlockedAt })` modelled on `addLeadToBrevoList`. Failure is logged, never blocks the unlock.
- Suggested automation in Brevo (configured in Brevo, no code): day 0 "Here's your article", day 2 related insight, day 5 time-limited offer, stop when the contact enters the active-members list (already synced by the existing cron).

### 6.10 Consent and privacy (DPDP Act)
- Checkbox (unchecked by default): *"I agree to receive emails and WhatsApp/phone messages from First Principles Investing about research and membership. I can unsubscribe at any time."* with a link to `/privacy-policy`.
- Store `consentAt` and the exact `consentText`.
- Update the privacy policy text to mention preview links (content change, no code).
- Admin delete: removing an unlock row on request (simple admin action).

---

## 7. Admin UI

**`/admin/sample-links`**
- Table: campaign, article, type, links, opened, unlocked, subscribed, conversion %, revenue, created, status.
- "New campaign" drawer (fields from §3.1). Personal: "Load abandoned checkouts" (date range) or CSV paste. Campaign: cap + expiry.
- On create: show generated links once with **Copy all** and **Download CSV**.

**`/admin/sample-links/[campaign]`**
- Funnel cards (sent → opened → unlocked → subscribed) and revenue.
- Links table: recipient, status (unused / opened / unlocked / converted), revoke.
- Unlocks table: email, phone, unlocked at, matched user, converted at, amount.
- Actions: pause/resume campaign link, revoke all, export unlocks CSV.

Add `{ href: "/admin/sample-links", label: "Sample Links" }` to `AdminNavbar`. Admin routes are already protected by `src/middleware.ts` and each API handler also calls `isAdminAuthenticated()` (defence in depth, matching existing admin routes).

---

## 8. Phased delivery

| Phase | Scope | Estimate |
|---|---|---|
| **1. Foundations** | Migration; `tokens.ts`, `phone.ts`, `email.ts`, `links.ts`; env vars; unit-level checks of token/cookie helpers | 1.5 days |
| **2. Reader page** | `/read/[token]` page, link states, preview vs full render, watermark, CTAs with UTM, robots | 2 days |
| **3. Unlock flows** | Personal unlock; campaign OTP request/verify; access-code email; rate limits; cap transaction; auto-pause; Brevo sync | 2.5 days |
| **4. Admin** | Create (manual/CSV/abandoned list), campaign list/detail, revoke/pause, CSV export | 2.5 days |
| **5. Attribution report** | `attribution.ts`, report endpoint, funnel UI | 1.5 days |
| **6. QA + rollout** | Test plan (§9), preview deploy, pilot campaign | 1.5 days |
| **Total** | | **≈ 11.5 days** (8 if campaign links are deferred) |

Recommended order for an early pilot: **Phases 1 → 2 → 3 (personal only) → 4 (abandoned list + CSV)**, run a pilot, then add campaign links and the full report.

---

## 9. Test plan

### Feature tests
- Personal link: unlock with matching email; locked email can't be changed; phone validation; consent required.
- Campaign link: code email received; wrong code ×5 → blocked; expired code rejected; cap enforced under 10 parallel submissions.
- Link states: unknown, expired, revoked (cookie holder loses access immediately), paused, cap reached, access window over.
- Full article body **absent from HTML** before unlock (view-source check).
- Cookie for article A doesn't unlock article B.
- `noindex` meta present; `/read/` disallowed in `robots.txt`.
- Disposable email rejected; honeypot submission rejected silently.
- Brevo down → unlock still succeeds.
- Attribution: user who subscribes within 30 days counted once; outside window not counted; secondary-email and phone matching work.
- Mobile Safari + Android Chrome layout.

### Regression tests (existing features must be unchanged)
- `/insights/[slug]`: logged-out visitor sees paywall; non-member sees paywall + checkout; member sees full article.
- Insights checkout: create subscription → Razorpay test payment → webhook → access granted.
- Event checkout (logged-in and guest) completes; registration email sent.
- `/insights/members-only` and `/dashboard` load for members.
- Lead-magnet download flow still works.
- Admin login and existing admin pages work.

---

## 10. Rollout
1. Merge behind env flag `SAMPLE_LINKS_ENABLED=false` (the `/read` route returns 404 and admin page shows "disabled" when off).
2. Deploy migration (additive) → deploy code to a **Vercel preview**; run §9 on preview with Razorpay test keys.
3. Production with flag on; create a **pilot campaign** of 20–50 abandoned-checkout users.
4. Review after 2 weeks: unlock rate, conversion %, abuse signals; tune expiry/access window.
5. Rollback: set flag to `false` (no data loss; tables can stay).

New env vars (`.env.example`): `SAMPLE_LINKS_ENABLED`, `SAMPLE_LINK_SECRET`, `BREVO_SAMPLE_READERS_LIST_ID`, `SAMPLE_ATTRIBUTION_DAYS` (default 30), `SAMPLE_AUTOPAUSE_UNLOCKS` (default 20), `SAMPLE_AUTOPAUSE_IPS` (default 15).

---

## 11. Open decisions
| # | Question | Default if undecided |
|---|---|---|
| 1 | Personal links for abandoned users: ask only to confirm phone, or full email + phone form? | Confirm phone only (email pre-filled) |
| 2 | Link expiry and reader access window | 7 days / 72 hours |
| 3 | Attribution window | 30 days |
| 4 | Should links be re-exportable later? (requires storing an encrypted token) | No — export at creation only |
| 5 | Campaign links in v1 or later? | Later (pilot with personal links first) |
| 6 | Where do CTAs point: same article page (existing checkout) or `/membership`? | Same article page with UTM |
| 7 | Phone OTP via SMS/WhatsApp in a later phase? | No for v1 |

---

## 12. Success metrics
- **Unlock rate** (unlocked ÷ sent) — target > 25% for personal links.
- **Conversion** (subscribed ÷ unlocked within 30 days) — compare against abandoned users who were *not* sent a link (hold back ~20% as a control group for a fair comparison).
- **Abuse rate** — auto-pauses, rejected disposable emails, rate-limit blocks per campaign.
