import type express from 'express';
import { db } from '../db';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import {
  users,
  accounts,
  transactions,
  investments,
  budgets,
  debts,
  fixedAssets,
  recurringTransactions,
  savingsGoals,
  emergencyFundConfigs,
  emergencyFundTransactions,
  investmentPriceHistory,
  debtPayments,
  userMasterConfigs,
  journalEntries,
  journalLines,
  monthlyClosingStatements,
  sourceDocumentFilings,
  auditPreparationItems,
} from '../db/schema';
import { formatSafeServerError } from '../utils/dbLogger';
import { buildClearSessionCookieHeader, isSecureRequest } from './security';
import { decryptTableRow, isDedicatedEncryptionKeyConfigured } from './fieldEncryption';
import { ensureTablesExist, withDbRetry } from './schemaMigration';
import { normalizeWorkspaceRole } from './rbacMiddleware';
import { mapToNum, parseWindowedSyncQuery } from './syncPayloadUtils';
import type { WorkspaceRole } from '../types';

export interface AuthenticatedSyncReadRequest extends express.Request {
  userId?: string;
  workspaceRole?: WorkspaceRole;
}

export async function handleGetSyncRevision(
  req: AuthenticatedSyncReadRequest,
  res: express.Response
): Promise<express.Response> {
  try {
    const userId = String(req.userId || '');
    await withDbRetry(async () => {
      await ensureTablesExist();
    });

    const rows = await db
      .select({
        syncRevision: userMasterConfigs.syncRevision,
        updatedAt: userMasterConfigs.updatedAt,
      })
      .from(userMasterConfigs)
      .where(eq(userMasterConfigs.userId, userId))
      .limit(1);

    const row = rows[0];
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      syncRevision: Number(row?.syncRevision ?? 0),
      updatedAt: row?.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    });
  } catch (error: unknown) {
    console.error('GET /sync-revision Error:', formatSafeServerError(error));
    return res.status(500).json({
      error: 'Gagal memeriksa versi sinkronisasi terbaru.',
    });
  }
}

