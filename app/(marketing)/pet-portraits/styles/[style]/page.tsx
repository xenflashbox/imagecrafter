import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { CampaignLink } from "@/components/campaign-link";
import { BAROQUE_ARTICLE, PET_STYLE_COMPARISON_ARTICLE } from "@/lib/editorial-portrait-links";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { petArtworkUrl, petExamples, petSourceUrl, petStylePath, petStylePreviewPath, petStyles } from "@/lib/pet-portrait-styles";
import { DIGITAL_SKU, formatUsd, getPrice } from "@/lib/services/pricing";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://imagecrafter.app";
type PageProps = { params: Promise<{ style: string }> };

function findStyle(slug: string) {
  return petStyles.find((style) => style.slug === slug);
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const style = findStyle((await params).style);
  if (!style) notFound();
  const url = `${APP_URL}${petStylePath(style)}`;

  return {
    title: { absolute: `${style.title} | ImageCrafter` },
    description: `${style.description} Preview a portrait of your dog or cat from one photo.`,
    alternates: { canonical: url },
    openGraph: {
      title: style.title,
      description: style.description,
      url,
      images: [{ url: new URL(petArtworkUrl(petExamples[0], style), APP_URL).href, alt: `Orange tabby in ${style.name}` }],
    },
    twitter: { card: "summary_large_image" },
  };
}

export default async function PetStylePage({ params }: PageProps) {
  const style = findStyle((await params).style);
  if (!style) notFound();
  const price = formatUsd((await getPrice(DIGITAL_SKU)).unitAmount);
  const alternatives = petStyles.filter((item) => item.slug !== style.slug);

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-5 pt-24 sm:px-8 lg:pt-28">
        <Link href="/pet-portraits#pet-styles" className="text-sm font-semibold underline underline-offset-4">
          Compare pet portrait styles
        </Link>
        <section className="mt-6 grid items-center gap-8 lg:grid-cols-2">
          <div>
            <h1 className="max-w-xl font-display text-5xl font-light leading-tight sm:text-6xl">{style.title}</h1>
            <p className="mt-4 max-w-md leading-7 text-ink-muted">{style.composition}</p>
            <CampaignLink
              href={petStylePreviewPath(style)}
              eventName="landing_cta_clicked"
              eventMetadata={{ page: petStylePath(style), location: "hero", pack: style.pack, variant: style.variant }}
              className="mt-6 inline-flex min-h-12 items-center gap-2 rounded-lg bg-ink px-5 py-3 text-sm font-semibold text-canvas transition hover:bg-ink-muted"
            >
              Preview {style.name} <ArrowRight className="size-4" aria-hidden="true" />
            </CampaignLink>
            <p className="mt-3 text-sm text-ink-muted">Free watermarked preview. {price} for the digital portrait if you choose to buy.</p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:gap-5">
            {petExamples.map((subject) => (
              <figure key={subject.slug} className="min-w-0">
                <Image
                  src={petArtworkUrl(subject, style)}
                  alt={`${subject.name} portrait in ${style.name}`}
                  width={896}
                  height={1152}
                  sizes="(min-width: 1024px) 24vw, 46vw"
                  className="aspect-[4/5] w-full border border-rim object-cover"
                />
                <figcaption className="mt-3 flex items-center gap-2 text-xs text-ink-muted sm:text-sm">
                  <Image src={petSourceUrl(subject)} alt={`Original ${subject.name.toLowerCase()} photo`}
                    width={48} height={48} className="size-12 border border-rim object-cover" />
                  <span>{subject.name}<br />Original photo</span>
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section className="mt-12 grid gap-6 border-t border-rim pt-8 sm:grid-cols-2">
          <div>
            <h2 className="font-display text-3xl">Choose a photo for this style</h2>
            <p className="mt-2 max-w-md leading-7 text-ink-muted">{style.photoTip} Use one dog or cat per portrait.</p>
          </div>
          <div>
            <h2 className="font-display text-3xl">What to look for in your preview</h2>
            <p className="mt-2 max-w-md leading-7 text-ink-muted">{style.exampleDetail}</p>
          </div>
        </section>

        <nav aria-label="Related portrait styles" className="mt-8 flex flex-wrap gap-5">
          {alternatives.map((alternative) => (
            <Link key={alternative.slug} href={petStylePath(alternative)} className="text-sm font-semibold underline underline-offset-4">
              See the same pets in {alternative.name}
            </Link>
          ))}
          <Link
            href={`/blog/${style.slug === "baroque" ? BAROQUE_ARTICLE : PET_STYLE_COMPARISON_ARTICLE}`}
            className="text-sm font-semibold underline underline-offset-4"
          >
            {style.slug === "baroque" ? "Read about Baroque pet portraits" : "Read the dog portrait style guide"}
          </Link>
        </nav>
      </main>
      <SiteFooter />
    </>
  );
}
