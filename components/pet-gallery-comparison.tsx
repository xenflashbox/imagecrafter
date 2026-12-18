"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { GalleryLink } from "@/components/campaign-link";
import { petArtworkUrl, petExamples, petSourceUrl, petStylePath, petStylePreviewPath, petStyles } from "@/lib/pet-portrait-styles";

export function PetGalleryComparison() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [subject, setSubject] = useState<(typeof petExamples)[number]>(
    () => petExamples.find((pet) => pet.slug === "d-dog-corgi") ?? petExamples[0],
  );

  return (
    <section aria-labelledby="compare-heading" className="border-y border-rim bg-surface">
      <div className="mx-auto max-w-6xl px-6 py-9 sm:py-12">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div>
            <h2 id="compare-heading" className="font-display text-3xl font-light sm:text-4xl">
              One photo, three styles
            </h2>
            <p className="mt-2 text-sm text-ink-muted">Choose a dog or cat and see how each style captures their expression.</p>
          </div>
          <div role="group" aria-label="Choose an example photo" className="flex gap-2">
            {petExamples.map((pet) => (
              <button
                key={pet.slug}
                type="button"
                disabled={!ready}
                aria-pressed={subject.slug === pet.slug}
                onClick={() => setSubject(pet)}
                className="disabled:opacity-60 flex min-h-12 items-center gap-2 rounded-full border border-rim bg-canvas py-1 pl-1 pr-3 text-sm font-semibold hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-canvas"
              >
                <Image src={petSourceUrl(pet)} alt="" width={40} height={40} className="size-10 rounded-full object-cover" />
                {pet.name}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-7 md:grid-cols-4 md:gap-5">
          <figure>
            <Image src={petSourceUrl(subject)} alt={`Original photo of the ${subject.name.toLowerCase()}`} width={768} height={1024}
              sizes="(min-width: 1152px) 261px, (min-width: 768px) 24vw, 46vw" className="aspect-[3/4] w-full object-cover" />
            <figcaption className="mt-3 text-sm text-ink-muted" aria-live="polite">{subject.name} · Original photo</figcaption>
          </figure>
          {petStyles.map((style) => {
            const tracking = { page: "gallery", location: "pet-showcase", subject: subject.slug, pack: style.pack, variant: style.variant };
            return (
              <div key={style.slug} className="flex min-w-0 flex-col">
                <GalleryLink href={petStylePath(style)} eventName="landing_cta_clicked"
                  eventMetadata={{ ...tracking, destination: "details" }} className="group block">
                  <Image src={petArtworkUrl(subject, style)} alt={`${subject.name} in ${style.name}`}
                    width={768} height={1024} sizes="(min-width: 1152px) 261px, (min-width: 768px) 24vw, 46vw"
                    className="aspect-[3/4] w-full object-cover" />
                  <h3 className="mt-3 font-display text-xl leading-6 group-hover:underline sm:text-2xl">{style.name}</h3>
                </GalleryLink>
                <p className="mb-3 mt-1 text-sm leading-5 text-ink-muted">{style.character}</p>
                <GalleryLink href={petStylePreviewPath(style)} eventName="landing_cta_clicked"
                  eventMetadata={{ ...tracking, destination: "preview" }}
                  aria-label={`Preview ${style.name} with your photo`}
                  className="mt-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-sm bg-ink px-2 text-sm font-semibold text-canvas hover:opacity-85">
                  Try this style <ArrowRight className="size-4" aria-hidden="true" />
                </GalleryLink>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
