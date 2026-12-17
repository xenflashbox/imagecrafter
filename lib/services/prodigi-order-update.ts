import { prisma } from "@/lib/prisma";
import { extractTracking, type ProdigiShipment } from "./print-fulfillment";
import { logAnalyticsEvent } from "./analytics";
import { sendShippingUpdateEmail } from "./email-notification";

export async function applyProdigiOrderUpdate(
  order: { id: string; portraitId: string; email: string; name: string | null },
  fulfillmentOrderId: string,
  stage: string,
  shipments: ProdigiShipment[],
) {
  const providerOrder = {
    id: order.id,
    type: "print",
    fulfillmentOrderId,
    OR: [{ fulfillmentProvider: "prodigi" }, { fulfillmentProvider: null }],
  };

  if (stage === "Complete") {
    const { trackingNumber, trackingUrl, carrier } = extractTracking(
      shipments
    );

    const trackingRecorded = await prisma.$transaction(async (tx) => {
      await tx.order.updateMany({
        where: { ...providerOrder, status: { in: ["paid", "fulfilled"] } },
        data: { fulfillmentProvider: "prodigi", fulfillmentStatus: "Complete", status: "shipped" },
      });

      if (!trackingNumber) return false;
      const recorded = await tx.order.updateMany({
        where: {
          ...providerOrder,
          status: "shipped",
          trackingNumber: null,
        },
        data: { trackingNumber, trackingUrl },
      });
      if (!recorded.count && trackingUrl) {
        await tx.order.updateMany({
          where: { ...providerOrder, status: "shipped", trackingNumber, trackingUrl: null },
          data: { trackingUrl },
        });
      }
      return recorded.count > 0;
    });

    if (trackingRecorded && trackingNumber && order.email) {
      try {
        await sendShippingUpdateEmail({
          to: order.email,
          name: order.name || undefined,
          orderRef: order.id.slice(0, 8).toUpperCase(),
          trackingNumber,
          trackingUrl: trackingUrl || `https://www.google.com/search?q=${encodeURIComponent(trackingNumber)}`,
          carrier: carrier || "Carrier",
        });
      } catch {
        console.error("[prodigi-webhook] Shipping email failed", { orderId: order.id });
        await logAnalyticsEvent({
          eventName: "shipping_notification_failed",
          orderId: order.id,
          portraitId: order.portraitId,
          metadata: { provider: "prodigi" },
        });
      }
    }
  } else if (stage === "InProgress" || stage === "Cancelled" || stage === "Error") {
    const ignoredStages = ["Complete", "Cancelled", stage];
    const updated = await prisma.order.updateMany({
      where: {
        AND: [
          providerOrder,
          {
            status: { in: ["paid", "fulfilled"] },
            OR: [
              { fulfillmentStatus: null },
              { fulfillmentStatus: { notIn: ignoredStages } },
            ],
          },
        ],
      },
      data: { fulfillmentProvider: "prodigi", fulfillmentStatus: stage },
    });

    if (updated.count && (stage === "Error" || stage === "Cancelled")) {
      await logAnalyticsEvent({
        eventName: "print_fulfillment_failed",
        orderId: order.id,
        portraitId: order.portraitId,
        metadata: { provider: "prodigi", stage },
      });
    }
  }

}
