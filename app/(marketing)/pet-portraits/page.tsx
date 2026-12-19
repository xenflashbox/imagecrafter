import type { Metadata } from "next";
import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import NewsletterSignup from "../NewsletterSignup";
import { CampaignLink } from "@/components/campaign-link";
import { SiteHeader, Wordmark } from "@/components/site-chrome";
import { petExamples as examples, petStyles as styles, petArtworkUrl as artworkUrl, petSourceUrl, petStylePath, petStylePreviewPath } from "@/lib/pet-portrait-styles";
import { LEGAL_LINKS } from "@/lib/legal";
import { DIGITAL_SKU, formatUsd, getPrice } from "@/lib/services/pricing";

export const dynamic = "force-dynamic";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://imagecrafter.app";
const CREATE_PATH = "/portraits/create";

export const metadata: Metadata = {
  title: {
    absolute: "Custom Pet Portraits from One Photo | ImageCrafter",
  },
  description:
    "Turn one photo of your dog or cat into a stylized portrait. See a free, watermarked preview before you pay. No account needed.",
  alternates: { canonical: `${APP_URL}/pet-portraits` },
  openGraph: {
    title: "A portrait for the face you know by heart.",
    description:
      "Upload one pet photo, choose a style, and preview the portrait free before deciding whether to buy.",
    url: `${APP_URL}/pet-portraits`,
    type: "website",
    siteName: "ImageCrafter",
    images: [
      {
        url: `${APP_URL}/marketing/flash/renaissance-general.png`,
        width: 768,
        height: 1024,
        alt: "Flash the dog transformed into a Renaissance general portrait",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "A portrait for the face you know by heart.",
    description:
      "Free watermarked preview first. Pay only if you love it.",
    images: [`${APP_URL}/marketing/flash/renaissance-general.png`],
  },
};

function Cta({
  children = "Create a free preview",
  className = "",
  location,
  style,
}: {
  children?: ReactNode;
  className?: string;
  location: string;
  style?: (typeof styles)[number];
}) {
  const href = style
    ? petStylePreviewPath(style)
    : CREATE_PATH;

  return (
    <CampaignLink
      href={href}
      eventName="landing_cta_clicked"
      eventMetadata={{
        page: "pet-portraits",
        location,
        ...(style && { pack: style.pack, variant: style.variant }),
      }}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-ink px-5 py-3 text-sm font-semibold text-canvas transition hover:bg-ink-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${className}`}
    >
      {children} <ArrowRight className="size-4" aria-hidden="true" />
    </CampaignLink>
  );
}

function LegalFooter() {
  return (
    <footer className="border-t border-rim px-6 py-10">
      <div className="mx-auto flex max-w-6xl flex-col gap-5 text-xs text-ink-faint md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-4">
          <Wordmark size="sm" />
          <span>© {new Date().getFullYear()} · Xenco Labs</span>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {LEGAL_LINKS.map((link) => (
            <Link key={link.href} href={link.href} className="hover:text-ink-muted">
              {link.label}
            </Link>
          ))}
        </div>
      </div>
    </footer>
  );
}

export default async function PetPortraitsPage() {
  const digital = await getPrice(DIGITAL_SKU);
  const price = formatUsd(digital.unitAmount);

  return (
    <main className="min-h-screen bg-canvas pb-20 text-ink md:pb-0">
      <SiteHeader links={false} cta={<Cta location="header" className="hidden sm:inline-flex" />} />

      <section className="px-5 pb-14 pt-24 sm:px-8 lg:pb-20 lg:pt-28">
        <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-[0.92fr_1.08fr]">
          <div>
            <h1 className="max-w-xl font-display text-5xl font-light leading-[0.98] sm:text-6xl lg:text-7xl">
              Custom pet portraits, painted from a single photograph.
            </h1>
            <p className="mt-5 max-w-md text-base leading-7 text-ink-muted sm:text-lg">
              Turn one photo of your dog or cat into a portrait. See the free watermarked preview before you decide.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
              <Cta location="hero" />
              <Link href="#pet-styles" className="text-sm font-semibold underline underline-offset-4">
                Browse styles
              </Link>
            </div>
            <p className="mt-4 text-sm text-ink-muted">{price} for the digital portrait · No account needed to preview</p>
          </div>

          <figure className="relative mx-auto w-full max-w-lg bg-surface p-3 pb-10 sm:p-5 sm:pb-12">
            <Image
              src={artworkUrl(examples[0], styles[0])}
              alt="Orange tabby rendered in warm, painterly oils"
              width={896}
              height={1152}
              priority
              sizes="(min-width: 1024px) 46vw, (min-width: 640px) 512px, 90vw"
              className="aspect-[4/5] w-full object-cover"
            />
            <div className="absolute bottom-5 left-4 w-28 border border-rim bg-canvas p-1.5 shadow-lg sm:left-0 sm:w-36">
              <Image
                src={petSourceUrl(examples[0])}
                alt="Original photo of the same orange tabby"
                width={400}
                height={400}
                sizes="144px"
                className="aspect-square w-full object-cover"
              />
              <span className="mt-1 block text-center text-xs text-ink-muted">Original photo</span>
            </div>
            <figcaption className="absolute bottom-3 right-4 text-sm text-ink-muted">Oil on Canvas</figcaption>
          </figure>
        </div>
      </section>

      <section id="pet-styles" aria-labelledby="pet-styles-heading" className="scroll-mt-20 border-y border-rim bg-surface px-5 py-14 sm:px-8 lg:py-20">
        <div className="mx-auto max-w-6xl">
          <h2 id="pet-styles-heading" className="font-display text-4xl font-light sm:text-5xl">Find their style</h2>
          <p className="mt-3 max-w-lg text-ink-muted">Compare three styles on the same dog and cat. Each portrait is a real ImageCrafter example.</p>
          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            {examples.map((subject) => (
              <figure key={subject.slug} className="flex items-center gap-2">
                <Image
                  src={petSourceUrl(subject)}
                  alt={`Original photo of the ${subject.name.toLowerCase()}`}
                  width={56}
                  height={56}
                  className="size-14 border border-rim object-cover"
                />
                <figcaption className="text-sm text-ink-muted">{subject.name} · Original photo</figcaption>
              </figure>
            ))}
          </div>
          <div className="mt-6 grid gap-8 md:grid-cols-2 xl:grid-cols-3">
            {styles.map((style) => (
              <article key={style.variant} className="border border-rim bg-canvas p-4 sm:p-6">
                <h3 className="font-display text-3xl">
                  <CampaignLink
                    href={petStylePath(style)}
                    eventName="landing_cta_clicked"
                    eventMetadata={{ page: "pet-portraits", location: "style_name", pack: style.pack, variant: style.variant }}
                    className="underline-offset-4 hover:underline"
                  >
                    {style.name}
                  </CampaignLink>
                </h3>
                <p className="mt-1 text-sm font-medium">{style.character}</p>
                <p className="mt-2 max-w-md text-sm leading-6 text-ink-muted">{style.description}</p>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  {examples.map((subject) => (
                    <figure key={subject.slug}>
                      <Image
                        src={artworkUrl(subject, style)}
                        alt={`${subject.name} portrait in ${style.name}`}
                        width={896}
                        height={1152}
                        sizes="(min-width: 1280px) 17vw, (min-width: 768px) 24vw, 46vw"
                        className="aspect-[4/5] w-full border border-rim object-cover"
                      />
                      <figcaption className="mt-2 text-xs text-ink-muted">{subject.name}</figcaption>
                    </figure>
                  ))}
                </div>
                <div className="mt-5 flex flex-wrap items-center gap-4">
                  <Cta style={style} location="style_card">Preview {style.name}</Cta>
                  <CampaignLink
                    href={petStylePath(style)}
                    eventName="landing_cta_clicked"
                    eventMetadata={{ page: "pet-portraits", location: "style_details", pack: style.pack, variant: style.variant }}
                    className="text-sm font-semibold underline underline-offset-4"
                  >
                    About {style.name}
                  </CampaignLink>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="pet-order-heading" className="px-5 py-14 sm:px-8 lg:py-20">
        <div className="mx-auto grid max-w-6xl gap-10 lg:grid-cols-[0.88fr_1.12fr]">
          <div>
            <h2 id="pet-order-heading" className="font-display text-4xl font-light sm:text-5xl">See it before you buy</h2>
            <p className="mt-4 max-w-sm leading-7 text-ink-muted">
              Upload a clear photo of one pet and give us a few minutes to create your preview. If it feels right, keep the digital portrait.
            </p>
            <p className="mt-6 font-display text-5xl">{price}</p>
            <p className="mt-2 text-sm text-ink-muted">One-time payment. Watermark-free download by email.</p>
            <Cta location="pricing" className="mt-5" />
          </div>

          <div className="divide-y divide-rim border-y border-rim">
            {[
              ["What photo works best?", "Choose a clear photo of one dog or cat with their face visible. A phone photo in natural light works well."],
              ["Is the preview free?", "Yes. You can see a watermarked preview without an account or payment card."],
              ["What happens to my photo?", "Unpaid pet previews may appear in the public gallery. Purchasing removes the preview from that gallery. Read our privacy policy for details."],
            ].map(([question, answer]) => (
              <details key={question} className="py-4">
                <summary className="cursor-pointer font-semibold">{question}</summary>
                <p className="mt-2 text-sm leading-6 text-ink-muted">{answer}</p>
                {question === "What happens to my photo?" && (
                  <Link href="/privacy" className="mt-2 inline-block text-sm underline underline-offset-4">Read the privacy policy</Link>
                )}
              </details>
            ))}
            <p className="py-4 text-sm text-ink-muted">
              Making a remembrance portrait? <Link href="/memorial" className="font-semibold underline underline-offset-4">Visit memorial portraits</Link>.
            </p>
          </div>
        </div>
      </section>

      <section className="border-t border-rim bg-surface px-5 py-10 sm:px-8">
        <div className="mx-auto grid max-w-6xl items-center gap-5 sm:grid-cols-2">
          <div>
            <h2 className="font-display text-3xl">10% off your first portrait</h2>
            <p className="mt-2 text-sm text-ink-muted">Join the ImageCrafter email list for a welcome code, photo tips, and new styles. Unsubscribe at any time.</p>
          </div>
          <div className="w-full max-w-md sm:justify-self-end">
            <NewsletterSignup placement="pet-portraits" />
          </div>
        </div>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-rim bg-canvas/95 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:hidden">
        <Cta location="mobile_sticky" className="w-full" />
      </div>
      <LegalFooter />
    </main>
  );
}
