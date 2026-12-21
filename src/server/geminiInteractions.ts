import type { GoogleGenAI } from "@google/genai";

export type InteractionThinkingLevel = "minimal" | "low" | "medium" | "high" | "xhigh";

export interface LegacyGenerateContentRequest {
  model: string;
  contents: unknown;
  config?: {
    systemInstruction?: unknown;
    thinkingConfig?: {
      thinkingLevel?: unknown;
    };
    responseMimeType?: string;
    responseSchema?: unknown;
    tools?: Array<Record<string, unknown>>;
  };
}

export interface NormalizedInteractionResult {
  text: string;
  candidates: Array<{
    groundingMetadata: {
      groundingChunks: Array<{ web: { uri: string; title: string } }>;
      webSearchQueries: string[];
    };
  }>;
}

const VALID_JSON_SCHEMA_TYPES = new Set([
  "object",
  "array",
  "string",
  "number",
  "integer",
  "boolean",
  "null",
]);

const GEMINI_4_MODEL_PREFIX = "gemini-4-";
const XHIGH_SUPPORTED_MODELS = new Set(["gemini-4-hydrogen", "gemini-4-neon"]);

/**
 * Normalizes model names for the Interactions API (`ai.interactions.create`).
 * Maps legacy `gemini-2.5-flash` routes to `gemini-4-hydrogen` (recommended basic text model).
 */
export function normalizeGeminiInteractionModel(model?: string): string {
  const cleaned = String(model || "").trim();
  if (!cleaned || cleaned === "gemini-2.5-flash") {
    return "gemini-4-hydrogen";
  }
  return cleaned;
}

/**
 * Recursively converts legacy `@google/genai` `Type.*` (UPPERCASE) schemas
 * to standard lowercase JSON Schema accepted by `ai.interactions.create` `response_format.schema`.
 */
export function convertLegacySchemaToJsonSchema(schema: unknown): Record<string, unknown> | undefined {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) {
    return undefined;
  }

  const src = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  if (typeof src.type === "string") {
    const lowered = src.type.trim().toLowerCase();
    if (VALID_JSON_SCHEMA_TYPES.has(lowered)) {
      out.type = lowered;
    }
  }

  if (typeof src.description === "string" && src.description.trim()) {
    out.description = src.description;
  }

  if (Array.isArray(src.enum) && src.enum.length > 0) {
    out.enum = src.enum;
  }

  if (src.properties && typeof src.properties === "object" && !Array.isArray(src.properties)) {
    const convertedProps: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(src.properties as Record<string, unknown>)) {
      const convertedVal = convertLegacySchemaToJsonSchema(val);
      if (convertedVal) {
        convertedProps[key] = convertedVal;
      }
    }
    if (Object.keys(convertedProps).length > 0) {
      out.properties = convertedProps;
    }
  }

  if (src.items) {
    const convertedItems = convertLegacySchemaToJsonSchema(src.items);
    if (convertedItems) {
      out.items = convertedItems;
    }
  }

  if (Array.isArray(src.required)) {
    const reqFields = src.required
      .map((field) => String(field || "").trim())
      .filter(Boolean);
    if (reqFields.length > 0) {
      out.required = reqFields;
    }
  }

  if (typeof src.additionalProperties === "boolean") {
    out.additionalProperties = src.additionalProperties;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Normalizes thinking level into lowercase literals accepted by Interactions API `generation_config.thinking_level`.
 * Guards against unsupported model/level pairings (e.g. `minimal` on `gemini-4-*`).
 */
export function normalizeThinkingLevel(
  rawLevel: unknown,
  model: string
): InteractionThinkingLevel | undefined {
  if (typeof rawLevel !== "string") return undefined;
  const lowered = rawLevel.trim().toLowerCase();
  if (!["minimal", "low", "medium", "high", "xhigh"].includes(lowered)) {
    return undefined;
  }

  const level = lowered as InteractionThinkingLevel;
  if (level === "minimal" && model.startsWith(GEMINI_4_MODEL_PREFIX)) {
    return "low";
  }
  if (level === "xhigh" && !XHIGH_SUPPORTED_MODELS.has(model)) {
    return "high";
  }
  return level;
}

function normalizeInteractionInput(contents: unknown): unknown {
  if (typeof contents === "string") {
    return contents;
  }

  if (Array.isArray(contents)) {
    const blocks: Array<Record<string, unknown>> = [];
    for (const item of contents) {
      if (typeof item === "string") {
        blocks.push({ type: "text", text: item });
      } else if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>;
        if (typeof obj.text === "string") {
          blocks.push({ type: "text", text: obj.text });
        } else if (obj.inlineData && typeof obj.inlineData === "object") {
          const inline = obj.inlineData as Record<string, unknown>;
          const mimeType = String(inline.mimeType || "application/octet-stream");
          const data = String(inline.data || "");
          const blockType = mimeType.startsWith("image/")
            ? "image"
            : mimeType.startsWith("audio/")
              ? "audio"
              : mimeType.startsWith("video/")
                ? "video"
                : "document";
          blocks.push({
            type: blockType,
            mime_type: mimeType,
            data,
          });
        }
      }
    }
    return blocks.length > 0 ? blocks : String(contents);
  }

  return String(contents ?? "");
}

