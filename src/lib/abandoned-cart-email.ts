export interface SendAbandonedCartEmailParams {
  email: string
  name?: string | null
}

export interface SendAbandonedCartEmailResult {
  success: boolean
  provider?: "brevo" | "resend"
  error?: string
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function resolveGreetingName(rawName?: string | null): string {
  if (!rawName || typeof rawName !== "string") return "there"
  const trimmed = rawName.trim()
  if (!trimmed || trimmed.toLowerCase() === "guest" || trimmed.toLowerCase() === "guest reader") {
    return "there"
  }
  return trimmed
}

export async function sendAbandonedCartRecoveryEmail(
  params: SendAbandonedCartEmailParams
): Promise<SendAbandonedCartEmailResult> {
  const brevoApiKey = process.env.BREVO_API_KEY?.trim()
  const resendApiKey = process.env.RESEND_API_KEY?.trim()
  const emailFrom = process.env.EMAIL_FROM || "support@firstprinciplesresearch.in"
  const recipientEmail = params.email.trim().toLowerCase()

  if (!recipientEmail || !recipientEmail.includes("@")) {
    return { success: false, error: "Invalid recipient email" }
  }

  if (!brevoApiKey && !resendApiKey) {
    return {
      success: false,
      error: "Neither BREVO_API_KEY nor RESEND_API_KEY is configured.",
    }
  }

  const displayName = resolveGreetingName(params.name)
  const safeName = escapeHtml(displayName)
  const ctaUrl = "https://www.firstprinciplesinvesting.in/insights"
  const subject = "Still thinking about First Principles Deep-Dives ®?"

  const pStyle =
    "font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 15px; line-height: 1.65; color: #1f2937; margin: 0 0 18px 0;"

  const html = `
    <div style="background-color: #f9fafb; padding: 32px 16px;">
      <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 32px 28px;">
        <div style="border-bottom: 1px solid #f3f4f6; padding-bottom: 16px; margin-bottom: 24px;">
          <span style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 15px; font-weight: 700; color: #111827; letter-spacing: -0.2px;">
            First Principles <span style="color: #d97706;">Investing</span>
          </span>
        </div>

        <p style="${pStyle}">Hi ${safeName},</p>

        <p style="${pStyle}">
          Looks like you are interested in subscribing to <strong>First Principles Deep-Dives &reg;</strong> but something is holding you back.
        </p>

        <p style="${pStyle}">
          Here&rsquo;s a little brief about what First Principles Deep-Dives &reg; is and how it can add immense value to your portfolio.
        </p>

        <p style="${pStyle}">
          More than 150 subscribers including HNIs, Fund Managers &amp; Retail Investors read our deep-dives every month.
        </p>

        <p style="${pStyle}">
          We write 2 deep-dives per month covering companies undergoing <strong>RADICAL POSITIVE CHANGE</strong>. These companies qualify only if this RADICAL POSITIVE CHANGE can potentially multiply Revenues and profitability in the next 1-3 years.
        </p>

        <p style="${pStyle}">
          For example, we wrote about an undiscovered Aerospace player, a company that could potentially be the first rare-earth magnets maker in India, an undiscovered Superalloy player and many others.
        </p>

        <p style="${pStyle}">
          These are NOT recommendations to BUY or SELL but they should give you an understanding of businesses from first principles that you will NOT GET ANYWHERE ELSE.
        </p>

        <p style="${pStyle}">
          I recommend signing up for a quarter and discovering for yourself whether it worth it or not.
        </p>

        <p style="${pStyle}">
          Become a subscriber by Clicking here :
          <a href="${ctaUrl}" target="_blank" style="color: #b45309; font-weight: 600; text-decoration: underline;">${ctaUrl}</a>
        </p>

        <div style="margin: 22px 0 26px 0;">
          <a href="${ctaUrl}" target="_blank" style="display: inline-block; background-color: #111827; color: #F5B800; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 14px; font-weight: 700; text-decoration: none; padding: 12px 24px; border-radius: 8px;">
            Become a Subscriber &rarr;
          </a>
        </div>

        <p style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 15px; line-height: 1.65; color: #1f2937; margin: 0;">
          regards<br/>
          <strong>Rahul Rao, CFA</strong><br/>
          First Principles Investing
        </p>
      </div>
    </div>
  `

  const textContent = [
    `Hi ${displayName},`,
    "",
    "Looks like you are interested in subscribing to First Principles Deep-Dives ® but something is holding you back.",
    "",
    "Here's a little brief about what First Principles Deep-Dives ® is and how it can add immense value to your portfolio.",
    "",
    "More than 150 subscribers including HNIs, Fund Managers & Retail Investors read our deep-dives every month.",
    "",
    "We write 2 deep-dives per month covering companies undergoing RADICAL POSITIVE CHANGE. These companies qualify only if this RADICAL POSITIVE CHANGE can potentially multiply Revenues and profitability in the next 1-3 years.",
    "",
    "For example, we wrote about an undiscovered Aerospace player, a company that could potentially be the first rare-earth magnets maker in India, an undiscovered Superalloy player and many others.",
    "",
    "These are NOT recommendations to BUY or SELL but they should give you an understanding of businesses from first principles that you will NOT GET ANYWHERE ELSE.",
    "",
    "I recommend signing up for a quarter and discovering for yourself whether it worth it or not.",
    "",
    `Become a subscriber by Clicking here : ${ctaUrl}`,
    "",
    "regards",
    "Rahul Rao, CFA",
    "First Principles Investing",
  ].join("\n")

  let lastError = ""

  if (brevoApiKey) {
    try {
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          accept: "application/json",
          "api-key": brevoApiKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          sender: { name: "Rahul Rao, CFA - First Principles Investing", email: emailFrom },
          to: [{ email: recipientEmail, name: displayName !== "there" ? displayName : undefined }],
          replyTo: { email: emailFrom, name: "Rahul Rao, CFA" },
          subject,
          htmlContent: html,
          textContent,
        }),
      })

      if (response.ok) {
        return { success: true, provider: "brevo" }
      }
      const errText = await response.text()
      lastError = `Brevo API error (${response.status}): ${errText}`
      console.warn(`[AbandonedCartEmail] ${lastError}`)
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Brevo request failed"
      console.warn("[AbandonedCartEmail] Brevo delivery failed:", err)
    }
  }

  if (resendApiKey) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: `Rahul Rao, CFA <${emailFrom}>`,
          to: recipientEmail,
          subject,
          html,
          text: textContent,
        }),
      })

      if (response.ok) {
        return { success: true, provider: "resend" }
      }
      const errText = await response.text()
      lastError = `Resend API error (${response.status}): ${errText}`
      console.warn(`[AbandonedCartEmail] ${lastError}`)
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Resend request failed"
      console.warn("[AbandonedCartEmail] Resend delivery failed:", err)
    }
  }

  return { success: false, error: lastError || "All email providers failed" }
}
