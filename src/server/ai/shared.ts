import express from "express";
import { GoogleGenAI } from "@google/genai";
import { formatSafeServerError } from "../../utils/dbLogger";
import {
  buildInteractionParamsFromLegacyRequest,
  executeGeminiInteractionWithRetry,
  getGeminiErrorStatus,
  isGeminiApiKeyOrPermissionError,
  type LegacyGenerateContentRequest,
} from "../geminiInteractions";

export async function generateContentWithRetry(
  ai: GoogleGenAI,
  request: Parameters<GoogleGenAI["models"]["generateContent"]>[0],
  options?: { maxRetries?: number; baseDelayMs?: number; fallbackModel?: string }
) {
  const interactionParams = buildInteractionParamsFromLegacyRequest(
    request as unknown as LegacyGenerateContentRequest
  );
  return executeGeminiInteractionWithRetry(ai, interactionParams, options);
}

export function handleGeminiRouteError(
  res: express.Response,
  label: string,
  error: unknown,
  defaultMessage: string,
  options?: { includeCode?: boolean; fallbackStatus?: number }
) {
  const detectedStatus = getGeminiErrorStatus(error);
  const status =
    detectedStatus >= 400 && detectedStatus < 600
      ? detectedStatus
      : options?.fallbackStatus ?? 500;
  const safeErr = formatSafeServerError(error);

  if (status === 503 || status === 429) {
    console.warn(`[${label}] Upstream transient HTTP ${status}:`, safeErr);
  } else {
    console.error(`[${label} Error]:`, safeErr);
  }

  let message = defaultMessage;
  let code = "GEMINI_UPSTREAM_ERROR";
  if (status === 503) {
    message =
      "Layanan AI Gemini sedang padat sementara (HTTP 503). Silakan klik Coba Lagi beberapa saat lagi.";
    code = "GEMINI_UNAVAILABLE";
  } else if (status === 429) {
    message =
      "Batas permintaan layanan AI Gemini sementara tercapai (HTTP 429). Silakan coba lagi sebentar lagi.";
    code = "GEMINI_RATE_LIMITED";
  } else if (status === 403 || status === 400) {
    if (isGeminiApiKeyOrPermissionError(error)) {
      message =
        "Kunci API Gemini tidak valid atau belum memiliki izin. Periksa GEMINI_API_KEY di Settings > Secrets.";
      code = "GEMINI_API_KEY_INVALID";
    }
  }

  return res.status(status).json(
    options?.includeCode ? { error: message, code } : { error: message }
  );
}

export function requireGeminiApiKey(
  res: express.Response,
  featureName: string
): string | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    res.status(503).json({
      error: `Kunci API Gemini belum terkonfigurasi di server. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk menjalankan ${featureName}.`,
      code: "GEMINI_API_KEY_MISSING",
    });
    return null;
  }
  return apiKey;
}
