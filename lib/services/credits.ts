import { closePortraitCheckout, PortraitCheckoutActiveError } from "./portrait-checkout-close";
import { queuePackReceipt } from "./pack-receipt";
import { queueDigitalDelivery } from "./digital-delivery";
/**
 * Portrait credit packs — append-only ledger over ic_CreditLedger.
 *
 * Balance = SUM(delta). Grants are idempotent on the Stripe checkout
 * session id (unique column); redemptions are serialized in
 * redeemCreditForOrder() to prevent double-spend races.
 *
 * Pack credits never expire and are separate from Subscription's
 * monthly-reset creditsLimit/creditsUsed (founder decision 2026-08-14).
 *
 * What a pack costs and how many credits it carries live in Stripe — see
 * lib/services/pricing.ts.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export async function getCreditBalance(userId: string): Promise<number> {
  const result = await prisma.creditLedger.aggregate({
    where: { userId },
    _sum: { delta: true },
  });
  return result._sum.delta ?? 0;
}

/** Both the grant and full refund are serialized for the same checkout. */
export async function grantPackCredits(params: {
  userId: string;
  packSku: string;
  credits: number;
  stripeSessionId: string;
  receiptPackName?: string;
}): Promise<{ granted: boolean; alreadyGranted: boolean; refunded?: boolean }> {
  const { userId, packSku, credits, stripeSessionId } = params;
  if (!Number.isInteger(credits) || credits <= 0 || credits > 2147483647) {
    throw new Error("Refusing an invalid pack credit grant");
  }

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${"pack-checkout:" + stripeSessionId}))`;
    const reversal = await tx.creditLedger.findUnique({ where: { stripeSessionId: `refund_${stripeSessionId}` } });
    if (reversal) return { granted: false, alreadyGranted: false, refunded: true };

    const existing = await tx.creditLedger.findUnique({ where: { stripeSessionId } });
    if (existing) return { granted: false, alreadyGranted: true };

    await tx.creditLedger.create({
      data: { userId, delta: credits, reason: "pack_grant", stripeSessionId, packSku },
    });
    if (params.receiptPackName) await queuePackReceipt(tx, stripeSessionId, params.receiptPackName);
    return { granted: true, alreadyGranted: false };
  });
}

export async function refundPackCredits(params: { userId: string; packSku: string; stripeSessionId: string }) {
  const { userId, packSku, stripeSessionId } = params;
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${"pack-checkout:" + stripeSessionId}))`;
    const refundId = `refund_${stripeSessionId}`;
    if (await tx.creditLedger.findUnique({ where: { stripeSessionId: refundId } })) return null;
    const grant = await tx.creditLedger.findUnique({ where: { stripeSessionId } });
    if (grant && (grant.reason !== "pack_grant" || grant.userId !== userId || grant.packSku !== packSku || grant.delta <= 0)) {
      throw new Error("Pack refund does not match the original grant");
    }
    const reversed = grant?.delta ?? 0;
    // A full refund can arrive ahead of Checkout completion. The zero-value
    // marker prevents a delayed payment event from crediting a refunded pack.
    await tx.creditLedger.create({
      data: { userId, delta: -reversed, reason: "refund", stripeSessionId: refundId, packSku },
    });
    return reversed;
  });
}

export class InsufficientCreditsError extends Error {
  constructor(public balance: number) {
    super(`Insufficient credits: balance is ${balance}, need 1`);
    this.name = "InsufficientCreditsError";
  }
}

export class AlreadyPurchasedError extends Error {
  constructor(public orderId: string | null) {
    super("Portrait already purchased");
    this.name = "AlreadyPurchasedError";
  }
}

/**
 * Redeem 1 credit for a portrait's digital download in ONE serializable
 * transaction: portrait-status re-check, balance check, order
 * create/update, −1 ledger entry, and portrait→purchased are atomic, so
 * concurrent redeems can neither double-spend a credit nor double-redeem
 * a portrait.
 *
 * `paidOrderData` carries the route-level order fields (email, name,
 * maxDownloads, downloadExpiresAt). Throws InsufficientCreditsError or
 * AlreadyPurchasedError.
 */
export async function redeemCreditForPortrait(params: {
  userId: string;
  portraitId: string;
  paidOrderData: {
    email: string;
    name: string | null;
    maxDownloads: number;
    downloadExpiresAt: Date;
  };
}): Promise<{ orderId: string; balanceAfter: number }> {
  const { userId, portraitId, paidOrderData } = params;

  return prisma.$transaction(
    async (tx) => {
      // Use the same portrait lock as checkout creation.
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${portraitId}))`;
      const current = await tx.portrait.findUnique({
        where: { id: portraitId },
        select: {
          status: true,
          order: { select: { id: true, status: true, stripeSessionId: true, stripePaymentIntentId: true } },
        },
      });
      const existingOrder = current?.order;
      if (current?.status === "purchased" ||
          (existingOrder && !["pending", "failed"].includes(existingOrder.status))) {
        throw new AlreadyPurchasedError(existingOrder?.id || null);
      }
      if (existingOrder?.stripePaymentIntentId) throw new PortraitCheckoutActiveError();

      const sum = await tx.creditLedger.aggregate({
        where: { userId },
        _sum: { delta: true },
      });
      const balance = sum._sum.delta ?? 0;
      if (balance < 1) {
        throw new InsufficientCreditsError(balance);
      }

      if (existingOrder?.stripeSessionId) {
        await closePortraitCheckout({
          orderId: existingOrder.id,
          portraitId,
          sessionId: existingOrder.stripeSessionId,
        });
      }

      const paidData = {
        userId,
        email: paidOrderData.email,
        name: paidOrderData.name,
        type: "digital",
        printProductSku: null,
        printSize: null,
        printFrame: null,
        printFormat: null,
        amount: 0, // credit redemption — no cash charged
        currency: "usd",
        status: "paid",
        stripeSessionId: null,
        stripePaymentIntentId: null,
        maxDownloads: paidOrderData.maxDownloads,
        downloadExpiresAt: paidOrderData.downloadExpiresAt,
        updatedAt: new Date(),
      };

      // Order.portraitId is @unique — reuse an existing pending order
      // (e.g. an abandoned cash checkout) rather than violate it.
      const order = existingOrder
        ? await tx.order.update({ where: { id: existingOrder.id }, data: paidData })
        : await tx.order.create({ data: { portraitId, ...paidData } });

      await tx.creditLedger.create({
        data: {
          userId,
          delta: -1,
          reason: "portrait_redeem",
          orderId: order.id,
          portraitId,
        },
      });

      await tx.portrait.update({
        where: { id: portraitId },
        data: { status: "purchased" },
      });

      await queueDigitalDelivery(tx, order.id, portraitId);
      return { orderId: order.id, balanceAfter: balance - 1 };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 20000 }
  );
}
