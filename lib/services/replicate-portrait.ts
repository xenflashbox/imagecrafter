/**
 * Replicate Identity-Swap Service (step 2 of the two-step face-into-scene
 * production flow — PLAN/results/faceswap-two-step.md, 15/15 single-subject).
 *
 * Model: openai/gpt-image-2, ~90-110s/run. Chosen over
 * flux-kontext-apps/multi-image-kontext-pro after the 7-candidate bake-off:
 * Kontext (and every landmark swapper tested) returns an idealised stranger,
 * while gpt-image-2 held the real subject's age, smile and bone structure
 * across all four bake-off styles.
 *
 * The REAL photo is always the first reference and the generic stand-in scene
 * the second — the reverse order leaves the stand-in's face nearly untouched
 * (measured in testing, not assumed).
 */

import { BAROQUE_PET_LIGHTING, type PetComposition } from "./pet-style-composition";
import Replicate from "replicate";

// =============================================================================
// TYPES
// =============================================================================

export interface PortraitGenerationResult {
  success: boolean;
  imageUrl?: string;
  error?: string;
  processingTimeMs?: number;
}

export interface FaceIntoSceneParams {
  /** Public URL of the REAL photo — the identity anchor (image 1). */
  photoUrl: string;
  /** Public URL of the generic stand-in scene (image 2). */
  sceneUrl: string;
  subjectKind: "person" | "pet";
  petComposition?: PetComposition;
  preserveSceneMedium?: boolean;
  /**
   * Anchored age band from the analysis. The swap regularises very young
   * subjects toward an older child — a 3-year-old came back looking 6-7 even
   * from a correctly-aged stand-in (lead-verified 2026-08-18, renaissance) —
   * and a generic "keep their age" instruction does not hold. Restating the
   * literal band does, the same way it does in the stand-in prompt.
   */
  subjectAge?: string;
}

// =============================================================================
// CONFIGURATION
// =============================================================================

// Support both old and new env var names during migration
const ENABLE_FACE_PRESERVATION =
  process.env.ENABLE_FACE_PRESERVATION === "true" ||
  process.env.ENABLE_INSTANTID === "true";

const SWAP_MODEL = "openai/gpt-image-2";

// Initialize Replicate client — fail loud when face preservation is enabled
// but the token is missing, so prod misconfiguration is obvious instead of
// silently returning "not configured" errors deep in the request flow.
const replicate = (() => {
  if (!ENABLE_FACE_PRESERVATION) return null;
  const token = process.env.REPLICATE_API_TOKEN;
  if (!token) {
    throw new Error(
      "REPLICATE_API_TOKEN env var is required when ENABLE_FACE_PRESERVATION=true. " +
        "Set it in Vercel project env (or .env for local) and redeploy."
    );
  }
  return new Replicate({ auth: token });
})();

// =============================================================================
// SERVICE
// =============================================================================

/**
 * Check if identity-preserving generation is available and enabled.
 */
export function isFacePreservationAvailable(): boolean {
  return ENABLE_FACE_PRESERVATION && !!replicate;
}

// Validated construction (two-step test, 15/15): the clothing-ignore wording is
// REQUIRED (clothing from the real photo leaked into the scene without it).
// The headwear clause is conditional because the original unconditional "wear
// the costume and headwear from image 2" became unsatisfiable once stand-ins
// stopped generating headwear — the model invented a scarf or cap over the
// hairline in 4/4 renaissance swaps, deleting a top identity cue.
function faceIntoScenePrompt(
  kind: FaceIntoSceneParams["subjectKind"],
  subjectAge?: string,
  petComposition?: PetComposition,
  preserveSceneMedium = false
): string {
  const medium = preserveSceneMedium
    ? " Redraw the entire subject, including the face, with image 2's marks, shapes, level of detail and palette. Use image 1 for identity and proportions."
    : "";
  if (kind === "pet") {
    // The natural styles have no costume or setting to carry the scene, so
    // "place the animal into image 2, identity exactly as image 1" came back
    // as the source photo — same pose, photographic fur — on image 2's
    // backdrop. Framing it as repainting image 2 keeps the painting and
    // limits image 1 to what makes the animal an individual.
    if (petComposition === "natural") {
      return "Image 2 is a hand-painted portrait of an animal. Repaint it so the animal it shows is the individual animal photographed in image 1. Keep image 2's pose, head angle, framing, background, lighting and painting medium. Take from image 1 only what identifies this animal: head and muzzle shape, ear shape and set, eye color and shape, nose, coat colors, and the exact pattern and placement of its markings. Paint every part of the animal, including the face, eyes and fur, with the same visible brushwork, edges and level of detail as image 2. The result is a painting throughout: no photographic fur, no photographic detail, and nothing copied from image 1's pose, lighting or background. Render a bare neck and shoulders covered in the animal's natural fur. Omit collars, bows, ruffs, clothing, and jewelry from both images.";
    }
    const neckline = "Keep any collar or attire visible in image 2.";
    const lighting = petComposition === "baroque" ? ` ${BAROQUE_PET_LIGHTING}` : "";
    return `Place the animal from image 1 into the scene shown in image 2. Completely ignore the background from image 1. ${neckline} Use image 2's pose, artistic style, background and lighting. The animal's face and identity remain exactly as in image 1 — identical facial structure, fur color and markings, eyes, and natural ear shape.${lighting}${medium}`;
  }
  const base =
    "Place the person from image 1 into the scene shown in image 2. Completely ignore the clothing and background from image 1. They wear ONLY the costume from image 2, plus any head covering that is actually visible in image 2 — if the head in image 2 is bare, add no hat, cap, headscarf, veil, turban or crown, and leave the hairline and hair fully visible. They take the pose from image 2, and are rendered fully in the artistic style of image 2, with image 2's complete background and lighting. Their face and identity remain exactly as in image 1 — identical facial structure, eyes, nose, mouth, skin tone, and age." + medium;
  if (!subjectAge) return base;
  const isChild = /^(infant|toddler|young child|child)\b/.test(
    subjectAge.toLowerCase()
  );
  return (
    base +
    ` CRITICAL AGE CONSTRAINT: the person is ${subjectAge} and MUST be rendered at exactly that age. Do NOT age them up.` +
    (isChild
      ? " Keep the childlike proportions of image 1: a head large relative to the body, full rounded cheeks, a soft undefined jawline, small facial features set low on the face, and smooth unlined skin. Do not mature the face, lengthen or define the jaw, or slim the cheeks."
      : "")
  );
}

