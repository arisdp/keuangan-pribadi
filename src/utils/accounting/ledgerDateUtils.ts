import { toLocalYYYYMMDD } from '../dateAndAmountUtils';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatValidDateParts(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

const MAX_LEDGER_DATE_CACHE_SIZE = 4096;
const normalizedLedgerDateCache = new Map<string, string>();
const STRICT_YYYY_MM_DD_RE = /^\d{4}-\d{2}-\d{2}$/;

function storeLedgerDateCache(key: string, value: string): string {
  if (normalizedLedgerDateCache.size >= MAX_LEDGER_DATE_CACHE_SIZE) {
    const oldestKey = normalizedLedgerDateCache.keys().next().value;
    if (oldestKey !== undefined) {
      normalizedLedgerDateCache.delete(oldestKey);
    }
  }
  normalizedLedgerDateCache.set(key, value);
  return value;
}

/**
 * Menormalkan berbagai format tanggal transaksi (ISO timestamp, YYYY-MM-DD,
 * YYYY/MM/DD, DD/MM/YYYY, dan DD-MM-YYYY) menjadi format kanonis YYYY-MM-DD.
 * Menggunakan bounded Map cache & fast-path YYYY-MM-DD untuk menjaga performa dataset besar.
 */
export function normalizeLedgerDateYYYYMMDD(rawDate: unknown): string {
  if (typeof rawDate !== 'string') return '';
  const trimmed = rawDate.trim();
  if (!trimmed) return '';

  const cached = normalizedLedgerDateCache.get(trimmed);
  if (cached !== undefined) {
    return cached;
  }

  if (
    trimmed.length === 10 &&
    trimmed.charCodeAt(4) === 45 &&
    trimmed.charCodeAt(7) === 45 &&
    STRICT_YYYY_MM_DD_RE.test(trimmed)
  ) {
    const year = Number(trimmed.slice(0, 4));
    const month = Number(trimmed.slice(5, 7));
    const day = Number(trimmed.slice(8, 10));
    if (year >= 1900 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      if (day <= 28) {
        return storeLedgerDateCache(trimmed, trimmed);
      }
      const verified = formatValidDateParts(year, month, day);
      if (verified) {
        return storeLedgerDateCache(trimmed, verified);
      }
    }
  }

  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T|\s)/);
  if (isoMatch) {
    const formatted = formatValidDateParts(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3])
    );
    if (formatted) return storeLedgerDateCache(trimmed, formatted);
  }

  const slashYearFirstMatch = trimmed.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:$|T|\s)/);
  if (slashYearFirstMatch) {
    const formatted = formatValidDateParts(
      Number(slashYearFirstMatch[1]),
      Number(slashYearFirstMatch[2]),
      Number(slashYearFirstMatch[3])
    );
    if (formatted) return storeLedgerDateCache(trimmed, formatted);
  }

  const dayFirstMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:$|T|\s)/);
  if (dayFirstMatch) {
    const formatted = formatValidDateParts(
      Number(dayFirstMatch[3]),
      Number(dayFirstMatch[2]),
      Number(dayFirstMatch[1])
    );
    if (formatted) return storeLedgerDateCache(trimmed, formatted);
  }

  const parsedMs = Date.parse(trimmed);
  if (!Number.isNaN(parsedMs)) {
    const dt = new Date(parsedMs);
    const formatted = formatValidDateParts(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    if (formatted) return storeLedgerDateCache(trimmed, formatted);
  }

  return storeLedgerDateCache(trimmed, trimmed);
}

export function parseLocalDate(rawDate: unknown): Date | null {
  if (rawDate instanceof Date) {
    return Number.isNaN(rawDate.getTime())
      ? null
      : new Date(rawDate.getFullYear(), rawDate.getMonth(), rawDate.getDate());
  }
  const normalized = normalizeLedgerDateYYYYMMDD(rawDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return null;
  }
  const [y, m, d] = normalized.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export interface AdjustmentAccrualWindow {
  effectiveStartDate: string;
  durationDays: number;
  previousAdjustmentDate: string | null;
}

export function computeAdjustmentAccrualWindow(params: {
  assetStartDate?: string;
  cutoffDate: string;
  periodKey: string;
  previousPostedDates: string[];
}): AdjustmentAccrualWindow {
  const { assetStartDate, cutoffDate, periodKey, previousPostedDates } = params;
  const cutoffObj = parseLocalDate(cutoffDate);
  const monthStart = periodKey && periodKey.length >= 7 ? `${periodKey.slice(0, 7)}-01` : cutoffDate;

  const priorDates = (previousPostedDates || [])
    .filter((d) => Boolean(d) && d < cutoffDate && d.slice(0, 7) !== periodKey)
    .sort();
  const previousAdjustmentDate = priorDates.length > 0 ? priorDates[priorDates.length - 1] : null;

  let effectiveStartDate = monthStart;
  if (previousAdjustmentDate) {
    const prevObj = parseLocalDate(previousAdjustmentDate);
    if (prevObj) {
      prevObj.setDate(prevObj.getDate() + 1);
      const nextDayStr = toLocalYYYYMMDD(prevObj);
      effectiveStartDate =
        assetStartDate && assetStartDate > nextDayStr ? assetStartDate : nextDayStr;
    }
  } else if (assetStartDate && assetStartDate > monthStart) {
    effectiveStartDate = assetStartDate;
  }

  const startObj = parseLocalDate(effectiveStartDate);
  if (!startObj || !cutoffObj || startObj.getTime() > cutoffObj.getTime()) {
    return {
      effectiveStartDate,
      durationDays: 0,
      previousAdjustmentDate,
    };
  }

  const durationDays = Math.max(
    1,
    Math.floor((cutoffObj.getTime() - startObj.getTime()) / (1000 * 60 * 60 * 24)) + 1
  );

  return {
    effectiveStartDate,
    durationDays,
    previousAdjustmentDate,
  };
}