export async function handleGetSync(
  req: AuthenticatedSyncReadRequest,
  res: express.Response
): Promise<express.Response | void> {
  try {
    const userId = String(req.userId || '');
    await withDbRetry(async () => {
      await ensureTablesExist();
    });

    const ownerCheck = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (ownerCheck.length === 0) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      return res.status(401).json({ error: 'Akun sesi tidak valid. Silakan login ulang.' });
    }

    const userRole = normalizeWorkspaceRole(ownerCheck[0].role);
    const windowQuery = parseWindowedSyncQuery(req.query as Record<string, unknown>);

    const txWhereCondition =
      !windowQuery.includeAll && windowQuery.sinceDate
        ? and(eq(transactions.userId, userId), gte(transactions.date, windowQuery.sinceDate))
        : eq(transactions.userId, userId);

    const txSelectBase = db
      .select()
      .from(transactions)
      .where(txWhereCondition)
      .orderBy(desc(transactions.date), desc(transactions.id));

    const txQueryPromise = windowQuery.includeAll
      ? txSelectBase
      : txSelectBase.limit(windowQuery.limit);

    const [
      allAccounts,
      loadedTransactions,
      txCountRows,
      allBudgets,
      allDebts,
      allInvestments,
      allFixedAssets,
      allRecurringTxs,
      allSavingsGoals,
      efConfigs,
      allEfTxs,
      masterConfigRows,
      allMonthlyClosings,
      allSourceDocuments,
      allAuditPrepItems,
    ] = await Promise.all([
      db.select().from(accounts).where(eq(accounts.userId, userId)),
      txQueryPromise,
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(transactions)
        .where(eq(transactions.userId, userId)),
      db.select().from(budgets).where(eq(budgets.userId, userId)),
      db.select().from(debts).where(eq(debts.userId, userId)),
      db.select().from(investments).where(eq(investments.userId, userId)),
      db.select().from(fixedAssets).where(eq(fixedAssets.userId, userId)),
      db.select().from(recurringTransactions).where(eq(recurringTransactions.userId, userId)),
      db.select().from(savingsGoals).where(eq(savingsGoals.userId, userId)),
      db.select().from(emergencyFundConfigs).where(eq(emergencyFundConfigs.userId, userId)),
      db.select().from(emergencyFundTransactions).where(eq(emergencyFundTransactions.userId, userId)),
      db.select().from(userMasterConfigs).where(eq(userMasterConfigs.userId, userId)),
      db.select().from(monthlyClosingStatements).where(eq(monthlyClosingStatements.userId, userId)),
      db.select().from(sourceDocumentFilings).where(eq(sourceDocumentFilings.userId, userId)),
      db.select().from(auditPreparationItems).where(eq(auditPreparationItems.userId, userId)),
    ]);

    const totalTransactionCount = Number(txCountRows[0]?.count ?? loadedTransactions.length);
    const loadedTransactionCount = loadedTransactions.length;
    const truncated = !windowQuery.includeAll && loadedTransactionCount < totalTransactionCount;
    const windowSinceDate = truncated
      ? loadedTransactions.length > 0
        ? String(loadedTransactions[loadedTransactions.length - 1].date || '') ||
          windowQuery.sinceDate
        : windowQuery.sinceDate
      : null;

    // Passive legacy compatibility read for archived journal rows (scoped by window in SQL)
    const loadedJournalEntries =
      truncated && windowSinceDate
        ? await db
            .select()
            .from(journalEntries)
            .where(and(eq(journalEntries.userId, userId), gte(journalEntries.date, windowSinceDate)))
        : await db.select().from(journalEntries).where(eq(journalEntries.userId, userId));

    let loadedJournalLines: (typeof journalLines.$inferSelect)[] = [];
    if (!truncated) {
      loadedJournalLines = await db
        .select()
        .from(journalLines)
        .where(eq(journalLines.userId, userId));
    } else if (loadedJournalEntries.length > 0) {
      const entryIds = loadedJournalEntries.map((e) => e.id);
      const LINE_BATCH_SIZE = 500;
      const lineChunks: Promise<(typeof journalLines.$inferSelect)[]>[] = [];
      for (let i = 0; i < entryIds.length; i += LINE_BATCH_SIZE) {
        const batch = entryIds.slice(i, i + LINE_BATCH_SIZE);
        lineChunks.push(
          db
            .select()
            .from(journalLines)
            .where(and(eq(journalLines.userId, userId), inArray(journalLines.journalEntryId, batch)))
        );
      }
      loadedJournalLines = (await Promise.all(lineChunks)).flat();
    }

    const userInvestmentIds = allInvestments.map((i) => i.id);
    const userDebtIds = allDebts.map((d) => d.id);

    const [allInvestmentPriceHistories, allDebtPayments] = await Promise.all([
      userInvestmentIds.length > 0
        ? db
            .select()
            .from(investmentPriceHistory)
            .where(inArray(investmentPriceHistory.assetId, userInvestmentIds))
        : Promise.resolve([]),
      userDebtIds.length > 0
        ? db.select().from(debtPayments).where(inArray(debtPayments.debtId, userDebtIds))
        : Promise.resolve([]),
    ]);

    const formattedInvestments = allInvestments.map((inv) => {
      const histories = allInvestmentPriceHistories
        .filter((ph) => ph.assetId === inv.id)
        .map((ph) => decryptTableRow('investment_price_history', mapToNum(ph), userId));
      return { ...mapToNum(inv), priceHistory: histories };
    });

    const formattedDebts = allDebts.map((debt) => {
      const payments = allDebtPayments.filter((dp) => dp.debtId === debt.id).map(mapToNum);
      return { ...mapToNum(debt), paymentHistory: payments };
    });

    const formattedFixedAssets = allFixedAssets.map((fa) => ({
      ...decryptTableRow('fixed_assets', mapToNum(fa), userId),
      manualAdjustments: Array.isArray(fa.manualAdjustments) ? fa.manualAdjustments : [],
    }));

    const masterCfg = masterConfigRows[0];
    const hasSavedState =
      allAccounts.length > 0 ||
      totalTransactionCount > 0 ||
      allBudgets.length > 0 ||
      allDebts.length > 0 ||
      allInvestments.length > 0 ||
      allFixedAssets.length > 0 ||
      allRecurringTxs.length > 0 ||
      allSavingsGoals.length > 0 ||
      allEfTxs.length > 0 ||
      efConfigs.length > 0 ||
      allMonthlyClosings.length > 0 ||
      allSourceDocuments.length > 0 ||
      allAuditPrepItems.length > 0 ||
      Boolean(masterCfg);

    return res.json({
      hasSavedState,
      role: userRole,
      syncRevision: Number(masterCfg?.syncRevision ?? 0),
      syncMeta: {
        totalTransactionCount,
        loadedTransactionCount,
        truncated,
        windowSinceDate,
        hasOlderHistory: truncated,
      },
      fieldEncryptionActive: true,
      dedicatedEncryptionKeyConfigured: isDedicatedEncryptionKeyConfigured(),
      accounts: allAccounts.map((row) => decryptTableRow('accounts', mapToNum(row), userId)),
      transactions: loadedTransactions.map((row) => {
        const mapped = decryptTableRow('transactions', mapToNum(row), userId);
        return {
          ...mapped,
          accountId: mapped.accountId ?? '',
        };
      }),
      budgets: allBudgets.map((b) => {
        const mapped = mapToNum(b);
        mapped.limit = mapped.limitAmount;
        delete mapped.limitAmount;
        return mapped;
      }),
      debts: formattedDebts,
      investments: formattedInvestments,
      fixedAssets: formattedFixedAssets,
      recurringTransactions: allRecurringTxs.map((row) =>
        decryptTableRow('recurring_transactions', mapToNum(row), userId)
      ),
      savingsGoals: allSavingsGoals.map((row) =>
        decryptTableRow('savings_goals', mapToNum(row), userId)
      ),
      emergencyConfig:
        efConfigs.length > 0
          ? mapToNum(efConfigs[0])
          : { jobStability: 'medium', dependents: 0, monthlyExpense: 0 },
      emergencyTransactions: allEfTxs.map((row) =>
        decryptTableRow('emergency_fund_transactions', mapToNum(row), userId)
      ),
      journalEntries: loadedJournalEntries.map((row) =>
        decryptTableRow('journal_entries', mapToNum(row), userId)
      ),
      journalLines: loadedJournalLines.map(mapToNum),
      monthlyClosings: allMonthlyClosings.map((row) =>
        decryptTableRow('monthly_closing_statements', mapToNum(row), userId)
      ),
      sourceDocuments: allSourceDocuments.map((row) =>
        decryptTableRow('source_document_filings', mapToNum(row), userId)
      ),
      auditPreparationItems: allAuditPrepItems.map((row) =>
        decryptTableRow('audit_preparation_items', mapToNum(row), userId)
      ),
      coaList: Array.isArray(masterCfg?.coaList) ? masterCfg.coaList : null,
      masterCategories: Array.isArray(masterCfg?.masterCategories)
        ? masterCfg.masterCategories
        : null,
      kprPresets: Array.isArray(masterCfg?.kprPresets) ? masterCfg.kprPresets : null,
      kprCoaMapping:
        masterCfg?.kprCoaMapping && typeof masterCfg.kprCoaMapping === 'object'
          ? masterCfg.kprCoaMapping
          : null,
      masterChangeLogs: Array.isArray(masterCfg?.masterChangeLogs)
        ? masterCfg.masterChangeLogs
        : null,
      investmentGoals: Array.isArray(masterCfg?.investmentGoals) ? masterCfg.investmentGoals : null,
      referenceCatalog:
        masterCfg?.referenceCatalog && typeof masterCfg.referenceCatalog === 'object'
          ? masterCfg.referenceCatalog
          : null,
      categorizationRules: Array.isArray(masterCfg?.categorizationRules)
        ? masterCfg.categorizationRules
        : null,
      fxRates:
        masterCfg?.fxRates && typeof masterCfg.fxRates === 'object' ? masterCfg.fxRates : null,
      uiMode:
        masterCfg?.uiMode === 'personal' || masterCfg?.uiMode === 'advanced'
          ? masterCfg.uiMode
          : null,
      categoryMigrationVersion: Number(masterCfg?.categoryMigrationVersion ?? 0),
      netWorthSnapshots: Array.isArray(masterCfg?.netWorthSnapshots)
        ? masterCfg.netWorthSnapshots
        : null,
      quickAddPresets: Array.isArray(masterCfg?.quickAddPresets)
        ? masterCfg.quickAddPresets
        : null,
    });
  } catch (error: unknown) {
    console.error('GET /sync Error:', formatSafeServerError(error));
    return res.status(500).json({
      error: 'Failed to sync data',
      details: 'Terjadi kendala saat memuat data dari server.',
    });
  }
}
