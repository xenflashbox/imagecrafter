import assert from "node:assert/strict";
import { test } from "node:test";
import { editorialPortraitLink } from "../lib/editorial-portrait-links";

test("routes published guides to the matching portrait offer", () => {
  for (const [slug, href] of [
    ["pet-memorial-gifts-for-someone-who-lost-a-dog-or-cat", "/memorial"],
    ["last-minute-pet-portrait-gifts-what-you-can-get-in-48-hours", "/portrait-gifts"],
    ["custom-cat-portraits-turn-your-cat-into-a-masterpiece", "/pet-portraits#pet-styles"],
    ["two-pets-in-one-portrait-photos-that-actually-work", "/pet-portraits#pet-styles"],
    ["dog-painting-styles-watercolor-vs-oil-vs-renaissance", "/pet-portraits#pet-styles"],
    ["baroque-pet-portraits-drama-depth-and-old-master-light", "/pet-portraits/styles/baroque"],
    ["royal-pet-portraits-transform-your-pet-into-royalty", "/pet-portraits/styles/baroque"],
    ["can-cats-watch-tv", "/"],
  ]) {
    assert.equal(editorialPortraitLink(slug).href, href);
  }
});
