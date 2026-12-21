import express from 'express';
import crypto from 'crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import { receiptAttachments } from '../db/schema';
import { formatSafeServerError } from '../utils/dbLogger';
import { ensureTablesExist, withDbRetry } from './schemaMigration';
import { createRequireWorkspacePermission } from './rbacMiddleware';
import type { AuthenticatedExpressRequest } from './sessionGuard';
import { requireJsonObjectBody } from './payloadValidators';

export const receiptRouter = express.Router();

export const MAX_SERVER_RECEIPT_BYTES = 2 * 1024 * 1024; // 2 MB strict cap

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DATA_URL_IMAGE_REGEX = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i;

export interface ValidatedReceiptUpload {
  valid: boolean;
  error?: string;
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  base64Payload?: string;
  sizeBytes?: number;
  sanitizedFileName?: string;
}

function hasValidImageMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 12) return false;
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

/**
 * Validates uploaded receipt image data URLs using strict MIME allowlisting,
 * decoded byte size limits, and binary magic-byte verification (blocks spoofed HTML/SVG/scripts).
 */
export function validateAndParseReceiptUpload(
  dataUrl: unknown,
  fileName?: unknown
): ValidatedReceiptUpload {
  if (typeof dataUrl !== 'string' || !dataUrl.trim()) {
    return { valid: false, error: 'Data gambar struk wajib diisi.' };
  }

  const match = dataUrl.trim().match(DATA_URL_IMAGE_REGEX);
  if (!match) {
    return {
      valid: false,
      error: 'Format struk tidak didukung. Gunakan gambar JPG, PNG, atau WebP.',
    };
  }

  const normalizedMime = (
    match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase()
  ) as 'image/jpeg' | 'image/png' | 'image/webp';

  if (!ALLOWED_IMAGE_MIME_TYPES.has(normalizedMime)) {
    return { valid: false, error: 'Tipe berkas gambar tidak diizinkan.' };
  }

  const cleanBase64 = match[2].replace(/\s+/g, '');
  const decoded = Buffer.from(cleanBase64, 'base64');

  if (decoded.length === 0) {
    return { valid: false, error: 'Berkas gambar kosong atau rusak.' };
  }
  if (decoded.length > MAX_SERVER_RECEIPT_BYTES) {
    return {
      valid: false,
      error: 'Ukuran gambar melebihi batas maksimum 2 MB. Kompres gambar terlebih dahulu.',
    };
  }
  if (!hasValidImageMagicBytes(decoded, normalizedMime)) {
    return {
      valid: false,
      error: 'Isi berkas tidak cocok dengan format gambar yang diizinkan.',
    };
  }

  const rawName = typeof fileName === 'string' && fileName.trim() ? fileName.trim() : 'struk.jpg';
  const sanitizedFileName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'struk.jpg';

  return {
    valid: true,
    mimeType: normalizedMime,
    base64Payload: cleanBase64,
    sizeBytes: decoded.length,
    sanitizedFileName,
  };
}

const SAFE_RECEIPT_KEY_REGEX = /^rcpt_[A-Za-z0-9_-]{8,120}$/;

receiptRouter.post(
  '/receipts',
  createRequireWorkspacePermission('write_transaction'),
  async (req: AuthenticatedExpressRequest, res) => {
    try {
      const userId = String(req.userId || '');
      const body = requireJsonObjectBody(req, res, 'Payload unggahan struk harus berupa JSON.');
      if (!body) return;

      const parsed = validateAndParseReceiptUpload(body.dataUrl, body.fileName);
      if (!parsed.valid || !parsed.mimeType || !parsed.base64Payload || !parsed.sizeBytes) {
        return res.status(400).json({
          error: parsed.error || 'Berkas struk tidak valid.',
          code: 'INVALID_RECEIPT_UPLOAD',
        });
      }

      await withDbRetry(async () => {
        await ensureTablesExist();
      });

      const storageKey = `rcpt_${crypto.randomUUID().replace(/-/g, '')}`;
      const txId =
        typeof body.transactionId === 'string' && body.transactionId.trim()
          ? body.transactionId.trim().slice(0, 128)
          : null;

      await db.insert(receiptAttachments).values({
        id: storageKey,
        userId,
        transactionId: txId,
        fileName: parsed.sanitizedFileName || 'struk.jpg',
        mimeType: parsed.mimeType,
        sizeBytes: parsed.sizeBytes,
        dataBase64: parsed.base64Payload,
      });

      return res.status(201).json({
        storageKey,
        provider: 'server_blob',
        fileName: parsed.sanitizedFileName || 'struk.jpg',
        mimeType: parsed.mimeType,
        sizeBytes: parsed.sizeBytes,
      });
    } catch (error: unknown) {
      console.error('POST /receipts Error:', formatSafeServerError(error));
      return res.status(500).json({ error: 'Gagal mengunggah bukti struk ke server.' });
    }
  }
);

receiptRouter.get('/receipts/:key', async (req: AuthenticatedExpressRequest, res) => {
  try {
    const userId = String(req.userId || '');
    const key = String(req.params.key || '').trim();
    if (!SAFE_RECEIPT_KEY_REGEX.test(key)) {
      return res.status(400).json({ error: 'Kunci bukti struk tidak valid.' });
    }

    await withDbRetry(async () => {
      await ensureTablesExist();
    });

    const rows = await db
      .select()
      .from(receiptAttachments)
      .where(and(eq(receiptAttachments.userId, userId), eq(receiptAttachments.id, key)))
      .limit(1);

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Bukti struk tidak ditemukan.' });
    }

    const row = rows[0];
    return res.json({
      storageKey: row.id,
      fileName: row.fileName,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      dataUrl: `data:${row.mimeType};base64,${row.dataBase64}`,
    });
  } catch (error: unknown) {
    console.error('GET /receipts/:key Error:', formatSafeServerError(error));
    return res.status(500).json({ error: 'Gagal memuat bukti struk dari server.' });
  }
});

receiptRouter.delete(
  '/receipts/:key',
  createRequireWorkspacePermission('write_transaction'),
  async (req: AuthenticatedExpressRequest, res) => {
    try {
      const userId = String(req.userId || '');
      const key = String(req.params.key || '').trim();
      if (!SAFE_RECEIPT_KEY_REGEX.test(key)) {
        return res.status(400).json({ error: 'Kunci bukti struk tidak valid.' });
      }

      await withDbRetry(async () => {
        await ensureTablesExist();
      });

      await db
        .delete(receiptAttachments)
        .where(and(eq(receiptAttachments.userId, userId), eq(receiptAttachments.id, key)));

      return res.json({ deleted: true, storageKey: key });
    } catch (error: unknown) {
      console.error('DELETE /receipts/:key Error:', formatSafeServerError(error));
      return res.status(500).json({ error: 'Gagal menghapus bukti struk.' });
    }
  }
);
