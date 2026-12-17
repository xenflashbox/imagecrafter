/**
 * /portraits/[id]/success
 *
 * Post-purchase confirmation page.
 *
 * DUAL-FLOW:
 * - Guest:       no login required; shown download link from signed token
 * - Subscriber:  same page, same experience (they also get email)
 *
 * Receives: ?orderId=... from our success_url
 * Polls order status to handle webhook latency.
 */

import { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Download,
  Printer,
  RefreshCw,
  CircleAlert,
  Ticket,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { cookies } from "next/headers";
import { auth } from "@clerk/nextjs/server";
import { customerOrderStatus, customerTrackingUrl } from "@/lib/services/customer-order-status";
import { buildDownloadPageUrl } from "@/lib/services/download-token";
import { CreditPackCards } from "@/components/credit-pack-cards";
import { getPackCatalog, getPrice, DIGITAL_SKU } from "@/lib/services/pricing";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import { portraitReturnAccess } from "@/lib/services/portrait-return";
import { PortraitViewEvent } from "@/components/portrait-analytics-events";

export const metadata: Metadata = {
  title: "Portrait order — ImageCrafter",
  description: "View the status of your ImageCrafter portrait order.",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || "https://imagecrafter.app";

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ orderId?: string; session_id?: string }>;
}