/**
 * Fetch image bytes for re-upload to Replicate Files. Accepts https URLs and
 * data URIs (node fetch handles both).
 */
async function fetchImageBlob(url: string, label: string): Promise<Blob> {
  const res = await fetch(url, {
    headers: { "user-agent": "ImageCrafter/1.0" },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${label} image (HTTP ${res.status})`);
  }
  return await res.blob();
}

/**
 * Step 2 of the two-step face-into-scene flow: swap the real subject's
 * identity onto a generic stand-in scene.
 *
 * Both images are fetched server-side and re-uploaded via Replicate Files —
 * Replicate's own fetcher is 403'd by the Cloudflare bot protection in front
 * of image-storage.xencolabs.com, so passing our URLs directly fails
 * (verified 2026-07-11). The temporary uploads (which include the customer's
 * real photo) are ALWAYS deleted before returning.
 */
export async function swapFaceIntoScene(
  params: FaceIntoSceneParams
): Promise<PortraitGenerationResult> {
  if (!replicate) {
    return {
      success: false,
      error: "Replicate API not configured (missing REPLICATE_API_TOKEN)",
    };
  }

  const startTime = Date.now();
  const uploadedIds: string[] = [];
  try {
    const [photoBlob, sceneBlob] = await Promise.all([
      fetchImageBlob(params.photoUrl, "subject photo"),
      fetchImageBlob(params.sceneUrl, "stand-in scene"),
    ]);

    type ReplicateFile = { id: string; urls: { get: string } };
    const photoFile = (await replicate.files.create(photoBlob)) as ReplicateFile;
    uploadedIds.push(photoFile.id);
    const sceneFile = (await replicate.files.create(sceneBlob)) as ReplicateFile;
    uploadedIds.push(sceneFile.id);

    const output = await replicate.run(SWAP_MODEL, {
      input: {
        input_images: [photoFile.urls.get, sceneFile.urls.get],
        prompt: faceIntoScenePrompt(
          params.subjectKind, params.subjectAge, params.petComposition, params.preserveSceneMedium
        ),
        // NEVER "match_input_image" — returns the model's internal
        // side-by-side canvas (20/20 reproductions in attempt 1).
        aspect_ratio: "3:4",
        quality: "high",
        output_format: "png",
      },
    });

    const processingTimeMs = Date.now() - startTime;
    const imageUrl = extractUrlFromOutput(output);
    if (!imageUrl) {
      console.error("[FaceIntoScene] No output URL received:", output);
      return {
        success: false,
        error: "No image URL returned from identity swap",
        processingTimeMs,
      };
    }
    return { success: true, imageUrl, processingTimeMs };
  } catch (error) {
    const processingTimeMs = Date.now() - startTime;
    console.error("[FaceIntoScene] Swap failed:", error);

    if (error instanceof Error) {
      if (error.message.includes("rate limit")) {
        return {
          success: false,
          error: "Rate limit exceeded. Please try again later.",
          processingTimeMs,
        };
      }
      if (error.message.includes("NSFW") || error.message.includes("safety")) {
        return {
          success: false,
          error: "Image flagged by safety filter. Please try a different photo.",
          processingTimeMs,
        };
      }
      return { success: false, error: error.message, processingTimeMs };
    }
    return {
      success: false,
      error: "Unknown error during identity swap",
      processingTimeMs,
    };
  } finally {
    for (const id of uploadedIds) {
      try {
        await replicate.files.delete(id);
      } catch (err) {
        // Never fail the request over cleanup, but a real photo may remain
        // on Replicate — log loudly for follow-up.
        console.error(
          `[FaceIntoScene] PRIVACY: failed to delete temporary Replicate file ${id}:`,
          err
        );
      }
    }
  }
}

// Version-pinned via env to escape the public "owner/model" shared-pool routing,
// which put every upscale on a community GPU whose VRAM other users' jobs had
// already consumed — the source of the Oct 2026 `CUDA out of memory` failures.
// An unversioned name silently uses the shared pool; set REPLICATE_UPSCALE_MODEL
// to a pinned "owner/model:version" (or a private Deployment) for the print path.
const REAL_ESRGAN_MODEL =
  (process.env.REPLICATE_UPSCALE_MODEL as `${string}/${string}` | `${string}/${string}:${string}`) ||
  "nightmareai/real-esrgan";

/** Transient GPU failures that a fresh instance usually clears on retry. */
const TRANSIENT_UPSCALE_PATTERNS = [
  /CUDA out of memory/i,
  /out of memory/i,
  /Prediction interrupted/i,
  /please retry/i,
];

function isTransientUpscaleError(message: string): boolean {
  return TRANSIENT_UPSCALE_PATTERNS.some((p) => p.test(message));
}

export interface UpscaleResult {
  success: boolean;
  buffer?: Buffer;
  error?: string;
  processingTimeMs?: number;
}

/**
 * Upscale an accepted portrait ×4 with Real-ESRGAN so the delivered hi-res
 * is genuinely 4K-class (engines output ~1MP). Runs AFTER the acceptance
 * gate, so face_enhance stays OFF — GFPGAN would alter the face the
 * identity gate just approved.
 *
 * The temporary Replicate upload is always deleted before returning.
 */
export async function upscalePortraitBuffer(
  imageBuffer: Buffer,
  { attempts = Number(process.env.UPSCALE_ATTEMPTS) || 3 }: { attempts?: number } = {}
): Promise<UpscaleResult> {
  if (!replicate) {
    return {
      success: false,
      error: "Replicate API not configured (missing REPLICATE_API_TOKEN)",
    };
  }

  const startTime = Date.now();
  let uploadedId: string | null = null;
  try {
    type ReplicateFile = { id: string; urls: { get: string } };
    const file = (await replicate.files.create(
      new Blob([new Uint8Array(imageBuffer)], { type: "image/png" })
    )) as ReplicateFile;
    uploadedId = file.id;

    // Retry transient GPU failures (shared-pool OOM, interrupted predictions).
    // The upload above is reused across attempts — only the GPU run is retried,
    // each attempt a fresh instance that usually has the VRAM the last lacked.
    let output: unknown;
    let lastErr: Error | null = null;
    for (let attempt = 1; attempt <= Math.max(1, attempts); attempt++) {
      try {
        output = await replicate.run(REAL_ESRGAN_MODEL, {
          input: {
            image: file.urls.get,
            scale: 4,
            face_enhance: false,
          },
        });
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        if (attempt < attempts && isTransientUpscaleError(lastErr.message)) {
          const backoffMs = 1500 * attempt;
          console.warn(
            `[Upscale] Transient failure on attempt ${attempt}/${attempts} (${lastErr.message}); retrying in ${backoffMs}ms`
          );
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }
        throw lastErr;
      }
    }

    const imageUrl = extractUrlFromOutput(output);
    if (!imageUrl) {
      console.error("[Upscale] No output URL received:", output);
      return {
        success: false,
        error: "No image URL returned from upscaler",
        processingTimeMs: Date.now() - startTime,
      };
    }

    const res = await fetch(imageUrl, {
      headers: { "user-agent": "ImageCrafter/1.0" },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch upscaled image (HTTP ${res.status})`);
    }
    const upscaled = Buffer.from(await res.arrayBuffer());
    return {
      success: true,
      buffer: upscaled,
      processingTimeMs: Date.now() - startTime,
    };
  } catch (error) {
    console.error("[Upscale] Upscale failed:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown upscale error",
      processingTimeMs: Date.now() - startTime,
    };
  } finally {
    if (uploadedId) {
      try {
        await replicate.files.delete(uploadedId);
      } catch (err) {
        console.error(
          `[Upscale] PRIVACY: failed to delete temporary Replicate file ${uploadedId}:`,
          err
        );
      }
    }
  }
}

/**
 * Extract URL string from various Replicate output formats.
 */
function extractUrlFromOutput(output: unknown): string | undefined {
  if (typeof output === "string") {
    return output;
  }
  if (output instanceof URL) {
    return output.href;
  }
  if (Array.isArray(output) && output.length > 0) {
    return extractUrlFromOutput(output[0]);
  }
  if (output && typeof output === "object") {
    // Check for href property (URL-like objects)
    if ("href" in output && typeof (output as { href: unknown }).href === "string") {
      return (output as { href: string }).href;
    }
    // Check for url() method (FileOutput objects)
    if ("url" in output && typeof (output as { url: unknown }).url === "function") {
      const urlResult = (output as { url: () => string | URL }).url();
      return typeof urlResult === "string" ? urlResult : urlResult?.href;
    }
    // Try toString as last resort
    if (typeof output.toString === "function") {
      const str = output.toString();
      if (str.startsWith("http")) {
        return str;
      }
    }
  }
  return undefined;
}
