import type { Metadata } from "next";
import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import NewsletterSignup from "../NewsletterSignup";
import { CampaignLink } from "@/components/campaign-link";
import { SiteHeader, Wordmark } from "@/components/site-chrome";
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

const GALLERY = "https://images.imagecrafter.app/gallery/v4";
const styles = [
  {
    name: "Oil on Canvas",
    pack: "fine-art",
    variant: "oil-painting",
    subject: "Orange tabby",
    description: "Warm light, visible brushwork, and a quiet background that keeps the focus on their face.",
    artwork: `${GALLERY}/after/d-cat-orange--oil-painting.jpg`,
    original: `${GALLERY}/before/d-cat-orange.jpg`,
  },
  {
    name: "Baroque Royalty",
    pack: "royal-gallery",
    variant: "baroque",
    subject: "Corgi",
    description: "Deep shadows, rich fabrics, and a little royal drama. A playful choice for a gift.",
    artwork: `${GALLERY}/after/d-dog-corgi--baroque.jpg`,
    original: `${GALLERY}/before/d-dog-corgi.jpg`,
  },
] as const;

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
    ? `${CREATE_PATH}?${new URLSearchParams({ pack: style.pack, variant: style.variant })}`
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
              src={styles[0].artwork}
              alt="Orange tabby rendered in warm, painterly oils"
              width={896}
              height={1152}
              priority
              sizes="(min-width: 1024px) 46vw, (min-width: 640px) 512px, 90vw"
              className="aspect-[4/5] w-full object-cover"
            />
            <div className="absolute bottom-5 left-4 w-28 border border-rim bg-canvas p-1.5 shadow-lg sm:left-0 sm:w-36">
              <Image
                src={styles[0].original}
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
          <p className="mt-3 max-w-lg text-ink-muted">Choose a look and preview it with your own pet’s photo. These are real ImageCrafter examples.</p>
          <div className="mt-8 grid gap-10 sm:grid-cols-2 lg:gap-16">
            {styles.map((style) => (
              <article key={style.variant}>
                <figure>
                  <Image
                    src={style.artwork}
                    alt={`${style.subject} portrait in ${style.name}`}
                    width={896}
                    height={1152}
                    sizes="(min-width: 1024px) 44vw, (min-width: 640px) 46vw, 90vw"
                    className="aspect-[4/5] w-full border border-rim object-cover"
                  />
                  <figcaption className="mt-4 flex items-center gap-3">
                    <Image
                      src={style.original}
                      alt={`Original photo of the ${style.subject.toLowerCase()}`}
                      width={72}
                      height={72}
                      sizes="72px"
                      className="size-12 border border-rim object-cover"
                    />
                    <span className="text-xs text-ink-muted">Original reference photo</span>
                  </figcaption>
                </figure>
                <h3 className="mt-4 font-display text-3xl">{style.name}</h3>
                <p className="mt-2 max-w-md text-sm leading-6 text-ink-muted">{style.description}</p>
                <Cta style={style} location="style_card" className="mt-4">Try {style.name}</Cta>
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
              Upload a clear photo of one pet. Choose a style and see your finished preview. If it feels right, keep the digital portrait.
            </p>
            <p className="mt-6 font-display text-5xl">{price}</p>
            <p className="mt-2 text-sm text-ink-muted">One-time payment. Watermark-free download by email.</p>
            <Cta location="pricing" className="mt-5" />
          </div>

          <div className="divide-y divide-rim border-y border-rim">
            {[
              ["What photo works best?", "Choose a clear photo of one dog or cat with their face visible. A phone photo in natural light works well."],
              ["Is the preview free?", "Yes. You can see a watermarked preview without an account or payment card."],
              ["What happens to my photo?", "Preview portraits may be selected for the public gallery. Buying the portrait makes it private. Read our privacy policy for details."],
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
            <h2 className="font-display text-3xl">Pet portrait tips by email</h2>
            <p className="mt-2 text-sm text-ink-muted">Get photo tips and new styles from ImageCrafter. Unsubscribe at any time.</p>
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
