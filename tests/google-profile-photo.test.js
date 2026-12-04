import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  isGoogleManagedProfilePhoto,
  isSocialManagedProfilePhoto,
  saveGoogleProfilePhoto
} from "../utils/socialProfilePhoto.js";

test("saves Google profile images locally and marks them as social photos", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "comlab-google-photo-"));
  try {
    const photo = await saveGoogleProfilePhoto(
      "https://lh3.googleusercontent.com/a/test",
      {
        directory,
        fetchImpl: async () => new Response(Uint8Array.from([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "image/avif", "content-length": "3" }
        })
      }
    );

    assert.match(photo, /^\/uploads\/profiles\/google-[\da-f-]+\.avif$/i);
    assert.equal(isGoogleManagedProfilePhoto(photo), true);
    assert.equal(isSocialManagedProfilePhoto(photo), true);
    assert.equal((await fs.readdir(directory)).length, 1);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("rejects Google profile photo URLs outside googleusercontent.com", async () => {
  await assert.rejects(
    saveGoogleProfilePhoto("https://example.com/avatar.jpg", {
      fetchImpl: async () => {
        throw new Error("Fetch should not run for an untrusted URL");
      }
    }),
    /unsupported profile photo URL/
  );
});
