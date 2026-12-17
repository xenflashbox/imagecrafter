import type { Prisma } from "@prisma/client";
import Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { requireEnv } from "@/lib/env";
import { sendPackPurchaseEmail } from "./email-notification";

const REQUESTED = "pack_receipt_requested";
const ATTEMPTED = "pack_receipt_attempted";
const SENT = "pack_receipt_sent";
const FAILED = "pack_receipt_failed";
const MAX_ATTEMPTS = 3;
const LEASE_MS = 15 * 60 * 1000;

export function queuePackReceipt(tx: Prisma.TransactionClient, stripeSessionId: string, packName: string) {
  return tx.analyticsEvent.create({
    data: { eventName: REQUESTED, stripeSessionId, metadata: { packName } },
  });
}

export async function deliverPackReceipt(session: Stripe.Checkout.Session) {
  if (session.mode !== "payment" || session.payment_status !== "paid") return "skipped";

  const stripeSessionId = session.id;
  const receipt = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${"pack-checkout:" + stripeSessionId}))`;
    const grant = await tx.creditLedger.findUnique({ where: { stripeSessionId } });
    if (!grant || grant.reason !== "pack_grant" || grant.delta <= 0 ||
        grant.userId !== session.metadata?.packUserId || grant.packSku !== session.metadata?.packSku) return null;

    const [reversal, requested, sent, attempts] = await Promise.all([
      tx.creditLedger.findUnique({ where: { stripeSessionId: `refund_${stripeSessionId}` }, select: { id: true } }),
      tx.analyticsEvent.findFirst({ where: { stripeSessionId, eventName: REQUESTED }, select: { metadata: true } }),
      tx.analyticsEvent.findFirst({ where: { stripeSessionId, eventName: SENT }, select: { id: true } }),
      tx.analyticsEvent.findMany({
        where: { stripeSessionId, eventName: ATTEMPTED },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
        take: MAX_ATTEMPTS,
      }),
    ]);
    if (reversal || !requested || sent || attempts.length >= MAX_ATTEMPTS ||
        (attempts[0] && attempts[0].createdAt.getTime() > Date.now() - LEASE_MS)) return null;

    await tx.analyticsEvent.create({ data: { eventName: ATTEMPTED, stripeSessionId } });
    const metadata = requested.metadata;
    const packName = metadata && typeof metadata === "object" && "packName" in metadata &&
      typeof metadata.packName === "string" ? metadata.packName : grant.packSku;
    return { packName: packName || "Portrait credits", credits: grant.delta };
  });
  if (!receipt) return "skipped";

  let eventName = SENT;
  try {
    const email = session.customer_details?.email;
    if (!email || session.amount_total === null || !session.currency) throw new Error("Missing receipt fields");
    await sendPackPurchaseEmail({
      to: email,
      name: session.customer_details?.name || undefined,
      ...receipt,
      amount: session.amount_total,
      currency: session.currency.toUpperCase(),
    });
  } catch (error) {
    eventName = FAILED;
    console.error("[pack-receipt] Delivery failed", { stripeSessionId, error: error instanceof Error ? error.name : "UnknownError" });
  }
  await prisma.analyticsEvent.create({ data: { eventName, stripeSessionId } });
  return eventName === SENT ? "sent" : "failed";
}

export async function retryPackReceipts() {
  const candidates = await prisma.$queryRaw<Array<{ stripeSessionId: string }>>`
    SELECT ledger."stripeSessionId"
    FROM imagecrafter."ic_CreditLedger" ledger
    JOIN imagecrafter."ic_AnalyticsEvent" request
      ON request."stripeSessionId" = ledger."stripeSessionId" AND request."eventName" = ${REQUESTED}
    WHERE ledger.reason = 'pack_grant' AND ledger.delta > 0
      AND NOT EXISTS (
        SELECT 1 FROM imagecrafter."ic_CreditLedger" reversal
        WHERE reversal."stripeSessionId" = 'refund_' || ledger."stripeSessionId"
      )
      AND NOT EXISTS (
        SELECT 1 FROM imagecrafter."ic_AnalyticsEvent" e
        WHERE e."stripeSessionId" = ledger."stripeSessionId" AND (
          e."eventName" = ${SENT} OR (e."eventName" = ${ATTEMPTED} AND e."createdAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - (${LEASE_MS} * INTERVAL '1 millisecond'))
        )
      )
      AND (
        SELECT count(*) FROM imagecrafter."ic_AnalyticsEvent" e
        WHERE e."stripeSessionId" = ledger."stripeSessionId" AND e."eventName" = ${ATTEMPTED}
      ) < ${MAX_ATTEMPTS}
    ORDER BY request."createdAt", ledger."stripeSessionId"
    LIMIT 10
  `;
  if (!candidates.length) return { checked: 0, sent: 0, failed: 0 };

  const stripe = new Stripe(requireEnv("STRIPE_SECRET_KEY"), { timeout: 5000, maxNetworkRetries: 0 });
  const results = await Promise.allSettled(candidates.map(async ({ stripeSessionId }) =>
    deliverPackReceipt(await stripe.checkout.sessions.retrieve(stripeSessionId)),
  ));
  return {
    checked: candidates.length,
    sent: results.filter((r) => r.status === "fulfilled" && r.value === "sent").length,
    failed: results.filter((r) => r.status === "rejected" || r.value === "failed").length,
  };
}
