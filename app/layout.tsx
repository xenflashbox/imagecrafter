import type { Metadata, Viewport } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { Manrope, Fraunces } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import { AnalyticsTracker } from "@/components/analytics-tracker";
import { ClarityAnalytics } from "@/components/clarity-analytics";

// Body: a quiet geometric sans. Display: an editorial serif — this product
// sells museum prints, so headings should read gallery, not dashboard.
const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
  axes: ["SOFT", "WONK", "opsz"],
});

// =============================================================================
// SEO METADATA
// =============================================================================

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "https://imagecrafter.app"),
  // Basic Meta
  title: {
    default: "ImageCrafter — Custom Pet Portraits from One Photo",
    template: "%s | ImageCrafter",
  },
  description:
    "Turn one photo of your pet or one person into AI-generated portrait art. Preview free, then buy the watermark-free digital download if you love it.",
  keywords: [
    "custom pet portrait",
    "pet portrait from photo",
    "royal pet portrait",
    "dog portrait painting",
    "cat portrait painting",
    "renaissance pet portrait",
    "custom person portrait",
    "pet memorial portrait",
    "personalized portrait gift",
    "digital pet portrait",
  ],
  authors: [{ name: "Xenco Labs", url: "https://xencolabs.com" }],
  creator: "Xenco Labs",
  publisher: "Xenco Labs",

  // Robots - ALLOW INDEXING
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },

  // Open Graph
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://imagecrafter.app",
    siteName: "ImageCrafter",
    title: "A portrait of your pet, from one photo.",
    description:
      "Upload one photo of one pet or one person. Choose a style, preview free, and buy the digital portrait only if you love it.",
    images: [
      {
        url: "https://imagecrafter.app/og-image.png?v=oil",
        width: 1200,
        height: 630,
        alt: "A corgi in a natural oil portrait with soft light and visible brushwork",
      },
    ],
  },

  // Twitter
  twitter: {
    card: "summary_large_image",
    title: "A portrait of your pet, from one photo.",
    description:
      "One photo, a personal work of art. Free preview; watermark-free digital download after purchase.",
    images: ["https://imagecrafter.app/og-image.png?v=oil"],
    creator: "@xencolabs",
  },

  // Icons
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },

  // Manifest
  manifest: "/site.webmanifest",

  // Verification (add your IDs)
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION === "your-code"
      ? undefined : process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
  },

  // Canonical
  alternates: {
    canonical: "https://imagecrafter.app",
  },

  // Category
  category: "technology",
};

// =============================================================================
// VIEWPORT
// =============================================================================

export const viewport: Viewport = {
  themeColor: "#faf7f2",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

// =============================================================================
// STRUCTURED DATA (JSON-LD)
// =============================================================================

const structuredData = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "ImageCrafter",
  applicationCategory: "DesignApplication",
  operatingSystem: "Web",
  description:
    "AI portrait studio — turn one photo of one pet or person into a stylized portrait. Free previews and watermark-free digital downloads.",
  url: "https://imagecrafter.app",
  author: {
    "@type": "Organization",
    name: "Xenco Labs",
    url: "https://xencolabs.com",
  },
  // No offers here and no aggregateRating. The layout renders for statically
  // built routes, so it cannot read Stripe; the priced AggregateOffer is
  // emitted by the (force-dynamic) landing page instead. A fabricated rating
  // would also be a Google structured-data policy violation.
};

// =============================================================================
// LAYOUT
// =============================================================================

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const GA_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  const TIKTOK_PIXEL_ID = process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID;
  const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID;

  return (
    <ClerkProvider>
      <html lang="en">
        <head>
          {/* Structured Data */}
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
          />

          {/* Preconnect to external domains */}
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          <link rel="preconnect" href="https://www.googletagmanager.com" />
          <link rel="preconnect" href="https://analytics.tiktok.com" />
          <link rel="preconnect" href="https://connect.facebook.net" />
        </head>
        <body
          className={`${manrope.variable} ${fraunces.variable} font-sans antialiased`}
        >
          <AnalyticsTracker />
          <ClarityAnalytics />
          {children}

          {/* Google Analytics */}
          {GA_ID && (
            <>
              <Script
                src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
                strategy="afterInteractive"
              />
              <Script id="google-analytics" strategy="afterInteractive">
                {`
                  window.dataLayer = window.dataLayer || [];
                  function gtag(){dataLayer.push(arguments);}
                  gtag('js', new Date());
                  gtag('config', '${GA_ID}', {
                    page_title: document.title,
                    page_location: window.location.href,
                  });
                `}
              </Script>
            </>
          )}

          {/* TikTok Pixel */}
          {TIKTOK_PIXEL_ID && (
            <Script id="tiktok-pixel" strategy="afterInteractive">
              {`
                !function (w, d, t) {
                  w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};n=document.createElement("script");n.type="text/javascript",n.async=!0,n.src=r+"?sdkid="+e+"&lib="+t;e=document.getElementsByTagName("script")[0];e.parentNode.insertBefore(n,e)};
                  ttq.load('${TIKTOK_PIXEL_ID}');
                  ttq.page();
                }(window, document, 'ttq');
              `}
            </Script>
          )}

          {/* Meta Pixel */}
          {META_PIXEL_ID && (
            <>
              <Script id="meta-pixel" strategy="afterInteractive">
                {`
                  !function(f,b,e,v,n,t,s)
                  {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
                  n.callMethod.apply(n,arguments):n.queue.push(arguments)};
                  if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
                  n.queue=[];t=b.createElement(e);t.async=!0;
                  t.src=v;s=b.getElementsByTagName(e)[0];
                  s.parentNode.insertBefore(t,s)}(window, document,'script',
                  'https://connect.facebook.net/en_US/fbevents.js');
                  fbq('init', '${META_PIXEL_ID}');
                  fbq('track', 'PageView');
                `}
              </Script>
              <noscript>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  height="1"
                  width="1"
                  style={{ display: "none" }}
                  alt=""
                  src={`https://www.facebook.com/tr?id=${META_PIXEL_ID}&ev=PageView&noscript=1`}
                />
              </noscript>
            </>
          )}

          {/* Ahrefs Web Analytics */}
          <Script
            src="https://analytics.ahrefs.com/analytics.js"
            data-key="3nx4JzGVP31C1ZRQV+ESEw"
            strategy="afterInteractive"
          />
        </body>
      </html>
    </ClerkProvider>
  );
}
