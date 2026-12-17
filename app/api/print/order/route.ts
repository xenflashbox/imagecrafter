/**
 * POST /api/print/order
 *
 * Internal route: manually triggers print order creation for an existing
 * paid print Order. Used for:
 *  - Admin re-submission after a failed fulfillment call
 *  - Manual retry from the dashboard
 *
 * Normally fulfillment is called automatically from the Stripe webhook.
 * This endpoint exists for operational resilience.
 *
 * Auth: requires the order owner’s Clerk session.
 */

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";
import { SANDBOX_PRINT_HOLD, submitPaidPrint } from "@/lib/services/submit-paid-print";
import { ensurePortraitUpscaled } from "@/lib/services/portrait-fulfillment";

export async function POST(request: NextRequest) {
  // Auth required — only authenticated users can manually trigger
  const { userId } = await auth();
  if (!userId) {
    return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
  }

  let body: { orderId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const { orderId } = body;
  if (!orderId) {
    return NextResponse.json({ success: false, error: "orderId is required" }, { status: 400 });
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      type: true,
      status: true,
      userId: true,
      printProductSku: true,
      printFrame: true,
      printFormat: true,
      fulfillmentOrderId: true,
      fulfillmentStatus: true,
      stripeSessionId: true,
      email: true,
      shippingName: true,
      shippingLine1: true,
      shippingLine2: true,
      shippingCity: true,
      shippingState: true,
      shippingZip: true,
      shippingCountry: true,
      portrait: {
        select: { hiResImageUrl: true, id: true },
      },
    },
  });

  if (!order) {
    return NextResponse.json({ success: false, error: "Order not found" }, { status: 404 });
  }

  // Users can only retry their own orders
  if (order.userId !== userId) {
    return NextResponse.json({ success: false, error: "Not authorized" }, { status: 403 });
  }

  if (order.type !== "print") {
    return NextResponse.json({ success: false, error: "Not a print order" }, { status: 422 });
  }

  if (order.fulfillmentStatus === SANDBOX_PRINT_HOLD || order.stripeSessionId?.startsWith("cs_test_")) {
    return NextResponse.json({ success: false, error: "Test payments cannot submit print orders" }, { status: 409 });
  }

  if (order.status !== "paid" && order.status !== "fulfilled") {
    return NextResponse.json(
      { success: false, error: "Order must be paid before print fulfillment submission" },
      { status: 422 }
    );
  }

  if (order.fulfillmentOrderId) {
    return NextResponse.json(
      { success: false, error: `Print fulfillment order already exists: ${order.fulfillmentOrderId}` },
      { status: 409 }
    );
  }

  if (!order.portrait?.hiResImageUrl) {
    return NextResponse.json({ success: false, error: "Portrait hi-res image not found" }, { status: 422 });
  }

  if (!order.shippingLine1 || !order.shippingCity || !order.shippingZip || !order.shippingCountry) {
    return NextResponse.json({ success: false, error: "Shipping address incomplete" }, { status: 422 });
  }

  // Prints require the ×4 upscaled hi-res. Ensure it before submitting — this
  // also recovers orders left in "submission_blocked_pending_upscale" when the
  // post-purchase upscale failed. Idempotent: a no-op if already upscaled.
  const upscaleResult = await ensurePortraitUpscaled(order.portrait.id);
  if (!upscaleResult.success || !upscaleResult.upscaled || !upscaleResult.hiResImageUrl) {
    return NextResponse.json(
      {
        success: false,
        error: `Hi-res upscale not ready — cannot submit a print-grade order (${upscaleResult.error || "upscale pending"})`,
      },
      { status: 422 }
    );
  }

  const result = await submitPaidPrint({
    orderId: order.id,
    portraitId: order.portrait.id,
    hiResImageUrl: upscaleResult.hiResImageUrl,
    sku: order.printProductSku || "ART-8x10",
    frame: order.printFrame || undefined,
    wrap: undefined,
    recipient: {
      name: order.shippingName || "Customer",
      email: order.email,
      line1: order.shippingLine1,
      line2: order.shippingLine2 || undefined,
      city: order.shippingCity,
      state: order.shippingState || undefined,
      zip: order.shippingZip,
      country: order.shippingCountry,
    },
  });

  if (!result) {
    return NextResponse.json(
      { success: false, error: "Print submission is already in progress or requires reconciliation" },
      { status: 409 }
    );
  }

  return NextResponse.json({ success: true, ...result });
}
