export class GeminiChatCompletionError extends Error {
  constructor(message, status = 502, code = "AI_UPSTREAM_ERROR") {
    super(message);
    this.name = "GeminiChatCompletionError";
    this.status = status;
    this.code = code;
  }
}

export async function requestGeminiChatCompletion(
  messages,
  requestOptions,
  serviceName,
  {
    apiKey = process.env.GEMINI_API_KEY,
    model = process.env.GEMINI_CHAT_MODEL || "gemini-4-hydrogen",
    fetchImpl = fetch
  } = {}
) {
  if (!apiKey) {
    throw new GeminiChatCompletionError(`${serviceName} Gemini fallback is not configured.`, 503, "AI_NOT_CONFIGURED");
  }

  const systemInstruction = messages
    .filter((message) => message.role === "system")
    .map((message) => String(message.content || ""))
    .join("\n");
  const contents = messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: String(message.content || "") }]
    }));
  const generationConfig = {
    temperature: Number.isFinite(requestOptions?.temperature) ? requestOptions.temperature : 0.3
  };
  if (Number.isFinite(requestOptions?.max_tokens)) {
    generationConfig.maxOutputTokens = requestOptions.max_tokens;
  }
  if (requestOptions?.response_format?.type === "json_object") {
    generationConfig.responseMimeType = "application/json";
  }

  let response;
  try {
    response = await fetchImpl(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          ...(systemInstruction ? { systemInstruction: { parts: [{ text: systemInstruction }] } } : {}),
          contents,
          generationConfig
        }),
        signal: AbortSignal.timeout(20000)
      }
    );
  } catch (error) {
    const timedOut = error.name === "TimeoutError" || error.name === "AbortError";
    throw new GeminiChatCompletionError(
      timedOut ? `${serviceName} Gemini fallback timed out.` : `Unable to reach ${serviceName} Gemini fallback.`,
      timedOut ? 504 : 502,
      timedOut ? "AI_TIMEOUT" : "AI_UNREACHABLE"
    );
  }

  if (!response.ok) {
    throw new GeminiChatCompletionError(
      response.status === 429
        ? `${serviceName} Gemini fallback is temporarily rate-limited.`
        : `${serviceName} Gemini fallback returned an error.`,
      response.status === 429 ? 503 : 502,
      response.status === 429 ? "AI_RATE_LIMITED" : "AI_UPSTREAM_ERROR"
    );
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw new GeminiChatCompletionError(`${serviceName} Gemini fallback returned an invalid response.`, 502, "AI_INVALID_RESPONSE");
  }

  const content = result?.candidates?.[0]?.content?.parts
    ?.map((part) => typeof part?.text === "string" ? part.text : "")
    .join("")
    .trim();
  if (!content) {
    throw new GeminiChatCompletionError(`${serviceName} Gemini fallback did not return an answer.`, 502, "AI_EMPTY_RESPONSE");
  }
  return { choices: [{ message: { content } }] };
}

export class ChatProviderFallbackError extends Error {
  constructor(message, status = 502, code = "AI_UPSTREAM_ERROR") {
    super(message);
    this.name = "ChatProviderFallbackError";
    this.status = status;
    this.code = code;
  }
}

export async function requestChatCompletionWithGeminiFallback({
  primaryRequest,
  messages,
  requestOptions,
  serviceName,
  geminiApiKey = process.env.GEMINI_API_KEY,
  geminiModel = process.env.GEMINI_CHAT_MODEL || "gemini-4-hydrogen",
  fetchImpl = fetch
}) {
  try {
    return await primaryRequest();
  } catch (primaryError) {
    if (!geminiApiKey) throw primaryError;
    console.warn(`[${serviceName}] Groq unavailable; trying Gemini fallback.`, {
      status: primaryError.status || 502,
      code: primaryError.code || "AI_UPSTREAM_ERROR"
    });

    try {
      return await requestGeminiChatCompletion(messages, requestOptions, serviceName, {
        apiKey: geminiApiKey,
        model: geminiModel,
        fetchImpl
      });
    } catch (geminiError) {
      const status = primaryError.status === 504 || geminiError.status === 504 ? 504
        : primaryError.status === 503 && geminiError.status === 503 ? 503
          : 502;
      const code = status === 504 ? "AI_TIMEOUT"
        : primaryError.code === "AI_RATE_LIMITED" && geminiError.code === "AI_RATE_LIMITED"
          ? "AI_RATE_LIMITED"
          : "AI_UPSTREAM_ERROR";
      throw new ChatProviderFallbackError(
        `${serviceName} is unavailable from both Groq and Gemini.`,
        status,
        code
      );
    }
  }
}
