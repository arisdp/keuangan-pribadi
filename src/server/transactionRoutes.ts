import express from 'express';
import crypto from 'crypto';
import { db } from '../db';
import { and, desc, eq, gte, lte, sql, type SQL } from 'drizzle-orm';
import {
  accounts,
  journalEntries,
  journalLines,
  monthlyClosingStatements,
  transactions,
  userMasterConfigs,
} from '../db/schema';
import { formatSafeServerError } from '../utils/dbLogger';
import { ensureStrictUserScopedId } from './security';
import { decryptTableRow, encryptTableRow } from './fieldEncryption';
import { ensureTablesExist, withDbRetry } from './schemaMigration';
import { createRequireWorkspacePermission } from './rbacMiddleware';
import { canRolePerformAction } from '../utils/workspaceEntityEngine';
import { buildTransactionJournal } from '../utils/accountingLedger';
import type { AuthenticatedExpressRequest } from './sessionGuard';
import { requireJsonObjectBody } from './payloadValidators';
import type { Account, Transaction, WorkspaceRole } from '../types';

export const transactionRouter = express.Router();

type DbTransactionExecutor = Parameters<Parameters<typeof db.transaction>[0]>[0];
interface AuthenticatedTransactionRequest extends AuthenticatedExpressRequest {
  workspaceRole?: WorkspaceRole;
}

class SyncRevisionConflictError extends Error {
  currentRevision: number;
  constructor(currentRevision: number) {
    super('SYNC_REVISION_CONFLICT');
    this.name = 'SyncRevisionConflictError';
    this.currentRevision = currentRevision;
  }
}

export function computeAccountSignedDelta(type: string, amount: number): number {
  const abs = Math.abs(Number(amount) || 0);
  return type === 'income' ? abs : -abs;
}

export function computeNextAccountBalances(params: {
  type: string;
  currentBalance: number;
  startingBalance: number;
  creditLimit?: number | null;
  signedDelta: number;
}): { nextBalance: number; nextUsedLimit?: number } {
  const nextBalance = (Number(params.currentBalance) || 0) + params.signedDelta;
  if (params.type === 'credit') {
    const limit = Math.abs(Number(params.creditLimit ?? params.startingBalance ?? 0));
    return {
      nextBalance,
      nextUsedLimit: Math.max(0, limit - nextBalance),
    };
  }
  return { nextBalance };
}

function parseExpectedRevision(req: express.Request): number | null {
  const raw =
    req.body?.expectedRevision ??
    req.headers['x-expected-revision'] ??
    req.query?.expectedRevision;
  if (raw === undefined || raw === null || raw === '') return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
}

async function lockAndBumpSyncRevision(
  tx: DbTransactionExecutor,
  userId: string,
  expectedRevision?: number | null
): Promise<number> {
  await tx
    .insert(userMasterConfigs)
    .values({ userId, syncRevision: 0, updatedAt: new Date() })
    .onConflictDoNothing({ target: userMasterConfigs.userId });

  const cfg = await tx
    .select({ syncRevision: userMasterConfigs.syncRevision })
    .from(userMasterConfigs)
    .where(eq(userMasterConfigs.userId, userId))
    .for('update')
    .limit(1);

  const currentRevision = Number(cfg[0]?.syncRevision ?? 0);
  if (
    expectedRevision !== undefined &&
    expectedRevision !== null &&
    currentRevision !== expectedRevision
  ) {
    throw new SyncRevisionConflictError(currentRevision);
  }

  const nextRevision = currentRevision + 1;
  await tx
    .update(userMasterConfigs)
    .set({ syncRevision: nextRevision, updatedAt: new Date() })
    .where(eq(userMasterConfigs.userId, userId));
  return nextRevision;
}

