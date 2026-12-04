import {
  generatePublicComlabAssistantReply,
  normalizePublicReportDraft
} from "../utils/publicReportChat.js";

const MAX_MESSAGES = 12;
const MAX_USER_MESSAGE_LENGTH = 600;
const MAX_ASSISTANT_MESSAGE_LENGTH = 1200;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const SESSION_RATE_LIMIT_REQUESTS = 12;
const IP_RATE_LIMIT_REQUESTS = 40;
const requestCounts = new Map();

const takeRequestSlot = (key, limit) => {
  const now = Date.now();
  const current = requestCounts.get(key);
  if (!current || current.expiresAt <= now) {
    requestCounts.set(key, { count: 1, expiresAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (current.count >= limit) return false;
  current.count += 1;
  if (requestCounts.size > 2000) {
    for (const [entryKey, value] of requestCounts) {
      if (value.expiresAt <= now) requestCounts.delete(entryKey);
    }
  }
  return true;
};

const isValidMessage = (message) =>
  message &&
  ["user", "assistant"].includes(message.role) &&
  typeof message.content === "string" &&
  message.content.trim().length > 0 &&
  message.content.length <= (
    message.role === "user" ? MAX_USER_MESSAGE_LENGTH : MAX_ASSISTANT_MESSAGE_LENGTH
  );

export const answerPublicReportChat = async (req, res) => {
  const clientKey = String(req.ip || req.socket?.remoteAddress || "unknown");
  const sessionKey = String(req.sessionID || "anonymous");
  if (
    !takeRequestSlot(`ip:${clientKey}`, IP_RATE_LIMIT_REQUESTS) ||
    !takeRequestSlot(`session:${sessionKey}`, SESSION_RATE_LIMIT_REQUESTS)
  ) {
    res.set("Retry-After", "60");
    return res.status(429).json({ error: "Too many chat messages. Please wait a minute and try again." });
  }

  const messages = req.body?.messages;
  if (
    !Array.isArray(messages) ||
    messages.length < 1 ||
    messages.length > MAX_MESSAGES ||
    messages.some((message) => !isValidMessage(message)) ||
    messages[0]?.role !== "user" ||
    messages.some((message, index) => index > 0 && message.role === messages[index - 1].role) ||
    messages.at(-1)?.role !== "user"
  ) {
    return res.status(400).json({ error: "The chat message is invalid. Please try again." });
  }

  try {
    const result = await generatePublicComlabAssistantReply(messages);
    return res.json(result);
  } catch (error) {
    console.error("[public-report-chat] Assistant request failed", {
      status: error.status || 500,
      code: error.code,
      upstreamStatus: error.upstreamStatus,
      upstreamMessage: error.upstreamMessage,
      message: error.message
    });
    return res.status(error.status || 500).json({
      error: error.code === "AI_NOT_CONFIGURED"
        ? "ComLab Assistant is not configured. Please contact an administrator."
        : error.code === "AI_RATE_LIMITED"
          ? "ComLab Assistant is temporarily unavailable. Please try again later."
          : error.status === 504
            ? "ComLab Assistant took too long to respond. Please try again."
            : error.code === "AI_UPSTREAM_ERROR" || error.code === "AI_UNREACHABLE"
              ? "ComLab Assistant is temporarily unavailable. Your message is kept—please try again."
            : "Unable to answer right now. Please try again."
    });
  }
};

export const continuePublicReportAfterLogin = async (req, res) => {
  const draft = normalizePublicReportDraft(req.body?.draft, String(req.body?.draft?.category || ""));
  if (!draft?.readyForReview) {
    return res.status(400).json({ error: "Complete the required report details before continuing." });
  }

  if (req.session?.userId) {
    return res.json({ redirect: "/student-report-equipment" });
  }

  req.session.redirectTo = "/student-report-equipment";
  return req.session.save((error) => {
    if (error) {
      console.error("[public-report-chat] Failed to save the report handoff session:", error);
      return res.status(500).json({ error: "Unable to continue to sign in. Please try again." });
    }
    return res.json({ login: "/login", register: "/register" });
  });
};
