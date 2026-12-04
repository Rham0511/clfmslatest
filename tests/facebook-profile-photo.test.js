import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  isFacebookManagedProfilePhoto,
  saveFacebookProfilePhoto
} from "../utils/socialProfilePhoto.js";

test("saves a Facebook profile image locally and identifies it as Facebook-managed", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "comlab-facebook-photo-"));
  try {
    const photo = await saveFacebookProfilePhoto(
      "https://platform-lookaside.fbsbx.com/platform/profilepic/test",
      {
        directory,
        fetchImpl: async () => new Response(Uint8Array.from([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "image/jpeg", "content-length": "3" }
        })
      }
    );

    assert.match(photo, /^\/uploads\/profiles\/facebook-[\da-f-]+\.jpg$/i);
    assert.equal(isFacebookManagedProfilePhoto(photo), true);
    assert.equal((await fs.readdir(directory)).length, 1);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("rejects non-Facebook URLs and non-image responses", async () => {
  await assert.rejects(
    saveFacebookProfilePhoto("https://example.com/avatar.jpg", { fetchImpl: async () => {
      throw new Error("Fetch should not run for an untrusted URL");
    } }),
    /unsupported profile photo URL/
  );
  await assert.rejects(
    saveFacebookProfilePhoto("https://platform-lookaside.fbsbx.com/profile", {
      fetchImpl: async () => new Response("not an image", {
        status: 200,
        headers: { "content-type": "text/html" }
      })
    }),
    /unsupported profile photo format/
  );
});

test("accepts Facebook's image/jpg content type alias", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "comlab-facebook-photo-"));
  try {
    const photo = await saveFacebookProfilePhoto(
      "https://platform-lookaside.fbsbx.com/platform/profilepic/test",
      {
        directory,
        fetchImpl: async () => new Response(Uint8Array.from([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "image/jpg" }
        })
      }
    );

    assert.match(photo, /^\/uploads\/profiles\/facebook-[\da-f-]+\.jpg$/i);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("accepts Facebook AVIF profile images", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "comlab-facebook-photo-"));
  try {
    const photo = await saveFacebookProfilePhoto(
      "https://platform-lookaside.fbsbx.com/platform/profilepic/test",
      {
        directory,
        fetchImpl: async () => new Response(Uint8Array.from([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "image/avif" }
        })
      }
    );

    assert.match(photo, /^\/uploads\/profiles\/facebook-[\da-f-]+\.avif$/i);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("rejects profile images larger than the upload limit", async () => {
  await assert.rejects(
    saveFacebookProfilePhoto("https://platform-lookaside.fbsbx.com/profile", {
      fetchImpl: async () => new Response(new Uint8Array(5 * 1024 * 1024 + 1), {
        status: 200,
        headers: { "content-type": "image/jpeg" }
      })
    }),
    /exceeds the size limit/
  );
});

test("does not mistake user-uploaded profile photos for Facebook photos", () => {
  assert.equal(isFacebookManagedProfilePhoto("/uploads/profiles/facebook-abc.jpg"), true);
  assert.equal(isFacebookManagedProfilePhoto("/uploads/profiles/12-123-photo.jpg"), false);
  assert.equal(isFacebookManagedProfilePhoto(null), false);
});
