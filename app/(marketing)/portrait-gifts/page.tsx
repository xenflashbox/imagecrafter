import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { CampaignLink } from "@/components/campaign-link";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { DIGITAL_SKU, formatUsd, getPrice } from "@/lib/services/pricing";

export const dynamic = "force-dynamic";

const site = "https://imagecrafter.app";
const art = "https://images.imagecrafter.app/gallery/v4/after/d-woman-60s-silver--oil-painting.jpg";
const peopleStudio = "/portraits/create?pack=fine-art&variant=oil-painting";

export const metadata: Metadata = {
  title: "Personalized Portrait Gifts From a Photo | ImageCrafter",
  description: "Make a digital portrait gift from one photograph of a family member, friend, dog, or cat. See a free preview before buying.",
  alternates: { canonical: `${site}/portrait-gifts` },
  openGraph: {
    title: "Give a portrait painted from a single photograph",
    description: "A personalized digital portrait of one person or pet, with a free preview before you buy.",
    url: `${site}/portrait-gifts`,
    images: [{ url: art, alt: "An ImageCrafter Oil on Canvas portrait of a woman" }],
  },
};

const button = "inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-ink px-5 py-3 text-sm font-semibold text-canvas hover:bg-ink-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export default async function PortraitGiftsPage() {
  const price = formatUsd((await getPrice(DIGITAL_SKU)).unitAmount);

  return (
    <>
      <SiteHeader />
      <main className="bg-canvas text-ink">
        <section className="px-5 pb-14 pt-24 sm:px-8 lg:py-28">
          <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-[1fr_0.85fr]">
            <div>
              <h1 className="max-w-xl font-display text-5xl font-light leading-[1.02] sm:text-6xl lg:text-7xl">
                Give a portrait painted from a single photograph.
              </h1>
              <p className="mt-5 max-w-lg text-lg leading-7 text-ink-muted">
                Turn a favorite photo of one person or pet into a personal gift. Preview the artwork free, then keep the digital portrait for {price}.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
                <CampaignLink href={peopleStudio} eventName="landing_cta_clicked" eventMetadata={{ page: "portrait-gifts", subject: "person" }} className={button}>
                  Create a person’s portrait <ArrowRight className="size-4" aria-hidden="true" />
                </CampaignLink>
                <CampaignLink href="/pet-portraits#pet-styles" eventName="landing_cta_clicked" eventMetadata={{ page: "portrait-gifts", subject: "pet" }} className="text-sm font-semibold underline underline-offset-4">
                  Browse pet styles
                </CampaignLink>
              </div>
            </div>
            <figure className="mx-auto w-full max-w-md bg-surface p-3 sm:p-5">
              <Image
                src={art}
                alt="Oil-painted portrait of a woman with silver hair"
                width={768}
                height={1024}
                priority
                sizes="(min-width: 1024px) 430px, 90vw"
                className="aspect-[4/5] w-full object-cover"
              />
              <figcaption className="mt-3 text-sm text-ink-muted">Oil on Canvas · ImageCrafter example</figcaption>
            </figure>
          </div>
        </section>

        <section id="family-portraits" aria-labelledby="family-gift-heading" className="scroll-mt-20 border-y border-rim bg-surface px-5 py-14 sm:px-8">
          <div className="mx-auto grid max-w-6xl gap-8 lg:grid-cols-[1fr_0.85fr]">
            <div>
              <h2 id="family-gift-heading" className="font-display text-4xl font-light sm:text-5xl">A portrait for your family</h2>
              <p className="mt-4 max-w-md leading-7 text-ink-muted">
                Choose a photograph that captures the person you want to celebrate. The studio paints one person at a time. For a matching set, make each portrait separately and choose the same style.
              </p>
            </div>
            <dl className="divide-y divide-rim border-y border-rim">
              <div className="py-4">
                <dt className="font-semibold">Choose one clear face</dt>
                <dd className="mt-1 text-sm leading-6 text-ink-muted">Use a photo you have permission to upload. A snapshot with good light and a visible face works well.</dd>
              </div>
              <div className="py-4">
                <dt className="font-semibold">Review the preview</dt>
                <dd className="mt-1 text-sm leading-6 text-ink-muted">The preview is watermarked and free. If you buy the portrait, we email a link to the watermark-free digital file.</dd>
              </div>
              <div className="py-4">
                <dt className="font-semibold">Give the finished portrait</dt>
                <dd className="mt-1 text-sm leading-6 text-ink-muted">Save the file, then share it digitally or arrange printing yourself. The {price} purchase is for the digital artwork.</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-5 px-5 pt-10 sm:px-8">
          <p className="text-ink-muted">Creating a remembrance portrait? <Link href="/memorial" className="font-semibold underline underline-offset-4">Explore memorial portraits</Link>.</p>
          <CampaignLink href={peopleStudio} eventName="landing_cta_clicked" eventMetadata={{ page: "portrait-gifts", location: "family-guide" }} className={button}>
            Start a free preview <ArrowRight className="size-4" aria-hidden="true" />
          </CampaignLink>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
