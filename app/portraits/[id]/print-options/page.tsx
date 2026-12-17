import Link from "next/link";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import { printCheckoutEnabled } from "@/lib/launch-flags";
import { PRINT_CATALOG } from "@/lib/services/print-fulfillment";
import { getPrices } from "@/lib/services/pricing";
import PrintOptionsForm from "./print-options-form";

export const dynamic = "force-dynamic";

export default async function PrintOptionsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const enabled = printCheckoutEnabled();
  const prices = enabled ? await getPrices(PRINT_CATALOG.map((item) => item.sku)).catch(() => null) : null;
  if (prices) {
    return <PrintOptionsForm portraitId={id} products={PRINT_CATALOG.map((item, index) => ({
      sku: item.sku, name: item.name, size: item.size, format: item.format,
      frameOptions: item.frameOptions, defaultFrame: item.defaultFrame, priceCents: prices[index].unitAmount,
    }))} />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <SiteHeader links={false} />
      <main className="mx-auto w-full max-w-2xl flex-1 px-6 pt-32">
        <h1 className="font-display text-4xl font-light">
          {enabled ? "Print ordering is temporarily unavailable" : "Print ordering is not open yet"}
        </h1>
        <p className="mt-4 max-w-md text-ink-muted">
          You can still return to your portrait preview and choose the watermark-free digital download.
        </p>
        <Link href={`/portraits/${encodeURIComponent(id)}/preview`}
          className="mt-6 inline-flex min-h-12 items-center rounded-lg bg-ink px-5 py-3 text-sm font-semibold text-canvas">
          Back to portrait preview
        </Link>
      </main>
      <SiteFooter />
    </div>
  );
}