/**
 * Translates a legacy `ai.models.generateContent` request shape into a valid
 * `ai.interactions.create` payload compatible with `@google/genai >= 3.0.0` (`v1`).
 */
export function buildInteractionParamsFromLegacyRequest(
  request: LegacyGenerateContentRequest
): Record<string, unknown> {
  const model = normalizeGeminiInteractionModel(request.model);
  const params: Record<string, unknown> = {
    model,
    input: normalizeInteractionInput(request.contents),
    store: false,
  };

  const cfg = request.config;
  if (!cfg) {
    return params;
  }

  if (typeof cfg.systemInstruction === "string" && cfg.systemInstruction.trim()) {
    params.system_instruction = cfg.systemInstruction;
  }

  const thinkingLevel = normalizeThinkingLevel(cfg.thinkingConfig?.thinkingLevel, model);
  if (thinkingLevel) {
    params.generation_config = { thinking_level: thinkingLevel };
  }

  if (Array.isArray(cfg.tools) && cfg.tools.length > 0) {
    const mappedTools: Array<Record<string, unknown>> = [];
    for (const tool of cfg.tools) {
      if (tool && typeof tool === "object") {
        if ("googleSearch" in tool || tool.type === "google_search") {
          mappedTools.push({ type: "google_search" });
        } else if ("urlContext" in tool || tool.type === "url_context") {
          mappedTools.push({ type: "url_context" });
        }
      }
    }
    if (mappedTools.length > 0) {
      params.tools = mappedTools;
    }
  }

  const wantsJson =
    cfg.responseMimeType === "application/json" || Boolean(cfg.responseSchema);
  if (wantsJson) {
    const convertedSchema = convertLegacySchemaToJsonSchema(cfg.responseSchema);
    params.response_format = {
      type: "text",
      mime_type: "application/json",
      ...(convertedSchema ? { schema: convertedSchema } : {}),
    };
  }

  return params;
}

interface RawInteractionAnnotation {
  type?: unknown;
  url?: unknown;
  title?: unknown;
}

interface RawInteractionContentBlock {
  type?: unknown;
  annotations?: unknown;
}

interface RawInteractionStep {
  type?: unknown;
  content?: unknown;
  arguments?: { queries?: unknown };
}

interface RawInteractionLike {
  output_text?: unknown;
  steps?: unknown;
}

/**
 * Extracts text output and grounded web citations / search queries from an `Interaction`
 * into a shape compatible with route handlers reading `.text` and `.candidates[0].groundingMetadata`.
 */
export function extractInteractionResponse(interaction: unknown): NormalizedInteractionResult {
  const raw = (interaction && typeof interaction === "object"
    ? interaction
    : {}) as RawInteractionLike;
  const text = typeof raw.output_text === "string" ? raw.output_text : "";
  const seenUrls = new Set<string>();
  const groundingChunks: Array<{ web: { uri: string; title: string } }> = [];
  const webSearchQueries: string[] = [];

  const steps = Array.isArray(raw.steps) ? raw.steps : [];
  for (const step of steps) {
    if (!step || typeof step !== "object") continue;
    const typedStep = step as RawInteractionStep;

    if (typedStep.type === "model_output" && Array.isArray(typedStep.content)) {
      for (const block of typedStep.content) {
        if (!block || typeof block !== "object") continue;
        const typedBlock = block as RawInteractionContentBlock;
        if (typedBlock.type === "text" && Array.isArray(typedBlock.annotations)) {
          for (const ann of typedBlock.annotations) {
            if (!ann || typeof ann !== "object") continue;
            const typedAnn = ann as RawInteractionAnnotation;
            if (
              typedAnn.type === "url_citation" &&
              typeof typedAnn.url === "string" &&
              typedAnn.url.trim()
            ) {
              const uri = typedAnn.url.trim();
              if (!seenUrls.has(uri)) {
                seenUrls.add(uri);
                groundingChunks.push({
                  web: {
                    uri,
                    title:
                      typeof typedAnn.title === "string" && typedAnn.title.trim()
                        ? typedAnn.title.trim()
                        : uri,
                  },
                });
              }
            }
          }
        }
      }
    } else if (typedStep.type === "google_search_call") {
      const queries = typedStep.arguments?.queries;
      if (Array.isArray(queries)) {
        for (const q of queries) {
          const cleaned = String(q || "").trim();
          if (cleaned && !webSearchQueries.includes(cleaned)) {
            webSearchQueries.push(cleaned);
          }
        }
      }
    }
  }

  return {
    text,
    candidates: [
      {
        groundingMetadata: {
          groundingChunks,
          webSearchQueries,
        },
      },
    ],
  };
}

interface ErrorLike {
  message?: unknown;
  body?: unknown;
  status?: unknown;
  statusCode?: unknown;
  code?: unknown;
}

