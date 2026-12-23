/**
 * PAINTERLY PETS — iterate on the pet swap prompt against fixed stand-ins.
 *
 * The natural pet styles (Oil on Canvas, Watercolor) shipped the source photo
 * on a painted backdrop. The stand-in is one variable and the swap prompt is
 * the other, so this holds the stand-in still: analysis and stand-in are
 * rendered once per subject x style and cached on disk, and every later run
 * re-rolls only the swap through the as-built swapFaceIntoScene.
 *
 * Usage:
 *   npx tsx scripts/smoke/painterly-pets.ts <label> <photo,photo,...> [style,style,...]
 *
 * Templates come from scripts/smoke/output/painterly/templates.json (a
 * read-only copy of the production StyleVariant rows) — this script never
 * opens a database. Real spend per new cell: 1 vision call + 1 stand-in the
 * first time, then 1 swap per label.
 */

import fs from "node:fs";
import path from "node:path";

// Nothing here reads or writes a database; an unreachable URL makes that a
// guarantee rather than a claim, since the vault would otherwise supply
// production's.
process.env.DATABASE_URL = "postgresql://unused:unused@127.0.0.1:1/unused";
process.env.ENABLE_FACE_PRESERVATION = "true";

import { loadVaultEnv } from "../_env";
import { fail } from "./_shared";

loadVaultEnv();

const ROOT = path.resolve(__dirname, "../..");
const OUT_DIR = path.join(ROOT, "scripts/smoke/output/painterly");
const [label, photosArg, stylesArg] = process.argv.slice(2);
if (!label || !photosArg) {
  fail("usage: painterly-pets.ts <label> <photo,photo,...> [style,style,...]");
}
const PHOTOS = photosArg.split(",");
const STYLES = (stylesArg || "oil-painting,watercolor").split(",");

type Template = {
  slug: string;
  promptTemplate: string;
  styleModifiers: Record<string, string>;
};

function dataUri(file: string): string {
  const mime = /\.jpe?g$/i.test(file) ? "image/jpeg" : "image/png";
  return `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
}

async function download(url: string, file: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) fail(`could not save ${file}: HTTP ${res.status}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

async function main(): Promise<void> {
  const { buildStandInDescriptor, buildStandInScenePrompt, generateStandInScene } =
    await import("../../lib/services/portrait-generation");
  const { isFacePreservationAvailable, swapFaceIntoScene } = await import(
    "../../lib/services/replicate-portrait"
  );
  const { analyzePortraitPhoto } = await import("../../lib/services/portrait-analysis");
  const { petCompositionForStyle } = await import(
    "../../lib/services/pet-style-composition"
  );

  if (!isFacePreservationAvailable()) fail("REPLICATE_API_TOKEN missing from the vault");

  const templatesPath = path.join(OUT_DIR, "templates.json");
  if (!fs.existsSync(templatesPath)) fail(`missing ${templatesPath}`);
  const templates: Template[] = JSON.parse(fs.readFileSync(templatesPath, "utf8"));

  for (const dir of ["analysis", "standins", label]) {
    fs.mkdirSync(path.join(OUT_DIR, dir), { recursive: true });
  }

  const cells = PHOTOS.flatMap((photo) => STYLES.map((style) => ({ photo, style })));
  // One cell at a time: Replicate allows a burst of 1 prediction while the
  // account is under $5, and a 429 here would end the run.
  for (const { photo, style } of cells) {
    {
      const subject = path.basename(photo).replace(/\.[^.]+$/, "");
      const tag = `${subject}--${style}`;
      const t0 = Date.now();
      const photoUri = dataUri(photo);

      const analysisPath = path.join(OUT_DIR, "analysis", `${subject}.json`);
      if (!fs.existsSync(analysisPath)) {
        const live = await analyzePortraitPhoto(photoUri);
        if (!live.success || !live.analysis) fail(`analysis failed for ${subject}: ${live.error}`);
        fs.writeFileSync(analysisPath, JSON.stringify(live.analysis, null, 2));
      }
      const analysis = JSON.parse(fs.readFileSync(analysisPath, "utf8"));
      if (analysis.subjectType !== "pet") fail(`${subject} was not classified as a pet`);

      const standInPath = path.join(OUT_DIR, "standins", `${tag}.png`);
      if (!fs.existsSync(standInPath)) {
        const template = templates.find((t) => t.slug === style);
        if (!template) fail(`no template for style "${style}"`);
        const scenePrompt = buildStandInScenePrompt(
          template.promptTemplate,
          buildStandInDescriptor(analysis),
          template.styleModifiers,
          analysis,
          undefined,
          style
        );
        const scene = await generateStandInScene(scenePrompt, style);
        if ("error" in scene) fail(`stand-in failed for ${tag}: ${scene.error}`);
        await download(scene.sceneUrl, standInPath);
      }

      const swap = await swapFaceIntoScene({
        photoUrl: photoUri,
        sceneUrl: dataUri(standInPath),
        subjectKind: "pet",
        petComposition: petCompositionForStyle("pet", style),
      });
      if (!swap.success || !swap.imageUrl) fail(`swap failed for ${tag}: ${swap.error}`);
      const finalPath = path.join(OUT_DIR, label, `${tag}.png`);
      await download(swap.imageUrl, finalPath);
      console.log(`✓ ${tag} (${((Date.now() - t0) / 1000).toFixed(0)}s) → ${finalPath}`);
    }
  }
}

main().catch((err) => fail(err instanceof Error ? err.stack || err.message : String(err)));
