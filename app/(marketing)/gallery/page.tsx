import type { Metadata } from "next";
import { GalleryLink } from "@/components/campaign-link";
import { PetGalleryComparison } from "@/components/pet-gallery-comparison";
import { ArrowRight, Sparkles } from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { GalleryShareButton, PublicGallery } from "@/components/public-gallery";
import { SocialProfileShowcase } from "@/components/social-profile-showcase";
import { galleryVoterKey, getPublicGalleryPage } from "@/lib/services/public-gallery";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://imagecrafter.app";

export const metadata: Metadata = {
  title: { absolute: "Pet Portrait Gallery | ImageCrafter" },
  description:
    "Browse watermarked pet portraits created on ImageCrafter, then make your own free preview.",
  alternates: { canonical: `${APP_URL}/gallery` },
  openGraph: {
    title: "Real pet portraits from ImageCrafter",
    description:
      "Compare oil, watercolor and Baroque portraits of the same dog or cat, then preview your own pet.",
    url: `${APP_URL}/gallery`,
    images: [{ url: `${APP_URL}/og-image.png?v=oil`, width: 1200, height: 630, alt: "Corgi in Oil on Canvas" }],
    type: "website",
    siteName: "ImageCrafter",
  },
};

export default async function PublicGalleryPage() {
  const visitorId = (await cookies()).get("gallery_visitor_id")?.value;
  const page = await getPublicGalleryPage({
    voterKey: visitorId ? galleryVoterKey(visitorId) : null,
  });
  const portraits = page.items.map((portrait) => ({
    ...portrait,
    createdAt: portrait.createdAt.toISOString(),
  }));

  return (
    <main className="min-h-screen overflow-x-hidden bg-canvas text-ink">
      <SiteHeader
        cta={
          <GalleryLink
            href="/portraits/create?new=1"
            className="inline-flex items-center gap-2 rounded-sm bg-ink px-4 py-2 text-sm font-medium text-canvas transition-opacity hover:opacity-85"
          >
            Make yours
            <ArrowRight className="size-4" />
          </GalleryLink>
        }
      />

      <section className="mx-auto grid max-w-6xl gap-10 px-6 pt-28 pb-12 lg:grid-cols-[0.8fr_1.2fr] lg:items-end">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-2 border-y border-rim py-2 text-xs font-semibold uppercase tracking-[0.18em] text-accent">
            <Sparkles className="size-3.5" />
            Real pet previews
          </p>
          <h1 className="mt-6 max-w-3xl font-display text-4xl font-light leading-[1.02] text-ink sm:text-6xl sm:leading-[0.95] lg:text-7xl">
            Pet portrait gallery
          </h1>
        </div>
        <div className="min-w-0 max-w-xl lg:pb-2">
          <p className="text-lg leading-8 text-ink-muted">
            Start with a dog or cat, choose a style and preview your own pet for free.
            Your digital portrait comes without the watermark when you buy it.
          </p>
          <div className="mt-6 grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-center">
            <GalleryLink
              href="/portraits/create?new=1"
              className="inline-flex items-center justify-center gap-3 rounded-sm bg-accent px-6 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90"
            >
              Create a free preview
              <ArrowRight className="size-4" />
            </GalleryLink>
            <GalleryLink
              href="/pet-portraits#pet-styles"
              className="inline-flex items-center justify-center gap-2 rounded-sm border border-rim px-6 py-3 text-sm font-semibold text-ink transition-colors hover:border-rim-strong hover:bg-surface"
            >
              Browse pet styles
            </GalleryLink>
            <GalleryShareButton />
          </div>
        </div>
      </section>

      <PetGalleryComparison />

      <section className="mx-auto max-w-6xl px-6 py-20">
        {portraits.length > 0 ? (
          <>
            <h2 className="mb-6 font-display text-3xl font-light sm:text-4xl">Recent pet previews</h2>
            <PublicGallery initialItems={portraits} initialCursor={page.nextCursor} />
          </>
        ) : (
          <div className="border-t border-rim py-16 text-center">
            <h2 className="font-display text-3xl font-light">More portraits to come</h2>
            <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-ink-muted">
              Explore the styles above to make a portrait from your own photo.
            </p>
          </div>
        )}
      </section>

      <SocialProfileShowcase />
      <SiteFooter />
    </main>
  );
}
