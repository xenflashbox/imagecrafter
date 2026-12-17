import assert from "node:assert/strict";
import { test } from "node:test";
import { extractTracking } from "../lib/services/print-fulfillment";

const pending = { id: "pkg-1", carrier: { name: "Carrier A", service: "standard" } };
const shipped = {
  id: "pkg-2",
  carrier: { name: "Carrier B", service: "standard" },
  tracking: { number: "TRACK-02", url: "https://example.com/track/02" },
};

test("uses the shipment that actually has tracking", () => {
  assert.deepEqual(extractTracking([pending, shipped]), {
    trackingNumber: "TRACK-02",
    trackingUrl: "https://example.com/track/02",
    carrier: "Carrier B",
  });
});

test("returns no tracking before the provider assigns it", () => {
  assert.deepEqual(extractTracking([pending]), {
    trackingNumber: null,
    trackingUrl: null,
    carrier: null,
  });
});

test("rejects a non-HTTP tracking link and retains the number", () => {
  const tracking = extractTracking([
    { ...shipped, tracking: { ...shipped.tracking, url: "javascript:void(0)" } },
  ]);
  assert.equal(tracking.trackingNumber, "TRACK-02");
  assert.equal(tracking.trackingUrl, null);
});
