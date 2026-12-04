import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  generatePublicComlabAssistantReply,
  generatePublicComlabHelpReply,
  generatePublicReportChatReply,
  normalizePublicReportDraft
} from "../utils/publicReportChat.js";
import { retrievePublicComlabKnowledge } from "../utils/publicComlabKnowledge.js";
import {
  answerPublicReportChat,
  continuePublicReportAfterLogin
} from "../controllers/publicReportChatController.js";

beforeEach(() => {
  delete process.env.GEMINI_API_KEY;
});

test("assistant detects a report type from chat and falls back from Groq to Gemini", async () => {
  const result = await generatePublicComlabAssistantReply(
    [{ role: "user", content: "Sira ang monitor sa Lab 2, bigla itong namamatay." }],
    {
      apiKey: "test-groq-key",
      geminiApiKey: "test-gemini-key",
      fetchImpl: async (url, options) => {
        if (url.includes("api.groq.com")) return { ok: false, status: 401 };
        assert.match(url, /generativelanguage\.googleapis\.com/);
        const request = JSON.parse(options.body);
        assert.equal(request.generationConfig.responseMimeType, "application/json");
        assert.match(request.systemInstruction.parts[0].text, /automatically infer category/);
        assert.match(request.systemInstruction.parts[0].text, /Do not ask the user to select a category/);
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    intent: "report",
                    category: "equipment",
                    reply: "Naitala ko ang problema. Pakisuri ang mga detalye.",
                    equipmentId: "monitor",
                    location: "Lab 2",
                    description: "Biglang namamatay ang monitor sa Lab 2.",
                    readyForReview: true
                  })
                }]
              }
            }]
          })
        };
      }
    }
  );
  assert.equal(result.intent, "report");
  assert.equal(result.draft.category, "equipment");
  assert.equal(result.draft.readyForReview, true);
});

test("assistant asks a follow-up when it cannot infer a report category", async () => {
  const result = await generatePublicComlabAssistantReply(
    [{ role: "user", content: "I want to report a problem, but I’m not sure what details you need." }],
    {
      apiKey: "test-key",
      fetchImpl: async (_url, options) => {
        const request = JSON.parse(options.body);
        assert.match(request.messages[0].content, /A clear statement that the user wants to report a problem is report intent/);
        return {
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                content: JSON.stringify({
                  intent: "report",
                  category: "",
                  reply: "Ano ang nangyari, at anong kagamitan o lugar ang may problema?",
                  equipmentId: "",
                  location: "",
                  description: "",
                  readyForReview: false
                })
              }
            }]
          })
        };
      }
    }
  );
  assert.equal(result.intent, "report");
  assert.equal(result.draft, null);
});

test("public chat endpoint accepts a free-form message without mode or category fields", async () => {
  const previousGroqApiKey = process.env.GROQ_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.GROQ_API_KEY = "test-groq-key";
  let responseStatus = 200;
  let responseBody;
  globalThis.fetch = async (url, options) => {
    assert.match(url, /api\.groq\.com/);
    const request = JSON.parse(options.body);
    assert.equal(request.messages.at(-1).content, "What features does ComLab have?");
    assert.equal("mode" in request, false);
    assert.equal("category" in request, false);
    return {
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify({
              intent: "help",
              category: "",
              reply: "ComLab provides lab and equipment tools.",
              equipmentId: "",
              location: "",
              description: "",
              readyForReview: false
            })
          }
        }]
      })
    };
  };
  const req = {
    ip: "127.0.0.1",
    sessionID: `freeform-chat-test-${Date.now()}`,
    body: { messages: [{ role: "user", content: "What features does ComLab have?" }] }
  };
  const res = {
    set() {},
    status(status) {
      responseStatus = status;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    }
  };

  try {
    await answerPublicReportChat(req, res);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousGroqApiKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousGroqApiKey;
  }
  assert.equal(responseStatus, 200);
  assert.equal(responseBody.intent, "help");
});

