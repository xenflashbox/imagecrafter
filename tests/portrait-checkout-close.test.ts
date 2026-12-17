import assert from "node:assert/strict";
import { test } from "node:test";
import Stripe from "stripe";
import { closePortraitCheckout, PortraitCheckoutActiveError } from "../lib/services/portrait-checkout-close";

const order = { orderId: "order-test", portraitId: "portrait-test", sessionId: "checkout-test" };
const open = {
  id: order.sessionId,
  status: "open",
  payment_status: "unpaid",
  metadata: { orderId: order.orderId, portraitId: order.portraitId },
};

function fixture(session: object, expire: () => Promise<unknown>) {
  return {
    retrieve: async () => session,
    expire,
  } as unknown as Pick<Stripe["checkout"]["sessions"], "retrieve" | "expire">;
}

test("expires a matching unpaid session before allowing redemption", async () => {
  let attempts = 0;
  const sessions = fixture(open, async () => {
    attempts++;
    return { ...open, status: "expired" };
  });
  await closePortraitCheckout(order, sessions);
  assert.equal(attempts, 1);
});

test("aborts when Stripe does not confirm expiration", async () => {
  await assert.rejects(
    closePortraitCheckout(order, fixture(open, async () => open)),
    PortraitCheckoutActiveError,
  );
  const error = new Error("Stripe could not expire checkout");
  await assert.rejects(closePortraitCheckout(order, fixture(open, async () => { throw error; })), error);
});

test("never tries to expire a paid, unrelated, or pending completed checkout", async () => {
  const expire = async () => { throw new Error("must not expire"); };
  for (const session of [
    { ...open, payment_status: "paid" },
    { ...open, metadata: { ...open.metadata, portraitId: "different" } },
    { ...open, status: "complete", payment_intent: { status: "processing" } },
  ]) {
    await assert.rejects(closePortraitCheckout(order, fixture(session, expire)), PortraitCheckoutActiveError);
  }
  await closePortraitCheckout(order, fixture({ ...open, status: "expired" }, expire));
  await closePortraitCheckout(order, fixture({ ...open, status: "complete", payment_intent: { status: "canceled" } }, expire));
});