async function applyIncrementalAccountBalanceDelta(
  tx: DbTransactionExecutor,
  userId: string,
  accountId: string,
  signedDelta: number
): Promise<Account | null> {
  const accRows = await tx
    .select()
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)))
    .for('update')
    .limit(1);

  if (accRows.length === 0) return null;
  const acc = accRows[0];
  const { nextBalance, nextUsedLimit } = computeNextAccountBalances({
    type: acc.type,
    currentBalance: Number(acc.currentBalance) || 0,
    startingBalance: Number(acc.startingBalance) || 0,
    creditLimit: acc.creditLimit !== null && acc.creditLimit !== undefined ? Number(acc.creditLimit) : null,
    signedDelta,
  });

  const updateSet: { currentBalance: string; usedLimit?: string } = {
    currentBalance: String(nextBalance),
  };
  if (nextUsedLimit !== undefined) {
    updateSet.usedLimit = String(nextUsedLimit);
  }

  await tx
    .update(accounts)
    .set(updateSet)
    .where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)));

  return {
    id: acc.id,
    name: acc.name,
    type: acc.type as Account['type'],
    startingBalance: Number(acc.startingBalance) || 0,
    currentBalance: nextBalance,
    creditLimit: acc.creditLimit !== null && acc.creditLimit !== undefined ? Number(acc.creditLimit) : undefined,
    usedLimit: nextUsedLimit,
    coaCode: acc.coaCode || undefined,
  };
}

async function upsertIncrementalTransactionJournal(
  tx: DbTransactionExecutor,
  userId: string,
  plainTx: Transaction,
  accountObj: Account | null
): Promise<void> {
  await tx
    .delete(journalEntries)
    .where(and(eq(journalEntries.userId, userId), eq(journalEntries.transactionId, plainTx.id)));

  const ledger = buildTransactionJournal(plainTx, accountObj ? [accountObj] : []);
  if (!ledger || !Array.isArray(ledger.entries) || ledger.entries.length === 0) return;

  for (let entryIdx = 0; entryIdx < ledger.entries.length; entryIdx++) {
    const entry = ledger.entries[entryIdx];
    const entryId = ensureStrictUserScopedId(entry.id || `je-${plainTx.id}-${entryIdx}`, userId, 'je', entryIdx);
    const encryptedEntry = encryptTableRow(
      'journal_entries',
      {
        id: entryId,
        userId,
        transactionId: plainTx.id,
        date: entry.date,
        description: entry.description,
        sourceType: entry.sourceType || 'transaction',
        evidenceReference: entry.evidenceReference || null,
        evidenceConfirmedAt: entry.evidenceConfirmedAt || null,
        reconciliationActualBalance:
          entry.reconciliationActualBalance !== undefined
            ? String(entry.reconciliationActualBalance)
            : null,
      },
      userId
    ) as typeof journalEntries.$inferInsert;

    await tx.insert(journalEntries).values(encryptedEntry);

    const matchingLines = ledger.lines.filter((line) => line.journalEntryId === entry.id);
    const lineValues: Array<typeof journalLines.$inferInsert> = matchingLines.map((line, idx) => ({
      id: ensureStrictUserScopedId(`${entryId}-l${idx + 1}`, userId, 'jl', idx),
      userId,
      journalEntryId: entryId,
      lineNumber: line.lineNumber || idx + 1,
      coaCode: String(line.coaCode || '1100'),
      debit: String(Math.max(0, Number(line.debit) || 0)),
      credit: String(Math.max(0, Number(line.credit) || 0)),
    }));

    if (lineValues.length > 0) {
      await tx.insert(journalLines).values(lineValues);
    }
  }
}

