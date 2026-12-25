import type { Metadata } from "next";
import Script from "next/script";
import { Geist, Geist_Mono } from "next/font/google";
import { Cormorant_Garamond, JetBrains_Mono } from "next/font/google";
import { GoogleAnalytics, GoogleTagManager } from "@next/third-parties/google";
import "./globals.css";
import { ThemeProvider } from "./providers";
import { isSuper30Enabled } from "@/lib/super30-config";
import { isSubscriptionsPaused } from "@/lib/subscription-pause-config";
import { NoiseOverlay } from "@/components/ui/NoiseOverlay";
import { SmoothScroll } from "@/components/ui/SmoothScroll";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  display: "swap",
});


const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  display: "swap",
  // Only the Super 30 landing uses this font; don't preload it on every page.
  preload: false,
});

export const metadata: Metadata = {
  title: {
    default: "First Principles Investing",
    template: "%s | First Principles Investing",
  },
  description: "Strip away noise. Think clearly. Compound intelligently. A long-term platform for structural thinking and business fundamentals.",
  keywords: ["First Principles", "Investing", "Compounding", "Structural Moats", "Independent Thinking"],
  authors: [{ name: "First Principles Investing" }],
  creator: "First Principles Investing",
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://firstprinciplesinvesting.com",
    title: "First Principles Investing",
    description: "Strip away noise. Think clearly. Compound intelligently.",
    siteName: "First Principles Investing",
  },
  verification: {
    google: "XbJR72D3Pr-zTPbyhaLbMnYI3YzZqCdJDiALXArYKf4",
  },
  other: {
    "trustpilot-one-time-domain-verification-id": "3c2b1d73-9f50-4f4e-a7b7-f910a2ada2df",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const subscriptionsPaused = await isSubscriptionsPaused();
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Most Sanity images go through /_next/image; only a few pages hit cdn.sanity.io directly,
            so a cheap DNS lookup is enough (a full preconnect was flagged as unused). */}
        <link rel="dns-prefetch" href="https://cdn.sanity.io" />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${cormorant.variable} ${jetbrainsMono.variable} antialiased`}
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
          super30Enabled={isSuper30Enabled()}
          subscriptionsPaused={subscriptionsPaused}
        >
          {children}
          <NoiseOverlay />
          <SmoothScroll />
          <Analytics />
          <SpeedInsights />
        </ThemeProvider>
        <GoogleAnalytics gaId={process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID || ""} />
        <GoogleTagManager gtmId={process.env.NEXT_PUBLIC_GTM_ID || ""} />
        {/* Session-recording script: loaded after the page is idle so it never competes with first paint. */}
        <Script
          id="contentsquare"
          src="https://t.contentsquare.net/uxa/20a3622711501.js"
          strategy="lazyOnload"
        />
      </body>
    </html>
  );
}

