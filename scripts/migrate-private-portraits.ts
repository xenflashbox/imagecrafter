/**
 * Inventory legacy artwork by default. In --apply mode, copy and verify a
 * bounded batch after the private bucket is active in production.
 * Existing public objects, previews, and download entitlements stay in place.
 */
import { parseArgs } from "node:util";
import { createHash } from "node:crypto";
import { loadVaultEnv } from "./_env";
import { isPortraitHiResKey, resolvePortraitStorageReference } from "../lib/services/portrait-storage-reference";

const stableStatuses = ["preview", "purchased", "failed"];

async function main() {
  const { values } = parseArgs({
    options: {
      apply: { type: "boolean", default: false },
      "env-ready": { type: "boolean", default: false },
      limit: { type: "string", default: "10" },
    },
  });
  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error("--limit must be an integer from 1 to 100");
  }

  if (!values["env-ready"]) loadVaultEnv();
  if (!process.env.DATABASE_URL) throw new Error("Database connection is required");
  const config = {
    publicUrl: process.env.R2_PUBLIC_URL || "",
    publicBucket: process.env.R2_BUCKET || "imagecrafter-prod",
    privateBucket: process.env.R2_HIRES_BUCKET,
  };
  if (!config.publicUrl) throw new Error("Public storage URL is required for inventory");

  if (values.apply && (!config.privateBucket || config.privateBucket === config.publicBucket ||
    !process.env.R2_HIRES_ACCESS_KEY_ID || !process.env.R2_HIRES_SECRET_ACCESS_KEY)) {
    throw new Error("A separate private bucket and private credentials are required");
  }

  const { prisma } = await import("../lib/prisma");
  try {
    const candidates = await prisma.portrait.findMany({
      where: { hiResImageUrl: { not: null } },
      select: { id: true, hiResImageUrl: true, status: true, updatedAt: true },
      orderBy: { id: "asc" },
    });
    const counts = { eligible: 0, inProgress: 0, invalidKey: 0, unknownStorage: 0, alreadyPrivate: 0, migrated: 0, changed: 0, failed: 0 };
    const storage = values.apply ? await import("../lib/services/file-storage") : null;

    for (const portrait of candidates) {
      const reference = portrait.hiResImageUrl!;
      const object = resolvePortraitStorageReference(reference, config);
      if (!object) {
        counts.unknownStorage++;
        continue;
      }
      if (!isPortraitHiResKey(object.key, portrait.id)) {
        counts.invalidKey++;
        continue;
      }
      if (object.private) {
        counts.alreadyPrivate++;
        continue;
      }
      if (!stableStatuses.includes(portrait.status)) {
        counts.inProgress++;
        continue;
      }
      counts.eligible++;
      if (!storage || counts.eligible > limit) continue;

      try {
        const source = await storage.readPortraitHiRes(reference, portrait.id);
        if (!source?.length) throw new Error("Source artwork is empty");
        const version = Number(object.key.slice(`portraits/hires/${portrait.id}-v`.length).match(/^\d+/)?.[0]);
        const uploaded = await storage.uploadPortraitHiRes(source, portrait.id, version);
        if (!uploaded.success || !uploaded.url) throw new Error("Private upload failed");

        const migrated = resolvePortraitStorageReference(uploaded.url, config);
        if (!migrated?.private) throw new Error("Destination is not private");
        const signedUrl = await storage.signPortraitDownload(uploaded.url, portrait.id);
        if (!signedUrl) throw new Error("Destination could not be signed");
        const anonymousUrl = new URL(signedUrl);
        anonymousUrl.search = "";
        const range = { Range: "bytes=0-0" };
        const anonymous = await fetch(anonymousUrl, {
          headers: range, redirect: "error", signal: AbortSignal.timeout(10000),
        });
        await anonymous.body?.cancel();
        // R2 rejects an unsigned request with 400 InvalidArgument (Authorization),
        // where S3 would answer 403. Any client error is a denial.
        if (anonymous.status < 400 || anonymous.status > 499) throw new Error("Destination did not deny anonymous access");

        const attachment = await fetch(signedUrl, { redirect: "error", signal: AbortSignal.timeout(15000) });
        if (!attachment.ok || !attachment.headers.get("content-disposition")?.startsWith("attachment")) {
          await attachment.body?.cancel();
          throw new Error("Signed download failed");
        }
        const copy = Buffer.from(await attachment.arrayBuffer());
        if (copy.length !== source.length ||
          !createHash("sha256").update(copy).digest().equals(createHash("sha256").update(source).digest())) {
          throw new Error("Destination checksum mismatch");
        }

        // A generation or fulfillment update can replace the source while R2
        // is copying. Advance only a row that still represents this snapshot.
        const result = await prisma.portrait.updateMany({
          where: { id: portrait.id, hiResImageUrl: reference, updatedAt: portrait.updatedAt, status: portrait.status },
          data: { hiResImageUrl: uploaded.url },
        });
        if (result.count) counts.migrated++;
        else counts.changed++;
      } catch {
        counts.failed++;
      }
    }

    console.log(JSON.stringify({ mode: values.apply ? "apply" : "inventory", ...counts }));
    if (counts.failed) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  // Provider and database errors can contain signed URLs or connection details.
  console.error("Private portrait migration could not run", error instanceof Error ? error.name : "UnknownError");
  process.exitCode = 1;
});
