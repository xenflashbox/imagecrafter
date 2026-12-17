/**
 * Portrait File Storage Service
 *
 * Handles photo uploads for Portrait Studio using R2.
 * Separate from the existing image-generation R2 logic —
 * portraits use the path portraits/ within the same bucket.
 */

import { r2Client, isR2Available } from "@/lib/r2";
import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "crypto";
import { isPortraitHiResKey, portraitStorageReference, resolvePortraitStorageReference } from "./portrait-storage-reference";

const BUCKET_NAME = process.env.R2_BUCKET || "imagecrafter-prod";
const PUBLIC_URL = process.env.R2_PUBLIC_URL || "";

const PRIVATE_BUCKET = process.env.R2_HIRES_BUCKET;
const PRIVATE_ACCESS_KEY = process.env.R2_HIRES_ACCESS_KEY_ID;
const PRIVATE_SECRET_KEY = process.env.R2_HIRES_SECRET_ACCESS_KEY;
const privateR2Client = PRIVATE_BUCKET && PRIVATE_BUCKET !== BUCKET_NAME &&
  PRIVATE_ACCESS_KEY && PRIVATE_SECRET_KEY && process.env.R2_ENDPOINT
  ? new S3Client({
      region: "auto",
      endpoint: process.env.R2_ENDPOINT,
      credentials: { accessKeyId: PRIVATE_ACCESS_KEY, secretAccessKey: PRIVATE_SECRET_KEY },
    })
  : null;

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
// Photos reach R2 by a presigned PUT straight from the browser, so Vercel's
// ~4.5MB function payload cap never applies to them. This is the product cap.
const MAX_SIZE_MB = parseInt(process.env.PORTRAIT_MAX_UPLOAD_SIZE_MB || "25");
const MAX_SIZE_BYTES = MAX_SIZE_MB * 1024 * 1024;

const UPLOAD_URL_TTL_SECONDS = 300;

export interface UploadPortraitResult {
  success: boolean;
  url?: string;
  key?: string;
  error?: string;
}

export interface ValidatePhotoResult {
  valid: boolean;
  error?: string;
  contentType?: string;
}

/**
 * Validate type and size without needing the bytes, so the same rules apply
 * before a presigned upload is issued and again after it lands.
 */
export function validatePhotoMeta(
  contentType: string,
  fileSizeBytes: number,
  maxBytes: number = MAX_SIZE_BYTES
): ValidatePhotoResult {
  if (!ALLOWED_TYPES.includes(contentType)) {
    return {
      valid: false,
      error: `Unsupported file type. Please upload a JPEG, PNG, or WebP image.`,
    };
  }

  if (fileSizeBytes > maxBytes) {
    return {
      valid: false,
      error: `File too large. Maximum size is ${Math.floor(maxBytes / 1024 / 1024)}MB.`,
    };
  }

  if (fileSizeBytes <= 0) {
    return { valid: false, error: "Empty file received." };
  }

  return { valid: true, contentType };
}

/** R2 key a portrait's source photo must live at. */
export function portraitSourceKey(
  sessionOrUserId: string,
  portraitId: string,
  contentType: string
): string {
  const ext =
    contentType === "image/webp" ? "webp" : contentType === "image/png" ? "png" : "jpg";
  return `portraits/uploads/${sessionOrUserId}/${portraitId}.${ext}`;
}

export interface PortraitUploadTicket {
  success: boolean;
  uploadUrl?: string;
  key?: string;
  publicUrl?: string;
  error?: string;
}

/**
 * Issue a short-lived presigned PUT so the browser can send the photo straight
 * to R2. Nothing about the photo passes through a Vercel function, so the
 * platform's ~4.5MB request-body cap never applies.
 *
 * The signature is bound to one exact key and content type. Size cannot be
 * signed reliably across clients, so it is enforced on confirmation instead —
 * the Portrait row is only created after the stored object is inspected.
 */
export async function createPortraitUploadTicket(
  contentType: string,
  sessionOrUserId: string,
  portraitId: string
): Promise<PortraitUploadTicket> {
  if (!isR2Available() || !r2Client) {
    return { success: false, error: "Storage is not configured" };
  }

  const key = portraitSourceKey(sessionOrUserId, portraitId, contentType);

  try {
    const uploadUrl = await getSignedUrl(
      r2Client,
      new PutObjectCommand({
        Bucket: BUCKET_NAME,
        Key: key,
        ContentType: contentType,
        CacheControl: "private, max-age=0",
      }),
      { expiresIn: UPLOAD_URL_TTL_SECONDS }
    );

    return { success: true, uploadUrl, key, publicUrl: `${PUBLIC_URL}/${key}` };
  } catch (error) {
    console.error("[PortraitStorage] Presign error:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Could not prepare upload",
    };
  }
}

export interface StoredObjectInfo {
  exists: boolean;
  sizeBytes?: number;
  contentType?: string;
}

/** Inspect what actually landed in R2, so confirmation trusts the bucket, not the client. */
export async function inspectStoredObject(key: string): Promise<StoredObjectInfo> {
  if (!isR2Available() || !r2Client) return { exists: false };

  try {
    const head = await r2Client.send(
      new HeadObjectCommand({ Bucket: BUCKET_NAME, Key: key })
    );
    return {
      exists: true,
      sizeBytes: head.ContentLength,
      contentType: head.ContentType,
    };
  } catch {
    return { exists: false };
  }
}

