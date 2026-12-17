import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { validateDownloadToken } from "@/lib/services/download-token";
import { signPortraitDownload } from "@/lib/services/file-storage";

const privateHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const paidStatuses = ["paid", "fulfilled"];

function problem(message: string, status: number) {
  return new NextResponse(message, { status, headers: privateHeaders });
}

// Legacy URLs, email scanners, and browser prefetches never spend a download.
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token");
  if (!token) return problem("Missing download token.", 400);

  const landing = new URL("/download", request.url);
  landing.searchParams.set("token", token);
  return NextResponse.redirect(landing, { status: 303, headers: privateHeaders });
}

export async function POST(request: NextRequest) {
  const token = (await request.formData().catch(() => null))?.get("token");
  if (typeof token !== "string" || !token) return problem("Missing download token.", 400);

  const validation = validateDownloadToken(token);
  if (!validation.valid || !validation.orderId) {
    return validation.error === "expired"
      ? problem("This download link has expired.", 410)
      : problem("Invalid or tampered download token.", 403);
  }

  const order = await prisma.order.findUnique({
    where: { id: validation.orderId },
    select: {
      id: true,
      type: true,
      status: true,
      downloadCount: true,
      maxDownloads: true,
      downloadExpiresAt: true,
      portrait: { select: { id: true, hiResImageUrl: true } },
    },
  });

  if (!order || order.type !== "digital") return problem("Download order not found.", 404);
  if (!paidStatuses.includes(order.status)) return problem("Order not paid.", 402);
  if (order.downloadExpiresAt && order.downloadExpiresAt <= new Date()) {
    return problem("This download link has expired.", 410);
  }
  if (order.downloadCount >= order.maxDownloads) return problem("Download limit reached.", 429);
  if (!order.portrait?.hiResImageUrl) return problem("Portrait file is unavailable.", 503);

  const url = await signPortraitDownload(order.portrait.hiResImageUrl, order.portrait.id).catch(() => null);
  if (!url) return problem("Portrait file is temporarily unavailable.", 503);

  const claim = await prisma.order.updateMany({
    where: {
      id: order.id,
      type: "digital",
      status: { in: paidStatuses },
      maxDownloads: order.maxDownloads,
      downloadCount: { lt: order.maxDownloads },
      OR: [{ downloadExpiresAt: null }, { downloadExpiresAt: { gt: new Date() } }],
      portrait: { hiResImageUrl: order.portrait.hiResImageUrl },
    },
    data: { downloadCount: { increment: 1 } },
  });

  if (!claim.count) return problem("This download is no longer available. Reopen your order link.", 409);
  return NextResponse.redirect(url, { status: 303, headers: privateHeaders });
}
