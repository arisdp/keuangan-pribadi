import test from "node:test";
import assert from "node:assert/strict";
import {
  buildInteractionParamsFromLegacyRequest,
  convertLegacySchemaToJsonSchema,
  extractInteractionResponse,
  getGeminiErrorStatus,
  isGeminiApiKeyOrPermissionError,
  isTransientGeminiError,
  normalizeThinkingLevel,
  parseGeminiJsonResponse,
} from "./geminiInteractions";

test("convertLegacySchemaToJsonSchema lowercases Type enum values recursively", () => {
  const converted = convertLegacySchemaToJsonSchema({
    type: "OBJECT",
    properties: {
      headline: { type: "STRING", description: "Ringkasan" },
      keyDrivers: {
        type: "ARRAY",
        items: { type: "STRING" },
      },
      count: { type: "INTEGER" },
    },
    required: ["headline", "keyDrivers"],
  });

  assert.deepEqual(converted, {
    type: "object",
    properties: {
      headline: { type: "string", description: "Ringkasan" },
      keyDrivers: {
        type: "array",
        items: { type: "string" },
      },
      count: { type: "integer" },
    },
    required: ["headline", "keyDrivers"],
  });
});

test("buildInteractionParamsFromLegacyRequest builds valid Interactions API payload", () => {
  const params = buildInteractionParamsFromLegacyRequest({
    model: "gemini-4-hydrogen",
    contents: "Ringkas laporan laba rugi",
    config: {
      systemInstruction: "Anda analis keuangan.",
      thinkingConfig: { thinkingLevel: "LOW" },
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          headline: { type: "STRING" },
        },
        required: ["headline"],
      },
      tools: [{ googleSearch: {} }],
    },
  });

  assert.equal(params.model, "gemini-4-hydrogen");
  assert.equal(params.input, "Ringkas laporan laba rugi");
  assert.equal(params.store, false);
  assert.equal(params.system_instruction, "Anda analis keuangan.");
  assert.deepEqual(params.generation_config, { thinking_level: "low" });
  assert.deepEqual(params.tools, [{ type: "google_search" }]);
  assert.deepEqual(params.response_format, {
    type: "text",
    mime_type: "application/json",
    schema: {
      type: "object",
      properties: {
        headline: { type: "string" },
      },
      required: ["headline"],
    },
  });
});

test("buildInteractionParamsFromLegacyRequest maps gemini-2.5-flash to gemini-4-hydrogen", () => {
  const params = buildInteractionParamsFromLegacyRequest({
    model: "gemini-2.5-flash",
    contents: "Analisis pengeluaran",
    config: {
      responseMimeType: "application/json",
    },
  });

  assert.equal(params.model, "gemini-4-hydrogen");
  assert.equal(params.store, false);
  assert.deepEqual(params.response_format, {
    type: "text",
    mime_type: "application/json",
  });
});

test("normalizeThinkingLevel prevents minimal on gemini-4-* models", () => {
  assert.equal(normalizeThinkingLevel("MINIMAL", "gemini-4-hydrogen"), "low");
  assert.equal(normalizeThinkingLevel("LOW", "gemini-4-hydrogen"), "low");
  assert.equal(normalizeThinkingLevel("MINIMAL", "gemini-3.5-flash-lite"), "minimal");
});

test("extractInteractionResponse extracts output_text, url_citations, and search queries", () => {
  const result = extractInteractionResponse({
    output_text: '{"headline":"Surplus naik 12%"}',
    steps: [
      {
        type: "google_search_call",
        arguments: { queries: ["suku bunga KPR 2026"] },
      },
      {
        type: "model_output",
        content: [
          {
            type: "text",
            text: '{"headline":"Surplus naik 12%"}',
            annotations: [
              {
                type: "url_citation",
                url: "https://www.bi.go.id/id/default.aspx",
                title: "Bank Indonesia",
              },
            ],
          },
        ],
      },
    ],
  });

  assert.equal(result.text, '{"headline":"Surplus naik 12%"}');
  assert.deepEqual(result.candidates[0].groundingMetadata.groundingChunks, [
    {
      web: {
        uri: "https://www.bi.go.id/id/default.aspx",
        title: "Bank Indonesia",
      },
    },
  ]);
  assert.deepEqual(result.candidates[0].groundingMetadata.webSearchQueries, [
    "suku bunga KPR 2026",
  ]);
});

test("error helpers detect Interactions BadRequestError body for API_KEY_INVALID and transient statuses", () => {
  const keyErr = {
    name: "BadRequestError",
    status: 400,
    statusCode: 400,
    message: '400 API error occurred: {"httpMeta":{}}',
    body: '{"error":{"code":400,"message":"API key not valid.","details":[{"reason":"API_KEY_INVALID"}]}}',
  };
  assert.equal(getGeminiErrorStatus(keyErr), 400);
  assert.equal(isGeminiApiKeyOrPermissionError(keyErr), true);
  assert.equal(isTransientGeminiError(keyErr), false);

  const busyErr = { statusCode: 503, message: "Service unavailable" };
  assert.equal(getGeminiErrorStatus(busyErr), 503);
  assert.equal(isTransientGeminiError(busyErr), true);
});

test("parseGeminiJsonResponse handles plain JSON and fenced JSON", () => {
  assert.deepEqual(parseGeminiJsonResponse('{"ok":true}'), { ok: true });
  assert.deepEqual(parseGeminiJsonResponse('```json\n{"ok":true}\n```'), { ok: true });
});