/** Remove an object that failed confirmation, so rejects leave nothing behind. */
export async function discardStoredObject(key: string): Promise<void> {
  if (!isR2Available() || !r2Client) return;
  try {
    await r2Client.send(new DeleteObjectCommand({ Bucket: BUCKET_NAME, Key: key }));
  } catch (error) {
    console.error("[PortraitStorage] Discard failed for", key, error);
  }
}

/**
 * Upload a portrait source photo to R2.
 * Path: portraits/uploads/{sessionOrUserId}/{portraitId}.{ext}
 */
export async function uploadPortraitSource(
  buffer: Buffer,
  contentType: string,
  sessionOrUserId: string,
  portraitId: string
): Promise<UploadPortraitResult> {
  if (!isR2Available() || !r2Client) {
    return { success: false, error: "Storage is not configured" };
  }

  const ext = contentType === "image/webp" ? "webp" : contentType === "image/png" ? "png" : "jpg";
  const key = `portraits/uploads/${sessionOrUserId}/${portraitId}.${ext}`;

  try {
    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      CacheControl: "private, max-age=0",
      Metadata: { portraitId, type: "source" },
    });

    await r2Client.send(command);

    return {
      success: true,
      url: `${PUBLIC_URL}/${key}`,
      key,
    };
  } catch (error) {
    console.error("[PortraitStorage] Upload error:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Upload failed",
    };
  }
}

/**
 * Upload a generated portrait preview (watermarked) to R2.
 * Path: portraits/previews/{portraitId}-v{version}-preview.png
 *
 * Uses versioned filenames to bust browser cache on regeneration.
 */
export async function uploadPortraitPreview(
  buffer: Buffer,
  portraitId: string,
  version: number = 1
): Promise<UploadPortraitResult> {
  if (!isR2Available() || !r2Client) {
    return { success: false, error: "Storage is not configured" };
  }

  // Include version in filename to bust cache on regeneration
  const key = `portraits/previews/${portraitId}-v${version}-preview.png`;

  try {
    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
      Body: buffer,
      ContentType: "image/png",
      // Shorter cache since we use versioned URLs now
      CacheControl: "public, max-age=86400",
      Metadata: { portraitId, type: "preview", version: String(version) },
    });

    await r2Client.send(command);

    return {
      success: true,
      url: `${PUBLIC_URL}/${key}`,
      key,
    };
  } catch (error) {
    console.error("[PortraitStorage] Preview upload error:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Preview upload failed",
    };
  }
}

function resolveHiResObject(reference: string, portraitId: string) {
  const object = resolvePortraitStorageReference(reference, {
    publicUrl: PUBLIC_URL,
    publicBucket: BUCKET_NAME,
    privateBucket: PRIVATE_BUCKET,
  });
  if (!object || !isPortraitHiResKey(object.key, portraitId)) return null;

  const client = object.private ? privateR2Client : r2Client;
  if (!client) return null;
  return { client, Bucket: object.bucket, Key: object.key };
}

export async function readPortraitHiRes(reference: string, portraitId: string) {
  const object = resolveHiResObject(reference, portraitId);
  if (!object) return null;
  const { client, ...params } = object;
  const result = await client.send(new GetObjectCommand(params));
  return result.Body ? Buffer.from(await result.Body.transformToByteArray()) : null;
}

export async function signPortraitDownload(reference: string, portraitId: string) {
  const object = resolveHiResObject(reference, portraitId);
  if (!object) return null;
  const { client, ...params } = object;

  await client.send(new HeadObjectCommand(params));
  return getSignedUrl(client, new GetObjectCommand({
    ...params,
    ResponseContentType: "image/png",
    ResponseContentDisposition: 'attachment; filename="imagecrafter-portrait.png"',
    ResponseCacheControl: "private, no-store",
  }), { expiresIn: 90 });
}

export async function signPrintAsset(reference: string, portraitId: string) {
  const object = resolveHiResObject(reference, portraitId);
  if (!object) return null;
  const { client, ...params } = object;

  await client.send(new HeadObjectCommand(params));
  // Providers can fetch asynchronously, so use the R2 maximum for a paid print.
  return getSignedUrl(client, new GetObjectCommand(params), { expiresIn: 7 * 86400 });
}

/**
 * Upload the purchased hi-res portrait (no watermark) to R2.
 * Use an opaque filename so the public preview does not reveal the hi-res path.
 */
export async function uploadPortraitHiRes(
  buffer: Buffer,
  portraitId: string,
  version: number = 1
): Promise<UploadPortraitResult> {
  const bucket = PRIVATE_BUCKET || BUCKET_NAME;
  const client = PRIVATE_BUCKET ? privateR2Client : r2Client;
  if (!client || (!PRIVATE_BUCKET && !PUBLIC_URL)) {
    return { success: false, error: "Hi-res storage is not configured" };
  }

  // Include version in filename for consistency with preview
  const key = `portraits/hires/${portraitId}-v${version}-${randomUUID()}-hires.png`;

  try {
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: "image/png",
      CacheControl: "private, max-age=0",
      Metadata: { portraitId, type: "hires" },
    });

    await client.send(command);

    return {
      success: true,
      url: PRIVATE_BUCKET ? portraitStorageReference(bucket, key) : `${PUBLIC_URL}/${key}`,
      key,
    };
  } catch (error) {
    console.error("[PortraitStorage] Hi-res upload error:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Hi-res upload failed",
    };
  }
}

/** Generate a new portrait ID */
export function generatePortraitId(): string {
  return randomUUID().replace(/-/g, "");
}
