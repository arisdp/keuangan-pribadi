import { Transaction, TransactionType } from '../types';
import {
  CategoryNode,
  getUnifiedCategoryOptionsForType,
} from '../categoryHierarchy';
import { normalizeLedgerDateYYYYMMDD, toLocalYYYYMMDD } from './accountingEngine';

export type StatementSourceFormat =
  | 'auto'
  | 'bca'
  | 'mandiri'
  | 'bri'
  | 'bni'
  | 'ewallet'
  | 'generic_csv'
  | 'notification';

export type ResolvedStatementFormat = Exclude<StatementSourceFormat, 'auto'>;

export interface GenericCsvColumnMapping {
  dateCol: number;
  descCol: number;
  amountCol: number | null;
  debitCol: number | null;
  creditCol: number | null;
  typeCol: number | null;
  hasHeader: boolean;
}

export interface CsvTablePreview {
  delimiter: ',' | ';' | '\t';
  headers: string[];
  rows: string[][];
  suggestedMapping: GenericCsvColumnMapping;
}

export interface DuplicateMatchInfo {
  kind: 'ledger_exact' | 'ledger_likely' | 'batch_duplicate';
  matchedTxId?: string;
  matchedDate: string;
  matchedDescription: string;
  matchedAmount: number;
  reason: string;
}

export interface ParsedStatementRow {
  rowId: string;
  date: string;
  description: string;
  rawLine: string;
  amount: number;
  type: TransactionType;
  category: string;
  categoryConfidence: 'high' | 'medium' | 'low';
  categoryReason: string;
  sourceFormat: ResolvedStatementFormat;
  detectedMerchant?: string;
  duplicate: DuplicateMatchInfo | null;
  selected: boolean;
}

export interface StatementParseResult {
  detectedFormat: ResolvedStatementFormat;
  rows: ParsedStatementRow[];
  skippedLines: number;
  warnings: string[];
  csvPreview?: CsvTablePreview;
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  agu: 8,
  ags: 8,
  agst: 8,
  agustus: 8,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  des: 12,
  desember: 12,
  dec: 12,
  december: 12,
};

const pad2 = (n: number): string => String(n).padStart(2, '0');

const isValidCalendarDate = (year: number, month: number, day: number): boolean => {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
};