function asErrorLike(error: unknown): ErrorLike {
  return error && typeof error === "object" ? (error as ErrorLike) : {};
}

/**
 * Combines error message and HTTP body (used by `@google/genai` 3.x Interactions errors)
 * into a lowercase diagnostic string for status & error-type classification.
 */
export function getCombinedGeminiErrorText(error: unknown): string {
  const err = asErrorLike(error);
  const parts: string[] = [];
  if (typeof err.message === "string") parts.push(err.message);
  if (typeof err.body === "string") {
    parts.push(err.body);
  } else if (err.body && typeof err.body === "object") {
    try {
      parts.push(JSON.stringify(err.body));
    } catch {
      // ignore serialization failure
    }
  }
  return parts.join(" ").toLowerCase();
}

export function getGeminiErrorStatus(error: unknown): number {
  const err = asErrorLike(error);
  const rawStatus = Number(err.status ?? err.statusCode ?? err.code ?? 0);
  if (Number.isFinite(rawStatus) && rawStatus >= 400 && rawStatus < 600) {
    return rawStatus;
  }
  const msg = getCombinedGeminiErrorText(error);
  if (msg.includes("503") || msg.includes("unavailable") || msg.includes("overloaded")) return 503;
  if (msg.includes("429") || msg.includes("resource_exhausted") || msg.includes("quota")) return 429;
  if (msg.includes("403") || msg.includes("permission_denied")) return 403;
  if (msg.includes("api_key_invalid") || msg.includes("api key not valid")) return 400;
  return 500;
}

export function isGeminiApiKeyOrPermissionError(error: unknown): boolean {
  const combined = getCombinedGeminiErrorText(error);
  return (
    combined.includes("api_key_invalid") ||
    combined.includes("api key not valid") ||
    combined.includes("api_key") ||
    combined.includes("permission_denied")
  );
}

export function isTransientGeminiError(error: unknown): boolean {
  const status = getGeminiErrorStatus(error);
  if ([429, 500, 502, 503, 504].includes(status)) return true;
  const msg = getCombinedGeminiErrorText(error);
  return (
    msg.includes("unavailable") ||
    msg.includes("overloaded") ||
    msg.includes("high demand") ||
    msg.includes("timeout") ||
    msg.includes("econnreset") ||
    msg.includes("fetch failed")
  );
}

/**
 * Strips optional markdown code fences before parsing JSON responses.
 */
export function parseGeminiJsonResponse<T = Record<string, unknown>>(rawText: string): T {
  const trimmed = String(rawText || "").trim();
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  return JSON.parse(candidate) as T;
}

type InteractionCreateParams = Parameters<GoogleGenAI["interactions"]["create"]>[0];

/**
 * Executes a Gemini request via the modern Interactions API (`ai.interactions.create`)
 * with exponential backoff retry and transient fallback to `gemini-3.5-flash-lite`.
 */
export async function executeGeminiInteractionWithRetry(
  ai: GoogleGenAI,
  interactionParams: Record<string, unknown>,
  options?: { maxRetries?: number; baseDelayMs?: number; fallbackModel?: string }
): Promise<NormalizedInteractionResult> {
  const maxRetries = options?.maxRetries ?? 2;
  const baseDelayMs = options?.baseDelayMs ?? 600;
  const primaryModel = String(interactionParams.model || "gemini-4-hydrogen");
  const fallbackModel =
    options?.fallbackModel !== undefined
      ? options.fallbackModel
      : primaryModel !== "gemini-3.5-flash-lite"
        ? "gemini-3.5-flash-lite"
        : undefined;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const interaction = await ai.interactions.create(
        interactionParams as unknown as InteractionCreateParams
      );
      return extractInteractionResponse(interaction);
    } catch (err: unknown) {
      lastError = err;
      if (!isTransientGeminiError(err) || attempt === maxRetries) {
        break;
      }
      const jitter = Math.floor(Math.random() * 250);
      const delayMs = baseDelayMs * Math.pow(2, attempt) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  if (
    fallbackModel &&
    fallbackModel !== primaryModel &&
    isTransientGeminiError(lastError)
  ) {
    try {
      const fallbackParams: Record<string, unknown> = {
        ...interactionParams,
        model: fallbackModel,
      };
      if (fallbackParams.generation_config && typeof fallbackParams.generation_config === "object") {
        const nextGenConfig = { ...(fallbackParams.generation_config as Record<string, unknown>) };
        delete nextGenConfig.thinking_level;
        if (Object.keys(nextGenConfig).length > 0) {
          fallbackParams.generation_config = nextGenConfig;
        } else {
          delete fallbackParams.generation_config;
        }
      }
      const fallbackInteraction = await ai.interactions.create(
        fallbackParams as unknown as InteractionCreateParams
      );
      return extractInteractionResponse(fallbackInteraction);
    } catch (fallbackErr: unknown) {
      lastError = fallbackErr;
    }
  }

  throw lastError;
}
