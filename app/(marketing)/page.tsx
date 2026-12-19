/**
 * / — Public Landing Page
 *
 * Server-rendered. No auth required.
 * Auth-aware: shows "Go to Dashboard" for signed-in users, "Get Started" for guests.
 *
 * Conversion paths:
 *   A — Guest Portrait: /portraits/create (no auth)
 *   B — Credit packs: /api/packs/checkout (sign-in enforced there)
 *   C — Curated pet styles and portrait gift paths
 *
 * SEO: full Open Graph, Twitter Card, JSON-LD.
 */

import { petArtworkUrl, petExamples, petSourceUrl, petStylePath, petStyles } from "@/lib/pet-portrait-styles";
import { Metadata } from "next";
import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { CampaignLink } from "@/components/campaign-link";
import { CreditPackCards } from "@/components/credit-pack-cards";
import { getPackCatalog, getPrice, formatUsd, DIGITAL_SKU } from "@/lib/services/pricing";
import type { CatalogPrice, PackPrice } from "@/lib/services/pricing";
import {
  Camera,
  Check,
  ArrowRight,
  Zap,
  Palette,
  ShoppingBag,
  Rss,
} from "lucide-react";
import { SiteHeader, Wordmark } from "@/components/site-chrome";
import { LEGAL_LINKS } from "@/lib/legal";
import NewsletterSignup from "./NewsletterSignup";

export const dynamic = "force-dynamic";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://imagecrafter.app";

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: { absolute: "ImageCrafter | Custom Pet Portraits from Your Photo" },
  description:
    "See the same dog and cat in oil, watercolor, and Baroque. Create a free watermarked preview of your own pet from one photo.",
  openGraph: {
    title: "A portrait of your pet, from one photo.",
    description:
      "Compare natural oil, watercolor, and costume portrait styles for dogs and cats. Create a free preview from one photo.",
    url: APP_URL,
    type: "website",
    siteName: "ImageCrafter",
    images: [
      {
        url: `${APP_URL}/og-image.png?v=oil`,
        width: 1200,
        height: 630,
        alt: "A corgi in a natural oil portrait with soft light and visible brushwork",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "A portrait of your pet, from one photo.",
    description:
      "Create a free preview of your dog or cat, then keep the watermark-free digital portrait if you love it.",
    images: [`${APP_URL}/og-image.png?v=oil`],
  },
  alternates: { canonical: APP_URL },
};

// JSON-LD structured data
const websiteSchema = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "ImageCrafter",
  url: APP_URL,
  description:
    "AI portrait studio and image generation platform. Transform photos into art.",
  potentialAction: {
    "@type": "SearchAction",
    target: `${APP_URL}/blog?search={search_term_string}`,
    "query-input": "required name=search_term_string",
  },
};

/** AggregateOffer for the real, Stripe-sourced catalog. */
function offersSchema(digital: CatalogPrice, packs: PackPrice[]) {
  const all = [digital, ...packs];
  const amounts = all.map((p) => p.unitAmount);
  return {
    "@context": "https://schema.org",
    "@type": "AggregateOffer",
    priceCurrency: "USD",
    lowPrice: (Math.min(...amounts) / 100).toFixed(2),
    highPrice: (Math.max(...amounts) / 100).toFixed(2),
    offerCount: String(all.length),
    offers: all.map((p) => ({
      "@type": "Offer",
      name: p.name,
      price: (p.unitAmount / 100).toFixed(2),
      priceCurrency: "USD",
      description: p.credits
        ? `${p.credits} portrait credits — never expire`
        : "One portrait — high-resolution digital download, no watermark",
    })),
  };
}

const PET_SHOWCASE = petExamples.map((subject) => ({
  subject: subject.slug,
  label: subject.name,
  before: petSourceUrl(subject),
  afters: petStyles.map((style) => ({
    slug: style.variant,
    pack: style.pack,
    name: style.name,
    character: style.character,
    url: petArtworkUrl(subject, style),
    href: petStylePath(style),
  })),
}));

const HERO = PET_SHOWCASE.find((row) => row.subject === "d-dog-corgi")!;
const HERO_AFTER = HERO.afters.find((style) => style.slug === "oil-painting")!;

// =============================================================================
// DATA FETCHING
// =============================================================================

async function getStylePacks() {
  return prisma.stylePack.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: "asc" },
    select: {
      slug: true,
      name: true,
    },
  });
}

// =============================================================================
// PAGE
// =============================================================================

