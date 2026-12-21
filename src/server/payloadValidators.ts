import type { Request, Response } from "express";

export type JsonRecord = Record<string, unknown>;

export function isPlainRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Ensures the Express request body is a JSON object (not null, primitive, or array).
 * Responds with 400 Bad Request and returns null when invalid.
 */
export function requireJsonObjectBody(
  req: Request,
  res: Response,
  errorMessage = "Payload permintaan harus berupa objek JSON yang valid."
): JsonRecord | null {
  if (!isPlainRecord(req.body)) {
    res.status(400).json({ error: errorMessage });
    return null;
  }
  return req.body;
}

export function asRecord(value: unknown): JsonRecord {
  return isPlainRecord(value) ? value : {};
}

export function asRecordArray(value: unknown): JsonRecord[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is JsonRecord => isPlainRecord(item));
}

export function asStringArray(value: unknown, maxLength?: number): string[] {
  if (!Array.isArray(value)) return [];
  const mapped = value
    .map((item) => (typeof item === "string" ? item.trim() : String(item ?? "").trim()))
    .filter(Boolean);
  return typeof maxLength === "number" ? mapped.slice(0, maxLength) : mapped;
}

export function asTrimmedString(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value).trim();
  return fallback;
}

export function asFiniteNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function asOptionalFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function asBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "1" || value === 1) return true;
  if (value === "false" || value === "0" || value === 0) return false;
  return fallback;
}

export function getErrorMessage(error: unknown, fallback = "Terjadi kesalahan tak terduga."): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  if (isPlainRecord(error) && typeof error.message === "string" && error.message.trim()) {
    return error.message;
  }
  return fallback;
}

export function getErrorCode(error: unknown): string | undefined {
  if (!isPlainRecord(error)) return undefined;
  const direct = error.code;
  if (typeof direct === "string" && direct.trim()) return direct;
  if (isPlainRecord(error.cause) && typeof error.cause.code === "string" && error.cause.code.trim()) {
    return error.cause.code;
  }
  return undefined;
}
