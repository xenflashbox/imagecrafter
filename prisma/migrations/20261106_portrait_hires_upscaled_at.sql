-- Post-purchase upscale: track whether a portrait's hi-res has been upscaled ×4.
--
-- The free-preview path now stores the clean native model output as the hi-res
-- SOURCE (hiResImageUrl) and does NOT upscale. Digital delivers that ~1MP image
-- as-is. A PRINT purchase runs the ×4 Replicate upscale after payment and
-- replaces hiResImageUrl in place. hiResUpscaledAt is NULL for a native-source
-- hi-res (digital-grade) and set once the print-grade ×4 image is stored. It
-- also makes the post-purchase upscale idempotent across Stripe webhook replays.
--
-- NOTE: already applied to prod imagecrafter schema on 2026-11-07. This file is
-- the committed record of that change (ADD COLUMN IF NOT EXISTS makes it safe to
-- re-run). Apply against the imagecrafter schema's Portrait table.

ALTER TABLE imagecrafter."ic_Portrait"
  ADD COLUMN IF NOT EXISTS "hiResUpscaledAt" TIMESTAMP(3);

-- Existing purchased rows were upscaled under the OLD (pre-purchase) pipeline,
-- so their stored hiResImageUrl is already the ×4 delivery image. Backfill them
-- as upscaled so the new post-purchase job treats them as done and never
-- re-upscales an already-delivered portrait.
UPDATE imagecrafter."ic_Portrait"
  SET "hiResUpscaledAt" = COALESCE("updatedAt", "createdAt")
  WHERE "status" = 'purchased'
    AND "hiResImageUrl" IS NOT NULL
    AND "hiResUpscaledAt" IS NULL;
