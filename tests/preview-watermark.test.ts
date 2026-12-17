import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { applyWatermark } from "../lib/services/watermark";

for (const shade of [48, 246]) {
  test(`preview watermark is visible on shade ${shade} without obscuring the artwork`, async () => {
    const input = await sharp({
      create: { width: 768, height: 1280, channels: 3, background: { r: shade, g: shade, b: shade } },
    }).png().toBuffer();
    const preview = await applyWatermark(input);
    assert.equal(preview.success, true);
    assert(preview.buffer);
    const { data, info } = await sharp(preview.buffer).raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.height, 1024);
    let markedPixels = 0;
    let unchangedPixels = 0;
    for (let offset = 0; offset < data.length; offset += info.channels) {
      if (Math.abs(data[offset] - shade) > 8) markedPixels += 1;
      if (data[offset] === shade) unchangedPixels += 1;
    }
    assert(markedPixels > 500, "The overlay must visibly mark the preview");
    assert(unchangedPixels > info.width * info.height * 0.9, "The overlay must leave most of the art unobscured");
  });
}
