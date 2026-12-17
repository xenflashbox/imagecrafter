import assert from "node:assert/strict";
import { test } from "node:test";
import { petCompositionForStyle } from "../lib/services/pet-style-composition";

test("Baroque lighting applies to pet portraits while natural pet and human routes retain their own treatment", () => {
  assert.equal(petCompositionForStyle("pet", "baroque"), "baroque");
  assert.equal(petCompositionForStyle("pet", "oil-painting"), "natural");
  assert.equal(petCompositionForStyle("pet", "watercolor"), "natural");
  assert.equal(petCompositionForStyle("person", "baroque"), undefined);
  assert.equal(petCompositionForStyle("pet", "custom-scene"), undefined);
});