// Server-side paginated & filtered transactions endpoint (scales cleanly past 10,000+ rows)
transactionRouter.get('/transactions', async (req: AuthenticatedTransactionRequest, res) => {
  try {
    const userId = String(req.userId || '');
    await withDbRetry(async () => {
      await ensureTablesExist();
    });

    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(200, Math.max(1, Number.parseInt(String(req.query.limit || '50'), 10) || 50));
    const typeFilter = typeof req.query.type === 'string' ? req.query.type.trim() : '';
    const categoryFilter = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const accountFilter = typeof req.query.accountId === 'string' ? req.query.accountId.trim() : '';
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';
    const searchQuery = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const conditions: SQL[] = [eq(transactions.userId, userId)];
    if (typeFilter && ['income', 'expense', 'saving', 'investment'].includes(typeFilter)) {
      conditions.push(eq(transactions.type, typeFilter));
    }
    if (categoryFilter) {
      conditions.push(eq(transactions.category, categoryFilter));
    }
    if (accountFilter) {
      const scopedAcc = ensureStrictUserScopedId(accountFilter, userId, 'acc', 0);
      conditions.push(eq(transactions.accountId, scopedAcc));
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
      conditions.push(gte(transactions.date, dateFrom));
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      conditions.push(lte(transactions.date, dateTo));
    }

    const whereClause = and(...conditions);

    if (searchQuery) {
      // Streaming chunked scan over encrypted descriptions — no arbitrary 5,000-row ceiling
      const CHUNK_SIZE = 1000;
      const targetOffset = (page - 1) * limit;
      const pageItems: Array<Record<string, unknown>> = [];
      let totalMatched = 0;
      let dbOffset = 0;

      while (true) {
        const chunk = await db
          .select()
          .from(transactions)
          .where(whereClause)
          .orderBy(desc(transactions.date), desc(transactions.id))
          .limit(CHUNK_SIZE)
          .offset(dbOffset);

        if (chunk.length === 0) break;

        for (const row of chunk) {
          const decrypted = decryptTableRow('transactions', row, userId);
          const descText = String(decrypted.description || '').toLowerCase();
          const catText = String(decrypted.category || '').toLowerCase();
          if (descText.includes(searchQuery) || catText.includes(searchQuery)) {
            if (totalMatched >= targetOffset && pageItems.length < limit) {
              pageItems.push(decrypted);
            }
            totalMatched += 1;
          }
        }

        if (chunk.length < CHUNK_SIZE) break;
        dbOffset += CHUNK_SIZE;
      }

      const totalPages = Math.max(1, Math.ceil(totalMatched / limit));
      return res.json({
        items: pageItems,
        pagination: {
          page,
          limit,
          total: totalMatched,
          totalPages,
          hasNext: page < totalPages,
          hasPrev: page > 1,
        },
      });
    }

    const offset = (page - 1) * limit;
    const [countResult, pageRows] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(transactions)
        .where(whereClause),
      db
        .select()
        .from(transactions)
        .where(whereClause)
        .orderBy(desc(transactions.date), desc(transactions.id))
        .limit(limit)
        .offset(offset),
    ]);

    const total = Number(countResult[0]?.count || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const items = pageRows.map((row) => decryptTableRow('transactions', row, userId));

    return res.json({
      items,
      pagination: { page, limit, total, totalPages, hasNext: page < totalPages, hasPrev: page > 1 },
    });
  } catch (error: unknown) {
    console.error('GET /transactions Error:', formatSafeServerError(error));
    return res.status(500).json({
      error: 'Gagal memuat daftar transaksi terpaginasi.',
    });
  }
});