export function parseIndonesianDate(raw: string, referenceYear?: number): string | null {
  const cleaned = (raw || '').replace(/["']/g, '').trim();
  if (!cleaned) return null;

  const fallbackYear = referenceYear ?? new Date().getFullYear();

  // 1. ISO YYYY-MM-DD or YYYY/MM/DD (optionally with timestamp)
  const isoMatch = cleaned.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmy4 = cleaned.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/);
  if (dmy4) {
    const d = Number(dmy4[1]);
    const m = Number(dmy4[2]);
    const y = Number(dmy4[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // 3. DD/MM/YY or DD-MM-YY
  const dmy2 = cleaned.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})\b/);
  if (dmy2) {
    const d = Number(dmy2[1]);
    const m = Number(dmy2[2]);
    const y = 2000 + Number(dmy2[3]);
    if (isValidCalendarDate(y, m, d)) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // 4. DD Mon YYYY or DD Bulan YYYY (e.g. "17 Des 2026", "5 Agustus 2025", "17 Des")
  const namedMonth = cleaned.match(
    /\b(\d{1,2})[\s-]+([A-Za-z]{3,10})(?:[\s,-]+(20\d{2}|\d{2}))?\b/
  );
  if (namedMonth) {
    const d = Number(namedMonth[1]);
    const monthKey = namedMonth[2].toLowerCase();
    const m = MONTH_MAP[monthKey];
    if (m) {
      const rawYear = namedMonth[3];
      const y = rawYear
        ? rawYear.length === 2
          ? 2000 + Number(rawYear)
          : Number(rawYear)
        : fallbackYear;
      if (isValidCalendarDate(y, m, d)) {
        return `${y}-${pad2(m)}-${pad2(d)}`;
      }
    }
  }

  // 5. KlikBCA short format DD/MM (without year)
  const dmOnly = cleaned.match(/(?:^|\s)(\d{1,2})\/(\d{1,2})(?:\s|$)/);
  if (dmOnly) {
    const d = Number(dmOnly[1]);
    const m = Number(dmOnly[2]);
    if (isValidCalendarDate(fallbackYear, m, d)) {
      return `${fallbackYear}-${pad2(m)}-${pad2(d)}`;
    }
  }

  return null;
}

export interface ParsedAmountResult {
  amount: number;
  directionHint: 'debit' | 'credit' | null;
}

export function parseIndonesianAmount(raw: string): ParsedAmountResult {
  const text = (raw || '').replace(/["']/g, '').trim();
  if (!text) return { amount: 0, directionHint: null };

  const upper = text.toUpperCase();
  let directionHint: 'debit' | 'credit' | null = null;

  if (
    /\b(DB|DR|DEBIT|DEBET|KELUAR|OUT)\b/.test(upper) ||
    /^\s*-/.test(text) ||
    /-\s*RP/i.test(text) ||
    /^\(.*\)$/.test(text)
  ) {
    directionHint = 'debit';
  } else if (/\b(CR|CREDIT|KREDIT|MASUK|IN)\b/.test(upper) || /^\s*\+/.test(text) || /\+\s*RP/i.test(text)) {
    directionHint = 'credit';
  }

  // Handle shorthand suffixes like "45rb", "1,5jt", "250k"
  const shorthand = text.match(/(\d+(?:[.,]\d+)?)\s*(rb|ribu|k|jt|juta)\b/i);
  if (shorthand) {
    const num = Number(shorthand[1].replace(',', '.'));
    const unit = shorthand[2].toLowerCase();
    const mult = unit === 'jt' || unit === 'juta' ? 1_000_000 : 1_000;
    if (Number.isFinite(num) && num > 0) {
      return { amount: Math.round(num * mult), directionHint };
    }
  }

  // Strip currency and labels
  const numCandidate = text
    .replace(/IDR|RP\.?/gi, '')
    .replace(/\b(DB|DR|CR|DEBIT|DEBET|KREDIT|CREDIT|MASUK|KELUAR)\b/gi, '')
    .replace(/[()+\-\s]/g, '');

  const match = numCandidate.match(/\d[\d.,]*/);
  if (!match) return { amount: 0, directionHint };

  let numericStr = match[0];
  const hasComma = numericStr.includes(',');
  const hasDot = numericStr.includes('.');

  if (hasComma && hasDot) {
    // Whichever appears last is the decimal separator
    const lastComma = numericStr.lastIndexOf(',');
    const lastDot = numericStr.lastIndexOf('.');
    if (lastComma > lastDot) {
      // Indonesian: 1.250.000,50
      numericStr = numericStr.replace(/\./g, '').replace(',', '.');
    } else {
      // US/KlikBCA: 1,250,000.50
      numericStr = numericStr.replace(/,/g, '');
    }
  } else if (hasDot) {
    const parts = numericStr.split('.');
    const lastPart = parts[parts.length - 1];
    // If multiple dots (1.250.000) or single dot with 3 trailing digits (45.000), dots are thousands separators
    if (parts.length > 2 || lastPart.length === 3) {
      numericStr = numericStr.replace(/\./g, '');
    }
  } else if (hasComma) {
    const parts = numericStr.split(',');
    const lastPart = parts[parts.length - 1];
    if (parts.length > 2 || lastPart.length === 3) {
      numericStr = numericStr.replace(/,/g, '');
    } else {
      numericStr = numericStr.replace(',', '.');
    }
  }

  const parsed = Number(numericStr);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { amount: 0, directionHint };
  }

  return { amount: Math.round(parsed), directionHint };
}

export function detectCsvDelimiter(text: string): ',' | ';' | '\t' {
  const sampleLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, 15);

  const scoreDelimiter = (delim: ',' | ';' | '\t'): number => {
    const counts = sampleLines.map((line) => parseDelimitedLine(line, delim).length);
    const multiColLines = counts.filter((c) => c >= 3);
    if (multiColLines.length === 0) return 0;
    const avgCols = multiColLines.reduce((s, c) => s + c, 0) / multiColLines.length;
    return multiColLines.length * 10 + avgCols;
  };

  const tabScore = scoreDelimiter('\t');
  const semiScore = scoreDelimiter(';');
  const commaScore = scoreDelimiter(',');

  if (tabScore >= semiScore && tabScore >= commaScore && tabScore > 0) return '\t';
  if (semiScore > commaScore && semiScore > 0) return ';';
  return ',';
}

export function parseDelimitedLine(line: string, delimiter: ',' | ';' | '\t'): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

const isHeaderRowLike = (cells: string[]): boolean => {
  const joined = cells.join(' ').toLowerCase();
  const headerKeywords = [
    'tanggal',
    'tgl',
    'date',
    'waktu',
    'keterangan',
    'deskripsi',
    'uraian',
    'remark',
    'description',
    'jumlah',
    'nominal',
    'amount',
    'debit',
    'debet',
    'kredit',
    'credit',
    'saldo',
    'balance',
    'mutasi',
    'tipe',
    'type',
  ];
  let hits = 0;
  for (const kw of headerKeywords) {
    if (joined.includes(kw)) hits++;
  }
  return hits >= 2;
};

const isSummaryOrMetaRow = (rawLine: string, cells: string[]): boolean => {
  const lower = rawLine.toLowerCase().trim();
  if (!lower) return true;
  if (
    /^(no\.?\s*rekening|account\s*no|nama\s*rekening|mata\s*uang|currency|periode|period|saldo\s*awal|saldo\s*akhir|total\s*mutasi|mutasi\s*debet|mutasi\s*kredit|starting\s*balance|ending\s*balance|cabang\s*:|dicetak)/i.test(
      lower
    )
  ) {
    return true;
  }
  if (cells.length >= 2 && /^(saldo\s*awal|saldo\s*akhir|mutasi\s*kredit|mutasi\s*debet|total)/i.test(cells[0])) {
    return true;
  }
  return false;
};

export function buildCsvTablePreview(rawText: string): CsvTablePreview {
  const delimiter = detectCsvDelimiter(rawText);
  const rawLines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const parsedLines = rawLines.map((line) => ({
    raw: line,
    cells: parseDelimitedLine(line, delimiter),
  }));

  // Find the most likely header row (skip bank metadata preamble lines like KlikBCA's top 4 lines)
  let headerIdx = -1;
  for (let i = 0; i < Math.min(parsedLines.length, 15); i++) {
    if (parsedLines[i].cells.length >= 3 && isHeaderRowLike(parsedLines[i].cells)) {
      headerIdx = i;
      break;
    }
  }

  let headers: string[] = [];
  let dataRows: string[][] = [];
  let hasHeader = false;

  if (headerIdx >= 0) {
    hasHeader = true;
    headers = parsedLines[headerIdx].cells.map((c, idx) => c || `Kolom ${idx + 1}`);
    dataRows = parsedLines
      .slice(headerIdx + 1)
      .filter((item) => !isSummaryOrMetaRow(item.raw, item.cells) && item.cells.length >= 2)
      .map((item) => item.cells);
  } else {
    const maxCols = parsedLines.reduce((m, item) => Math.max(m, item.cells.length), 0);
    headers = Array.from({ length: maxCols }, (_, idx) => `Kolom ${idx + 1}`);
    dataRows = parsedLines
      .filter((item) => !isSummaryOrMetaRow(item.raw, item.cells) && item.cells.length >= 2)
      .map((item) => item.cells);
  }

  const suggestedMapping = inferColumnMapping(headers, dataRows, hasHeader);

  return {
    delimiter,
    headers,
    rows: dataRows,
    suggestedMapping,
  };
}

function inferColumnMapping(
  headers: string[],
  rows: string[][],
  hasHeader: boolean
): GenericCsvColumnMapping {
  const lowerHeaders = headers.map((h) => h.toLowerCase());

  const findCol = (patterns: RegExp[], exclude: number[] = []): number => {
    for (let i = 0; i < lowerHeaders.length; i++) {
      if (exclude.includes(i)) continue;
      if (patterns.some((p) => p.test(lowerHeaders[i]))) return i;
    }
    return -1;
  };

  let dateCol = findCol([/tanggal/, /\btgl\b/, /date/, /waktu/, /time/]);
  let descCol = findCol(
    [/keterangan/, /deskripsi/, /uraian/, /remark/, /description/, /merchant/, /detail/, /catatan/, /memo/, /transaksi/],
    dateCol >= 0 ? [dateCol] : []
  );
  const debitCol = findCol([/debet/, /debit/, /keluar/, /pengeluaran/, /outflow/]);
  const creditCol = findCol([/kredit/, /credit/, /masuk/, /pemasukan/, /inflow/], debitCol >= 0 ? [debitCol] : []);
  let amountCol = findCol(
    [/jumlah/, /nominal/, /amount/, /mutasi/, /nilai/, /total/],
    [debitCol, creditCol].filter((i) => i >= 0)
  );
  const typeCol = findCol(
    [/\bcr\/?db\b/, /\bdb\/?cr\b/, /tipe/, /type/, /jenis/, /arah/, /dk/, /d\/c/],
    [dateCol, descCol, debitCol, creditCol, amountCol].filter((i) => i >= 0)
  );

  // Content-based fallback inference when headers are generic or absent
  const sample = rows.slice(0, 10);
  if (dateCol < 0 && sample.length > 0) {
    for (let c = 0; c < headers.length; c++) {
      const dateHits = sample.filter((r) => parseIndonesianDate(r[c] || '') !== null).length;
      if (dateHits >= Math.ceil(sample.length * 0.5)) {
        dateCol = c;
        break;
      }
    }
  }
  if (dateCol < 0) dateCol = 0;

  if (descCol < 0 && sample.length > 0) {
    let bestCol = -1;
    let bestAvgLen = 0;
    for (let c = 0; c < headers.length; c++) {
      if (c === dateCol || c === debitCol || c === creditCol || c === amountCol || c === typeCol) continue;
      const nonNumericCells = sample.map((r) => (r[c] || '').trim()).filter((v) => v.length > 0 && !/^[\d.,\s+-]+$/.test(v));
      if (nonNumericCells.length === 0) continue;
      const avgLen = nonNumericCells.reduce((s, v) => s + v.length, 0) / nonNumericCells.length;
      if (avgLen > bestAvgLen) {
        bestAvgLen = avgLen;
        bestCol = c;
      }
    }
    descCol = bestCol >= 0 ? bestCol : Math.min(1, Math.max(0, headers.length - 1));
  }

  if (debitCol < 0 && creditCol < 0 && amountCol < 0 && sample.length > 0) {
    for (let c = 0; c < headers.length; c++) {
      if (c === dateCol || c === descCol || c === typeCol) continue;
      if (/saldo|balance/i.test(lowerHeaders[c] || '')) continue;
      const amtHits = sample.filter((r) => parseIndonesianAmount(r[c] || '').amount > 0).length;
      if (amtHits >= Math.ceil(sample.length * 0.5)) {
        amountCol = c;
        break;
      }
    }
  }

  return {
    dateCol,
    descCol: descCol >= 0 ? descCol : 1,
    amountCol: amountCol >= 0 ? amountCol : null,
    debitCol: debitCol >= 0 ? debitCol : null,
    creditCol: creditCol >= 0 ? creditCol : null,
    typeCol: typeCol >= 0 ? typeCol : null,
    hasHeader,
  };
}

export function detectStatementSourceFormat(rawText: string): ResolvedStatementFormat {
  const lower = rawText.toLowerCase();
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // Check if clearly structured CSV / TSV (at least 1 header or >=2 lines with >=3 delimited cells)
  const delim = detectCsvDelimiter(rawText);
  const delimitedRowCount = lines.filter((l) => parseDelimitedLine(l, delim).length >= 3).length;
  const isTabular = delimitedRowCount >= 2 || (delimitedRowCount >= 1 && lines.some((l) => isHeaderRowLike(parseDelimitedLine(l, delim))));

  if (!isTabular) {
    // Check if notification/SMS/WhatsApp text vs freeform pasted bank mutasi
    if (
      /m-transfer|berhasil|pembayaran.*sebesar|transaksi.*sebesar|anda telah|terima kasih|qris|saldo anda|livin|brimo|gopay|ovo|dana|shopeepay|flazz|e-money|brizzi|tapcash/i.test(
        lower
      )
    ) {
      return 'notification';
    }
    // Check if lines start with dates like KlikBCA/Mandiri/BRI pasted rows
    const datePrefixedCount = lines.filter((l) => parseIndonesianDate(l.slice(0, 20)) !== null).length;
    if (datePrefixedCount >= 1) {
      if (/trsf e-banking|flazz|bca|bi-fast|db\b|cr\b/i.test(lower)) return 'bca';
      if (/livin|mandiri|e-money/i.test(lower)) return 'mandiri';
      if (/brimo|brizzi|bri\b/i.test(lower)) return 'bri';
      if (/wondr|tapcash|bni\b/i.test(lower)) return 'bni';
      if (/gopay|ovo|dana|shopeepay|linkaja|isaku|astrapay/i.test(lower)) return 'ewallet';
      return 'notification';
    }
    return 'notification';
  }

  // Tabular bank/e-wallet format detection
  if (
    lower.includes('klikbca') ||
    lower.includes('mybca') ||
    (lower.includes('cabang') && lower.includes('keterangan') && lower.includes('jumlah')) ||
    lower.includes('trsf e-banking')
  ) {
    return 'bca';
  }
  if (lower.includes('livin') || lower.includes('mandiri') || (lower.includes('posting date') && lower.includes('remark'))) {
    return 'mandiri';
  }
  if (lower.includes('tgl_tran') || lower.includes('mutasi_debet') || lower.includes('brimo') || lower.includes('bank bri')) {
    return 'bri';
  }
  if (lower.includes('post date') || lower.includes('cr/db') || lower.includes('wondr') || lower.includes('bank bni')) {
    return 'bni';
  }
  if (/gopay|ovo|dana|shopeepay|linkaja|flazz|e-money|emoney|brizzi|tapcash|jakcard|merchant|e-wallet/i.test(lower)) {
    return 'ewallet';
  }

  return 'generic_csv';
}

// ============================================================================
// SMART AUTO-CATEGORIZATION (MERCHANT RULES + HISTORICAL LEDGER SIMILARITY)
// ============================================================================

const NOISE_TOKENS = new Set([
  'trsf',
  'transfer',
  'e-banking',
  'ebanking',
  'db',
  'cr',
  'dr',
  'debit',
  'debet',
  'kredit',
  'credit',
  'qris',
  'bi-fast',
  'bifast',
  'switching',
  'transaksi',
  'pembayaran',
  'payment',
  'berhasil',
  'sukses',
  'sebesar',
  'pada',
  'tanggal',
  'dari',
  'untuk',
  'ke',
  'di',
  'via',
  'oleh',
  'pt',
  'tbk',
  'cv',
  'id',
  'indonesia',
  'jakarta',
  'selatan',
  'pusat',
  'barat',
  'timur',
  'utara',
  'bandung',
  'surabaya',
  'rp',
  'idr',
  'no',
  'ref',
  'rek',
  'rekening',
  'saldo',
  'bank',
  'atm',
  'edc',
  'pos',
]);

export function normalizeMerchantTokens(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 3 && !/^\d+$/.test(tok) && !NOISE_TOKENS.has(tok));
}

interface MerchantCategoryRule {
  keywords: string[];
  targetType?: TransactionType;
  preferredCategories: string[];
  label: string;
}

const INDONESIAN_MERCHANT_RULES: MerchantCategoryRule[] = [
  {
    label: 'Gaji & Penghasilan',
    targetType: 'income',
    keywords: ['gaji', 'payroll', 'salary', 'upah', 'tunjangan', 'thr', 'bonus', 'honorarium', 'komisi', 'insentif'],
    preferredCategories: ['Gaji', 'Gaji & Tunjangan', 'Bonus', 'Penghasilan'],
  },
  {
    label: 'Dividen & Hasil Investasi',
    targetType: 'income',
    keywords: ['dividen', 'kupon', 'bunga deposito', 'bagi hasil', 'pencairan reksa', 'cashback', 'refund'],
    preferredCategories: ['Dividen', 'Bunga', 'Investasi', 'Penghasilan Lainnya', 'Cashback'],
  },
  {
    label: 'Makanan & Minuman',
    targetType: 'expense',
    keywords: [
      'gofood',
      'grabfood',
      'shopeefood',
      'starbucks',
      'kopi kenangan',
      'fore coffee',
      'janji jiwa',
      'point coffee',
      'kopi',
      'coffee',
      'cafe',
      'kafe',
      'resto',
      'restoran',
      'warung',
      'warteg',
      'padang',
      'bakso',
      'mie',
      'soto',
      'ayam',
      'mcd',
      'mcdonald',
      'kfc',
      'hokben',
      'solaria',
      'pizza',
      'sushi',
      'bakery',
      'roti',
      'makan',
      'kuliner',
      'mixue',
      'chatime',
    ],
    preferredCategories: ['Makanan & Minuman', 'Makanan', 'Konsumsi', 'Kopi', 'Jajan'],
  },
  {
    label: 'Belanja Harian / Minimarket',
    targetType: 'expense',
    keywords: [
      'indomaret',
      'alfamart',
      'alfamidi',
      'lawson',
      'familymart',
      'superindo',
      'hypermart',
      'transmart',
      'lotte mart',
      'lottemart',
      'ranch market',
      'farmers market',
      'hero',
      'aeon',
      'grand lucky',
      'groceries',
      'sembako',
      'minimarket',
      'supermarket',
      'sayurbox',
      'astro',
    ],
    preferredCategories: ['Belanja Harian', 'Groceries', 'Kebutuhan Pokok', 'Rumah Tangga', 'Belanja'],
  },
  {
    label: 'Transportasi, BBM & Tol',
    targetType: 'expense',
    keywords: [
      'pertamina',
      'mypertamina',
      'spbu',
      'shell',
      'bp akr',
      'vivo spbu',
      'bensin',
      'bbm',
      'pertamax',
      'pertalite',
      'grab',
      'grabbike',
      'grabcar',
      'gojek',
      'goride',
      'gocar',
      'bluebird',
      'maxim',
      'indrive',
      'kai',
      'commuter',
      'krl',
      'whoosh',
      'mrt',
      'lrt',
      'transjakarta',
      'jaklingko',
      'damri',
      'tol',
      'e-toll',
      'etoll',
      'jasa marga',
      'parkir',
      'secure parking',
      'flazz',
      'brizzi',
      'tapcash',
      'e-money',
      'garuda',
      'citilink',
      'lion air',
      'airasia',
      'traveloka',
      'tiket.com',
    ],
    preferredCategories: ['Transportasi', 'BBM', 'Bensin', 'Tol & Parkir', 'Travel'],
  },
  {
    label: 'Tagihan & Utilitas',
    targetType: 'expense',
    keywords: [
      'pln',
      'token listrik',
      'listrik',
      'pdam',
      'pam jaya',
      'indihome',
      'biznet',
      'first media',
      'myrepublic',
      'cbn',
      'telkomsel',
      'halo',
      'by.u',
      'xl axiata',
      'indosat',
      'im3',
      'smartfren',
      'pulsa',
      'paket data',
      'kuota',
      'wifi',
      'internet',
      'ipl',
      'iuran lingkungan',
    ],
    preferredCategories: ['Tagihan & Utilitas', 'Listrik', 'Internet', 'Utilitas', 'Tagihan', 'Pulsa'],
  },
  {
    label: 'Belanja Online & Retail',
    targetType: 'expense',
    keywords: [
      'shopee',
      'tokopedia',
      'lazada',
      'blibli',
      'tiktok shop',
      'zalora',
      'sociolla',
      'uniqlo',
      'zara',
      'h&m',
      'ikea',
      'ace hardware',
      'azko',
      'informa',
      'miniso',
      'mr diy',
      'gramedia',
      'belanja',
    ],
    preferredCategories: ['Belanja', 'Shopping', 'Pakaian', 'Elektronik', 'Kebutuhan Pribadi'],
  },
  {
    label: 'Kesehatan & BPJS',
    targetType: 'expense',
    keywords: [
      'bpjs',
      'apotek',
      'kimia farma',
      'k-24',
      'century',
      'guardian',
      'watsons',
      'halodoc',
      'alodokter',
      'rumah sakit',
      'rs ',
      'klinik',
      'dokter',
      'prodia',
      'obat',
      'asuransi',
      'prudential',
      'allianz',
      'aia',
      'manulife',
    ],
    preferredCategories: ['Kesehatan', 'Asuransi', 'Obat & Medis', 'Medis'],
  },
  {
    label: 'Hiburan & Langganan',
    targetType: 'expense',
    keywords: [
      'netflix',
      'spotify',
      'youtube',
      'disney',
      'vidio',
      'prime video',
      'apple.com',
      'icloud',
      'google one',
      'play store',
      'chatgpt',
      'openai',
      'xxi',
      'm-tix',
      'cgv',
      'cinepolis',
      'tix id',
      'steam',
      'playstation',
      'gym',
      'fitness',
    ],
    preferredCategories: ['Hiburan', 'Langganan', 'Streaming', 'Gaya Hidup', 'Olahraga'],
  },
  {
    label: 'Biaya Admin Bank & Pajak',
    targetType: 'expense',
    keywords: ['biaya admin', 'adm bank', 'biaya transfer', 'biaya bi-fast', 'pajak bunga', 'pph', 'materai', 'djp', 'samsat'],
    preferredCategories: ['Biaya Admin Bank', 'Pajak', 'Biaya Bank', 'Lainnya'],
  },
  {
    label: 'Investasi & Emas',
    targetType: 'investment',
    keywords: ['bibit', 'bareksa', 'stockbit', 'ajaib', 'ipoten', 'pluang', 'pegadaian', 'antam', 'treasury', 'reksa dana', 'reksadana', 'sbn', 'ori', 'saham'],
    preferredCategories: ['Investasi', 'Reksa Dana', 'Saham', 'Logam Mulia (Emas)', 'Emas'],
  },
  {
    label: 'Tabungan & Dana Darurat',
    targetType: 'saving',
    keywords: ['dana darurat', 'tabungan darurat', 'tabungan berjangka', 'deposito', 'kantong tabungan'],
    preferredCategories: ['Tabungan Darurat', 'Tabungan', 'Dana Darurat'],
  },
  {
    label: 'Zakat & Donasi',
    targetType: 'expense',
    keywords: ['zakat', 'infaq', 'infak', 'sedekah', 'donasi', 'kitabisa', 'baznas', 'dompet dhuafa', 'rumah zakat', 'qurban'],
    preferredCategories: ['Zakat', 'Zakat & Donasi', 'Sosial', 'Donasi'],
  },
];

function findBestMatchingCategory(
  preferredNames: string[],
  availableCategories: string[]
): string | null {
  if (availableCategories.length === 0) return null;

  const lowerAvail = availableCategories.map((c) => ({ original: c, lower: c.toLowerCase() }));

  // 1. Exact match
  for (const pref of preferredNames) {
    const p = pref.toLowerCase();
    const exact = lowerAvail.find((a) => a.lower === p);
    if (exact) return exact.original;
  }

  // 2. Substring match either direction
  for (const pref of preferredNames) {
    const p = pref.toLowerCase();
    const partial = lowerAvail.find((a) => a.lower.includes(p) || p.includes(a.lower));
    if (partial) return partial.original;
  }

  // 3. Word token match
  for (const pref of preferredNames) {
    const words = pref.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
    for (const w of words) {
      const hit = lowerAvail.find((a) => a.lower.includes(w));
      if (hit) return hit.original;
    }
  }

  return null;
}

export function getAvailableCategoriesForType(
  type: TransactionType,
  masterCategories: CategoryNode[] = []
): string[] {
  const fromMaster = getUnifiedCategoryOptionsForType({
    transactionType: type,
    masterCategories,
  })
    .map((opt) => opt.name)
    .filter((name) => name && name.trim().length > 0);

  if (fromMaster.length > 0) {
    return Array.from(new Set(fromMaster));
  }

  if (type === 'income') {
    return ['Gaji', 'Bonus', 'Usaha / Freelance', 'Investasi / Dividen', 'Penghasilan Lainnya'];
  }
  if (type === 'saving') {
    return ['Tabungan Darurat', 'Tabungan Tujuan', 'Tabungan Umum'];
  }
  if (type === 'investment') {
    return ['Reksa Dana', 'Saham', 'Logam Mulia (Emas)', 'Obligasi / SBN'];
  }
  return [
    'Makanan & Minuman',
    'Belanja Harian',
    'Transportasi',
    'Tagihan & Utilitas',
    'Belanja',
    'Kesehatan',
    'Hiburan',
    'Biaya Admin Bank',
    'Pengeluaran Lainnya',
  ];
}

export function suggestCategoryForStatementRow(params: {
  description: string;
  type: TransactionType;
  masterCategories?: CategoryNode[];
  existingTransactions?: Transaction[];
}): {
  category: string;
  resolvedType: TransactionType;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
  detectedMerchant?: string;
} {
  const { description, type, masterCategories = [], existingTransactions = [] } = params;
  const descLower = (description || '').toLowerCase();
  const tokens = normalizeMerchantTokens(description);

  // 1. Check historical ledger transactions for strong merchant similarity
  if (tokens.length > 0 && existingTransactions.length > 0) {
    let bestTx: Transaction | null = null;
    let bestScore = 0;

    for (const tx of existingTransactions) {
      if (tx.isAdjustment || !tx.category) continue;
      if (type === 'income' && tx.type !== 'income') continue;
      if (type !== 'income' && tx.type === 'income') continue;

      const histTokens = normalizeMerchantTokens(tx.description || '');
      if (histTokens.length === 0) continue;

      const overlap = tokens.filter((t) => histTokens.includes(t)).length;
      if (overlap === 0) continue;
      const union = new Set([...tokens, ...histTokens]).size;
      const score = overlap / union + (overlap >= 2 ? 0.2 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestTx = tx;
      }
    }

    if (bestTx && bestScore >= 0.45) {
      const validCats = getAvailableCategoriesForType(bestTx.type, masterCategories);
      const matchedValid = findBestMatchingCategory([bestTx.category], validCats) || bestTx.category;
      return {
        category: matchedValid,
        resolvedType: bestTx.type,
        confidence: 'high',
        reason: `Cocok dengan riwayat "${bestTx.description}"`,
        detectedMerchant: tokens[0],
      };
    }
  }

  // 2. Indonesian merchant & utility rules
  for (const rule of INDONESIAN_MERCHANT_RULES) {
    if (type === 'income' && rule.targetType && rule.targetType !== 'income') continue;
    if (type !== 'income' && rule.targetType === 'income') continue;

    const matchedKw = rule.keywords.find((kw) => descLower.includes(kw));
    if (matchedKw) {
      const effectiveType =
        type === 'expense' && (rule.targetType === 'investment' || rule.targetType === 'saving')
          ? rule.targetType
          : type;
      const available = getAvailableCategoriesForType(effectiveType, masterCategories);
      const matchedCategory = findBestMatchingCategory(rule.preferredCategories, available);
      if (matchedCategory) {
        return {
          category: matchedCategory,
          resolvedType: effectiveType,
          confidence: 'high',
          reason: `Terdeteksi kata kunci "${matchedKw}" (${rule.label})`,
          detectedMerchant: matchedKw,
        };
      }
    }
  }

  // 3. Direct match against user's category names
  const available = getAvailableCategoriesForType(type, masterCategories);
  for (const cat of available) {
    const catWords = cat
      .toLowerCase()
      .split(/[\s/&,-]+/)
      .filter((w) => w.length >= 4);
    if (catWords.some((w) => descLower.includes(w))) {
      return {
        category: cat,
        resolvedType: type,
        confidence: 'medium',
        reason: `Cocok dengan nama kategori "${cat}"`,
      };
    }
  }

  // 4. Clean fallback
  const fallbackCategory =
    findBestMatchingCategory(
      type === 'income'
        ? ['Penghasilan Lainnya', 'Lainnya', 'Gaji']
        : ['Pengeluaran Lainnya', 'Lainnya'],
      available
    ) ||
    available[0] ||
    (type === 'income' ? 'Penghasilan Lainnya' : 'Pengeluaran Lainnya');

  return {
    category: fallbackCategory,
    resolvedType: type,
    confidence: 'low',
    reason: 'Kategori default, silakan tinjau',
  };
}

// ============================================================================
// DUPLICATE DETECTION (EXISTING LEDGER + WITHIN-BATCH)
// ============================================================================

const dayDiff = (dateA: string, dateB: string): number => {
  const a = new Date(`${dateA}T00:00:00`);
  const b = new Date(`${dateB}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 999;
  return Math.round(Math.abs(a.getTime() - b.getTime()) / 86_400_000);
};

const tokenSimilarity = (a: string, b: string): number => {
  const ta = normalizeMerchantTokens(a);
  const tb = normalizeMerchantTokens(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  const setB = new Set(tb);
  const overlap = ta.filter((t) => setB.has(t)).length;
  const union = new Set([...ta, ...tb]).size;
  return union > 0 ? overlap / union : 0;
};

export function applyDuplicateDetection(params: {
  rows: ParsedStatementRow[];
  existingTransactions: Transaction[];
  targetAccountId?: string;
}): ParsedStatementRow[] {
  const { rows, existingTransactions, targetAccountId } = params;
  const seenBatchKeys = new Map<string, ParsedStatementRow>();

  return rows.map((row) => {
    const isIncoming = row.type === 'income';
    let duplicate: DuplicateMatchInfo | null = null;

    // 1. Check against existing ledger transactions
    for (const tx of existingTransactions) {
      if (tx.isAdjustment) continue;
      const txDate = normalizeLedgerDateYYYYMMDD(tx.date);
      if (!txDate) continue;

      const txAmount = Math.round(Math.abs(Number(tx.amount) || 0));
      if (txAmount !== row.amount) continue;

      const txIncoming = tx.type === 'income';
      if (txIncoming !== isIncoming) continue;

      const diff = dayDiff(row.date, txDate);
      if (diff > 2) continue;

      const sameAccount = !targetAccountId || tx.accountId === targetAccountId;
      const sim = tokenSimilarity(row.description, tx.description || tx.category || '');

      if (sameAccount && diff === 0) {
        duplicate = {
          kind: 'ledger_exact',
          matchedTxId: tx.id,
          matchedDate: txDate,
          matchedDescription: tx.description || tx.category,
          matchedAmount: txAmount,
          reason:
            sim >= 0.3
              ? 'Tanggal, nominal, rekening, dan keterangan cocok dengan jurnal.'
              : 'Tanggal, nominal, dan rekening sama persis dengan transaksi di jurnal.',
        };
        break;
      }

      if (diff <= 1 && (sim >= 0.35 || (sameAccount && sim >= 0.2))) {
        duplicate = {
          kind: 'ledger_likely',
          matchedTxId: tx.id,
          matchedDate: txDate,
          matchedDescription: tx.description || tx.category,
          matchedAmount: txAmount,
          reason: `Nominal sama dalam rentang ${diff} hari dengan "${tx.description || tx.category}".`,
        };
        break;
      }

      if (diff === 2 && sameAccount && sim >= 0.5) {
        duplicate = {
          kind: 'ledger_likely',
          matchedTxId: tx.id,
          matchedDate: txDate,
          matchedDescription: tx.description || tx.category,
          matchedAmount: txAmount,
          reason: `Kemungkinan transaksi sama (${diff} hari selisih tanggal kliring).`,
        };
        break;
      }
    }

    // 2. Check within-batch duplicates (e.g. overlapping paste)
    if (!duplicate) {
      const normalizedDesc = normalizeMerchantTokens(row.description).join(' ') || row.description.toLowerCase().trim();
      const batchKey = `${row.date}|${row.type}|${row.amount}|${normalizedDesc}`;
      const existingInBatch = seenBatchKeys.get(batchKey);
      if (existingInBatch) {
        duplicate = {
          kind: 'batch_duplicate',
          matchedDate: existingInBatch.date,
          matchedDescription: existingInBatch.description,
          matchedAmount: existingInBatch.amount,
          reason: 'Baris ganda terdeteksi di dalam daftar impor ini.',
        };
      } else {
        seenBatchKeys.set(batchKey, row);
      }
    }

    return {
      ...row,
      duplicate,
      selected: duplicate === null,
    };
  });
}

// ============================================================================
// NOTIFICATION / SMS / COPY-PASTE FREEFORM PARSER
// ============================================================================

const INCOME_TEXT_PATTERN =
  /\b(uang masuk|transfer masuk|dana masuk|diterima|menerima|terima dari|terima dana|kredit|credit|\bcr\b|top\s*up masuk|cashback|gaji|payroll|refund|masuk ke rekening)\b/i;

const EXPENSE_TEXT_PATTERN =
  /\b(pembayaran|bayar|dibayar|belanja|beli|tarik tunai|debet|debit|\bdb\b|\bdr\b|transfer ke|kirim ke|keluar|qris|potong|biaya admin|tagihan|top\s*up ke|berhasil di)\b/i;

function parseNotificationOrFreeformLines(
  rawText: string,
  referenceDate: string,
  _sourceFormat: ResolvedStatementFormat
): {
  rawRows: Array<{ date: string; description: string; amount: number; type: TransactionType; rawLine: string }>;
  skippedLines: number;
} {
  const refYear = Number(referenceDate.slice(0, 4)) || new Date().getFullYear();
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const rawRows: Array<{
    date: string;
    description: string;
    amount: number;
    type: TransactionType;
    rawLine: string;
  }> = [];
  let skippedLines = 0;

  for (const line of lines) {
    if (isSummaryOrMetaRow(line, [line])) {
      skippedLines++;
      continue;
    }

    // Look for amount tokens (prefer explicit Rp/IDR or DB/CR or shorthand or formatted >= 1.000)
    const amountMatches = [
      ...line.matchAll(
        /(?:[+-]\s*)?(?:Rp\.?\s*|IDR\s*)?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?(?:\s*(?:DB|CR|DR|DEBIT|DEBET|KREDIT))?|(?:[+-]\s*)?(?:Rp\.?\s*|IDR\s*)\d+(?:[.,]\d{1,2})?(?:\s*(?:rb|ribu|k|jt|juta))?|\b\d+(?:[.,]\d+)?\s*(?:rb|ribu|jt|juta)\b/gi
      ),
    ];

    // Filter out tokens that are actually dates or account numbers (10+ raw digits without separators)
    const validCandidates = amountMatches
      .map((m) => ({ token: m[0], index: m.index ?? 0, parsed: parseIndonesianAmount(m[0]) }))
      .filter((c) => {
        if (c.parsed.amount <= 0) return false;
        const rawDigits = c.token.replace(/\D/g, '');
        if (rawDigits.length >= 11 && !/[.,]|rp|idr|rb|jt/i.test(c.token)) return false;
        // Skip years like 2026 if accidentally captured
        if (/^20\d{2}$/.test(c.token.trim())) return false;
        return true;
      });

    if (validCandidates.length === 0) {
      skippedLines++;
      continue;
    }

    // If line has both mutasi amount and running balance (e.g. pasted bank row "17/12/2026 QRIS KOPI 45.000 DB 5.450.000"),
    // prefer candidate with explicit DB/CR/Rp/+/-, otherwise the FIRST valid amount before trailing balance.
    const taggedCandidate = validCandidates.find(
      (c) => c.parsed.directionHint !== null || /rp|idr|rb|jt/i.test(c.token)
    );
    const chosen = taggedCandidate || validCandidates[0];

    const parsedDate = parseIndonesianDate(line, refYear) || referenceDate;

    let direction: 'debit' | 'credit' = 'debit';
    if (chosen.parsed.directionHint) {
      direction = chosen.parsed.directionHint;
    } else if (INCOME_TEXT_PATTERN.test(line) && !EXPENSE_TEXT_PATTERN.test(line)) {
      direction = 'credit';
    } else if (/\b(CR|KREDIT)\b/i.test(line) && !/\b(DB|DEBET|DEBIT)\b/i.test(line)) {
      direction = 'credit';
    } else if (INCOME_TEXT_PATTERN.test(line) && /diterima|uang masuk|transfer masuk|gaji|payroll|cashback|refund/i.test(line)) {
      direction = 'credit';
    }

    // Clean up description by removing extracted date, amount, and trailing balance
    let desc = line
      .replace(chosen.token, ' ')
      .replace(/\b20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?)?\b/g, ' ')
      .replace(/\b\d{1,2}[-/.]\d{1,2}(?:[-/.]\d{2,4})?(?:\s+\d{2}:\d{2}(?::\d{2})?)?\b/g, ' ')
      .replace(/\b\d{1,2}\s+(?:jan|feb|mar|apr|mei|may|jun|jul|agu|ags|aug|sep|okt|oct|nov|des|dec)[a-z]*(?:\s+\d{2,4})?\b/gi, ' ')
      .replace(/\b(?:DB|CR|DR|PEND)\b/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[-–:,|•]+|[-–:,|•]+$/g, '')
      .trim();

    // If trailing running balance remains at end of pasted row, strip it
    if (validCandidates.length >= 2) {
      const lastToken = validCandidates[validCandidates.length - 1].token;
      if (lastToken !== chosen.token) {
        desc = desc.replace(lastToken, '').replace(/\s+/g, ' ').trim();
      }
    }

    if (!desc) {
      desc = direction === 'credit' ? 'Mutasi Masuk' : 'Mutasi Keluar';
    }

    rawRows.push({
      date: parsedDate,
      description: desc.slice(0, 140),
      amount: chosen.parsed.amount,
      type: direction === 'credit' ? 'income' : 'expense',
      rawLine: line,
    });
  }

  return { rawRows, skippedLines };
}

// ============================================================================
// MAIN STATEMENT PARSER ENTRYPOINT
// ============================================================================

export function parseBankStatement(params: {
  rawText: string;
  format?: StatementSourceFormat;
  columnMapping?: GenericCsvColumnMapping;
  targetAccountId?: string;
  masterCategories?: CategoryNode[];
  existingTransactions?: Transaction[];
  referenceDate?: string;
}): StatementParseResult {
  const {
    rawText,
    format = 'auto',
    columnMapping,
    targetAccountId,
    masterCategories = [],
    existingTransactions = [],
    referenceDate = toLocalYYYYMMDD(new Date()),
  } = params;

  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return {
      detectedFormat: format === 'auto' ? 'generic_csv' : format,
      rows: [],
      skippedLines: 0,
      warnings: [],
    };
  }

  const resolvedFormat: ResolvedStatementFormat =
    format === 'auto' ? detectStatementSourceFormat(trimmed) : format;
  const refYear = Number(referenceDate.slice(0, 4)) || new Date().getFullYear();
  const warnings: string[] = [];

  const csvPreview = buildCsvTablePreview(trimmed);
  const canParseAsTable =
    resolvedFormat !== 'notification' &&
    csvPreview.rows.length > 0 &&
    csvPreview.headers.length >= 3;

  const rawExtracted: Array<{
    date: string;
    description: string;
    amount: number;
    type: TransactionType;
    rawLine: string;
  }> = [];
  let skippedLines = 0;

  if (canParseAsTable) {
    const map = columnMapping ?? csvPreview.suggestedMapping;
    const rowsToProcess =
      columnMapping && !columnMapping.hasHeader && csvPreview.suggestedMapping.hasHeader
        ? [csvPreview.headers, ...csvPreview.rows]
        : csvPreview.rows;

    for (const cells of rowsToProcess) {
      const rawLine = cells.join(csvPreview.delimiter);
      if (isSummaryOrMetaRow(rawLine, cells)) {
        skippedLines++;
        continue;
      }

      const rawDateCell = cells[map.dateCol] || '';
      const isPendingBca = /^pend$/i.test(rawDateCell.trim());
      const parsedDate = isPendingBca
        ? referenceDate
        : parseIndonesianDate(rawDateCell, refYear);

      if (!parsedDate) {
        skippedLines++;
        continue;
      }

      const description = (cells[map.descCol] || '').replace(/\s+/g, ' ').trim();
      let amount = 0;
      let direction: 'debit' | 'credit' | null = null;

      // Case A: Separate Debit and Credit columns (Mandiri, BRI, BNI, generic dual-column CSV)
      if (map.debitCol !== null || map.creditCol !== null) {
        const debitParsed =
          map.debitCol !== null ? parseIndonesianAmount(cells[map.debitCol] || '') : { amount: 0, directionHint: null };
        const creditParsed =
          map.creditCol !== null ? parseIndonesianAmount(cells[map.creditCol] || '') : { amount: 0, directionHint: null };

        if (creditParsed.amount > 0 && debitParsed.amount === 0) {
          amount = creditParsed.amount;
          direction = 'credit';
        } else if (debitParsed.amount > 0) {
          amount = debitParsed.amount;
          direction = 'debit';
        } else if (creditParsed.amount > 0) {
          amount = creditParsed.amount;
          direction = 'credit';
        }
      }

      // Case B: Single Amount column (KlikBCA "50,000.00 DB", BNI "Amount" + "Cr/Db", GoPay/OVO "-45.000")
      if (amount === 0 && map.amountCol !== null) {
        const amtParsed = parseIndonesianAmount(cells[map.amountCol] || '');
        amount = amtParsed.amount;
        direction = amtParsed.directionHint;
      }

      // Check explicit Type / DB-CR column if present
      if (map.typeCol !== null && cells[map.typeCol]) {
        const typeText = cells[map.typeCol].toLowerCase().trim();
        if (/\b(cr|c|credit|kredit|masuk|in|income|pemasukan)\b/.test(typeText)) {
          direction = 'credit';
        } else if (/\b(db|dr|d|debit|debet|keluar|out|expense|pengeluaran)\b/.test(typeText)) {
          direction = 'debit';
        }
      }

      // Fallback direction inference from description text
      if (!direction) {
        if (INCOME_TEXT_PATTERN.test(description) && !EXPENSE_TEXT_PATTERN.test(description)) {
          direction = 'credit';
        } else {
          direction = 'debit';
        }
      }

      if (amount <= 0) {
        skippedLines++;
        continue;
      }

      rawExtracted.push({
        date: parsedDate,
        description: description || (direction === 'credit' ? 'Mutasi Masuk' : 'Mutasi Keluar'),
        amount,
        type: direction === 'credit' ? 'income' : 'expense',
        rawLine,
      });
    }
  } else {
    const freeform = parseNotificationOrFreeformLines(trimmed, referenceDate, resolvedFormat);
    rawExtracted.push(...freeform.rawRows);
    skippedLines += freeform.skippedLines;
  }

  if (rawExtracted.length === 0) {
    warnings.push(
      'Tidak ditemukan baris transaksi yang valid. Pastikan format memiliki nominal (Rp/angka) dan tanggal, atau gunakan tab Pemetaan Kolom CSV.'
    );
  }

  const enrichedRows: ParsedStatementRow[] = rawExtracted.map((item, idx) => {
    const suggestion = suggestCategoryForStatementRow({
      description: item.description,
      type: item.type,
      masterCategories,
      existingTransactions,
    });

    return {
      rowId: `imp-${idx}-${item.date}-${item.amount}`,
      date: item.date,
      description: item.description,
      rawLine: item.rawLine,
      amount: item.amount,
      type: suggestion.resolvedType,
      category: suggestion.category,
      categoryConfidence: suggestion.confidence,
      categoryReason: suggestion.reason,
      sourceFormat: resolvedFormat,
      detectedMerchant: suggestion.detectedMerchant,
      duplicate: null,
      selected: true,
    };
  });

  const deduplicated = applyDuplicateDetection({
    rows: enrichedRows,
    existingTransactions,
    targetAccountId,
  });

  return {
    detectedFormat: resolvedFormat,
    rows: deduplicated,
    skippedLines,
    warnings,
    csvPreview: csvPreview.headers.length >= 2 ? csvPreview : undefined,
  };
}
