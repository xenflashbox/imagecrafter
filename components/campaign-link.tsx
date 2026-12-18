"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";
import { trackEvent } from "@/lib/analytics-client";

const ATTRIBUTION_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "placement",
  "gclid",
  "fbclid",
  "ttclid",
] as const;

type CampaignLinkProps = Omit<ComponentProps<typeof Link>, "href" | "onClick"> & {
  href: string;
  children: ReactNode;
  fallbackCampaign?: { source: string; medium: string; campaign: string };
  eventName?: string;
  eventMetadata?: Record<string, unknown>;
};

export function CampaignLink({
  href,
  children,
  fallbackCampaign,
  eventName,
  eventMetadata,
  ...props
}: CampaignLinkProps) {
  const searchParams = useSearchParams();
  const target = new URL(href, "https://imagecrafter.app");

  for (const key of ATTRIBUTION_PARAMS) {
    const value = searchParams.get(key);
    if (value && !target.searchParams.has(key)) target.searchParams.set(key, value);
  }

  if (fallbackCampaign && !ATTRIBUTION_PARAMS.some((key) => target.searchParams.get(key))) {
    target.searchParams.set("utm_source", fallbackCampaign.source);
    target.searchParams.set("utm_medium", fallbackCampaign.medium);
    target.searchParams.set("utm_campaign", fallbackCampaign.campaign);
  }

  const path = `${target.pathname}${target.search}${target.hash}`;

  return (
    <Link
      {...props}
      href={path}
      onClick={() => {
        if (eventName) trackEvent(eventName, { metadata: eventMetadata });
      }}
    >
      {children}
    </Link>
  );
}

export function GalleryLink(props: Omit<CampaignLinkProps, "fallbackCampaign">) {
  return (
    <CampaignLink
      {...props}
      fallbackCampaign={{ source: "gallery", medium: "owned", campaign: "public_gallery" }}
    />
  );
}
