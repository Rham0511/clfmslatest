import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const MAX_PROFILE_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/jpg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/avif", "avif"]
]);

const isAllowedProfilePhotoUrl = (value, provider) => {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    if (provider === "facebook") {
      return url.hostname === "platform-lookaside.fbsbx.com" || url.hostname.endsWith(".fbcdn.net");
    }
    return provider === "google" &&
      (url.hostname === "googleusercontent.com" || url.hostname.endsWith(".googleusercontent.com"));
  } catch {
    return false;
  }
};

const readImageBody = async (response, providerName) => {
  if (!response.body) throw new Error(`${providerName} profile photo response was empty`);

  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_PROFILE_PHOTO_BYTES) {
        await reader.cancel();
        throw new Error(`${providerName} profile photo exceeds the size limit`);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, totalBytes);
};

export const isFacebookManagedProfilePhoto = (photo) =>
  typeof photo === "string" && photo.startsWith("/uploads/profiles/facebook-");

export const isGoogleManagedProfilePhoto = (photo) =>
  typeof photo === "string" && photo.startsWith("/uploads/profiles/google-");

export const isSocialManagedProfilePhoto = (photo) =>
  isFacebookManagedProfilePhoto(photo) || isGoogleManagedProfilePhoto(photo);

const saveSocialProfilePhoto = async (
  pictureUrl,
  provider,
  {
    directory = path.join(process.cwd(), "public", "uploads", "profiles"),
    fetchImpl = fetch
  } = {}
) => {
  const providerName = provider === "facebook" ? "Facebook" : "Google";
  if (!isAllowedProfilePhotoUrl(pictureUrl, provider)) {
    throw new Error(`${providerName} returned an unsupported profile photo URL`);
  }

  const response = await fetchImpl(pictureUrl, {
    redirect: "follow",
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok || !isAllowedProfilePhotoUrl(response.url || pictureUrl, provider)) {
    throw new Error(`${providerName} profile photo could not be downloaded`);
  }

  const contentType = String(response.headers.get("content-type") || "")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  const extension = ALLOWED_IMAGE_TYPES.get(contentType);
  if (!extension) {
    throw new Error(`${providerName} returned an unsupported profile photo format (${contentType || "missing content type"})`);
  }

  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_PROFILE_PHOTO_BYTES) {
    throw new Error(`${providerName} profile photo exceeds the size limit`);
  }

  const image = await readImageBody(response, providerName);
  if (!image.length) throw new Error(`${providerName} profile photo response was empty`);

  await fs.mkdir(directory, { recursive: true });
  const filename = `${provider}-${randomUUID()}.${extension}`;
  await fs.writeFile(path.join(directory, filename), image, { flag: "wx" });
  return `/uploads/profiles/${filename}`;
};

export const saveFacebookProfilePhoto = (pictureUrl, options) =>
  saveSocialProfilePhoto(pictureUrl, "facebook", options);

export const saveGoogleProfilePhoto = (pictureUrl, options) =>
  saveSocialProfilePhoto(pictureUrl, "google", options);