// Per-resource Transaction CRUD (atomic balance + usedLimit + GL journal + expectedRevision + RBAC + Period Lock)
transactionRouter.post(
  '/transactions',
  createRequireWorkspacePermission('write_transaction'),
  async (req: AuthenticatedTransactionRequest, res) => {
    try {
      const userId = String(req.userId || '');
      const body = requireJsonObjectBody(req, res, 'Payload transaksi harus berupa objek JSON.');
      if (!body) return;
      const expectedRevision = parseExpectedRevision(req);
      const date = typeof body.date === 'string' ? body.date.trim() : '';
      const type = typeof body.type === 'string' ? body.type.trim() : '';
      const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : '';
      const category = typeof body.category === 'string' ? body.category.trim() : '';
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      const amount = Number(body.amount);

      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !['income', 'expense', 'saving', 'investment'].includes(type) ||
        !accountId ||
        !category ||
        !Number.isFinite(amount) ||
        amount <= 0
      ) {
        return res.status(400).json({
          error: 'Data transaksi tidak valid. Periksa tanggal, tipe, akun, kategori, dan nominal.',
        });
      }

      await withDbRetry(async () => {
        await ensureTablesExist();
      });

      const lockedPeriods = await db
        .select()
        .from(monthlyClosingStatements)
        .where(
          and(
            eq(monthlyClosingStatements.userId, userId),
            eq(monthlyClosingStatements.isPeriodLocked, true)
          )
        );

      if (lockedPeriods.some((p) => date >= p.periodStart && date <= p.periodEnd)) {
        return res.status(422).json({
          error: `Periode tanggal ${date} sudah dikunci (Tutup Buku). Buka kembali periode terlebih dahulu atau gunakan jurnal penyesuaian.`,
          code: 'PERIOD_LOCK_VIOLATION',
        });
      }

      const rawId =
        typeof body.id === 'string' && body.id.trim()
          ? body.id.trim()
          : `tx-${crypto.randomUUID()}`;
      const scopedId = ensureStrictUserScopedId(rawId, userId, 'tx', 0);
      const scopedAccId = ensureStrictUserScopedId(accountId, userId, 'acc', 0);

      const plainRow = {
        id: scopedId,
        userId,
        date,
        accountId: scopedAccId,
        type,
        receiptType: typeof body.receiptType === 'string' ? body.receiptType : null,
        category,
        description,
        amount: String(amount),
        entityId: 'personal',
        receiptStorageKey:
          typeof body.receiptStorageKey === 'string' ? body.receiptStorageKey : null,
        receiptStorageProvider:
          typeof body.receiptStorageProvider === 'string' ? body.receiptStorageProvider : null,
      };
      const rowToInsert = encryptTableRow(
        'transactions',
        plainRow,
        userId
      ) as typeof transactions.$inferInsert;

      const signedDelta = computeAccountSignedDelta(type, amount);
      let nextRevision = 1;

      await db.transaction(async (tx) => {
        nextRevision = await lockAndBumpSyncRevision(tx, userId, expectedRevision);
        await tx.insert(transactions).values(rowToInsert);
        const updatedAcc = await applyIncrementalAccountBalanceDelta(
          tx,
          userId,
          scopedAccId,
          signedDelta
        );

        await upsertIncrementalTransactionJournal(
          tx,
          userId,
          {
            id: scopedId,
            date,
            accountId: scopedAccId,
            type: type as Transaction['type'],
            category,
            description,
            amount,
            receiptType: (plainRow.receiptType || undefined) as Transaction['receiptType'],
          },
          updatedAcc
        );
      });

      return res.status(201).json({
        item: decryptTableRow('transactions', rowToInsert, userId),
        syncRevision: nextRevision,
      });
    } catch (error: unknown) {
      if (error instanceof SyncRevisionConflictError) {
        return res.status(409).json({
          error: 'Data telah berubah di perangkat atau tab lain. Muat ulang sebelum menyimpan.',
          code: 'SYNC_REVISION_CONFLICT',
          currentRevision: error.currentRevision,
        });
      }
      console.error('POST /transactions Error:', formatSafeServerError(error));
      return res.status(500).json({ error: 'Gagal menyimpan transaksi baru.' });
    }
  }
);

