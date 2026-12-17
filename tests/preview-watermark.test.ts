import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { applyWatermark } from "../lib/services/watermark";

test("preview watermark is visible without obscuring the artwork", async () => {
  const input = await sharp({
    create: { width: 768, height: 1280, channels: 3, background: "#303030" },
  }).png().toBuffer();
  const preview = await applyWatermark(input);
  assert.equal(preview.success, true);
  assert(preview.buffer);
  const { data, info } = await sharp(preview.buffer).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.height, 1024);
  let markedPixels = 0;
  let unchangedPixels = 0;
  for (let offset = 0; offset < data.length; offset += info.channels) {
    if (data[offset] > 52) markedPixels += 1;
    if (data[offset] === 48) unchangedPixels += 1;
  }
  assert(markedPixels > 500, "The overlay must visibly mark the preview");
  assert(unchangedPixels > info.width * info.height * 0.9, "The overlay must leave most of the art unobscured");
});