test("facility drafts require location and an equipment ID", () => {
  const incomplete = normalizePublicReportDraft({
    equipmentId: "PC-14",
    description: "The ceiling light is not working."
  }, "laboratory_facility");
  assert.equal(incomplete.readyForReview, false);

  const complete = normalizePublicReportDraft({
    equipmentId: "PC-14",
    location: "Laboratory 2",
    description: "The ceiling light is not working."
  }, "laboratory_facility");
  assert.equal(complete.readyForReview, true);
});

test("equipment drafts accept an item name without requiring a PC or asset ID", () => {
  assert.equal(normalizePublicReportDraft({
    equipmentId: "keyboard",
    description: "Computer will not start."
  }, "equipment").readyForReview, true);
  assert.equal(normalizePublicReportDraft({
    equipmentId: "monitor",
    description: "Computer will not start."
  }, "equipment").readyForReview, true);
});

test("assistant response is normalized and cannot change the selected category", async () => {
  const result = await generatePublicReportChatReply(
    [{ role: "user", content: "The issue is in lab 2, PC-4 has no network." }],
    "pc_station",
    {
      apiKey: "test-key",
      fetchImpl: async (_url, options) => {
        const request = JSON.parse(options.body);
        assert.equal(request.response_format.type, "json_object");
        assert.match(request.messages[0].content, /submits automatically only when exactly one eligible asset is verified/);
        return {
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                content: JSON.stringify({
                  reply: "Please describe when the connection stopped working.",
                  equipmentId: "PC-4",
                  location: "Lab 2",
                  description: "PC-4 has no network connection.",
                  readyForReview: true
                })
              }
            }]
          })
        };
      }
    }
  );
  assert.equal(result.draft.category, "pc_station");
  assert.equal(result.draft.readyForReview, true);
});

test("invalid assistant JSON is surfaced as an explicit AI error", async () => {
  await assert.rejects(
    generatePublicReportChatReply(
      [{ role: "user", content: "My computer is broken." }],
      "equipment",
      {
        apiKey: "test-key",
        fetchImpl: async () => ({
          ok: true,
          json: async () => ({ choices: [{ message: { content: "not json" } }] })
        })
      }
    ),
    { code: "AI_INVALID_RESPONSE" }
  );
});

test("report assistant retries a transient provider failure once", async () => {
  let attempts = 0;
  const result = await generatePublicReportChatReply(
    [{ role: "user", content: "Mouse 52 on PC 2 does not work." }],
    "equipment",
    {
      apiKey: "test-key",
      fetchImpl: async () => {
        attempts += 1;
        if (attempts === 1) return { ok: false, status: 503 };
        return {
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                content: JSON.stringify({
                  reply: "I noted the mouse issue.",
                  equipmentId: "Mouse 52",
                  location: "PC 2",
                  description: "Mouse 52 on PC 2 does not work.",
                  readyForReview: true
                })
              }
            }]
          })
        };
      }
    }
  );
  assert.equal(attempts, 2);
  assert.equal(result.draft.readyForReview, true);
});

test("report assistant falls back to Gemini when Groq fails", async () => {
  const result = await generatePublicReportChatReply(
    [{ role: "user", content: "Monitor in lab 2 is not working." }],
    "equipment",
    {
      apiKey: "test-groq-key",
      geminiApiKey: "test-gemini-key",
      fetchImpl: async (url, options) => {
        if (url.includes("api.groq.com")) return { ok: false, status: 401 };
        assert.match(url, /generativelanguage\.googleapis\.com/);
        assert.equal(options.headers["x-goog-api-key"], "test-gemini-key");
        const request = JSON.parse(options.body);
        assert.equal(request.generationConfig.responseMimeType, "application/json");
        assert.match(request.systemInstruction.parts[0].text, /Respond only as a JSON object/);
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    reply: "Please describe the monitor issue.",
                    equipmentId: "Monitor",
                    location: "Lab 2",
                    description: "Monitor in lab 2 is not working.",
                    readyForReview: true
                  })
                }]
              }
            }]
          })
        };
      }
    }
  );
  assert.equal(result.draft.readyForReview, true);
  assert.equal(result.draft.category, "equipment");
});

