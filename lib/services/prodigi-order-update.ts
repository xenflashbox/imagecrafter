import { prisma } from "@/lib/prisma";
import { extractTracking, type ProdigiShipment } from "./print-fulfillment";
import { logAnalyticsEvent } from "./analytics";
import { deliverShippingNotification, queueShippingNotification } from "./shipping-notification";

export async function applyProdigiOrderUpdate(
  order: { id: string; portraitId: string },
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
      if (recorded.count) await queueShippingNotification(tx, order, carrier);
      return recorded.count > 0;
    });

    if (trackingRecorded) {
      await deliverShippingNotification(order.id).catch(() => {
        console.error("[shipping-notification] Queued delivery awaits retry");
      });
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
