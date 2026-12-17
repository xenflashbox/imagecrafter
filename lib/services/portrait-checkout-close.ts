import Stripe from "stripe";
import { requireEnv } from "@/lib/env";

export class PortraitCheckoutActiveError extends Error {
  constructor() {
    super("A card payment is active or awaiting confirmation for this portrait.");
    this.name = "PortraitCheckoutActiveError";
  }
}

type CheckoutSessions = Pick<Stripe["checkout"]["sessions"], "retrieve" | "expire">;

export async function closePortraitCheckout(order: {
  orderId: string;
  portraitId: string;
  sessionId: string;
}, sessions?: CheckoutSessions) {
  const checkout = sessions ?? new Stripe(requireEnv("STRIPE_SECRET_KEY"), {
    timeout: 5000,
    maxNetworkRetries: 0,
  }).checkout.sessions;
  const session = await checkout.retrieve(order.sessionId, { expand: ["payment_intent"] });

  if (session.metadata?.orderId !== order.orderId ||
      session.metadata.portraitId !== order.portraitId ||
      session.payment_status === "paid") {
    throw new PortraitCheckoutActiveError();
  }
  if (session.status === "expired") return;

  const intent = session.payment_intent;
  if (session.status === "complete" && intent && typeof intent !== "string" && intent.status === "canceled") {
    return;
  }
  if (session.status !== "open") throw new PortraitCheckoutActiveError();

  // Stripe arbitrates a payment racing with expiration. An error must abort
  // redemption so a customer cannot pay by card and by credit.
  const closed = await checkout.expire(session.id);
  if (closed.status !== "expired" || closed.payment_status !== "unpaid") {
    throw new PortraitCheckoutActiveError();
  }
}