test("report assistant includes upstream status for diagnostics after retry", async () => {
  await assert.rejects(
    generatePublicReportChatReply(
      [{ role: "user", content: "Mouse 52 on PC 2 does not work." }],
      "equipment",
      {
        apiKey: "test-key",
        fetchImpl: async () => ({ ok: false, status: 503 })
      }
    ),
    { code: "AI_UPSTREAM_ERROR", upstreamStatus: 503 }
  );
});

test("upstream error diagnostics retain provider message without exposing credentials", async () => {
  await assert.rejects(
    generatePublicReportChatReply(
      [{ role: "user", content: "Mouse 51 is not working." }],
      "equipment",
      {
        apiKey: "test-key",
        fetchImpl: async () => ({
          ok: false,
          status: 400,
          text: async () => JSON.stringify({
            error: { message: "response_format is unsupported for this model" }
          })
        })
      }
    ),
    { code: "AI_UPSTREAM_ERROR", upstreamStatus: 400, upstreamMessage: "response_format is unsupported for this model" }
  );
});

test("report assistant falls back when provider rejects JSON response format", async () => {
  let attempts = 0;
  const result = await generatePublicReportChatReply(
    [{ role: "user", content: "Mouse 51 is not working." }],
    "equipment",
    {
      apiKey: "test-key",
      fetchImpl: async (_url, options) => {
        attempts += 1;
        const request = JSON.parse(options.body);
        if (attempts === 1) {
          assert.deepEqual(request.response_format, { type: "json_object" });
          return {
            ok: false,
            status: 400,
            text: async () => JSON.stringify({
              error: { message: "response_format json_object is not supported" }
            })
          };
        }
        assert.equal("response_format" in request, false);
        return {
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                content: JSON.stringify({
                  reply: "I noted the mouse issue.",
                  equipmentId: "Mouse 51",
                  location: "",
                  description: "Mouse 51 is not working.",
                  readyForReview: true
                })
              }
            }]
          })
        };
      }
    }
  );
  assert.equal(attempts, 2);
  assert.equal(result.draft.readyForReview, true);
});

test("report assistant retries with the fallback model after an unavailable tool-call error", async () => {
  const previousFallbackModel = process.env.GROQ_REPORT_FALLBACK_MODEL;
  process.env.GROQ_REPORT_FALLBACK_MODEL = "test-fallback-model";
  let attempts = 0;
  try {
    const result = await generatePublicReportChatReply(
      [{ role: "user", content: "Mouse 55 sa PC 9 ayaw gumana." }],
      "equipment",
      {
        apiKey: "test-key",
        model: "test-primary-model",
        fetchImpl: async (_url, options) => {
          attempts += 1;
          const request = JSON.parse(options.body);
          if (attempts === 1) {
            assert.equal(request.model, "test-primary-model");
            return {
              ok: false,
              status: 400,
              text: async () => JSON.stringify({
                error: { message: "Tool choice is none, but model called a tool" }
              })
            };
          }
          assert.equal(request.model, "test-fallback-model");
          return {
            ok: true,
            json: async () => ({
              choices: [{
                message: {
                  content: JSON.stringify({
                    reply: "Naitala ko ang problema sa mouse at PC 9.",
                    equipmentId: "Mouse 55",
                    location: "PC 9",
                    description: "Mouse 55 sa PC 9 ayaw gumana.",
                    readyForReview: true
                  })
                }
              }]
            })
          };
        }
      }
    );
    assert.equal(attempts, 2);
    assert.equal(result.draft.readyForReview, true);
  } finally {
    if (previousFallbackModel === undefined) delete process.env.GROQ_REPORT_FALLBACK_MODEL;
    else process.env.GROQ_REPORT_FALLBACK_MODEL = previousFallbackModel;
  }
});

