/**
 * Post-purchase hi-res fulfillment.
 *
 * The free preview path (lib/services/portrait-generation.ts) deliberately does
 * NOT upscale: it stores the clean, unwatermarked native model output (~1MP from
 * flux-kontext, which has no resolution knob) as the hi-res SOURCE and stops.
 *
 * What happens after purchase depends on WHAT was bought:
 *
 *  - DIGITAL download: the native ~1MP image is the correct deliverable — a
 *    proper screen/social-grade file. We do NOT upscale it. Digital never touches
 *    Replicate's upscaler, so it cannot fail, cost, or OOM. ensureDigitalHiRes()
 *    just confirms the source exists.
 *
 *  - PRINT (8x10, canvas, etc.): ~1MP physically cannot print at 300dpi, so a
 *    print SKU MUST upscale to ~print grade. flux-kontext can't produce that
 *    natively, so a ×4 upscale (REPLICATE_UPSCALE_MODEL) is the honest way to
 *    reach printable resolution. ensurePortraitUpscaled() does this, in after(),
 *    after money has moved.
 *
 * Why this shape:
 *  - We never pay to upscale an image that does not sell, and never upscale a
 *    digital sale that doesn't need it (~all early sales are digital).
 *  - Print upscales can retry patiently: we hold the customer's money and email,
 *    so a slow render with retries is acceptable where it wasn't on a free preview.
 *  - The shared-pool CUDA OOM that used to KILL finished portraits can no longer
 *    touch the preview path OR any digital sale.
 *
 * Idempotent by design: Stripe may deliver checkout.session.completed more than
 * once. ensurePortraitUpscaled() is a no-op when hiResUpscaledAt is already set.
 */

import { prisma } from "@/lib/prisma";
import { prepareHiResImage } from "./watermark";
import { uploadPortraitHiRes } from "./file-storage";
import { upscalePortraitBuffer } from "./replicate-portrait";

export interface UpscaleFulfillmentResult {
  success: boolean;
  /** True when the delivery-grade ×4 image is in place (now or already). */
  upscaled: boolean;
  /** The hi-res URL the customer should receive — upscaled if available, else source. */
  hiResImageUrl: string | null;
  error?: string;
}

/** Pull the stored hi-res SOURCE back into a buffer for upscaling. */
async function fetchHiResSource(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { headers: { "user-agent": "ImageCrafter/1.0" } });
    if (!res.ok) {
      console.error(`[Fulfillment] Hi-res source fetch failed (HTTP ${res.status}): ${url}`);
      return null;
    }
    return Buffer.from(await res.arrayBuffer());
  } catch (error) {
    console.error("[Fulfillment] Hi-res source fetch threw:", error);
    return null;
  }
}

/** Keep the hi-res version suffix consistent with the stored source key. */
function versionFromHiResUrl(url: string): number {
  const m = url.match(/-v(\d+)-hires/);
  return m ? parseInt(m[1], 10) : 1;
}

/**
 * Confirm a purchased DIGITAL portrait has a deliverable hi-res.
 *
 * Digital download delivers the native ~1MP swap output as-is: it is a correct,
 * unwatermarked, screen/social-grade image, and flux-kontext has no higher
 * resolution to give. No upscaling — so no Replicate call, no cost, no OOM. This
 * just verifies the source exists before we hand out a download link.
 */
export async function ensureDigitalHiRes(
  portraitId: string
): Promise<UpscaleFulfillmentResult> {
  const portrait = await prisma.portrait.findUnique({
    where: { id: portraitId },
    select: { hiResImageUrl: true },
  });

  if (!portrait?.hiResImageUrl) {
    return {
      success: false,
      upscaled: false,
      hiResImageUrl: null,
      error: "No hi-res image on portrait for digital delivery",
    };
  }

  return { success: true, upscaled: false, hiResImageUrl: portrait.hiResImageUrl };
}

/**
 * Ensure a purchased PRINT portrait's hi-res has been upscaled ×4 for delivery.
 *
 * Reads the stored native source, upscales it with retry, replaces hiResImageUrl
 * in place, and stamps hiResUpscaledAt. Never throws — returns a result the
 * caller logs. On a hard upscale failure, the portrait keeps its native-source
 * hi-res and the result reports upscaled: false so the caller does NOT submit a
 * low-res print and flags it for a manual pass.
 */
export async function ensurePortraitUpscaled(
  portraitId: string
): Promise<UpscaleFulfillmentResult> {
  const portrait = await prisma.portrait.findUnique({
    where: { id: portraitId },
    select: { hiResImageUrl: true, hiResUpscaledAt: true },
  });

  if (!portrait) {
    return { success: false, upscaled: false, hiResImageUrl: null, error: "Portrait not found" };
  }

  // Idempotent: already upscaled by an earlier (possibly replayed) call.
  if (portrait.hiResUpscaledAt) {
    return { success: true, upscaled: true, hiResImageUrl: portrait.hiResImageUrl };
  }

  if (!portrait.hiResImageUrl) {
    return {
      success: false,
      upscaled: false,
      hiResImageUrl: null,
      error: "No hi-res source on portrait to upscale",
    };
  }

  const sourceUrl = portrait.hiResImageUrl;
  const version = versionFromHiResUrl(sourceUrl);

  const sourceBuffer = await fetchHiResSource(sourceUrl);
  if (!sourceBuffer) {
    return {
      success: false,
      upscaled: false,
      hiResImageUrl: sourceUrl,
      error: "Could not fetch stored hi-res source for upscaling",
    };
  }

  const upscale = await upscalePortraitBuffer(sourceBuffer);
  if (!upscale.success || !upscale.buffer) {
    console.error(
      `[Fulfillment] Upscale failed for ${portraitId} after retries: ${upscale.error}. ` +
        `NOT delivering a low-res print; flag for manual upscale.`
    );
    return {
      success: false,
      upscaled: false,
      hiResImageUrl: sourceUrl,
      error: upscale.error || "Upscale failed",
    };
  }

  const prepared = await prepareHiResImage(upscale.buffer);
  if (!prepared.success || !prepared.buffer) {
    return {
      success: false,
      upscaled: false,
      hiResImageUrl: sourceUrl,
      error: prepared.error || "Hi-res prep of upscaled image failed",
    };
  }

  const stored = await uploadPortraitHiRes(prepared.buffer, portraitId, version);
  if (!stored.success || !stored.url) {
    return {
      success: false,
      upscaled: false,
      hiResImageUrl: sourceUrl,
      error: stored.error || "Failed to store upscaled hi-res",
    };
  }

  await prisma.portrait.update({
    where: { id: portraitId },
    data: { hiResImageUrl: stored.url, hiResUpscaledAt: new Date() },
  });

  console.log(
    `[Fulfillment] Upscaled ×4 and delivered print-grade hi-res for ${portraitId} in ${upscale.processingTimeMs}ms`
  );
  return { success: true, upscaled: true, hiResImageUrl: stored.url };
}
