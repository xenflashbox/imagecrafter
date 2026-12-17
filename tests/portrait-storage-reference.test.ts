import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isPortraitHiResKey,
  portraitStorageReference,
  resolvePortraitStorageReference,
} from "../lib/services/portrait-storage-reference";

const config = {
  publicUrl: "https://images.example.com/",
  publicBucket: "imagecrafter-existing",
  privateBucket: "imagecrafter-portraits",
};
const key = "portraits/hires/test-id-v1-76b0dc45-5d5d-4eea-ae9b-c3a6a53b5cc6-hires.png";

test("resolves private references only for the configured bucket", () => {
  const reference = portraitStorageReference("imagecrafter-portraits", key);
  assert.deepEqual(resolvePortraitStorageReference(reference, config), {
    key,
    bucket: "imagecrafter-portraits",
    private: true,
  });
  assert.equal(resolvePortraitStorageReference(portraitStorageReference("other", key), config), null);
  assert.equal(resolvePortraitStorageReference(reference, { ...config, privateBucket: undefined }), null);
});

test("keeps public legacy references and validates portrait ownership of the key", () => {
  assert.deepEqual(resolvePortraitStorageReference(`https://images.example.com/${key}`, config), {
    key,
    bucket: "imagecrafter-existing",
    private: false,
  });
  assert.equal(resolvePortraitStorageReference(`https://images.example.com.evil/${key}`, config), null);
  assert(isPortraitHiResKey(key, "test-id"));
  assert(isPortraitHiResKey("portraits/hires/test-id-v2-hires.png", "test-id"));
  assert(!isPortraitHiResKey(key, "another-id"));
  assert(!isPortraitHiResKey("portraits/hires/test-id-v1-hires.png?token=other", "test-id"));
});
