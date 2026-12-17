import type { ProdigiShipment } from "./print-fulfillment";

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function matchProdigiOrder(payload: unknown, expected: {
  orderId: string;
  portraitId: string;
  environment: "sandbox" | "production";
}) {
  const page = object(payload);
  if (page?.outcome !== "Ok" || page.hasMore !== false || !Array.isArray(page.orders)) {
    return { kind: "uncertain" } as const;
  }
  const matches = page.orders.map(object).filter((entry) => entry?.merchantReference === expected.orderId);
  if (!matches.length) return { kind: "absent" } as const;
  const entry = matches.length === 1 ? matches[0] : null;
  const metadata = object(entry?.metadata);
  const stage = object(entry?.status)?.stage;
  if (!entry || typeof entry.id !== "string" || !/^ord_[a-zA-Z0-9-]{1,90}$/.test(entry.id) ||
      metadata?.orderId !== expected.orderId || metadata.portraitId !== expected.portraitId ||
      metadata.environment !== expected.environment ||
      typeof stage !== "string" || !["InProgress", "Complete", "Cancelled", "Error"].includes(stage)) {
    return { kind: "uncertain" } as const;
  }
  const shipments = Array.isArray(entry.shipments) ? entry.shipments as ProdigiShipment[] : [];
  return { kind: "found", id: entry.id, stage, shipments } as const;
}
