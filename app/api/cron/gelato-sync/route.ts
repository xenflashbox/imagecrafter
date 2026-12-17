import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { probeGelatoOrderAccess } from "@/lib/services/print-fulfillment";
import { reconcileGelatoOrders } from "@/lib/services/reconcile-gelato-orders";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Cron authentication unavailable" }, { status: 503 });
  }

  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(request.headers.get("authorization") || "");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (request.nextUrl.searchParams.get("probe") === "1") {
    const probe = await probeGelatoOrderAccess();
    return NextResponse.json(probe, { status: probe.connected ? 200 : 503 });
  }

  const report = await reconcileGelatoOrders();
  return NextResponse.json(report);
}
