import test from "node:test";
import assert from "node:assert/strict";
import { recognizeSerialNumberFromImage } from "../utils/serialNumberRecognition.js";

const imageDataUrl = "data:image/jpeg;base64,aGVsbG8=";

function providerFetch(groqSerial, geminiSerial, { groqFails = false, geminiFails = false } = {}) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.includes("api.groq.com")) {
      if (groqFails) return { ok: false, status: 503 };
      return {
        ok: true,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify({ serialNumber: groqSerial }) } }]
        })
      };
    }
    if (geminiFails) return { ok: false, status: 503 };
    return {
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{ text: JSON.stringify({ serialNumber: geminiSerial }) }]
          }
        }]
      })
    };
  };
  return { calls, fetchImpl };
}

test("sends the same captured image to Groq and Gemini and accepts their agreement", async () => {
  const { calls, fetchImpl } = providerFetch("MZ-04a9/77", "MZ-04a9/77");
  const result = await recognizeSerialNumberFromImage(
    { imageDataUrl, itemType: "Mouse" },
    { groqApiKey: "groq-test", geminiApiKey: "gemini-test", fetchImpl }
  );

  assert.equal(calls.length, 2);
  assert.ok(calls.some(({ url }) => url.includes("api.groq.com")));
  const geminiCall = calls.find(({ url }) => url.includes("generativelanguage.googleapis.com"));
  assert.ok(geminiCall);
  const geminiRequest = JSON.parse(geminiCall.options.body);
  assert.match(geminiRequest.contents[0].parts[0].text, /S\/N/);
  assert.equal(geminiRequest.contents[0].parts[1].inline_data.data, "aGVsbG8=");
  assert.equal(result.serialNumber, "MZ-04a9/77");
  assert.deepEqual(result.candidates, ["MZ-04a9/77"]);
  assert.equal(result.consensus, true);
  assert.deepEqual(result.failedProviders, []);
});

test("returns both serial readings for user review when providers disagree", async () => {
  const { fetchImpl } = providerFetch("MOUSE-123", "M0USE-123");
  const result = await recognizeSerialNumberFromImage(
    { imageDataUrl, itemType: "Mouse" },
    { groqApiKey: "groq-test", geminiApiKey: "gemini-test", fetchImpl }
  );

  assert.equal(result.serialNumber, null);
  assert.deepEqual(result.candidates, ["MOUSE-123", "M0USE-123"]);
  assert.equal(result.consensus, false);
});

test("keeps the successful provider's suggestion if the other provider fails", async () => {
  const { fetchImpl } = providerFetch(null, "MONITOR-SN-81", { groqFails: true });
  const result = await recognizeSerialNumberFromImage(
    { imageDataUrl, itemType: "Monitor" },
    { groqApiKey: "groq-test", geminiApiKey: "gemini-test", fetchImpl }
  );

  assert.equal(result.serialNumber, "MONITOR-SN-81");
  assert.deepEqual(result.candidates, ["MONITOR-SN-81"]);
  assert.deepEqual(result.failedProviders, ["Groq"]);
});

test("requires both provider keys before sending the captured image", async () => {
  let requests = 0;
  await assert.rejects(
    recognizeSerialNumberFromImage(
      { imageDataUrl },
      {
        groqApiKey: "",
        geminiApiKey: "",
        fetchImpl: async () => {
          requests += 1;
          throw new Error("Should not send a request.");
        }
      }
    ),
    { code: "AI_NOT_CONFIGURED" }
  );
  assert.equal(requests, 0);
});

test("reports failure when both providers fail", async () => {
  const { fetchImpl } = providerFetch(null, null, { groqFails: true, geminiFails: true });
  await assert.rejects(
    recognizeSerialNumberFromImage(
      { imageDataUrl },
      { groqApiKey: "groq-test", geminiApiKey: "gemini-test", fetchImpl }
    ),
    { code: "AI_UPSTREAM_ERROR" }
  );
});
