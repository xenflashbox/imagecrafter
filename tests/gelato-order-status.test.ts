import assert from "node:assert/strict";
import { test } from "node:test";
import { matchGelatoOrder, readGelatoOrderStatus } from "../lib/services/gelato-order-status";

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

test("reads package tracking from the order lookup shipment and retains delivery status", () => {
  const received = readGelatoOrderStatus({
    ...shipped,
    items: [{ fulfillmentStatus: "shipped" }],
    fulfillmentStatus: "delivered",
    shipment: {
      shipmentMethodName: "USPS Ground Advantage",
      packages: [{
        trackingCode: "USPS-123",
        trackingUrl: "https://example.com/track/USPS-123",
      }],
    },
  }, expected);
  assert.deepEqual(received, {
    stage: "delivered",
    trackingNumber: "USPS-123",
    trackingUrl: "https://example.com/track/USPS-123",
    carrier: "USPS Ground Advantage",
  });
});

test("recovers one exact Gelato production order reference and ignores drafts", () => {
  const other = { ...shipped, id: "other", orderReferenceId: "different" };
  const draft = { ...shipped, id: "draft", orderType: "draft" };
  assert.deepEqual(matchGelatoOrder({ orders: [other, draft, shipped] }, expected.orderId), { kind: "found", id: expected.providerOrderId });
  assert.deepEqual(matchGelatoOrder({ orders: [other, draft] }, expected.orderId), { kind: "absent" });
  assert.deepEqual(matchGelatoOrder({ orders: [shipped, { ...shipped, id: "split" }] }, expected.orderId), { kind: "uncertain" });
  assert.deepEqual(matchGelatoOrder({ orders: [shipped, ...Array(99).fill(other)] }, expected.orderId), { kind: "uncertain" });
  assert.equal(readGelatoOrderStatus({ ...shipped, customerReferenceId: "another-portrait" }, {
    ...expected, portraitId: "ours",
  }), null);
  assert.equal(readGelatoOrderStatus({ ...shipped, customerReferenceId: "ours" }, {
    ...expected, portraitId: "ours",
  })?.stage, "shipped");
});
