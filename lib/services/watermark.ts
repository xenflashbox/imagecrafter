/**
 * Portrait Watermarking Service
 *
 * Applies a subtle text watermark to preview images using Sharp.
 * Preview images are capped at 1024px; purchased hi-res are full resolution.
 *
 * Runs server-side only. Never called from client code.
 */

const PREVIEW_MAX_PX = parseInt(process.env.PORTRAIT_PREVIEW_MAX_RESOLUTION || "1024");
const WATERMARK_OPACITY = parseFloat(process.env.PORTRAIT_WATERMARK_OPACITY || "0.15");

// Fixed letter outlines keep the brand legible in runtimes with no system fonts.
const WATERMARK_LABEL = "IMAGECRAFTER";
const WATERMARK_GLYPHS: Record<string, string> = {
  A: "M0 8 L2.5 0 L5 8 M1 5 H4",
  C: "M5 1 L4 0 H1 L0 1 V7 L1 8 H4 L5 7",
  E: "M5 0 H0 V8 H5 M0 4 H4",
  F: "M5 0 H0 V8 M0 4 H4",
  G: "M5 1 L4 0 H1 L0 1 V7 L1 8 H5 V4 H3",
  I: "M0 0 H5 M2.5 0 V8 M0 8 H5",
  M: "M0 8 V0 L2.5 4 L5 0 V8",
  R: "M0 8 V0 H4 L5 1 V3 L4 4 H0 M2.5 4 L5 8",
  T: "M0 0 H5 M2.5 0 V8",
};
const WATERMARK_OUTLINE = Array.from(WATERMARK_LABEL, (letter, index) =>
  `<path d="${WATERMARK_GLYPHS[letter]}" transform="translate(${index * 7} 0)"/>`
).join("");

export interface WatermarkResult {
  success: boolean;
  buffer?: Buffer;
  error?: string;
}

/**
 * Apply a watermark to a portrait preview image.
 *
 * Strategy:
 * 1. Resize to max PREVIEW_MAX_PX (maintains aspect ratio)
 * 2. Overlay diagonal "ImageCrafter" text repeating across the image
 * 3. Return the processed buffer
 */
export async function applyWatermark(
  imageBuffer: Buffer
): Promise<WatermarkResult> {
  try {
    const sharp = (await import("sharp")).default;

    // Resize to preview resolution (downscale only)
    const resized = await sharp(imageBuffer)
      .resize(PREVIEW_MAX_PX, PREVIEW_MAX_PX, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .toBuffer();

    // Get resized dimensions
    const resizedMeta = await sharp(resized).metadata();
    const rw = resizedMeta.width || PREVIEW_MAX_PX;
    const rh = resizedMeta.height || PREVIEW_MAX_PX;

    const scale = Math.max(0.5, rw / 430);
    const column = Math.max(1, Math.round(rw / 3));
    const row = Math.max(1, Math.round(rh / 4));
    const tiles: string[] = [];
    for (let y = -row; y < rh + row; y += row) {
      const offset = y % (row * 2) === 0 ? 0 : column / 2;
      for (let x = -column; x < rw + column; x += column) {
        tiles.push(
          `<g transform="translate(${x + offset} ${y}) rotate(-35) scale(${scale})">${WATERMARK_OUTLINE}</g>`
        );
      }
    }

    const watermarkSvg = Buffer.from(`
      <svg xmlns="http://www.w3.org/2000/svg" width="${rw}" height="${rh}">
        <defs><g id="marks">${tiles.join("")}</g></defs>
        <g fill="none" stroke-linecap="round" stroke-linejoin="round">
          <use href="#marks" stroke="#211b18" stroke-width="2.65" opacity="${WATERMARK_OPACITY}"/>
          <use href="#marks" stroke="white" stroke-width="1.15" opacity="${WATERMARK_OPACITY}"/>
        </g>
      </svg>
    `);

    // Composite watermark over resized image
    const watermarked = await sharp(resized)
      .composite([
        {
          input: watermarkSvg,
          blend: "over",
        },
      ])
      .png({ quality: 90 })
      .toBuffer();

    return { success: true, buffer: watermarked };
  } catch (error) {
    console.error("[Watermark] Error applying watermark:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Watermark failed",
    };
  }
}

/**
 * Resize an image buffer to hi-res without watermark.
 * Used for purchased downloads.
 */
export async function prepareHiResImage(
  imageBuffer: Buffer,
  targetPx?: number
): Promise<WatermarkResult> {
  const maxPx = targetPx || parseInt(process.env.PORTRAIT_HIRES_RESOLUTION || "4096");

  try {
    const sharp = (await import("sharp")).default;

    const hiRes = await sharp(imageBuffer)
      .resize(maxPx, maxPx, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .png({ quality: 95 })
      .toBuffer();

    return { success: true, buffer: hiRes };
  } catch (error) {
    console.error("[Watermark] Hi-res prep error:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Hi-res preparation failed",
    };
  }
}
