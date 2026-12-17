import assert from "node:assert/strict";
import { test } from "node:test";
import { readGelatoOrderStatus } from "../lib/services/gelato-order-status";

const expected = { orderId: "ic-order-1", providerOrderId: "gelato-order-1" };
const shipped = {
  id: expected.providerOrderId,
  orderReferenceId: expected.orderId,
  orderType: "order",
  fulfillmentStatus: "shipped",
  items: [{ fulfillments: [] }, {
    fulfillments: [
      { trackingCode: "" },
      {
        trackingCode: " TRACK-123 ",
        trackingUrl: "https://example.com/track/TRACK-123",
        shipmentMethodName: "Standard delivery",
      },
    ],
  }],
};

test("reads a shipment against both known order references", () => {
  assert.deepEqual(readGelatoOrderStatus(shipped, expected), {
    stage: "shipped",
    trackingNumber: "TRACK-123",
    trackingUrl: "https://example.com/track/TRACK-123",
    carrier: "Standard delivery",
  });
});

test("rejects mismatched references, drafts, and invalid provider statuses", () => {
  for (const payload of [
    { ...shipped, id: "wrong" },
    { ...shipped, orderReferenceId: "wrong" },
    { ...shipped, orderType: "draft" },
    { ...shipped, fulfillmentStatus: "" },
    null,
  ]) {
    assert.equal(readGelatoOrderStatus(payload, expected), null);
  }
});

test("separates shipment status from the availability of tracking", () => {
  const withoutTracking = readGelatoOrderStatus({ ...shipped, items: [] }, expected);
  assert.equal(withoutTracking?.stage, "shipped");
  assert.equal(withoutTracking.trackingNumber, null);

  const invalidLink = readGelatoOrderStatus({
    ...shipped,
    items: [{ fulfillments: [{ trackingCode: "TRACK", trackingUrl: "javascript:alert(1)" }] }],
  }, expected);
  assert.equal(invalidLink?.trackingNumber, "TRACK");
  assert.equal(invalidLink.trackingUrl, null);
});
