type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonObject
    : null;
}

export function findUniqueGelatoOrderId(payload: unknown, orderId: string): string | null {
  const orders = object(payload)?.orders;
  // A full page could hide another matching order. Leave it for manual review.
  if (!Array.isArray(orders) || orders.length >= 100) return null;
  const matches = orders.map(object).filter((order) =>
    order?.orderReferenceId === orderId && order.orderType !== "draft",
  );
  const id = matches.length === 1 && matches[0]?.orderType === "order" ? matches[0].id : null;
  return typeof id === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(id) ? id : null;
}

export function readGelatoOrderStatus(payload: unknown, expected: {
  providerOrderId: string;
  orderId: string;
  portraitId?: string;
}) {
  const order = object(payload);
  if (
    !order ||
    order.id !== expected.providerOrderId ||
    order.orderReferenceId !== expected.orderId ||
    (expected.portraitId !== undefined && order.customerReferenceId !== expected.portraitId) ||
    order.orderType !== "order" ||
    typeof order.fulfillmentStatus !== "string" ||
    !/^[a-z][a-z_]{0,39}$/.test(order.fulfillmentStatus)
  ) {
    return null;
  }

  const items: unknown[] = Array.isArray(order.items) ? order.items : [];
  const shipment = object(order.shipment);
  const packages = Array.isArray(shipment?.packages) ? shipment.packages : [];
  const fulfillments = items.flatMap((item) => {
    const value = object(item)?.fulfillments;
    return Array.isArray(value) ? value : [];
  });
  for (const entry of [...packages, shipment, ...fulfillments]) {
    const fulfillment = object(entry);
    const number = fulfillment?.trackingCode ?? fulfillment?.trackingNumber;
    if (typeof number !== "string" || !number.trim()) continue;

    const link = fulfillment?.trackingUrl;
    const method = fulfillment?.shipmentMethodName ?? shipment?.shipmentMethodName;
    return {
      stage: order.fulfillmentStatus,
      trackingNumber: number.trim().slice(0, 150),
      trackingUrl: typeof link === "string" && /^https?:\/\//i.test(link) ? link : null,
      carrier: typeof method === "string" && method.trim() ? method : "Carrier",
    };
  }

  return {
    stage: order.fulfillmentStatus,
    trackingNumber: null,
    trackingUrl: null,
    carrier: "Carrier",
  };
}
