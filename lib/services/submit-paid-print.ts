import { prisma } from "@/lib/prisma";
import { logAnalyticsEvent } from "./analytics";
import { signPrintAsset } from "./file-storage";
import { createPrintFulfillmentOrder } from "./print-fulfillment";

export const SANDBOX_PRINT_HOLD = "submission_blocked_test_payment";

const retryableStatus = [
  { fulfillmentStatus: null },
  { fulfillmentStatus: { in: ["submission_blocked_missing_data", "submission_blocked_pending_upscale"] } },
];

export async function recordPrintSubmissionBlock(
  orderId: string,
  fulfillmentStatus: "submission_blocked_missing_data" | "submission_blocked_pending_upscale"
) {
  await prisma.order.updateMany({
    where: { id: orderId, status: "paid", fulfillmentOrderId: null, OR: retryableStatus },
    data: { fulfillmentStatus },
  });
}

export async function submitPaidPrint(params: Parameters<typeof createPrintFulfillmentOrder>[0]) {
  const assetUrl = await signPrintAsset(params.hiResImageUrl, params.portraitId).catch(() => null);
  if (!assetUrl) {
    await recordPrintSubmissionBlock(params.orderId, "submission_blocked_pending_upscale");
    throw new Error("Print artwork could not be prepared for the supplier");
  }

  const claim = await prisma.order.updateMany({
    where: {
      id: params.orderId,
      type: "print",
      status: "paid",
      fulfillmentOrderId: null,
      OR: retryableStatus,
      AND: [{ OR: [{ stripeSessionId: null }, { stripeSessionId: { not: { startsWith: "cs_test_" } } }] }],
    },
    data: { fulfillmentStatus: "submission_in_progress" },
  });

  if (!claim.count) return null;

  try {
    const result = await createPrintFulfillmentOrder({ ...params, hiResImageUrl: assetUrl });
    await prisma.$transaction([
      prisma.order.update({
        where: { id: params.orderId },
        data: {
          fulfillmentOrderId: result.fulfillmentOrderId,
          fulfillmentProvider: result.provider,
          fulfillmentStatus: result.fulfillmentStatus,
        },
      }),
      prisma.order.updateMany({
        where: { id: params.orderId, status: "paid" },
        data: { status: "fulfilled" },
      }),
    ]);
    return result;
  } catch (error) {
    // A provider may have accepted the order before we lost the response or
    // failed to save it. Reconcile by order reference before another submission.
    const blocked = await prisma.order.updateMany({
      where: {
        id: params.orderId,
        fulfillmentOrderId: null,
        fulfillmentStatus: "submission_in_progress",
      },
      data: { fulfillmentStatus: "submission_needs_reconciliation" },
    });
    if (blocked.count) {
      await logAnalyticsEvent({
        eventName: "print_fulfillment_failed",
        orderId: params.orderId,
        portraitId: params.portraitId,
        metadata: { reason: "submission_needs_reconciliation" },
      });
    }
    throw error;
  }
}