function Panel({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl border border-rim bg-surface p-6">{children}</div>;
}

export default async function PortraitSuccessPage({ params, searchParams }: Props) {
  const { id: portraitId } = await params;
  const { orderId } = await searchParams;

  // Auth — optional
  let userId: string | null = null;
  try {
    const { userId: clerkUserId } = await auth();
    userId = clerkUserId;
  } catch {
    // Guest
  }

  const cookieStore = await cookies();
  const sessionId = cookieStore.get("portrait_session_id")?.value;

  if (!orderId) {
    notFound();
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      type: true,
      status: true,
      email: true,
      amount: true,
      currency: true,
      downloadCount: true,
      maxDownloads: true,
      downloadExpiresAt: true,
      printSize: true,
      fulfillmentStatus: true,
      trackingNumber: true,
      trackingUrl: true,
      portrait: {
        select: {
          id: true,
          userId: true,
          sessionId: true,
          previewImageUrl: true,
          hiResImageUrl: true,
          stylePackSlug: true,
          styleVariantSlug: true,
        },
      },
    },
  });

  if (!order || order.portrait?.id !== portraitId) {
    notFound();
  }

  const returnedOwner = await portraitReturnAccess(portraitId);
  // A return link grants preview access, not another checkout email's receipt.
  const isOwner =
    (userId && order.portrait?.userId === userId) ||
    (sessionId && order.portrait?.sessionId === sessionId) ||
    (returnedOwner && returnedOwner.email === order.email.toLowerCase());

  if (!isOwner) {
    notFound();
  }

  const purchase = customerOrderStatus(order);
  const isPaid = purchase.paid;
  const showPacks = isPaid && !purchase.needsHelp;
  const packOffer = showPacks
    ? await Promise.all([getPackCatalog(), getPrice(DIGITAL_SKU)]).catch(() => null)
    : null;
  const isDigital = order.type === "digital";
  const isPrint = order.type === "print";
  const trackingUrl = customerTrackingUrl(order.trackingUrl);

  const stylePackLabel = (order.portrait?.stylePackSlug || "Portrait").replace(/-/g, " ");
  const styleVariantLabel = (order.portrait?.styleVariantSlug || "").replace(/-/g, " ");
  const amountFormatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: order.currency || "usd",
  }).format((order.amount || 0) / 100);

  // Digital download link
  let downloadUrl: string | null = null;
  let downloadsRemaining = 0;
  let downloadExpired = false;

  if (isDigital && isPaid) {
    downloadsRemaining = Math.max(0, order.maxDownloads - order.downloadCount);
    downloadExpired = order.downloadExpiresAt ? new Date() > order.downloadExpiresAt : false;
    if (downloadsRemaining > 0 && !downloadExpired && order.portrait.hiResImageUrl) {
      downloadUrl = buildDownloadPageUrl(orderId, BASE_URL, order.downloadExpiresAt ?? undefined);
    }
  }

  const expiryDate = order.downloadExpiresAt
    ? new Date(order.downloadExpiresAt).toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : null;

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <PortraitViewEvent
        eventName="checkout_returned"
        portraitId={portraitId}
        metadata={{ orderId, orderStatus: order.status, paid: isPaid }}
      />
      <SiteHeader links={false} />

      <div className="mx-auto w-full max-w-2xl flex-1 px-6 pt-28 pb-16">
        {/* Header */}
        <div className="mb-10 text-center">
          {order.status === "pending" ? (
            <div className="mx-auto mb-6 size-12 animate-spin rounded-full border-4 border-rim border-t-accent" />
          ) : purchase.needsHelp || !isPaid ? (
            <CircleAlert className="mx-auto mb-5 size-12 text-warning" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mx-auto mb-5 size-12 text-positive" aria-hidden="true" />
          )}
          <h1 className="font-display mb-2 text-3xl font-light">{purchase.title}</h1>
          <p className="text-ink-muted">{purchase.detail}</p>
          {purchase.needsHelp ? (
            <Link href="/contact" className="mt-4 inline-block font-medium underline">Contact support</Link>
          ) : order.status === "failed" ? (
            <Link href={`/portraits/${portraitId}/preview`} className="mt-4 inline-block font-medium underline">
              Return to preview
            </Link>
          ) : order.status === "pending" || (isPrint && isPaid && order.status !== "delivered") ? (
            <a
              href={`/portraits/${portraitId}/success?orderId=${orderId}`}
              className="mt-6 inline-flex items-center gap-2 rounded-xl border border-rim px-6 py-2.5 text-sm font-medium transition-colors hover:border-rim-strong [&_svg]:size-4"
            >
              <RefreshCw /> Check status
            </a>
          ) : null}
        </div>

        <div className="flex flex-col gap-6">
          {order.portrait?.previewImageUrl && (
            <div className="artframe relative aspect-square bg-surface">
              <Image
                src={order.portrait.previewImageUrl}
                alt="Your portrait"
                fill
                className="object-cover"
                sizes="(max-width: 672px) 100vw, 672px"
                priority
              />
            </div>
          )}

          {/* Order summary */}
          <Panel>
            <h2 className="mb-4 text-lg font-semibold">Order summary</h2>
            <dl className="flex flex-col gap-3 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Style</dt>
                <dd className="capitalize">
                  {stylePackLabel} — {styleVariantLabel}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Type</dt>
                <dd>
                  {isDigital
                    ? "Digital Download"
                    : `Fine Art Print (${order.printSize || "Custom"})`}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Amount</dt>
                <dd className="font-semibold">{amountFormatted}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Order ref</dt>
                <dd className="font-mono text-xs">{orderId.slice(0, 8).toUpperCase()}</dd>
              </div>
            </dl>
          </Panel>

          {/* Digital download */}
          {isDigital && isPaid && (
            <>
              {downloadUrl && !downloadExpired ? (
                <div className="rounded-2xl border border-accent-rim bg-surface p-6 text-center">
                  <p className="mb-5 text-sm text-ink-muted">
                    High-resolution digital file · No watermark · {downloadsRemaining} download
                    {downloadsRemaining !== 1 ? "s" : ""} remaining
                    {expiryDate ? ` · Expires ${expiryDate}` : ""}
                  </p>
                  <a
                    href={downloadUrl}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-accent to-accent-2 px-10 py-4 text-base font-semibold transition-all hover:brightness-110 [&_svg]:size-5"
                  >
                    <Download /> Download Your Portrait
                  </a>
                  <p className="mt-4 text-xs text-ink-faint">
                    You can download here without waiting for your order email.
                  </p>
                </div>
              ) : downloadExpired ? (
                <Panel>
                  <p className="mb-2 font-semibold text-danger">Download link expired</p>
                  <p className="text-sm text-ink-muted">
                    Your download link has expired. Please{" "}
                    <Link href="/contact" className="text-accent underline">
                      contact support
                    </Link>{" "}
                    to request a new link.
                  </p>
                </Panel>
              ) : downloadsRemaining > 0 ? (
                <Panel>
                  <p className="mb-2 font-semibold text-warning">Portrait file unavailable</p>
                  <p className="text-sm text-ink-muted">
                    Please <Link href="/contact" className="text-accent underline">contact support</Link> for help accessing your file.
                  </p>
                </Panel>
              ) : (
                <Panel>
                  <p className="mb-2 font-semibold text-warning">Download limit reached</p>
                  <p className="text-sm text-ink-muted">
                    You have downloaded this portrait the maximum number of times.
                  </p>
                </Panel>
              )}
            </>
          )}

          {/* Print status */}
          {isPrint && isPaid && (
            <Panel>
              <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold [&_svg]:size-5">
                <Printer className="text-accent" /> Print status
              </h2>

              {order.trackingNumber && ["shipped", "delivered"].includes(order.status) ? (
                <div className="flex flex-wrap justify-between gap-4 text-sm">
                  <span className="text-ink-muted">Tracking</span>
                  {trackingUrl ? (
                    <a href={trackingUrl} className="text-accent underline" target="_blank" rel="noopener noreferrer">
                      {order.trackingNumber}
                    </a>
                  ) : (
                    <span className="break-all font-mono text-xs">{order.trackingNumber}</span>
                  )}
                </div>
              ) : (
                <p className="text-sm text-ink-muted">
                  {purchase.needsHelp ? "Tracking is unavailable while we review your order." : "Tracking is not available yet."}
                </p>
              )}
            </Panel>
          )}

          {/* Credit pack upsell */}
          {packOffer && (
            <Panel>
              <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold [&_svg]:size-5">
                <Ticket className="text-accent" /> Making more portraits?
              </h2>
              <p className="mb-5 text-sm text-ink-muted">
                Grab a credit pack and redeem future portraits as digital downloads — credits
                never expire.
              </p>
              <CreditPackCards
                packs={packOffer[0]}
                singlePriceCents={packOffer[1].unitAmount}
              />
            </Panel>
          )}

          {/* Next steps */}
          <div className="mt-2 flex flex-col gap-4 sm:flex-row">
            <Link
              href="/portraits/create?new=1"
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-rim bg-surface px-6 py-3 font-medium transition-colors hover:border-rim-strong [&_svg]:size-4"
            >
              <Camera /> Create another portrait
            </Link>
            <Link
              href="/"
              className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-rim bg-surface px-6 py-3 font-medium transition-colors hover:border-rim-strong [&_svg]:size-4"
            >
              <ArrowLeft /> Back to Portrait Studio
            </Link>
          </div>
        </div>
      </div>

      <SiteFooter />
    </div>
  );
}
