import express from 'express';
import crypto from 'crypto';
import { db } from '../db';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import {
  accounts,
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

export const transactionRouter = express.Router();

function computeAccountSignedDelta(type: string, amount: number): number {
  const abs = Math.abs(Number(amount) || 0);
  return type === 'income' ? abs : -abs;
}

async function lockAndBumpSyncRevision(tx: any, userId: string): Promise<number> {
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

  const nextRevision = Number(cfg[0]?.syncRevision ?? 0) + 1;
  await tx
    .update(userMasterConfigs)
    .set({ syncRevision: nextRevision, updatedAt: new Date() })
    .where(eq(userMasterConfigs.userId, userId));
  return nextRevision;
}

// Server-side paginated & filtered transactions endpoint (scales cleanly beyond 10,000+ rows)
transactionRouter.get('/transactions', async (req, res) => {
  try {
    const userId = (req as any).userId as string;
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

    const conditions: any[] = [eq(transactions.userId, userId)];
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
      const allFiltered = await db
        .select()
        .from(transactions)
        .where(whereClause)
        .orderBy(desc(transactions.date), desc(transactions.id))
        .limit(5000);

      const decryptedMatched = allFiltered
        .map((row) => decryptTableRow('transactions', row, userId))
        .filter((row: any) => {
          const descText = String(row.description || '').toLowerCase();
          const catText = String(row.category || '').toLowerCase();
          return descText.includes(searchQuery) || catText.includes(searchQuery);
        });

      const total = decryptedMatched.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const offset = (page - 1) * limit;
      const items = decryptedMatched.slice(offset, offset + limit);

      return res.json({
        items,
        pagination: { page, limit, total, totalPages, hasNext: page < totalPages, hasPrev: page > 1 },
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
  } catch (error: any) {
    console.error('GET /transactions Error:', formatSafeServerError(error));
    return res.status(500).json({
      error: 'Gagal memuat daftar transaksi terpaginasi.',
    });
  }
});

// Per-resource Transaction CRUD (atomic balance reconciliation + syncRevision bump + RBAC + Period Lock)
transactionRouter.post(
  '/transactions',
  createRequireWorkspacePermission('write_transaction'),
  async (req, res) => {
    try {
      const userId = (req as any).userId as string;
      const body = req.body || {};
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

      const rowToInsert = encryptTableRow(
        'transactions',
        {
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
        },
        userId
      );

      const signedDelta = computeAccountSignedDelta(type, amount);
      let nextRevision = 1;

      await db.transaction(async (tx) => {
        await tx.insert(transactions).values(rowToInsert as any);
        await tx
          .update(accounts)
          .set({
            currentBalance: sql`(${accounts.currentBalance}::numeric + ${signedDelta})::text`,
          })
          .where(and(eq(accounts.userId, userId), eq(accounts.id, scopedAccId)));

        nextRevision = await lockAndBumpSyncRevision(tx, userId);
      });

      return res.status(201).json({
        item: decryptTableRow('transactions', rowToInsert, userId),
        syncRevision: nextRevision,
      });
    } catch (error: any) {
      console.error('POST /transactions Error:', formatSafeServerError(error));
      return res.status(500).json({ error: 'Gagal menyimpan transaksi baru.' });
    }
  }
);

transactionRouter.patch(
  '/transactions/:id',
  createRequireWorkspacePermission('write_transaction'),
  async (req, res) => {
    try {
      const userId = (req as any).userId as string;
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
      const body = req.body || {};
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

      const patch: Record<string, any> = {
        date: nextDate,
        type: nextType,
        amount: String(nextAmount),
        accountId: nextAccountId,
      };
      if (typeof body.category === 'string' && body.category.trim()) {
        patch.category = body.category.trim();
      }
      if (typeof body.description === 'string') {
        patch.description = body.description.trim();
      }

      const oldDelta = computeAccountSignedDelta(existing.type, Number(existing.amount));
      const newDelta = computeAccountSignedDelta(nextType, nextAmount);

      const encryptedPatch = encryptTableRow('transactions', patch, userId);
      let nextRevision = 1;

      await db.transaction(async (tx) => {
        await tx
          .update(transactions)
          .set(encryptedPatch as any)
          .where(and(eq(transactions.userId, userId), eq(transactions.id, scopedId)));

        if (nextAccountId === existing.accountId) {
          const balanceDiff = newDelta - oldDelta;
          if (Math.abs(balanceDiff) > 0.0001) {
            await tx
              .update(accounts)
              .set({
                currentBalance: sql`(${accounts.currentBalance}::numeric + ${balanceDiff})::text`,
              })
              .where(and(eq(accounts.userId, userId), eq(accounts.id, existing.accountId)));
          }
        } else {
          await tx
            .update(accounts)
            .set({
              currentBalance: sql`(${accounts.currentBalance}::numeric - ${oldDelta})::text`,
            })
            .where(and(eq(accounts.userId, userId), eq(accounts.id, existing.accountId)));
          await tx
            .update(accounts)
            .set({
              currentBalance: sql`(${accounts.currentBalance}::numeric + ${newDelta})::text`,
            })
            .where(and(eq(accounts.userId, userId), eq(accounts.id, nextAccountId)));
        }

        nextRevision = await lockAndBumpSyncRevision(tx, userId);
      });

      const updated = { ...existing, ...encryptedPatch };
      return res.json({
        item: decryptTableRow('transactions', updated, userId),
        syncRevision: nextRevision,
      });
    } catch (error: any) {
      console.error('PATCH /transactions/:id Error:', formatSafeServerError(error));
      return res.status(500).json({ error: 'Gagal memperbarui transaksi.' });
    }
  }
);

transactionRouter.delete(
  '/transactions/:id',
  createRequireWorkspacePermission('write_transaction'),
  async (req, res) => {
    try {
      const userId = (req as any).userId as string;
      const role = (req as any).workspaceRole;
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
        await tx
          .delete(transactions)
          .where(and(eq(transactions.userId, userId), eq(transactions.id, scopedId)));

        await tx
          .update(accounts)
          .set({
            currentBalance: sql`(${accounts.currentBalance}::numeric + ${revertDelta})::text`,
          })
          .where(and(eq(accounts.userId, userId), eq(accounts.id, existing.accountId)));

        nextRevision = await lockAndBumpSyncRevision(tx, userId);
      });

      return res.json({ deleted: true, id: scopedId, syncRevision: nextRevision });
    } catch (error: any) {
      console.error('DELETE /transactions/:id Error:', formatSafeServerError(error));
      return res.status(500).json({ error: 'Gagal menghapus transaksi.' });
    }
  }
);