transactionRouter.patch(
  '/transactions/:id',
  createRequireWorkspacePermission('write_transaction'),
  async (req: AuthenticatedTransactionRequest, res) => {
    try {
      const userId = String(req.userId || '');
      const body = requireJsonObjectBody(req, res, 'Payload pembaruan transaksi harus berupa objek JSON.');
      if (!body) return;
      const expectedRevision = parseExpectedRevision(req);
      const rawId = String(req.params.id || '').trim();
      if (!rawId) return res.status(400).json({ error: 'ID transaksi wajib diisi.' });
      const scopedId = ensureStrictUserScopedId(rawId, userId, 'tx', 0);

      await withDbRetry(async () => {
        await ensureTablesExist();
      });

      const existingRows = await db
        .select()
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.id, scopedId)))
        .limit(1);

      if (existingRows.length === 0) {
        return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
      }

      const existing = existingRows[0];
      const existingDecrypted = decryptTableRow('transactions', existing, userId);
      const nextDate =
        typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date.trim())
          ? body.date.trim()
          : existing.date;

      const lockedPeriods = await db
        .select()
        .from(monthlyClosingStatements)
        .where(
          and(
            eq(monthlyClosingStatements.userId, userId),
            eq(monthlyClosingStatements.isPeriodLocked, true)
          )
        );

      if (
        lockedPeriods.some(
          (p) =>
            (existing.date >= p.periodStart && existing.date <= p.periodEnd) ||
            (nextDate >= p.periodStart && nextDate <= p.periodEnd)
        )
      ) {
        return res.status(422).json({
          error: 'Transaksi pada periode tutup buku terkunci tidak dapat diubah langsung.',
          code: 'PERIOD_LOCK_VIOLATION',
        });
      }

      const nextAmount =
        body.amount !== undefined && Number.isFinite(Number(body.amount)) && Number(body.amount) > 0
          ? Number(body.amount)
          : Number(existing.amount);
      const nextType =
        typeof body.type === 'string' && ['income', 'expense', 'saving', 'investment'].includes(body.type)
          ? body.type
          : existing.type;

      const nextAccountId =
        typeof body.accountId === 'string' && body.accountId.trim()
          ? ensureStrictUserScopedId(body.accountId.trim(), userId, 'acc', 0)
          : existing.accountId;

      const nextCategory =
        typeof body.category === 'string' && body.category.trim()
          ? body.category.trim()
          : existing.category;
      const nextDescription =
        typeof body.description === 'string'
          ? body.description.trim()
          : String(existingDecrypted.description || '');

      const patch: Partial<typeof transactions.$inferInsert> = {
        date: nextDate,
        type: nextType,
        amount: String(nextAmount),
        accountId: nextAccountId,
        category: nextCategory,
        description: nextDescription,
      };

      const oldDelta = computeAccountSignedDelta(existing.type, Number(existing.amount));
      const newDelta = computeAccountSignedDelta(nextType, nextAmount);

      const encryptedPatch = encryptTableRow(
        'transactions',
        patch,
        userId
      ) as Partial<typeof transactions.$inferInsert>;
      let nextRevision = 1;

      await db.transaction(async (tx) => {
        nextRevision = await lockAndBumpSyncRevision(tx, userId, expectedRevision);
        await tx
          .update(transactions)
          .set(encryptedPatch)
          .where(and(eq(transactions.userId, userId), eq(transactions.id, scopedId)));

        let targetAccObj: Account | null = null;
        if (nextAccountId === existing.accountId) {
          if (existing.accountId) {
            const balanceDiff = newDelta - oldDelta;
            targetAccObj = await applyIncrementalAccountBalanceDelta(
              tx,
              userId,
              existing.accountId,
              Math.abs(balanceDiff) > 0.0001 ? balanceDiff : 0
            );
          }
        } else {
          if (existing.accountId) {
            await applyIncrementalAccountBalanceDelta(tx, userId, existing.accountId, -oldDelta);
          }
          if (nextAccountId) {
            targetAccObj = await applyIncrementalAccountBalanceDelta(tx, userId, nextAccountId, newDelta);
          }
        }

        await upsertIncrementalTransactionJournal(
          tx,
          userId,
          {
            id: scopedId,
            date: nextDate,
            accountId: nextAccountId || '',
            type: nextType as Transaction['type'],
            category: nextCategory,
            description: nextDescription,
            amount: nextAmount,
            receiptType: (existing.receiptType || undefined) as Transaction['receiptType'],
          },
          targetAccObj
        );
      });

      const updated = { ...existing, ...encryptedPatch };
      return res.json({
        item: decryptTableRow('transactions', updated, userId),
        syncRevision: nextRevision,
      });
    } catch (error: unknown) {
      if (error instanceof SyncRevisionConflictError) {
        return res.status(409).json({
          error: 'Data telah berubah di perangkat atau tab lain. Muat ulang sebelum menyimpan.',
          code: 'SYNC_REVISION_CONFLICT',
          currentRevision: error.currentRevision,
        });
      }
      console.error('PATCH /transactions/:id Error:', formatSafeServerError(error));
      return res.status(500).json({ error: 'Gagal memperbarui transaksi.' });
    }
  }
);

