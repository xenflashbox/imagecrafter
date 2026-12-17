import assert from "node:assert/strict";
import { test } from "node:test";
import { matchProdigiOrder } from "../lib/services/prodigi-order-match";

const expected = { orderId: "ic-order", portraitId: "portrait", environment: "production" } as const;
const order = {
  id: "ord_123", merchantReference: expected.orderId, status: { stage: "InProgress" },
  metadata: { ...expected },
};
const page = (orders: unknown[], hasMore = false) => ({ outcome: "Ok", orders, hasMore });

test("only a complete Prodigi lookup with one matching recorded identity can recover an order", () => {
  assert.deepEqual(matchProdigiOrder(page([order]), expected), {
    kind: "found", id: "ord_123", stage: "InProgress", shipments: [],
  });
  assert.deepEqual(matchProdigiOrder(page([]), expected), { kind: "absent" });
  for (const invalid of [
    page([order], true),
    page([order, { ...order, id: "ord_456" }]),
    page([{ ...order, metadata: { ...expected, environment: "sandbox" } }]),
    page([{ ...order, metadata: { ...expected, portraitId: "different" } }]),
    page([{ ...order, status: { stage: "Draft" } }]),
    { orders: [] },
  ]) {
    assert.deepEqual(matchProdigiOrder(invalid, expected), { kind: "uncertain" });
  }
});