export default async function LandingPage() {
  const { userId } = await auth();
  const isSignedIn = Boolean(userId);

  // No catch-and-render-empty: style pack navigation depends on live pack data. A dead DB must
  // surface as an error (fail-open audit, fix directive P1#3).
  const stylePacks = await getStylePacks();
  const [packs, digital] = await Promise.all([getPackCatalog(), getPrice(DIGITAL_SKU)]);

  // Priced structured data lives here, not in the layout: this page is
  // force-dynamic, so it can read Stripe. Amounts must never be literals.
  const offerSchema = offersSchema(digital, packs);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(offerSchema) }}
      />

      <div className="min-h-screen bg-canvas text-ink">
        <SiteHeader
          cta={
            isSignedIn ? (
              <Link
                href="/dashboard"
                className="flex items-center gap-2 rounded-xl bg-surface px-4 py-2 text-sm font-medium transition-all hover:bg-surface"
              >
                Dashboard <ArrowRight className="size-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  href="/sign-in"
                  className="hidden text-sm text-ink-muted transition-colors hover:text-ink sm:block"
                >
                  Sign In
                </Link>
                <Link
                  href="/portraits/create"
                  className="whitespace-nowrap rounded-xl bg-gradient-to-r from-accent to-accent-2 px-4 py-2 text-sm font-medium transition-all hover:brightness-110"
                >
                  Upload<span className="hidden sm:inline"> Your Photo</span>
                </Link>
              </>
            )
          }
        />

        {/* ================================================================
            PATH A — HERO: PORTRAIT STUDIO (no auth required)
        ================================================================ */}
        <section
          id="portraits"
          className="pt-24 pb-10 px-4 sm:px-6 relative overflow-hidden"
        >
          <div className="relative max-w-6xl mx-auto">
            <div className="text-center mb-6">
              {/* Badge */}
              <div className="inline-flex items-center gap-2 text-accent text-sm mb-3">
                <Camera className="w-3.5 h-3.5" />
                Free preview · No account needed
              </div>

              <h1 className="font-display text-4xl md:text-6xl font-light leading-tight mb-3">
                Custom Pet Portraits
              </h1>

              <p className="text-base md:text-lg text-ink-muted max-w-xl mx-auto mb-5 leading-relaxed">
                Painted from a single photograph. Preview it free,
                then keep the watermark-free digital artwork for {formatUsd(digital.unitAmount)}.
              </p>

              {/* Primary CTA */}
              <div className="flex flex-wrap items-center justify-center gap-3">
                <CampaignLink
                  href="/portraits/create"
                  eventName="landing_cta_clicked"
                  eventMetadata={{ page: "home", location: "hero", destination: "preview" }}
                  className="group flex items-center gap-2 px-5 py-3 rounded-lg bg-accent text-canvas hover:opacity-90 transition-all text-base font-semibold"
                >
                  <Camera className="w-5 h-5" />
                  Create Free Preview
                  <ArrowRight className="w-5 h-5 group-hover:translate-x-1 transition-transform" />
                </CampaignLink>
                <CampaignLink
                  href="/pet-portraits#pet-styles"
                  eventName="landing_cta_clicked"
                  eventMetadata={{ page: "home", location: "hero", destination: "pet-styles" }}
                  className="flex items-center gap-2 px-4 py-3 text-sm underline underline-offset-4"
                >
                  <Palette className="w-5 h-5 text-ink-subtle" />
                  Browse pet styles
                </CampaignLink>
              </div>

              {/* Trust signals */}
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 mt-4 text-xs text-ink-subtle">
                <span className="flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-positive" />
                  One pet or one person
                </span>
                <span className="flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-positive" />
                  Preview before you buy
                </span>
                <span className="flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-positive" />
                  Secure checkout
                </span>
                <span className="flex items-center gap-1.5">
                  <ShoppingBag className="w-3.5 h-3.5 text-positive" />
                  Digital delivery
                </span>
              </div>
            </div>

            {/* The art is the product — show it big, once, above the fold.
                The full pack grid lives at #styles; four thumbnails here only
                shrank the one thing worth looking at. */}
            <div className="flex items-end justify-center gap-3 sm:gap-6 max-w-lg mx-auto">
              <figure className="w-[32%] shrink-0">
                  <div className="relative overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={HERO.before}
                    alt="Original snapshot of a corgi"
                    className="w-full aspect-[3/4] object-cover"
                  />
                </div>
                <figcaption className="mt-3 text-center text-sm text-ink-subtle">
                  Their photo
                </figcaption>
              </figure>

              <ArrowRight className="hidden lg:block w-8 h-8 mb-24 text-accent shrink-0" />

              {/* The finished piece is deliberately the largest thing on the
                  page, and the only one that gets the mat. */}
              <figure className="w-[58%] shrink-0">
                <div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={HERO_AFTER.url}
                    alt={`The same corgi rendered as a ${HERO_AFTER.name} portrait`}
                    className="w-full aspect-[3/4] object-cover"
                  />
                </div>
                <figcaption className="mt-4 text-center text-sm">
                  <span className="font-display text-base italic text-accent">
                    {HERO_AFTER.name}
                  </span>
                  <span className="text-ink-subtle"> · AI portrait</span>
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* ================================================================
            BEFORE / AFTER — real production pipeline outputs
        ================================================================ */}
        <section id="results" className="py-10 px-6 border-t border-rim">
          <div className="max-w-7xl mx-auto">
            <div className="text-center mb-10">
              <h2 className="font-display text-4xl md:text-5xl font-light mb-4">
                Choose the look that feels like them
              </h2>
              <p className="text-ink-subtle max-w-xl mx-auto">
                See how each style treats the same dog and cat: natural oil, light watercolor, or a formal costume portrait. Choose a look to learn more or try it with your own photo.
              </p>
            </div>

            <div className="flex flex-col gap-14">
              {PET_SHOWCASE.map((row, rowIndex) => (
                <div key={row.subject}>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6">
                    {/* Before */}
                    <figure>
                      <div className="artframe relative overflow-hidden border-accent-rim">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={row.before}
                          alt={`${row.label} — the original photo`}
                          loading={rowIndex === 0 ? undefined : "lazy"}
                          className="w-full aspect-[3/4] object-cover"
                        />
                      </div>
                      <figcaption className="mt-2 text-xs text-accent font-medium">
                        {row.label} — their photo
                      </figcaption>
                    </figure>

                    {/* Afters */}
                    {row.afters.map((item) => (
                      <figure key={item.slug} className="group">
                        <CampaignLink
                          href={item.href}
                          eventName="landing_cta_clicked"
                          eventMetadata={{ page: "home", location: "pet-showcase", subject: row.subject, pack: item.pack, variant: item.slug }}
                          className="block underline-offset-4 hover:underline"
                        >
                          <div className="artframe relative overflow-hidden">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.url}
                              alt={`${row.label} rendered in ${item.name}`}
                              loading="lazy"
                              className="w-full aspect-[3/4] object-cover group-hover:scale-105 transition-transform duration-500"
                            />
                          </div>
                          <span className="mt-2 block text-sm font-medium">{item.name}</span>
                          <span className="mt-1 block text-xs leading-5 text-ink-muted">{item.character}</span>
                        </CampaignLink>
                      </figure>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-8 text-center text-sm text-ink-muted">
              Making a portrait of a person?{" "}
              <Link href="/portrait-gifts" className="font-semibold underline underline-offset-4">
                See single-person portrait examples
              </Link>.
            </p>
          </div>
        </section>

        <section id="styles" aria-labelledby="portrait-occasion-heading" className="border-t border-rim bg-surface px-6 py-12 sm:py-16">
          <div className="mx-auto max-w-6xl">
            <h2 id="portrait-occasion-heading" className="font-display text-3xl font-light sm:text-4xl">A pet portrait for the occasion</h2>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <CampaignLink
                href="/memorial"
                eventName="landing_cta_clicked"
                eventMetadata={{ page: "home", location: "occasion", destination: "memorial" }}
                className="block border border-rim bg-canvas p-5 hover:border-accent-rim"
              >
                <h3 className="flex items-center justify-between gap-3 font-display text-2xl">
                  Pet memorial portraits <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </h3>
                <p className="mt-2 text-sm leading-6 text-ink-muted">Choose a favorite photo and explore quiet oil or light watercolor examples.</p>
              </CampaignLink>
              <CampaignLink
                href="/portrait-gifts"
                eventName="landing_cta_clicked"
                eventMetadata={{ page: "home", location: "occasion", destination: "portrait-gifts" }}
                className="block border border-rim bg-canvas p-5 hover:border-accent-rim"
              >
                <h3 className="flex items-center justify-between gap-3 font-display text-2xl">
                  Personalized portrait gifts <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </h3>
                <p className="mt-2 text-sm leading-6 text-ink-muted">Create a gift from one photo of a pet or a person.</p>
              </CampaignLink>
            </div>
          </div>
        </section>

        {/* ================================================================
            PATH B — PRICING (real catalog: single portrait + credit packs)
        ================================================================ */}
        <section id="pricing" className="py-24 px-6 border-t border-rim">
          <div className="max-w-4xl mx-auto">
            <div className="text-center mb-14">
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-accent-soft border border-accent-rim text-accent text-sm mb-4">
                <Zap className="w-3.5 h-3.5" />
                Simple One-Time Pricing
              </div>
              <h2 className="font-display text-4xl md:text-5xl font-light mb-4">
                Pay Per Portrait
              </h2>
              <p className="text-ink-subtle max-w-xl mx-auto">
                No subscription. Create your portrait free, preview it, and pay only if
                you love it — high-resolution digital download, no watermark.
              </p>
            </div>

            {/* Single portrait */}
            <div className="mb-12 max-w-2xl mx-auto rounded-2xl border border-accent-rim bg-surface p-8 text-center">
              <div className="flex items-baseline justify-center gap-2 mb-1">
                <span className="text-4xl font-light">{formatUsd(digital.unitAmount)}</span>
                <span className="text-ink-subtle text-sm">one-time</span>
              </div>
              <h3 className="text-lg font-medium mb-4">Single Portrait</h3>
              <ul className="space-y-2.5 mb-8 max-w-xs mx-auto text-left">
                {[
                  "High-resolution digital download",
                  "No watermark",
                  "Digital delivery by email",
                  "Preview before you pay",
                ].map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm text-ink-muted">
                    <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                href="/portraits/create"
                className="inline-flex items-center justify-center gap-2 px-8 py-3 rounded-xl font-medium text-sm bg-accent text-canvas hover:opacity-90 transition-all"
              >
                Create Your Portrait
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>

            {/* Credit packs */}
            <div className="max-w-2xl mx-auto">
              <h3 className="text-sm font-medium text-ink-muted mb-5 uppercase tracking-wider text-center">
                Creating more than one? Save with credit packs
              </h3>
              <CreditPackCards
                packs={packs}
                singlePriceCents={digital.unitAmount}
               
              />
              <p className="text-center text-ink-faint text-sm mt-6">
                Credits never expire · Each credit unlocks one high-resolution portrait download
              </p>
            </div>
          </div>
        </section>

        {/* ================================================================
            FOOTER
        ================================================================ */}
        <footer className="border-t border-rim py-16 px-6">
          <div className="max-w-6xl mx-auto">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-10 mb-12">
              {/* Brand */}
              <div className="min-w-0 md:col-span-2">
                <div className="mb-4">
                  <Wordmark />
                </div>
                <p className="text-ink-subtle text-sm leading-relaxed max-w-xs">
                  AI portrait studio and image generation platform. Transform photos into
                  art that you'll treasure forever.
                </p>

                {/* Newsletter signup */}
                <div className="mt-6">
                  <p className="text-sm text-ink-muted mb-3">Join our email list for 10% off your first portrait, plus photo tips and new styles.</p>
                  <NewsletterSignup />
                </div>
              </div>

              {/* Portrait Studio */}
              <div>
                <h4 className="text-sm font-semibold mb-4 text-ink-muted">Portrait Studio</h4>
                <ul className="space-y-2.5 text-sm text-ink-subtle">
                  <li>
                  <Link href="/portrait-gifts" className="hover:text-ink transition-colors">
                    Portrait Gifts
                  </Link>
                </li>
                <li>
                    <Link href="/portraits/create" className="hover:text-ink transition-colors">
                      Create a Portrait
                    </Link>
                  </li>
                  {stylePacks.slice(0, 4).map((pack) => (
                    <li key={pack.slug}>
                      <Link
                        href={`/portraits/create?pack=${pack.slug}`}
                        className="hover:text-ink transition-colors"
                      >
                        {pack.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Platform */}
              <div>
                <h4 className="text-sm font-semibold mb-4 text-ink-muted">Platform</h4>
                <ul className="space-y-2.5 text-sm text-ink-subtle">
                  <li>
                    <Link href="/sign-up" className="hover:text-ink transition-colors">
                      Sign Up Free
                    </Link>
                  </li>
                  <li>
                    <Link href="#pricing" className="hover:text-ink transition-colors">
                      Pricing
                    </Link>
                  </li>
                  <li>
                    <Link href="/blog" className="hover:text-ink transition-colors flex items-center gap-1.5">
                      <Rss className="w-3 h-3" /> Blog
                    </Link>
                  </li>
                  <li>
                    <Link href="/sign-in" className="hover:text-ink transition-colors">
                      Sign In
                    </Link>
                  </li>
                </ul>
              </div>
            </div>

            <div className="border-t border-rim pt-8 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-ink-faint">
              <p>© {new Date().getFullYear()} ImageCrafter · Powered by Xenco Labs</p>
              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
                {LEGAL_LINKS.map((l) => (
                  <Link key={l.href} href={l.href} className="hover:text-ink transition-colors">
                    {l.label}
                  </Link>
                ))}
                <Link href="/blog/rss.xml" className="hover:text-ink flex items-center gap-1 transition-colors">
                  <Rss className="w-3 h-3" /> RSS
                </Link>
              </div>
            </div>
          </div>
        </footer>
      </div>
    </>
  );
}