test("ComLab help answers general questions without returning a report draft", async () => {
  const result = await generatePublicComlabHelpReply(
    [{ role: "user", content: "What can I do in this system?" }],
    {
      apiKey: "test-key",
      fetchImpl: async (_url, options) => {
        const request = JSON.parse(options.body);
        assert.match(request.messages[0].content, /What you can do/);
        assert.match(request.messages[0].content, /PC Logs/);
        assert.match(request.messages[0].content, /Do not show page titles, URLs, source labels, citation markers/);
        return {
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                content: "You can review equipment, reports, and PC station logs. (ComLab public landing page — /)"
              }
            }]
          })
        };
      }
    }
  );
  assert.deepEqual(result, { reply: "You can review equipment, reports, and PC station logs." });
});

test("ComLab Help falls back to Gemini when Groq fails", async () => {
  const result = await generatePublicComlabHelpReply(
    [{ role: "user", content: "What can I do in this system?" }],
    {
      apiKey: "test-groq-key",
      geminiApiKey: "test-gemini-key",
      fetchImpl: async (url, options) => {
        if (url.includes("api.groq.com")) return { ok: false, status: 401 };
        assert.match(url, /generativelanguage\.googleapis\.com/);
        const request = JSON.parse(options.body);
        assert.match(request.systemInstruction.parts[0].text, /Retrieved public page excerpts/);
        assert.ok(request.contents.some((content) => content.parts[0].text === "What can I do in this system?"));
        return {
          ok: true,
          json: async () => ({
            candidates: [{
              content: { parts: [{ text: "You can review equipment and reports." }] }
            }]
          })
        };
      }
    }
  );
  assert.deepEqual(result, { reply: "You can review equipment and reports." });
});

test("ComLab help retrieves the published contact email without misattributing it to the developer", async () => {
  const result = await generatePublicComlabHelpReply(
    [{ role: "user", content: "ano email ng developer nitong system" }],
    {
      apiKey: "test-key",
      fetchImpl: async () => {
        assert.fail("Published contact attribution should be answered directly from the source.");
      }
    }
  );
  assert.match(result.reply, /markjamesrhamzel@gmail\.com/);
  assert.match(result.reply, /Hindi tinutukoy na personal email ito ng developer/);
  assert.doesNotMatch(result.reply, /ComLab public landing page|\/privacy-policy|\/terms-of-service/);
});

test("public email addresses are redacted before public-page excerpts are sent to the model", async () => {
  await generatePublicComlabHelpReply(
    [{ role: "user", content: "What does the privacy policy say about record retention?" }],
    {
      apiKey: "test-key",
      fetchImpl: async (_url, options) => {
        const request = JSON.parse(options.body);
        const systemPrompt = request.messages[0].content;
        assert.doesNotMatch(systemPrompt, /markjamesrhamzel@gmail\.com/);
        assert.match(systemPrompt, /\[public email redacted\]/);
        return {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: "Official records may be kept under university retention policies." } }]
          })
        };
      }
    }
  );
});

test("public help declines unsupported questions rather than asking the model to guess", async () => {
  const result = await generatePublicComlabHelpReply([
    { role: "user", content: "Walang technician?" }
  ], {
    apiKey: "test-key",
    fetchImpl: async () => {
      assert.fail("The model should not be called when no public evidence was retrieved.");
    }
  });
  assert.match(result.reply, /Wala akong mahanap na sapat na impormasyon/);
});

test("policy questions retrieve the current public privacy and terms pages", async () => {
  const results = await retrievePublicComlabKnowledge("nasa policy daw naka lagay");
  assert.ok(results.some((item) => item.title === "Privacy Policy" && item.url === "/privacy-policy.html"));
  assert.ok(results.some((item) => item.title === "Terms of Service" && item.url === "/terms-of-service.html"));
});

test("continuing a reviewed draft stores only the fixed authenticated report destination", async () => {
  const req = {
    body: {
      draft: {
        category: "laboratory_facility",
        equipmentId: "EQ-12",
        location: "Laboratory 2",
        description: "The ceiling light is not working."
      }
    },
    session: {
      save(callback) {
        callback(null);
      }
    }
  };
  const res = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    }
  };

  await continuePublicReportAfterLogin(req, res);
  assert.equal(req.session.redirectTo, "/student-report-equipment");
  assert.deepEqual(res.body, { login: "/login", register: "/register" });
});