transactionRouter.delete(
  '/transactions/:id',
  createRequireWorkspacePermission('write_transaction'),
  async (req: AuthenticatedTransactionRequest, res) => {
    try {
      const userId = String(req.userId || '');
      const expectedRevision = parseExpectedRevision(req);
      const role = req.workspaceRole;
      if (!canRolePerformAction(role, 'write_transaction')) {
        return res.status(403).json({
          error: 'Akses ditolak untuk menghapus transaksi.',
          code: 'FORBIDDEN_ROLE',
        });
      }

      const rawId = String(req.params.id || '').trim();
      if (!rawId) return res.status(400).json({ error: 'ID transaksi wajib diisi.' });
      const scopedId = ensureStrictUserScopedId(rawId, userId, 'tx', 0);

      await withDbRetry(async () => {
        await ensureTablesExist();
      });

      const existingRows = await db
        .select()
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.id, scopedId)))
        .limit(1);

      if (existingRows.length === 0) {
        return res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
      }

      const existing = existingRows[0];
      const lockedPeriods = await db
        .select()
        .from(monthlyClosingStatements)
        .where(
          and(
            eq(monthlyClosingStatements.userId, userId),
            eq(monthlyClosingStatements.isPeriodLocked, true)
          )
        );

      if (lockedPeriods.some((p) => existing.date >= p.periodStart && existing.date <= p.periodEnd)) {
        return res.status(422).json({
          error:
            'Transaksi pada periode tutup buku terkunci tidak dapat dihapus. Gunakan jurnal pembalik (reversing entry).',
          code: 'PERIOD_LOCK_VIOLATION',
        });
      }

      const revertDelta = -computeAccountSignedDelta(existing.type, Number(existing.amount));
      let nextRevision = 1;

      await db.transaction(async (tx) => {
        nextRevision = await lockAndBumpSyncRevision(tx, userId, expectedRevision);
        await tx
          .delete(journalEntries)
          .where(and(eq(journalEntries.userId, userId), eq(journalEntries.transactionId, scopedId)));
        await tx
          .delete(transactions)
          .where(and(eq(transactions.userId, userId), eq(transactions.id, scopedId)));
        if (existing.accountId) {
          await applyIncrementalAccountBalanceDelta(tx, userId, existing.accountId, revertDelta);
        }
      });

      return res.json({ deleted: true, id: scopedId, syncRevision: nextRevision });
    } catch (error: unknown) {
      if (error instanceof SyncRevisionConflictError) {
        return res.status(409).json({
          error: 'Data telah berubah di perangkat atau tab lain. Muat ulang sebelum menghapus.',
          code: 'SYNC_REVISION_CONFLICT',
          currentRevision: error.currentRevision,
        });
      }
      console.error('DELETE /transactions/:id Error:', formatSafeServerError(error));
      return res.status(500).json({ error: 'Gagal menghapus transaksi.' });
    }
  }
);
