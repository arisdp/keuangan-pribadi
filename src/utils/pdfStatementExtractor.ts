import * as pdfjsLib from 'pdfjs-dist';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export class PdfPasswordRequiredError extends Error {
  public readonly reason: 'need_password' | 'incorrect_password';

  constructor(reason: 'need_password' | 'incorrect_password') {
    super(
      reason === 'incorrect_password'
        ? 'Kata sandi PDF salah. Periksa kembali kata sandi e-statement bank Anda.'
        : 'File PDF ini dilindungi kata sandi. Masukkan kata sandi e-statement untuk membukanya.'
    );
    this.name = 'PdfPasswordRequiredError';
    this.reason = reason;
  }
}

export interface PdfExtractionResult {
  text: string;
  pageCount: number;
  lineCount: number;
}

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
}

/**
 * Reconstructs tabular text lines from PDF text items by clustering items
 * sharing the same vertical baseline (within yTolerance) and sorting left-to-right.
 */
export function reconstructLinesFromPdfItems(items: PositionedTextItem[]): string[] {
  if (!items.length) return [];

  const yTolerance = 2.5;
  const rows: Array<{ y: number; items: PositionedTextItem[] }> = [];

  for (const item of items) {
    const trimmed = item.str.replace(/\s+/g, ' ').trim();
    if (!trimmed) continue;

    let targetRow = rows.find((r) => Math.abs(r.y - item.y) <= yTolerance);
    if (!targetRow) {
      targetRow = { y: item.y, items: [] };
      rows.push(targetRow);
    }
    targetRow.items.push({ ...item, str: trimmed });
  }

  // PDF y-axis increases upward, so higher y appears earlier on the page
  rows.sort((a, b) => b.y - a.y);

  const lines: string[] = [];
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    let line = '';
    let prevEndX: number | null = null;

    for (const part of row.items) {
      if (prevEndX !== null) {
        const gap = part.x - prevEndX;
        if (gap > 14) {
          line += '  ';
        } else if (gap > 1.5 && !line.endsWith(' ')) {
          line += ' ';
        }
      }
      line += part.str;
      prevEndX = part.x + Math.max(0, part.width);
    }

    const cleaned = line.trim();
    if (cleaned) lines.push(cleaned);
  }

  return lines;
}

/**
 * Extracts readable line-by-line statement text from a bank e-statement PDF in the browser.
 * Supports multi-page and password-protected PDFs with 100% local processing.
 */
export async function extractTextFromPdfFile(
  file: File,
  password?: string
): Promise<PdfExtractionResult> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    password: password || undefined,
  });

  let pdfDoc: pdfjsLib.PDFDocumentProxy;
  try {
    pdfDoc = await loadingTask.promise;
  } catch (err: unknown) {
    const errObj = err && typeof err === 'object' ? (err as { name?: unknown; code?: unknown; message?: unknown }) : null;
    if (errObj?.name === 'PasswordException') {
      const isIncorrect = errObj.code === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD;
      throw new PdfPasswordRequiredError(isIncorrect ? 'incorrect_password' : 'need_password');
    }
    throw new Error(
      (typeof errObj?.message === 'string' && errObj.message) ||
        'Gagal membaca file PDF. Pastikan file tidak rusak dan berupa PDF teks (bukan hasil scan foto).'
    );
  }

  const allLines: string[] = [];
  try {
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const positioned: PositionedTextItem[] = [];

      for (const rawItem of textContent.items) {
        if (!('str' in rawItem) || typeof rawItem.str !== 'string') continue;
        const transform = Array.isArray(rawItem.transform) ? rawItem.transform : [1, 0, 0, 1, 0, 0];
        positioned.push({
          str: rawItem.str,
          x: Number(transform[4]) || 0,
          y: Number(transform[5]) || 0,
          width: Number(rawItem.width) || 0,
        });
      }

      const pageLines = reconstructLinesFromPdfItems(positioned);
      allLines.push(...pageLines);
    }
  } finally {
    await loadingTask.destroy().catch(() => {});
  }

  const text = allLines.join('\n').trim();
  if (!text) {
    throw new Error(
      'Tidak ada teks transaksi yang dapat dibaca dari PDF ini. Jika PDF berupa hasil scan gambar, silakan ekspor e-statement asli dari m-banking/internet banking atau gunakan format CSV.'
    );
  }

  return {
    text,
    pageCount: pdfDoc.numPages,
    lineCount: allLines.length,
  };
}
