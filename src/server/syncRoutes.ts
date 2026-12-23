import express from 'express';
import { db } from '../db';
import { and, desc, eq, gte, inArray, notInArray, sql } from 'drizzle-orm';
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
import {
  buildClearSessionCookieHeader,
  ensureStrictUserScopedId,
  isSecureRequest,
  validateBalancedJournalPayload,
  validateLockedPeriodIntegrity,
} from './security';
import {
  decryptTableRow,
  encryptTableRow,
  isDedicatedEncryptionKeyConfigured,
} from './fieldEncryption';
import {
  ensureTablesExist,
  safeInt,
  safeNullableInt,
  safeNullableNumberString,
  safeNumberString,
  withDbRetry,
} from './schemaMigration';
import {
  createRequireWorkspacePermission,
  normalizeWorkspaceRole,
} from './rbacMiddleware';
import { planSelectiveSyncDomains } from './syncDomainPlanner';
import {
  asRecord,
  asRecordArray,
  getErrorCode,
} from './payloadValidators';
import {
  createBodyValidationMiddleware,
  parseSchemaOrRespond400,
  syncPostBodySchema,
} from './requestSchemas';
import { canRolePerformAction } from '../utils/workspaceEntityEngine';
import type { WorkspaceRole } from '../types';

export const syncRouter = express.Router();

type UnknownRecord = Record<string, unknown>;

interface AuthenticatedSyncRequest extends express.Request {
  userId?: string;
  workspaceRole?: WorkspaceRole;
}

const SYNC_BATCH_SIZE = 100;

const NUMERIC_KEYS = new Set([
  'startingBalance',
  'currentBalance',
  'creditLimit',
  'usedLimit',
  'initialDebt',
  'investmentCostBasis',
  'investmentFeeOrTax',
  'interestRate',
  'minPayment',
  'amount',
  'unitPrice',
  'buyUnitPrice',
  'units',
  'adjustmentRatePct',
  'balance',
  'initialCapital',
  'quantity',
  'purchaseUnitPrice',
  'currentUnitPrice',
  'marketBuyPrice',
  'dividendsOrInterest',
  'previousUnitPrice',
  'changePercentage',
  'limitAmount',
  'propertyPrice',
  'downPayment',
  'fixedRate',
  'floatingRate',
  'purchasePrice',
  'annualRatePct',
  'kprPaidPrincipalLock',
  'amountPaid',
  'monthlyExpense',
  'targetAmount',
  'currentAmount',
  'debit',
  'credit',
  'depreciationRecorded',
  'revenue',
  'grossProfit',
  'netProfitLoss',
  'receivablesOutstanding',
  'payablesOutstanding',
  'workingCapital',
  'cashFlowPosition',
  'openAdjustments',
  'taxAmount',
  'tdsAmount',
  'daysPending',
  'cashIn',
  'cashOut',
  'openingCashBalance',
  'cashClosingBalance',
  'bankIn',
  'bankOut',
  'openingBankBalance',
  'bankClosingBalance',
  'digitalIn',
  'digitalOut',
  'openingDigitalBalance',
  'digitalClosingBalance',
  'countedCashBalance',
  'countedBankBalance',
  'countedDigitalBalance',
  'balanceDifference',
  'grossPaymentBase',
  'tdsRatePct',
  'tdsDeducted',
  'amountDeposited',
  'varianceAmount',
  'ledgerBalance',
  'statementBalance',
  'difference',
  'runningCashBalance',
  'cashLimit',
  'physicalCount',
  'countVariance',
]);

function mapToNum<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key in obj) {
    const val = obj[key];
    if (val === null || val === undefined) continue;
    if (NUMERIC_KEYS.has(key) && typeof val === 'string' && val.trim() !== '' && !isNaN(Number(val))) {
      result[key] = Number(val);
    } else {
      result[key] = val;
    }
  }
  return result;
}

function deduplicateById<T extends { id: string }>(arr: T[]): T[] {
  return Array.from(new Map(arr.map((item) => [item.id, item])).values());
}

/**
 * Resolves the safe PostgreSQL accountId for a transaction row during sync.
 * - Non-cash adjusting entries or any transaction without an accountId stay `null`
 *   instead of being silently assigned to another bank account (`fallbackAccountId`).
 * - If accounts are empty or an account was removed, transactions are preserved with `null`
 *   rather than being wiped or reassigned to an unrelated wallet.
 */
export function resolveSyncTransactionAccountId(params: {
  rawAccountId?: string | null;
  isAdjustment?: boolean;
  validAccountIds: ReadonlySet<string>;
  fallbackAccountId?: string;
  scopeAccountId: (rawId: string) => string;
}): string | null {
  const trimmed = typeof params.rawAccountId === 'string' ? params.rawAccountId.trim() : '';
  if (!trimmed) {
    return null;
  }
  const scoped = params.scopeAccountId(trimmed);
  if (params.validAccountIds.has(scoped)) {
    return scoped;
  }
  return null;
}

/**
 * Computes which IDs should be removed during diff-based UPSERT sync.
 */
export function planRemovedIds(
  existingIds: readonly string[],
  incomingIds: readonly string[]
): string[] {
  const incomingSet = new Set(incomingIds);
  return existingIds.filter((id) => !incomingSet.has(id));
}

export const DEFAULT_INITIAL_SYNC_TX_LIMIT = 2500;
export const MAX_SYNC_TX_LIMIT = 10000;
export const MIN_SYNC_TX_LIMIT = 100;

export interface WindowedSyncQueryOptions {
  includeAll?: boolean;
  sinceDate?: string;
  limit?: number;
}

export interface WindowedSyncSliceResult<T extends { id: string; date: string }> {
  items: T[];
  totalTransactionCount: number;
  loadedTransactionCount: number;
  truncated: boolean;
  windowSinceDate: string | null;
  hasOlderHistory: boolean;
}

/**
 * Slices a user's transaction list for windowed hydration so accounts with
 * multi-year histories hydrate rapidly without unbounded payloads, while
 * returning an exact `windowSinceDate` cutoff for safe partial writes.
 */
export function sliceTransactionsForWindowedSync<T extends { id: string; date: string }>(
  allRows: readonly T[],
  options: WindowedSyncQueryOptions = {}
): WindowedSyncSliceResult<T> {
  const totalTransactionCount = allRows.length;
  const sortedDesc = [...allRows].sort((a, b) => {
    const dateCmp = String(b.date || '').localeCompare(String(a.date || ''));
    if (dateCmp !== 0) return dateCmp;
    return String(b.id || '').localeCompare(String(a.id || ''));
  });

  if (options.includeAll) {
    return {
      items: sortedDesc,
      totalTransactionCount,
      loadedTransactionCount: sortedDesc.length,
      truncated: false,
      windowSinceDate: null,
      hasOlderHistory: false,
    };
  }

  const validSinceDate =
    typeof options.sinceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(options.sinceDate.trim())
      ? options.sinceDate.trim()
      : null;

  const parsedLimit =
    typeof options.limit === 'number' && Number.isFinite(options.limit)
      ? Math.max(MIN_SYNC_TX_LIMIT, Math.min(MAX_SYNC_TX_LIMIT, Math.floor(options.limit)))
      : DEFAULT_INITIAL_SYNC_TX_LIMIT;

  const filtered = validSinceDate
    ? sortedDesc.filter((row) => String(row.date || '') >= validSinceDate)
    : sortedDesc;

  const sliced = filtered.slice(0, parsedLimit);
  const truncated = sliced.length < totalTransactionCount;

  let windowSinceDate: string | null = null;
  if (truncated) {
    if (sliced.length > 0) {
      windowSinceDate = String(sliced[sliced.length - 1].date || '') || validSinceDate;
    } else {
      windowSinceDate = validSinceDate;
    }
  }

  return {
    items: sliced,
    totalTransactionCount,
    loadedTransactionCount: sliced.length,
    truncated,
    windowSinceDate,
    hasOlderHistory: truncated,
  };
}

/**
 * Pure helper to determine which stored rows are safe to delete when syncing
 * from a potentially windowed client state (never deletes older rows outside the loaded window).
 */
export function planWindowSafeRemovals<T extends { id: string; date: string }>(
  existingRows: readonly T[],
  incomingIds: readonly string[],
  syncWindowSinceDate?: string | null
): string[] {
  const incomingSet = new Set(incomingIds);
  const validCutoff =
    typeof syncWindowSinceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(syncWindowSinceDate.trim())
      ? syncWindowSinceDate.trim()
      : null;

  return existingRows
    .filter((row) => {
      if (incomingSet.has(row.id)) return false;
      if (validCutoff && String(row.date || '') < validCutoff) {
        return false; // Preserve older archived history outside the loaded window
      }
      return true;
    })
    .map((row) => row.id);
}

export interface ParsedWindowedSyncParams {
  includeAll: boolean;
  sinceDate: string | null;
  limit: number;
}

/**
 * Normalizes and bounds query parameters for SQL-level windowed hydration in `GET /api/db/sync`.
 */
export function parseWindowedSyncQuery(
  query: Record<string, unknown> | undefined
): ParsedWindowedSyncParams {
  const rawIncludeAll = query?.includeAll;
  const includeAll =
    rawIncludeAll === '1' ||
    rawIncludeAll === 'true' ||
    rawIncludeAll === 'yes' ||
    rawIncludeAll === true;

  const rawSinceDate = typeof query?.sinceDate === 'string' ? query.sinceDate.trim() : '';
  const sinceDate = /^\d{4}-\d{2}-\d{2}$/.test(rawSinceDate) ? rawSinceDate : null;

  const rawLimit =
    typeof query?.limit === 'number'
      ? query.limit
      : typeof query?.limit === 'string' && query.limit.trim() !== ''
      ? Number(query.limit)
      : NaN;

  const limit = Number.isFinite(rawLimit)
    ? Math.max(MIN_SYNC_TX_LIMIT, Math.min(MAX_SYNC_TX_LIMIT, Math.floor(rawLimit)))
    : DEFAULT_INITIAL_SYNC_TX_LIMIT;

  return { includeAll, sinceDate, limit };
}

// Lightweight revision check for cross-device focus/visibility conflict prevention
syncRouter.get('/sync-revision', async (req: AuthenticatedSyncRequest, res) => {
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
});

// Full state sync GET
syncRouter.get('/sync', async (req: AuthenticatedSyncRequest, res) => {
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

    // Fetch journal_entries & journal_lines scoped directly in PostgreSQL via composite indexes
    // so archived multi-year journal rows are never loaded into Node.js memory during initial hydration.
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

    res.json({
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
    res.status(500).json({
      error: 'Failed to sync data',
      details: 'Terjadi kendala saat memuat data dari server.',
    });
  }
});

// Selective-domain atomic sync POST (protected by RBAC, optimistic concurrency, period lock, and balanced GL validation)
syncRouter.post(
  '/sync',
  createBodyValidationMiddleware(syncPostBodySchema, 'Payload sinkronisasi tidak valid.'),
  createRequireWorkspacePermission('write_transaction'),
  async (req: AuthenticatedSyncRequest, res) => {
    try {
      const userId = String(req.userId || '');
      const userRole: WorkspaceRole = req.workspaceRole || 'owner';
      const validatedBody = parseSchemaOrRespond400(
        syncPostBodySchema,
        req.body,
        res,
        'Payload sinkronisasi tidak valid.'
      );
      if (!validatedBody) return;
      const body = validatedBody as UnknownRecord;

      const hasJournalPayload =
        Array.isArray(body.journalEntries) && Array.isArray(body.journalLines);

      let nextRevision = 1;
      let revisionConflict: { currentRevision: number } | null = null;
      let periodLockViolations: string[] | null = null;
      let rbacError: string | null = null;
      let missingOwner = false;
      let appliedDomains: string[] = [];
      let isSelective = false;

      await withDbRetry(async () => {
        await ensureTablesExist();

        const ownerCheck = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);
        if (ownerCheck.length === 0) {
          missingOwner = true;
          return;
        }

        await db.transaction(async (tx) => {
          // Ensure a lockable revision row exists for this user, then acquire FOR UPDATE row lock
          // so simultaneous requests from multiple tabs serialize cleanly without racing syncRevision.
          await tx
            .insert(userMasterConfigs)
            .values({ userId, syncRevision: 0, updatedAt: new Date() })
            .onConflictDoNothing({ target: userMasterConfigs.userId });

          const existingCfg = await tx
            .select({ syncRevision: userMasterConfigs.syncRevision })
            .from(userMasterConfigs)
            .where(eq(userMasterConfigs.userId, userId))
            .for('update')
            .limit(1);
          const currentRev = Number(existingCfg[0]?.syncRevision ?? 0);
          const expectedRev =
            typeof body.expectedRevision === 'number' && Number.isFinite(body.expectedRevision)
              ? body.expectedRevision
              : null;

          if (expectedRev !== null && currentRev > 0 && expectedRev < currentRev && !body.forceOverwrite) {
            revisionConflict = { currentRevision: currentRev };
            return;
          }

          const plan = planSelectiveSyncDomains({
            dirtyDomains: body.dirtyDomains,
            forceFullSync: Boolean(body.forceFullSync || body.allowLockedPeriodReset),
            isFirstRevision: currentRev === 0,
          });
          appliedDomains = plan.appliedDomains;
          isSelective = plan.isSelective;

          const shouldSync = (group: Parameters<typeof plan.groups.has>[0]) =>
            plan.groups.has(group);

          // Validate balanced journal payload ONLY when journal is being written
          if (shouldSync('journal') && hasJournalPayload) {
            const validation = validateBalancedJournalPayload(
              asRecordArray(body.journalEntries) as unknown as Parameters<
                typeof validateBalancedJournalPayload
              >[0],
              asRecordArray(body.journalLines) as unknown as Parameters<
                typeof validateBalancedJournalPayload
              >[1]
            );
            if (!validation.valid) {
              throw Object.assign(new Error('JOURNAL_VALIDATION_FAILED'), {
                isJournalValidation: true,
                validationErrors: validation.errors,
              });
            }
          }

          // Server-side Period Lock & RBAC Closing Check when transactions or monthlyClosings are touched
          if (shouldSync('transactions') || shouldSync('monthlyClosings')) {
            const existingClosings = await tx
              .select()
              .from(monthlyClosingStatements)
              .where(eq(monthlyClosingStatements.userId, userId));

            // RBAC check if a non-owner attempts to reopen a previously locked period
            if (shouldSync('monthlyClosings') && Array.isArray(body.monthlyClosings)) {
              const incomingClosings = asRecordArray(body.monthlyClosings);
              const incomingByKey = new Map<string, UnknownRecord>(
                incomingClosings.map((c) => [String(c.periodKey || ''), c])
              );
              const attemptedReopen = existingClosings.some((ex) => {
                if (ex.status !== 'Done' || ex.isPeriodLocked === false) return false;
                const inc = incomingByKey.get(String(ex.periodKey));
                return !inc || inc.status !== 'Done' || inc.isPeriodLocked === false;
              });
              if (attemptedReopen && !canRolePerformAction(userRole, 'reopen_period')) {
                rbacError =
                  'Hanya pemilik (owner) yang diizinkan membuka kembali periode tutup buku yang sudah dikunci.';
                return;
              }
            }

            if (shouldSync('transactions')) {
              const existingTxs = await tx
                .select()
                .from(transactions)
                .where(eq(transactions.userId, userId));
              const lockCheck = validateLockedPeriodIntegrity({
                userId,
                existingTransactions: existingTxs,
                incomingTransactions: Array.isArray(body.transactions) ? body.transactions : [],
                existingClosings,
                incomingClosings: Array.isArray(body.monthlyClosings)
                  ? body.monthlyClosings
                  : null,
                allowLockedPeriodReset: Boolean(body.allowLockedPeriodReset),
              });
              if (!lockCheck.valid) {
                periodLockViolations = lockCheck.violations;
                return;
              }
            }
          }

          nextRevision = currentRev + 1;

          const ensureUserScopedId = (id: string | undefined | null, prefix = 'item', idx = 0) =>
            ensureStrictUserScopedId(id, userId, prefix, idx);

          // 1. ACCOUNTS — Safe UPSERT + removed-only delete (prevents blanket ON DELETE CASCADE wipe)
          let validAccountIds = new Set<string>();
          let fallbackAccountId: string | undefined;

          if (shouldSync('accounts')) {
            const mappedAccounts = asRecordArray(body.accounts).map((a, idx) =>
              encryptTableRow(
                'accounts',
                {
                  id: ensureUserScopedId(typeof a.id === 'string' ? a.id : undefined, 'acc', idx),
                  userId,
                  name: String(a.name || 'Rekening'),
                  type: String(a.type || 'cash'),
                  startingBalance: safeNumberString(a.startingBalance, '0'),
                  currentBalance: safeNumberString(a.currentBalance, '0'),
                  accountNumber:
                    typeof a.accountNumber === 'string' && a.accountNumber.trim().length > 0
                      ? a.accountNumber.trim()
                      : null,
                  creditLimit: safeNullableNumberString(a.creditLimit),
                  usedLimit: safeNullableNumberString(a.usedLimit),
                  initialDebt: safeNullableNumberString(a.initialDebt),
                  openingDate: a.openingDate ? String(a.openingDate) : null,
                  openingBalanceEntryId: a.openingBalanceEntryId
                    ? String(a.openingBalanceEntryId)
                    : null,
                  dueDay: safeNullableInt(a.dueDay),
                  interestRate: safeNullableNumberString(a.interestRate),
                  minPayment: safeNullableNumberString(a.minPayment),
                  coaCode: a.coaCode ? String(a.coaCode) : null,
                  entityId: 'personal',
                },
                userId
              )
            );

            const uniqueAccounts = deduplicateById(
              mappedAccounts as Array<typeof accounts.$inferInsert>
            );
            for (let i = 0; i < uniqueAccounts.length; i += SYNC_BATCH_SIZE) {
              const chunk = uniqueAccounts.slice(i, i + SYNC_BATCH_SIZE);
              await tx
                .insert(accounts)
                .values(chunk)
                .onConflictDoUpdate({
                  target: accounts.id,
                  set: {
                    name: sql`excluded.name`,
                    type: sql`excluded.type`,
                    startingBalance: sql`excluded.starting_balance`,
                    currentBalance: sql`excluded.current_balance`,
                    accountNumber: sql`excluded.account_number`,
                    creditLimit: sql`excluded.credit_limit`,
                    usedLimit: sql`excluded.used_limit`,
                    initialDebt: sql`excluded.initial_debt`,
                    openingDate: sql`excluded.opening_date`,
                    openingBalanceEntryId: sql`excluded.opening_balance_entry_id`,
                    dueDay: sql`excluded.due_day`,
                    interestRate: sql`excluded.interest_rate`,
                    minPayment: sql`excluded.min_payment`,
                    coaCode: sql`excluded.coa_code`,
                    entityId: sql`excluded.entity_id`,
                  },
                });
            }

            const incomingAccIds = uniqueAccounts.map((a) => a.id);
            if (incomingAccIds.length === 0) {
              await tx.delete(accounts).where(eq(accounts.userId, userId));
            } else {
              await tx
                .delete(accounts)
                .where(and(eq(accounts.userId, userId), notInArray(accounts.id, incomingAccIds)));
            }

            validAccountIds = new Set(incomingAccIds);
            fallbackAccountId = incomingAccIds[0];
          } else if (shouldSync('transactions') || shouldSync('recurringTransactions')) {
            const existingAccRows = await tx
              .select({ id: accounts.id })
              .from(accounts)
              .where(eq(accounts.userId, userId));
            validAccountIds = new Set(existingAccRows.map((a) => a.id));
            fallbackAccountId = existingAccRows[0]?.id;
          }

          // 2. TRANSACTIONS — Safe diff-based UPSERT + delete-only-removed IDs (no blanket wipe, preserves nullable accountId for non-cash adjustments)
          if (shouldSync('transactions') && Array.isArray(body.transactions)) {
            const mappedTransactions: Array<typeof transactions.$inferInsert> = asRecordArray(
              body.transactions
            ).map((t, idx) => {
              const isAdj = Boolean(t.isAdjustment);
              const finalAccId = resolveSyncTransactionAccountId({
                rawAccountId: typeof t.accountId === 'string' ? t.accountId : null,
                isAdjustment: isAdj,
                validAccountIds,
                fallbackAccountId,
                scopeAccountId: (rawId) => ensureUserScopedId(rawId, 'acc', 0),
              });
              let mappedLinkedDebtId: string | null = null;
              if (t.linkedDebtId && typeof t.linkedDebtId === 'string') {
                if (t.linkedDebtId.startsWith('acc-debt-')) {
                  const targetAccRaw = t.linkedDebtId.slice('acc-debt-'.length);
                  mappedLinkedDebtId = `acc-debt-${ensureUserScopedId(targetAccRaw, 'acc', 0)}`;
                } else {
                  mappedLinkedDebtId = ensureUserScopedId(t.linkedDebtId, 'debt', 0);
                }
              }
              return {
                id: ensureUserScopedId(typeof t.id === 'string' ? t.id : undefined, 'tx', idx),
                userId,
                date: String(t.date || new Date().toISOString().split('T')[0]),
                accountId: finalAccId,
                type: String(t.type || 'expense'),
                receiptType: t.receiptType ? String(t.receiptType) : null,
                category: String(t.category || 'Lainnya'),
                categoryId:
                  typeof t.categoryId === 'string' && t.categoryId.trim()
                    ? t.categoryId.trim()
                    : null,
                financialImpact:
                  typeof t.financialImpact === 'string' && t.financialImpact.trim()
                    ? t.financialImpact.trim()
                    : null,
                description: String(t.description || ''),
                amount: safeNumberString(t.amount, '0'),
                linkedDebtId: mappedLinkedDebtId,
                linkedDebtAction: t.linkedDebtAction ? String(t.linkedDebtAction) : null,
                linkedInvestmentId:
                  typeof t.linkedInvestmentId === 'string' && t.linkedInvestmentId
                    ? ensureUserScopedId(t.linkedInvestmentId, 'inv', 0)
                    : null,
                linkedInvestmentAction: t.linkedInvestmentAction
                  ? String(t.linkedInvestmentAction)
                  : null,
                investmentCostBasis: safeNullableNumberString(t.investmentCostBasis),
                investmentFeeOrTax: safeNullableNumberString(t.investmentFeeOrTax),
                investmentTaxTreatment: t.investmentTaxTreatment
                  ? String(t.investmentTaxTreatment)
                  : null,
                investmentCostBasisReference: t.investmentCostBasisReference
                  ? String(t.investmentCostBasisReference)
                  : null,
                investmentCostBasisConfirmedAt: t.investmentCostBasisConfirmedAt
                  ? String(t.investmentCostBasisConfirmedAt)
                  : null,
                linkedFixedAssetId:
                  typeof t.linkedFixedAssetId === 'string' && t.linkedFixedAssetId
                    ? ensureUserScopedId(t.linkedFixedAssetId, 'fa', 0)
                    : null,
                linkedFixedAssetAction: t.linkedFixedAssetAction
                  ? String(t.linkedFixedAssetAction)
                  : null,
                linkedEmergencyTxId:
                  typeof t.linkedEmergencyTxId === 'string' && t.linkedEmergencyTxId
                    ? ensureUserScopedId(t.linkedEmergencyTxId, 'etx', 0)
                    : null,
                unitPrice: safeNullableNumberString(t.unitPrice),
                units: safeNullableNumberString(t.units),
                unitName: t.unitName ? String(t.unitName) : null,
                isAdjustment: isAdj,
                adjustmentType: t.adjustmentType ? String(t.adjustmentType) : null,
                reversalOfTxId:
                  typeof t.reversalOfTxId === 'string' && t.reversalOfTxId
                    ? ensureUserScopedId(t.reversalOfTxId, 'tx', 0)
                    : null,
                reconciliationEvidenceReference: t.reconciliationEvidenceReference
                  ? String(t.reconciliationEvidenceReference)
                  : null,
                reconciliationEvidenceConfirmedAt: t.reconciliationEvidenceConfirmedAt
                  ? String(t.reconciliationEvidenceConfirmedAt)
                  : null,
                reconciliationActualBalance: safeNullableNumberString(t.reconciliationActualBalance),
                reconciliationRecordedBalance: safeNullableNumberString(t.reconciliationRecordedBalance),
                adjustmentPeriodKey: t.adjustmentPeriodKey ? String(t.adjustmentPeriodKey) : null,
                adjustmentRatePct: safeNullableNumberString(t.adjustmentRatePct),
                adjustmentDurationDays: safeNullableInt(t.adjustmentDurationDays),
                linkedFixedAssetAdjustmentId: t.linkedFixedAssetAdjustmentId
                  ? String(t.linkedFixedAssetAdjustmentId)
                  : null,
                previousRateEffectiveDate: t.previousRateEffectiveDate
                  ? String(t.previousRateEffectiveDate)
                  : null,
                coaDebitCode: t.coaDebitCode ? String(t.coaDebitCode) : null,
                coaCreditCode: t.coaCreditCode ? String(t.coaCreditCode) : null,
                linkedKprBreakdown:
                  t.linkedKprBreakdown && typeof t.linkedKprBreakdown === 'object'
                    ? t.linkedKprBreakdown
                    : null,
                linkedAccountId:
                  typeof t.linkedAccountId === 'string' && t.linkedAccountId
                    ? ensureUserScopedId(t.linkedAccountId, 'acc', 0)
                    : null,
                debtDisbursementMode: t.debtDisbursementMode
                  ? String(t.debtDisbursementMode)
                  : null,
                debtDisbursementCoaCode: t.debtDisbursementCoaCode
                  ? String(t.debtDisbursementCoaCode)
                  : null,
                entityId: 'personal',
                receiptStorageKey: t.receiptStorageKey ? String(t.receiptStorageKey) : null,
                receiptStorageProvider: t.receiptStorageProvider
                  ? String(t.receiptStorageProvider)
                  : null,
              };
            });

            const uniqueTransactions = deduplicateById(mappedTransactions).map((row) =>
              encryptTableRow('transactions', row, userId)
            );
            const incomingTxIds = uniqueTransactions.map((t) => t.id);

            // Batch UPSERT incoming transactions (chunked to stay well under Postgres parameter limits)
            const TX_BATCH_SIZE = 100;
            for (let i = 0; i < uniqueTransactions.length; i += TX_BATCH_SIZE) {
              const chunk = uniqueTransactions.slice(i, i + TX_BATCH_SIZE);
              await tx
                .insert(transactions)
                .values(chunk)
                .onConflictDoUpdate({
                  target: transactions.id,
                  set: {
                    date: sql`excluded.date`,
                    accountId: sql`excluded.account_id`,
                    type: sql`excluded.type`,
                    receiptType: sql`excluded.receipt_type`,
                    category: sql`excluded.category`,
                    categoryId: sql`excluded.category_id`,
                    financialImpact: sql`excluded.financial_impact`,
                    description: sql`excluded.description`,
                    amount: sql`excluded.amount`,
                    linkedDebtId: sql`excluded.linked_debt_id`,
                    linkedDebtAction: sql`excluded.linked_debt_action`,
                    linkedInvestmentId: sql`excluded.linked_investment_id`,
                    linkedInvestmentAction: sql`excluded.linked_investment_action`,
                    investmentCostBasis: sql`excluded.investment_cost_basis`,
                    investmentFeeOrTax: sql`excluded.investment_fee_or_tax`,
                    investmentTaxTreatment: sql`excluded.investment_tax_treatment`,
                    investmentCostBasisReference: sql`excluded.investment_cost_basis_reference`,
                    investmentCostBasisConfirmedAt: sql`excluded.investment_cost_basis_confirmed_at`,
                    linkedFixedAssetId: sql`excluded.linked_fixed_asset_id`,
                    linkedFixedAssetAction: sql`excluded.linked_fixed_asset_action`,
                    linkedEmergencyTxId: sql`excluded.linked_emergency_tx_id`,
                    unitPrice: sql`excluded.unit_price`,
                    units: sql`excluded.units`,
                    unitName: sql`excluded.unit_name`,
                    isAdjustment: sql`excluded.is_adjustment`,
                    adjustmentType: sql`excluded.adjustment_type`,
                    reversalOfTxId: sql`excluded.reversal_of_tx_id`,
                    reconciliationEvidenceReference: sql`excluded.reconciliation_evidence_reference`,
                    reconciliationEvidenceConfirmedAt: sql`excluded.reconciliation_evidence_confirmed_at`,
                    reconciliationActualBalance: sql`excluded.reconciliation_actual_balance`,
                    reconciliationRecordedBalance: sql`excluded.reconciliation_recorded_balance`,
                    adjustmentPeriodKey: sql`excluded.adjustment_period_key`,
                    adjustmentRatePct: sql`excluded.adjustment_rate_pct`,
                    adjustmentDurationDays: sql`excluded.adjustment_duration_days`,
                    linkedFixedAssetAdjustmentId: sql`excluded.linked_fixed_asset_adjustment_id`,
                    previousRateEffectiveDate: sql`excluded.previous_rate_effective_date`,
                    coaDebitCode: sql`excluded.coa_debit_code`,
                    coaCreditCode: sql`excluded.coa_credit_code`,
                    linkedKprBreakdown: sql`excluded.linked_kpr_breakdown`,
                    linkedAccountId: sql`excluded.linked_account_id`,
                    debtDisbursementMode: sql`excluded.debt_disbursement_mode`,
                    debtDisbursementCoaCode: sql`excluded.debt_disbursement_coa_code`,
                    entityId: sql`excluded.entity_id`,
                    receiptStorageKey: sql`excluded.receipt_storage_key`,
                    receiptStorageProvider: sql`excluded.receipt_storage_provider`,
                  },
                });
            }

            const syncWindowSinceDate =
              typeof body.syncWindowSinceDate === 'string' &&
              /^\d{4}-\d{2}-\d{2}$/.test(body.syncWindowSinceDate.trim())
                ? body.syncWindowSinceDate.trim()
                : null;

            if (incomingTxIds.length === 0) {
              if (syncWindowSinceDate) {
                await tx
                  .delete(transactions)
                  .where(
                    and(
                      eq(transactions.userId, userId),
                      gte(transactions.date, syncWindowSinceDate)
                    )
                  );
              } else {
                await tx.delete(transactions).where(eq(transactions.userId, userId));
              }
            } else if (syncWindowSinceDate) {
              await tx
                .delete(transactions)
                .where(
                  and(
                    eq(transactions.userId, userId),
                    gte(transactions.date, syncWindowSinceDate),
                    notInArray(transactions.id, incomingTxIds)
                  )
                );
            } else {
              await tx
                .delete(transactions)
                .where(
                  and(eq(transactions.userId, userId), notInArray(transactions.id, incomingTxIds))
                );
            }
          }

          // 3. JOURNAL ENTRIES & LINES — Safe diff-based UPSERT + delete-only-removed entries
          if (shouldSync('journal') && hasJournalPayload) {
            const mappedEntries: Array<typeof journalEntries.$inferInsert> = deduplicateById(
              asRecordArray(body.journalEntries).map((entry, idx) =>
                encryptTableRow(
                  'journal_entries',
                  {
                    id: ensureUserScopedId(
                      typeof entry.id === 'string' ? entry.id : undefined,
                      'journal',
                      idx
                    ),
                    userId,
                    transactionId:
                      typeof entry.transactionId === 'string' && entry.transactionId
                        ? ensureUserScopedId(entry.transactionId, 'tx', 0)
                        : null,
                    date: String(entry.date || ''),
                    description: String(entry.description || ''),
                    sourceType: String(entry.sourceType || 'transaction'),
                    evidenceReference: entry.evidenceReference
                      ? String(entry.evidenceReference)
                      : null,
                    evidenceConfirmedAt: entry.evidenceConfirmedAt
                      ? String(entry.evidenceConfirmedAt)
                      : null,
                    reconciliationActualBalance: safeNullableNumberString(
                      entry.reconciliationActualBalance
                    ),
                  },
                  userId
                )
              )
            );
            const entryIds = new Set(mappedEntries.map((entry) => entry.id));
            const mappedLines: Array<typeof journalLines.$inferInsert> = deduplicateById(
              asRecordArray(body.journalLines).map((line, idx) => ({
                id: ensureUserScopedId(
                  typeof line.id === 'string' ? line.id : undefined,
                  'journal-line',
                  idx
                ),
                userId,
                journalEntryId: ensureUserScopedId(
                  typeof line.journalEntryId === 'string' ? line.journalEntryId : undefined,
                  'journal',
                  0
                ),
                lineNumber: safeInt(line.lineNumber, 0),
                coaCode: String(line.coaCode || ''),
                debit: safeNumberString(line.debit, '0'),
                credit: safeNumberString(line.credit, '0'),
              }))
            ).filter((line) => entryIds.has(line.journalEntryId));

            const incomingEntryIds = mappedEntries.map((e) => e.id);
            const incomingLineIds = mappedLines.map((l) => l.id);

            const JE_BATCH_SIZE = 150;
            for (let i = 0; i < mappedEntries.length; i += JE_BATCH_SIZE) {
              const chunk = mappedEntries.slice(i, i + JE_BATCH_SIZE);
              await tx
                .insert(journalEntries)
                .values(chunk)
                .onConflictDoUpdate({
                  target: journalEntries.id,
                  set: {
                    transactionId: sql`excluded.transaction_id`,
                    date: sql`excluded.date`,
                    description: sql`excluded.description`,
                    sourceType: sql`excluded.source_type`,
                    evidenceReference: sql`excluded.evidence_reference`,
                    evidenceConfirmedAt: sql`excluded.evidence_confirmed_at`,
                    reconciliationActualBalance: sql`excluded.reconciliation_actual_balance`,
                  },
                });
            }

            const journalWindowSinceDate =
              typeof body.syncWindowSinceDate === 'string' &&
              /^\d{4}-\d{2}-\d{2}$/.test(body.syncWindowSinceDate.trim())
                ? body.syncWindowSinceDate.trim()
                : null;

            // Remove deleted journal entries first (cascades their lines), respecting windowed cutoff
            if (incomingEntryIds.length === 0) {
              if (journalWindowSinceDate) {
                await tx
                  .delete(journalEntries)
                  .where(
                    and(
                      eq(journalEntries.userId, userId),
                      gte(journalEntries.date, journalWindowSinceDate)
                    )
                  );
              } else {
                await tx.delete(journalEntries).where(eq(journalEntries.userId, userId));
              }
            } else if (journalWindowSinceDate) {
              await tx
                .delete(journalEntries)
                .where(
                  and(
                    eq(journalEntries.userId, userId),
                    gte(journalEntries.date, journalWindowSinceDate),
                    notInArray(journalEntries.id, incomingEntryIds)
                  )
                );
            } else {
              await tx
                .delete(journalEntries)
                .where(
                  and(
                    eq(journalEntries.userId, userId),
                    notInArray(journalEntries.id, incomingEntryIds)
                  )
                );
            }

            if (incomingLineIds.length === 0) {
              if (!journalWindowSinceDate) {
                await tx.delete(journalLines).where(eq(journalLines.userId, userId));
              }
            } else if (journalWindowSinceDate) {
              // In windowed mode only prune obsolete lines belonging to entries inside the active window
              if (incomingEntryIds.length > 0) {
                await tx
                  .delete(journalLines)
                  .where(
                    and(
                      eq(journalLines.userId, userId),
                      inArray(journalLines.journalEntryId, incomingEntryIds),
                      notInArray(journalLines.id, incomingLineIds)
                    )
                  );
              }
            } else {
              await tx
                .delete(journalLines)
                .where(
                  and(
                    eq(journalLines.userId, userId),
                    notInArray(journalLines.id, incomingLineIds)
                  )
                );
            }

            const JL_BATCH_SIZE = 200;
            for (let i = 0; i < mappedLines.length; i += JL_BATCH_SIZE) {
              const chunk = mappedLines.slice(i, i + JL_BATCH_SIZE);
              await tx
                .insert(journalLines)
                .values(chunk)
                .onConflictDoUpdate({
                  target: journalLines.id,
                  set: {
                    journalEntryId: sql`excluded.journal_entry_id`,
                    lineNumber: sql`excluded.line_number`,
                    coaCode: sql`excluded.coa_code`,
                    debit: sql`excluded.debit`,
                    credit: sql`excluded.credit`,
                  },
                });
            }
          }

          // 4. BUDGETS — Safe chunked diff-based UPSERT + delete-only-removed IDs
          if (shouldSync('budgets')) {
            const mappedBudgets: Array<typeof budgets.$inferInsert> = asRecordArray(
              body.budgets
            ).map((b, idx) => ({
              id: ensureUserScopedId(
                typeof b.id === 'string' ? b.id : undefined,
                `b_${String(b.category || 'cat')}`,
                idx
              ),
              userId,
              category: String(b.category || 'Umum'),
              categoryId:
                typeof b.categoryId === 'string' && b.categoryId.trim()
                  ? b.categoryId.trim()
                  : null,
              type: String(b.type || 'expense'),
              limitAmount: safeNumberString(b.limitAmount ?? b.limit, '0'),
            }));
            const uniqueBudgets = deduplicateById(mappedBudgets);
            const incomingBudgetIds = uniqueBudgets.map((b) => b.id);
            for (let i = 0; i < uniqueBudgets.length; i += SYNC_BATCH_SIZE) {
              const chunk = uniqueBudgets.slice(i, i + SYNC_BATCH_SIZE);
              await tx
                .insert(budgets)
                .values(chunk)
                .onConflictDoUpdate({
                  target: budgets.id,
                  set: {
                    category: sql`excluded.category`,
                    categoryId: sql`excluded.category_id`,
                    type: sql`excluded.type`,
                    limitAmount: sql`excluded.limit_amount`,
                  },
                });
            }
            if (incomingBudgetIds.length === 0) {
              await tx.delete(budgets).where(eq(budgets.userId, userId));
            } else {
              await tx
                .delete(budgets)
                .where(and(eq(budgets.userId, userId), notInArray(budgets.id, incomingBudgetIds)));
            }
          }

          // 5. DEBTS & DEBT PAYMENTS — Safe chunked diff-based UPSERT + delete-only-removed IDs
          if (shouldSync('debts')) {
            const rawDebts = asRecordArray(body.debts);
            const mappedDebts: Array<typeof debts.$inferInsert> = rawDebts.map(
              (d, idx) => ({
                id: ensureUserScopedId(d.id as string | undefined, 'debt', idx),
                userId,
                name: String(d.name || 'Utang'),
                balance: safeNumberString(d.balance, '0'),
                interestRate: safeNumberString(d.interestRate, '0'),
                minPayment: safeNumberString(d.minPayment, '0'),
                purpose: String(d.purpose || 'Lainnya'),
                category: String(d.category || 'Utang Konsumtif'),
                dueDay: safeNullableInt(d.dueDay),
                dueDate: d.dueDate ? String(d.dueDate) : null,
                startDate: d.startDate ? String(d.startDate) : null,
                kprScheme: d.kprScheme ? String(d.kprScheme) : null,
                kprAnnuityMethod:
                  d.kprAnnuityMethod === 'annual' || d.kprAnnuityMethod === 'monthly'
                    ? d.kprAnnuityMethod
                    : null,
                kprPresetId: d.kprPresetId ? String(d.kprPresetId) : null,
                propertyPrice: safeNullableNumberString(d.propertyPrice),
                downPayment: safeNullableNumberString(d.downPayment),
                tenorMonths: safeNullableInt(d.tenorMonths),
                fixedRate: safeNullableNumberString(d.fixedRate),
                fixedYears: safeNullableInt(d.fixedYears),
                floatingRate: safeNullableNumberString(d.floatingRate),
                kprFeesSummary:
                  d.kprFeesSummary && typeof d.kprFeesSummary === 'object' ? d.kprFeesSummary : null,
                kprCoaSnapshot:
                  d.kprCoaSnapshot && typeof d.kprCoaSnapshot === 'object' ? d.kprCoaSnapshot : null,
              })
            );
            const uniqueDebts = deduplicateById(mappedDebts);
            const incomingDebtIds = uniqueDebts.map((d) => d.id);

            for (let i = 0; i < uniqueDebts.length; i += SYNC_BATCH_SIZE) {
              const chunk = uniqueDebts.slice(i, i + SYNC_BATCH_SIZE);
              await tx
                .insert(debts)
                .values(chunk)
                .onConflictDoUpdate({
                  target: debts.id,
                  set: {
                    name: sql`excluded.name`,
                    balance: sql`excluded.balance`,
                    interestRate: sql`excluded.interest_rate`,
                    minPayment: sql`excluded.min_payment`,
                    purpose: sql`excluded.purpose`,
                    category: sql`excluded.category`,
                    dueDay: sql`excluded.due_day`,
                    dueDate: sql`excluded.due_date`,
                    startDate: sql`excluded.start_date`,
                    kprScheme: sql`excluded.kpr_scheme`,
                    kprAnnuityMethod: sql`excluded.kpr_annuity_method`,
                    kprPresetId: sql`excluded.kpr_preset_id`,
                    propertyPrice: sql`excluded.property_price`,
                    downPayment: sql`excluded.down_payment`,
                    tenorMonths: sql`excluded.tenor_months`,
                    fixedRate: sql`excluded.fixed_rate`,
                    fixedYears: sql`excluded.fixed_years`,
                    floatingRate: sql`excluded.floating_rate`,
                    kprFeesSummary: sql`excluded.kpr_fees_summary`,
                    kprCoaSnapshot: sql`excluded.kpr_coa_snapshot`,
                  },
                });
            }

            if (incomingDebtIds.length === 0) {
              await tx.delete(debts).where(eq(debts.userId, userId));
            } else {
              await tx
                .delete(debts)
                .where(and(eq(debts.userId, userId), notInArray(debts.id, incomingDebtIds)));
            }

            const validDebtIds = new Set(incomingDebtIds);
            const mappedPayments: Array<typeof debtPayments.$inferInsert> = [];
            for (const rawDebt of rawDebts) {
              const parentDebtId = ensureUserScopedId(rawDebt.id as string | undefined, 'debt', 0);
              if (
                validDebtIds.has(parentDebtId) &&
                Array.isArray(rawDebt.paymentHistory)
              ) {
                for (let phIdx = 0; phIdx < rawDebt.paymentHistory.length; phIdx++) {
                  const ph = rawDebt.paymentHistory[phIdx] as UnknownRecord;
                  mappedPayments.push({
                    id: ensureUserScopedId(ph.id as string | undefined, 'ph', phIdx),
                    debtId: parentDebtId,
                    date: String(ph.date || new Date().toISOString().split('T')[0]),
                    amountPaid: safeNumberString(ph.amountPaid ?? ph.amount, '0'),
                  });
                }
              }
            }
            const uniquePayments = deduplicateById(mappedPayments);
            const incomingPaymentIds = uniquePayments.map((p) => p.id);

            for (let i = 0; i < uniquePayments.length; i += SYNC_BATCH_SIZE) {
              const chunk = uniquePayments.slice(i, i + SYNC_BATCH_SIZE);
              await tx
                .insert(debtPayments)
                .values(chunk)
                .onConflictDoUpdate({
                  target: debtPayments.id,
                  set: {
                    debtId: sql`excluded.debt_id`,
                    date: sql`excluded.date`,
                    amountPaid: sql`excluded.amount_paid`,
                  },
                });
            }

            if (incomingDebtIds.length > 0) {
              if (incomingPaymentIds.length === 0) {
                await tx
                  .delete(debtPayments)
                  .where(inArray(debtPayments.debtId, incomingDebtIds));
              } else {
                await tx
                  .delete(debtPayments)
                  .where(
                    and(
                      inArray(debtPayments.debtId, incomingDebtIds),
                      notInArray(debtPayments.id, incomingPaymentIds)
                    )
                  );
              }
            }
          }

          // 6. INVESTMENTS & PRICE HISTORY — Safe chunked diff-based UPSERT + delete-only-removed IDs
          if (shouldSync('investments')) {
            const rawInvestments = asRecordArray(body.investments);
            const mappedInvestments: Array<typeof investments.$inferInsert> = rawInvestments.map(
              (i, idx) => ({
              id: ensureUserScopedId(i.id as string | undefined, 'inv', idx),
              userId,
              name: String(i.name || 'Aset'),
              category: String(i.category || 'Lainnya'),
              balance: safeNumberString(i.balance, '0'),
              dateAdded: String(i.dateAdded || new Date().toISOString().split('T')[0]),
              initialCapital: safeNullableNumberString(i.initialCapital),
              quantity: safeNullableNumberString(i.quantity),
              unitPrice: safeNullableNumberString(i.unitPrice),
              units: safeNullableNumberString(i.units),
              unitName: i.unitName ? String(i.unitName) : null,
              purchaseUnitPrice: safeNullableNumberString(i.purchaseUnitPrice),
              currentUnitPrice: safeNullableNumberString(i.currentUnitPrice),
              marketBuyPrice: safeNullableNumberString(i.marketBuyPrice),
              dividendsOrInterest: safeNullableNumberString(i.dividendsOrInterest),
            }));
            const uniqueInvestments = deduplicateById(mappedInvestments);
            const incomingInvIds = uniqueInvestments.map((i) => i.id);

            for (let i = 0; i < uniqueInvestments.length; i += SYNC_BATCH_SIZE) {
              const chunk = uniqueInvestments.slice(i, i + SYNC_BATCH_SIZE);
              await tx
                .insert(investments)
                .values(chunk)
                .onConflictDoUpdate({
                  target: investments.id,
                  set: {
                    name: sql`excluded.name`,
                    category: sql`excluded.category`,
                    balance: sql`excluded.balance`,
                    dateAdded: sql`excluded.date_added`,
                    initialCapital: sql`excluded.initial_capital`,
                    quantity: sql`excluded.quantity`,
                    unitPrice: sql`excluded.unit_price`,
                    units: sql`excluded.units`,
                    unitName: sql`excluded.unit_name`,
                    purchaseUnitPrice: sql`excluded.purchase_unit_price`,
                    currentUnitPrice: sql`excluded.current_unit_price`,
                    marketBuyPrice: sql`excluded.market_buy_price`,
                    dividendsOrInterest: sql`excluded.dividends_or_interest`,
                  },
                });
            }

            if (incomingInvIds.length === 0) {
              await tx.delete(investments).where(eq(investments.userId, userId));
            } else {
              await tx
                .delete(investments)
                .where(and(eq(investments.userId, userId), notInArray(investments.id, incomingInvIds)));
            }

            const validInvIds = new Set(incomingInvIds);
            const mappedPriceHistories: Array<typeof investmentPriceHistory.$inferInsert> = [];
            for (const rawInv of rawInvestments) {
              const parentAssetId = ensureUserScopedId(rawInv.id as string | undefined, 'inv', 0);
              if (validInvIds.has(parentAssetId) && Array.isArray(rawInv.priceHistory)) {
                for (let iphIdx = 0; iphIdx < rawInv.priceHistory.length; iphIdx++) {
                  const ph = rawInv.priceHistory[iphIdx] as UnknownRecord;
                  mappedPriceHistories.push({
                    id: ensureUserScopedId(ph.id as string | undefined, 'iph', iphIdx),
                    assetId: parentAssetId,
                    assetName: String(ph.assetName || rawInv.name || 'Aset'),
                    date: String(ph.date || new Date().toISOString().split('T')[0]),
                    unitPrice: safeNumberString(ph.unitPrice, '0'),
                    buyUnitPrice: safeNullableNumberString(ph.buyUnitPrice),
                    previousUnitPrice: safeNullableNumberString(ph.previousUnitPrice),
                    changePercentage: safeNullableNumberString(ph.changePercentage),
                    note: ph.note ? String(ph.note) : null,
                  });
                }
              }
            }
            const uniquePriceHistories = deduplicateById(mappedPriceHistories).map((row) =>
              encryptTableRow('investment_price_history', row, userId)
            );
            const incomingPriceIds = uniquePriceHistories.map((p) => p.id);

            for (let i = 0; i < uniquePriceHistories.length; i += SYNC_BATCH_SIZE) {
              const chunk = uniquePriceHistories.slice(i, i + SYNC_BATCH_SIZE);
              await tx
                .insert(investmentPriceHistory)
                .values(chunk)
                .onConflictDoUpdate({
                  target: investmentPriceHistory.id,
                  set: {
                    assetId: sql`excluded.asset_id`,
                    assetName: sql`excluded.asset_name`,
                    date: sql`excluded.date`,
                    unitPrice: sql`excluded.unit_price`,
                    buyUnitPrice: sql`excluded.buy_unit_price`,
                    previousUnitPrice: sql`excluded.previous_unit_price`,
                    changePercentage: sql`excluded.change_percentage`,
                    note: sql`excluded.note`,
                  },
                });
            }

            if (incomingInvIds.length > 0) {
              if (incomingPriceIds.length === 0) {
                await tx
                  .delete(investmentPriceHistory)
                  .where(inArray(investmentPriceHistory.assetId, incomingInvIds));
              } else {
                await tx
                  .delete(investmentPriceHistory)
                  .where(
                    and(
                      inArray(investmentPriceHistory.assetId, incomingInvIds),
                      notInArray(investmentPriceHistory.id, incomingPriceIds)
                    )
                  );
              }
            }
          }

          // 7. FIXED ASSETS — Safe chunked diff-based UPSERT + delete-only-removed IDs
          if (shouldSync('fixedAssets')) {
            const mappedFixedAssets: Array<typeof fixedAssets.$inferInsert> = asRecordArray(
              body.fixedAssets
            ).map((fa, idx) => ({
              id: ensureUserScopedId(fa.id as string | undefined, 'fa', idx),
              userId,
              name: String(fa.name || 'Aset Tetap'),
              category: String(fa.category || 'Lainnya'),
              purchasePrice: safeNumberString(fa.purchasePrice, '0'),
              acquisitionDate: String(fa.acquisitionDate || new Date().toISOString().split('T')[0]),
              annualRatePct: safeNumberString(fa.annualRatePct, '0'),
              rateEffectiveDate: fa.rateEffectiveDate ? String(fa.rateEffectiveDate) : null,
              fundingMode: String(fa.fundingMode || 'direct_record'),
              linkedAccountId: fa.linkedAccountId
                ? ensureUserScopedId(String(fa.linkedAccountId), 'acc', 0)
                : null,
              linkedTransactionId: fa.linkedTransactionId
                ? ensureUserScopedId(String(fa.linkedTransactionId), 'tx', 0)
                : null,
              linkedDebtId: fa.linkedDebtId
                ? ensureUserScopedId(String(fa.linkedDebtId), 'debt', 0)
                : null,
              isKprLinked: Boolean(fa.isKprLinked),
              kprPaidPrincipalLock: safeNullableNumberString(fa.kprPaidPrincipalLock),
              kprIsPaidOff: Boolean(fa.kprIsPaidOff),
              manualAdjustments: Array.isArray(fa.manualAdjustments) ? fa.manualAdjustments : [],
              notes: fa.notes ? String(fa.notes) : null,
            }));
            const uniqueFixedAssets = deduplicateById(mappedFixedAssets).map((row) =>
              encryptTableRow('fixed_assets', row, userId)
            );
            const incomingFaIds = uniqueFixedAssets.map((fa) => fa.id);

            for (let i = 0; i < uniqueFixedAssets.length; i += SYNC_BATCH_SIZE) {
              const chunk = uniqueFixedAssets.slice(i, i + SYNC_BATCH_SIZE);
              await tx
                .insert(fixedAssets)
                .values(chunk)
                .onConflictDoUpdate({
                  target: fixedAssets.id,
                  set: {
                    name: sql`excluded.name`,
                    category: sql`excluded.category`,
                    purchasePrice: sql`excluded.purchase_price`,
                    acquisitionDate: sql`excluded.acquisition_date`,
                    annualRatePct: sql`excluded.annual_rate_pct`,
                    rateEffectiveDate: sql`excluded.rate_effective_date`,
                    fundingMode: sql`excluded.funding_mode`,
                    linkedAccountId: sql`excluded.linked_account_id`,
                    linkedTransactionId: sql`excluded.linked_transaction_id`,
                    linkedDebtId: sql`excluded.linked_debt_id`,
                    isKprLinked: sql`excluded.is_kpr_linked`,
                    kprPaidPrincipalLock: sql`excluded.kpr_paid_principal_lock`,
                    kprIsPaidOff: sql`excluded.kpr_is_paid_off`,
                    manualAdjustments: sql`excluded.manual_adjustments`,
                    notes: sql`excluded.notes`,
                  },
                });
            }

            if (incomingFaIds.length === 0) {
              await tx.delete(fixedAssets).where(eq(fixedAssets.userId, userId));
            } else {
              await tx
                .delete(fixedAssets)
                .where(and(eq(fixedAssets.userId, userId), notInArray(fixedAssets.id, incomingFaIds)));
            }
          }

          // 8. RECURRING TRANSACTIONS — Safe chunked diff-based UPSERT + delete-only-removed IDs
          if (shouldSync('recurringTransactions')) {
            if (!fallbackAccountId) {
              await tx
                .delete(recurringTransactions)
                .where(eq(recurringTransactions.userId, userId));
            } else {
              const mappedRecurring: Array<typeof recurringTransactions.$inferInsert> =
                asRecordArray(body.recurringTransactions).map((r, idx) => {
                const mappedAccId = r.accountId
                  ? ensureUserScopedId(String(r.accountId), 'acc', 0)
                  : null;
                const finalAccId =
                  mappedAccId && validAccountIds.has(mappedAccId)
                    ? mappedAccId
                    : fallbackAccountId;
                return {
                  id: ensureUserScopedId(r.id as string | undefined, 'rec', idx),
                  userId,
                  title: String(r.title || 'Transaksi Rutin'),
                  type: String(r.type || 'expense'),
                  category: String(r.category || 'Lainnya'),
                  categoryId:
                    typeof r.categoryId === 'string' && r.categoryId.trim()
                      ? r.categoryId.trim()
                      : null,
                  amount: safeNumberString(r.amount, '0'),
                  accountId: finalAccId,
                  frequency: String(r.frequency || 'monthly'),
                  dayOfMonth: safeInt(r.dayOfMonth, 1),
                  isActive: Boolean(r.isActive ?? true),
                  description: r.description ? String(r.description) : null,
                  lastProcessedDate: r.lastProcessedDate ? String(r.lastProcessedDate) : null,
                };
              });
              const uniqueRecurring = deduplicateById(mappedRecurring).map((row) =>
                encryptTableRow('recurring_transactions', row, userId)
              );
              const incomingRecIds = uniqueRecurring.map((r) => r.id);

              for (let i = 0; i < uniqueRecurring.length; i += SYNC_BATCH_SIZE) {
                const chunk = uniqueRecurring.slice(i, i + SYNC_BATCH_SIZE);
                await tx
                  .insert(recurringTransactions)
                  .values(chunk)
                  .onConflictDoUpdate({
                    target: recurringTransactions.id,
                    set: {
                      title: sql`excluded.title`,
                      type: sql`excluded.type`,
                      category: sql`excluded.category`,
                      categoryId: sql`excluded.category_id`,
                      amount: sql`excluded.amount`,
                      accountId: sql`excluded.account_id`,
                      frequency: sql`excluded.frequency`,
                      dayOfMonth: sql`excluded.day_of_month`,
                      isActive: sql`excluded.is_active`,
                      description: sql`excluded.description`,
                      lastProcessedDate: sql`excluded.last_processed_date`,
                    },
                  });
              }

              if (incomingRecIds.length === 0) {
                await tx
                  .delete(recurringTransactions)
                  .where(eq(recurringTransactions.userId, userId));
              } else {
                await tx
                  .delete(recurringTransactions)
                  .where(
                    and(
                      eq(recurringTransactions.userId, userId),
                      notInArray(recurringTransactions.id, incomingRecIds)
                    )
                  );
              }
            }
          }

          // 9. SAVINGS GOALS — Safe chunked diff-based UPSERT + delete-only-removed IDs
          if (shouldSync('savingsGoals')) {
            const mappedSavingsGoals: Array<typeof savingsGoals.$inferInsert> = asRecordArray(
              body.savingsGoals
            ).map((sg, idx) => ({
              id: ensureUserScopedId(sg.id as string | undefined, 'sg', idx),
              userId,
              title: String(sg.title || 'Target'),
              targetAmount: safeNumberString(sg.targetAmount, '0'),
              currentAmount: safeNumberString(sg.currentAmount, '0'),
              targetDate: String(sg.targetDate || new Date().toISOString().split('T')[0]),
              category: sg.category ? String(sg.category) : null,
              categoryId:
                typeof sg.categoryId === 'string' && sg.categoryId.trim()
                  ? sg.categoryId.trim()
                  : null,
              notes: sg.notes ? String(sg.notes) : null,
            }));
            const uniqueSavingsGoals = deduplicateById(mappedSavingsGoals).map((row) =>
              encryptTableRow('savings_goals', row, userId)
            );
            const incomingSgIds = uniqueSavingsGoals.map((sg) => sg.id);

            for (let i = 0; i < uniqueSavingsGoals.length; i += SYNC_BATCH_SIZE) {
              const chunk = uniqueSavingsGoals.slice(i, i + SYNC_BATCH_SIZE);
              await tx
                .insert(savingsGoals)
                .values(chunk)
                .onConflictDoUpdate({
                  target: savingsGoals.id,
                  set: {
                    title: sql`excluded.title`,
                    targetAmount: sql`excluded.target_amount`,
                    currentAmount: sql`excluded.current_amount`,
                    targetDate: sql`excluded.target_date`,
                    category: sql`excluded.category`,
                    categoryId: sql`excluded.category_id`,
                    notes: sql`excluded.notes`,
                  },
                });
            }

            if (incomingSgIds.length === 0) {
              await tx.delete(savingsGoals).where(eq(savingsGoals.userId, userId));
            } else {
              await tx
                .delete(savingsGoals)
                .where(and(eq(savingsGoals.userId, userId), notInArray(savingsGoals.id, incomingSgIds)));
            }
          }

          // 10. EMERGENCY FUND CONFIG — Single-row atomic UPSERT (zero delete)
          const emergencyConfigRec = asRecord(body.emergencyConfig);
          if (shouldSync('emergencyConfig') && emergencyConfigRec) {
            await tx
              .insert(emergencyFundConfigs)
              .values({
                userId,
                jobStability: String(emergencyConfigRec.jobStability || 'medium'),
                dependents: safeInt(emergencyConfigRec.dependents, 0),
                monthlyExpense: safeNumberString(emergencyConfigRec.monthlyExpense, '0'),
              })
              .onConflictDoUpdate({
                target: emergencyFundConfigs.userId,
                set: {
                  jobStability: sql`excluded.job_stability`,
                  dependents: sql`excluded.dependents`,
                  monthlyExpense: sql`excluded.monthly_expense`,
                },
              });
          }

          // 11. EMERGENCY FUND TRANSACTIONS — Safe chunked diff-based UPSERT + delete-only-removed IDs
          if (shouldSync('emergencyTransactions')) {
            const mappedEfTxs: Array<typeof emergencyFundTransactions.$inferInsert> = asRecordArray(
              body.emergencyTransactions
            ).map((et, idx) => ({
              id: ensureUserScopedId(et.id as string | undefined, 'etx', idx),
              userId,
              date: String(et.date || new Date().toISOString().split('T')[0]),
              type: String(et.type || 'addition'),
              amount: safeNumberString(et.amount, '0'),
              location: String(et.location || 'Bank'),
              description: String(et.description || ''),
            }));
            const uniqueEfTxs = deduplicateById(mappedEfTxs).map((row) =>
              encryptTableRow('emergency_fund_transactions', row, userId)
            );
            const incomingEfIds = uniqueEfTxs.map((et) => et.id);

            for (let i = 0; i < uniqueEfTxs.length; i += SYNC_BATCH_SIZE) {
              const chunk = uniqueEfTxs.slice(i, i + SYNC_BATCH_SIZE);
              await tx
                .insert(emergencyFundTransactions)
                .values(chunk)
                .onConflictDoUpdate({
                  target: emergencyFundTransactions.id,
                  set: {
                    date: sql`excluded.date`,
                    type: sql`excluded.type`,
                    amount: sql`excluded.amount`,
                    location: sql`excluded.location`,
                    description: sql`excluded.description`,
                  },
                });
            }

            if (incomingEfIds.length === 0) {
              await tx
                .delete(emergencyFundTransactions)
                .where(eq(emergencyFundTransactions.userId, userId));
            } else {
              await tx
                .delete(emergencyFundTransactions)
                .where(
                  and(
                    eq(emergencyFundTransactions.userId, userId),
                    notInArray(emergencyFundTransactions.id, incomingEfIds)
                  )
                );
            }
          }

          // 12. MONTHLY CLOSINGS — Safe chunked diff-based UPSERT + delete-only-removed IDs
          if (shouldSync('monthlyClosings') && Array.isArray(body.monthlyClosings)) {
            const mappedClosings: Array<typeof monthlyClosingStatements.$inferInsert> = deduplicateById(
              body.monthlyClosings.map((mc: UnknownRecord, idx: number) => ({
                id: ensureUserScopedId(mc.id as string | undefined, 'mc', idx),
                userId,
                closingNumber: String(mc.closingNumber || `CL-${String(mc.periodKey || idx)}`),
                periodKey: String(mc.periodKey || ''),
                periodStart: String(mc.periodStart || ''),
                periodEnd: String(mc.periodEnd || ''),
                entriesCompleted: String(mc.entriesCompleted || 'Incomplete'),
                cashReconciled: String(mc.cashReconciled || 'Pending'),
                bankReconciled: String(mc.bankReconciled || 'Pending'),
                partyLedgersReconciled: String(mc.partyLedgersReconciled || 'Pending'),
                inventoryReconciled: String(mc.inventoryReconciled || 'Pending'),
                tdsReconciled: String(mc.tdsReconciled || 'Pending'),
                otherStatutoryLiabilitiesReconciled: String(
                  mc.otherStatutoryLiabilitiesReconciled || 'Pending'
                ),
                receivablesReviewed: String(mc.receivablesReviewed || 'Pending'),
                payablesReviewed: String(mc.payablesReviewed || 'Pending'),
                depreciationRecorded: safeNumberString(mc.depreciationRecorded, '0'),
                accrualsPrepaymentsReviewed: String(mc.accrualsPrepaymentsReviewed || 'Pending'),
                vatTaxAccountReviewed: String(mc.vatTaxAccountReviewed || 'Pending'),
                trialBalancePrepared: String(mc.trialBalancePrepared || 'Pending'),
                financialStatementsPrepared: String(mc.financialStatementsPrepared || 'Pending'),
                revenue: safeNumberString(mc.revenue, '0'),
                grossProfit: safeNumberString(mc.grossProfit, '0'),
                netProfitLoss: safeNumberString(mc.netProfitLoss, '0'),
                receivablesOutstanding: safeNumberString(mc.receivablesOutstanding, '0'),
                payablesOutstanding: safeNumberString(mc.payablesOutstanding, '0'),
                workingCapital: safeNumberString(mc.workingCapital, '0'),
                cashFlowPosition: safeNumberString(mc.cashFlowPosition, '0'),
                financialPosition: String(mc.financialPosition || ''),
                openAdjustments: safeInt(mc.openAdjustments, 0),
                closingDate: mc.closingDate ? String(mc.closingDate) : null,
                preparedBy: String(mc.preparedBy || ''),
                reviewedBy: String(mc.reviewedBy || ''),
                status: String(mc.status || 'In progress'),
                isPeriodLocked: Boolean(mc.isPeriodLocked),
                reopenedReason: mc.reopenedReason ? String(mc.reopenedReason) : null,
                notes: String(mc.notes || ''),
                updatedAt: mc.updatedAt ? String(mc.updatedAt) : new Date().toISOString(),
              }))
            ).map((row) => encryptTableRow('monthly_closing_statements', row, userId));
            const incomingClosingIds = mappedClosings.map((mc) => mc.id);

            for (let i = 0; i < mappedClosings.length; i += SYNC_BATCH_SIZE) {
              const chunk = mappedClosings.slice(i, i + SYNC_BATCH_SIZE);
              await tx
                .insert(monthlyClosingStatements)
                .values(chunk)
                .onConflictDoUpdate({
                  target: monthlyClosingStatements.id,
                  set: {
                    closingNumber: sql`excluded.closing_number`,
                    periodKey: sql`excluded.period_key`,
                    periodStart: sql`excluded.period_start`,
                    periodEnd: sql`excluded.period_end`,
                    entriesCompleted: sql`excluded.entries_completed`,
                    cashReconciled: sql`excluded.cash_reconciled`,
                    bankReconciled: sql`excluded.bank_reconciled`,
                    partyLedgersReconciled: sql`excluded.party_ledgers_reconciled`,
                    inventoryReconciled: sql`excluded.inventory_reconciled`,
                    tdsReconciled: sql`excluded.tds_reconciled`,
                    otherStatutoryLiabilitiesReconciled: sql`excluded.other_statutory_liabilities_reconciled`,
                    receivablesReviewed: sql`excluded.receivables_reviewed`,
                    payablesReviewed: sql`excluded.payables_reviewed`,
                    depreciationRecorded: sql`excluded.depreciation_recorded`,
                    accrualsPrepaymentsReviewed: sql`excluded.accruals_prepayments_reviewed`,
                    vatTaxAccountReviewed: sql`excluded.vat_tax_account_reviewed`,
                    trialBalancePrepared: sql`excluded.trial_balance_prepared`,
                    financialStatementsPrepared: sql`excluded.financial_statements_prepared`,
                    revenue: sql`excluded.revenue`,
                    grossProfit: sql`excluded.gross_profit`,
                    netProfitLoss: sql`excluded.net_profit_loss`,
                    receivablesOutstanding: sql`excluded.receivables_outstanding`,
                    payablesOutstanding: sql`excluded.payables_outstanding`,
                    workingCapital: sql`excluded.working_capital`,
                    cashFlowPosition: sql`excluded.cash_flow_position`,
                    financialPosition: sql`excluded.financial_position`,
                    openAdjustments: sql`excluded.open_adjustments`,
                    closingDate: sql`excluded.closing_date`,
                    preparedBy: sql`excluded.prepared_by`,
                    reviewedBy: sql`excluded.reviewed_by`,
                    status: sql`excluded.status`,
                    isPeriodLocked: sql`excluded.is_period_locked`,
                    reopenedReason: sql`excluded.reopened_reason`,
                    notes: sql`excluded.notes`,
                    updatedAt: sql`excluded.updated_at`,
                  },
                });
            }

            if (incomingClosingIds.length === 0) {
              await tx
                .delete(monthlyClosingStatements)
                .where(eq(monthlyClosingStatements.userId, userId));
            } else {
              await tx
                .delete(monthlyClosingStatements)
                .where(
                  and(
                    eq(monthlyClosingStatements.userId, userId),
                    notInArray(monthlyClosingStatements.id, incomingClosingIds)
                  )
                );
            }
          }

          // 13. SOURCE DOCUMENTS — Safe chunked diff-based UPSERT + delete-only-removed IDs
          if (shouldSync('sourceDocuments') && Array.isArray(body.sourceDocuments)) {
            const mappedDocs: Array<typeof sourceDocumentFilings.$inferInsert> = deduplicateById(
              body.sourceDocuments.map((doc: UnknownRecord, idx: number) => ({
                id: ensureUserScopedId(doc.id as string | undefined, 'doc', idx),
                userId,
                documentReference: String(doc.documentReference || `DOC-${idx + 1}`),
                documentType: String(doc.documentType || 'Other'),
                documentNumber: String(doc.documentNumber || ''),
                documentDate: String(doc.documentDate || new Date().toISOString().split('T')[0]),
                partyName: String(doc.partyName || ''),
                partyTaxId: doc.partyTaxId ? String(doc.partyTaxId) : null,
                amount: safeNumberString(doc.amount, '0'),
                currency: String(doc.currency || 'IDR'),
                taxAmount: safeNumberString(doc.taxAmount, '0'),
                tdsAmount: safeNumberString(doc.tdsAmount, '0'),
                sourceDepartment: String(doc.sourceDepartment || 'Finance'),
                indexKey: String(doc.indexKey || ''),
                storageLocation: String(doc.storageLocation || ''),
                retentionPeriod: String(doc.retentionPeriod || '10 tahun'),
                linkedVoucher: doc.linkedVoucher ? String(doc.linkedVoucher) : null,
                linkedTransactionId: doc.linkedTransactionId
                  ? ensureUserScopedId(String(doc.linkedTransactionId), 'tx', 0)
                  : null,
                documentAvailability: String(doc.documentAvailability || 'Original on file'),
                verificationStatus: String(doc.verificationStatus || 'Not started'),
                verifiedBy: doc.verifiedBy ? String(doc.verifiedBy) : null,
                verifiedDate: doc.verifiedDate ? String(doc.verifiedDate) : null,
                notes: doc.notes ? String(doc.notes) : null,
                updatedAt: doc.updatedAt ? String(doc.updatedAt) : new Date().toISOString(),
              }))
            ).map((row) => encryptTableRow('source_document_filings', row, userId));
            const incomingDocIds = mappedDocs.map((doc) => doc.id);

            for (let i = 0; i < mappedDocs.length; i += SYNC_BATCH_SIZE) {
              const chunk = mappedDocs.slice(i, i + SYNC_BATCH_SIZE);
              await tx
                .insert(sourceDocumentFilings)
                .values(chunk)
                .onConflictDoUpdate({
                  target: sourceDocumentFilings.id,
                  set: {
                    documentReference: sql`excluded.document_reference`,
                    documentType: sql`excluded.document_type`,
                    documentNumber: sql`excluded.document_number`,
                    documentDate: sql`excluded.document_date`,
                    partyName: sql`excluded.party_name`,
                    partyTaxId: sql`excluded.party_tax_id`,
                    amount: sql`excluded.amount`,
                    currency: sql`excluded.currency`,
                    taxAmount: sql`excluded.tax_amount`,
                    tdsAmount: sql`excluded.tds_amount`,
                    sourceDepartment: sql`excluded.source_department`,
                    indexKey: sql`excluded.index_key`,
                    storageLocation: sql`excluded.storage_location`,
                    retentionPeriod: sql`excluded.retention_period`,
                    linkedVoucher: sql`excluded.linked_voucher`,
                    linkedTransactionId: sql`excluded.linked_transaction_id`,
                    documentAvailability: sql`excluded.document_availability`,
                    verificationStatus: sql`excluded.verification_status`,
                    verifiedBy: sql`excluded.verified_by`,
                    verifiedDate: sql`excluded.verified_date`,
                    notes: sql`excluded.notes`,
                    updatedAt: sql`excluded.updated_at`,
                  },
                });
            }

            if (incomingDocIds.length === 0) {
              await tx
                .delete(sourceDocumentFilings)
                .where(eq(sourceDocumentFilings.userId, userId));
            } else {
              await tx
                .delete(sourceDocumentFilings)
                .where(
                  and(
                    eq(sourceDocumentFilings.userId, userId),
                    notInArray(sourceDocumentFilings.id, incomingDocIds)
                  )
                );
            }
          }

          // 14. AUDIT PREPARATION ITEMS — Safe chunked diff-based UPSERT + delete-only-removed IDs
          if (shouldSync('auditPreparationItems') && Array.isArray(body.auditPreparationItems)) {
            const mappedAuditItems: Array<typeof auditPreparationItems.$inferInsert> = deduplicateById(
              body.auditPreparationItems.map((item: UnknownRecord, idx: number) => ({
                id: ensureUserScopedId(item.id as string | undefined, 'aud', idx),
                userId,
                auditItem: String(item.auditItem || 'Audit Item'),
                section: String(item.section || 'Financial Information'),
                documentRequired: String(item.documentRequired || ''),
                referenceLocation: String(item.referenceLocation || ''),
                periodCovered: String(item.periodCovered || ''),
                requestedDate: String(
                  item.requestedDate || new Date().toISOString().split('T')[0]
                ),
                receivedDate: item.receivedDate ? String(item.receivedDate) : null,
                daysPending: safeInt(item.daysPending, 0),
                preparedBy: String(item.preparedBy || ''),
                reviewedBy: String(item.reviewedBy || ''),
                queryRaised: String(item.queryRaised || 'No'),
                queryDetail: item.queryDetail ? String(item.queryDetail) : null,
                auditorNote: item.auditorNote ? String(item.auditorNote) : null,
                adjustmentRequired: String(item.adjustmentRequired || 'No'),
                adjustmentReference: item.adjustmentReference
                  ? String(item.adjustmentReference)
                  : null,
                adjusted: String(item.adjusted || 'Not Required'),
                status: String(item.status || 'Not started'),
                notes: item.notes ? String(item.notes) : null,
                updatedAt: item.updatedAt ? String(item.updatedAt) : new Date().toISOString(),
              }))
            ).map((row) => encryptTableRow('audit_preparation_items', row, userId));
            const incomingAuditIds = mappedAuditItems.map((item) => item.id);

            for (let i = 0; i < mappedAuditItems.length; i += SYNC_BATCH_SIZE) {
              const chunk = mappedAuditItems.slice(i, i + SYNC_BATCH_SIZE);
              await tx
                .insert(auditPreparationItems)
                .values(chunk)
                .onConflictDoUpdate({
                  target: auditPreparationItems.id,
                  set: {
                    auditItem: sql`excluded.audit_item`,
                    section: sql`excluded.section`,
                    documentRequired: sql`excluded.document_required`,
                    referenceLocation: sql`excluded.reference_location`,
                    periodCovered: sql`excluded.period_covered`,
                    requestedDate: sql`excluded.requested_date`,
                    receivedDate: sql`excluded.received_date`,
                    daysPending: sql`excluded.days_pending`,
                    preparedBy: sql`excluded.prepared_by`,
                    reviewedBy: sql`excluded.reviewed_by`,
                    queryRaised: sql`excluded.query_raised`,
                    queryDetail: sql`excluded.query_detail`,
                    auditorNote: sql`excluded.auditor_note`,
                    adjustmentRequired: sql`excluded.adjustment_required`,
                    adjustmentReference: sql`excluded.adjustment_reference`,
                    adjusted: sql`excluded.adjusted`,
                    status: sql`excluded.status`,
                    notes: sql`excluded.notes`,
                    updatedAt: sql`excluded.updated_at`,
                  },
                });
            }

            if (incomingAuditIds.length === 0) {
              await tx
                .delete(auditPreparationItems)
                .where(eq(auditPreparationItems.userId, userId));
            } else {
              await tx
                .delete(auditPreparationItems)
                .where(
                  and(
                    eq(auditPreparationItems.userId, userId),
                    notInArray(auditPreparationItems.id, incomingAuditIds)
                  )
                );
            }
          }

          // 15. USER MASTER CONFIGS & ATOMIC REVISION BUMP (including cross-device categorizationRules, fxRates, and uiMode)
          if (shouldSync('masterConfig')) {
            const scopedInvestmentGoals = Array.isArray(body.investmentGoals)
              ? asRecordArray(body.investmentGoals).map((g) => ({
                  ...g,
                  linkedAssetId:
                    typeof g.linkedAssetId === 'string' && g.linkedAssetId
                      ? ensureUserScopedId(g.linkedAssetId, 'inv', 0)
                      : undefined,
                }))
              : null;

            const normalizedUiMode =
              body.uiMode === 'personal' || body.uiMode === 'advanced' ? body.uiMode : null;
            const incomingMigrationVersion =
              typeof body.categoryMigrationVersion === 'number' &&
              Number.isInteger(body.categoryMigrationVersion) &&
              body.categoryMigrationVersion >= 0
                ? body.categoryMigrationVersion
                : null;

            await tx
              .insert(userMasterConfigs)
              .values({
                userId,
                coaList: Array.isArray(body.coaList) ? body.coaList : null,
                masterCategories: Array.isArray(body.masterCategories)
                  ? body.masterCategories
                  : null,
                kprPresets: Array.isArray(body.kprPresets) ? body.kprPresets : null,
                kprCoaMapping:
                  body.kprCoaMapping && typeof body.kprCoaMapping === 'object'
                    ? body.kprCoaMapping
                    : null,
                masterChangeLogs: Array.isArray(body.masterChangeLogs)
                  ? body.masterChangeLogs.slice(0, 100)
                  : null,
                investmentGoals: scopedInvestmentGoals,
                referenceCatalog:
                  body.referenceCatalog && typeof body.referenceCatalog === 'object'
                    ? body.referenceCatalog
                    : null,
                categorizationRules: Array.isArray(body.categorizationRules)
                  ? body.categorizationRules
                  : null,
                fxRates:
                  body.fxRates && typeof body.fxRates === 'object' ? body.fxRates : null,
                uiMode: normalizedUiMode,
                categoryMigrationVersion: incomingMigrationVersion ?? 0,
                netWorthSnapshots: Array.isArray(body.netWorthSnapshots)
                  ? body.netWorthSnapshots.slice(-500)
                  : null,
                quickAddPresets: Array.isArray(body.quickAddPresets)
                  ? body.quickAddPresets.slice(0, 100)
                  : null,
                syncRevision: nextRevision,
                updatedAt: new Date(),
              })
              .onConflictDoUpdate({
                target: userMasterConfigs.userId,
                set: {
                  coaList: Array.isArray(body.coaList)
                    ? body.coaList
                    : sql`${userMasterConfigs.coaList}`,
                  masterCategories: Array.isArray(body.masterCategories)
                    ? body.masterCategories
                    : sql`${userMasterConfigs.masterCategories}`,
                  kprPresets: Array.isArray(body.kprPresets)
                    ? body.kprPresets
                    : sql`${userMasterConfigs.kprPresets}`,
                  kprCoaMapping:
                    body.kprCoaMapping && typeof body.kprCoaMapping === 'object'
                      ? body.kprCoaMapping
                      : sql`${userMasterConfigs.kprCoaMapping}`,
                  masterChangeLogs: Array.isArray(body.masterChangeLogs)
                    ? body.masterChangeLogs.slice(0, 100)
                    : sql`${userMasterConfigs.masterChangeLogs}`,
                  investmentGoals: Array.isArray(body.investmentGoals)
                    ? scopedInvestmentGoals
                    : sql`${userMasterConfigs.investmentGoals}`,
                  referenceCatalog:
                    body.referenceCatalog && typeof body.referenceCatalog === 'object'
                      ? body.referenceCatalog
                      : sql`${userMasterConfigs.referenceCatalog}`,
                  categorizationRules: Array.isArray(body.categorizationRules)
                    ? body.categorizationRules
                    : sql`${userMasterConfigs.categorizationRules}`,
                  fxRates:
                    body.fxRates && typeof body.fxRates === 'object'
                      ? body.fxRates
                      : sql`${userMasterConfigs.fxRates}`,
                  uiMode: normalizedUiMode ?? sql`${userMasterConfigs.uiMode}`,
                  categoryMigrationVersion:
                    incomingMigrationVersion !== null
                      ? incomingMigrationVersion
                      : sql`${userMasterConfigs.categoryMigrationVersion}`,
                  netWorthSnapshots: Array.isArray(body.netWorthSnapshots)
                    ? body.netWorthSnapshots.slice(-500)
                    : sql`${userMasterConfigs.netWorthSnapshots}`,
                  quickAddPresets: Array.isArray(body.quickAddPresets)
                    ? body.quickAddPresets.slice(0, 100)
                    : sql`${userMasterConfigs.quickAddPresets}`,
                  syncRevision: nextRevision,
                  updatedAt: new Date(),
                },
              });
          } else {
            // Bump syncRevision cleanly without rewriting large JSONB master columns
            await tx
              .insert(userMasterConfigs)
              .values({ userId, syncRevision: nextRevision, updatedAt: new Date() })
              .onConflictDoUpdate({
                target: userMasterConfigs.userId,
                set: { syncRevision: nextRevision, updatedAt: new Date() },
              });
          }
        });
      });

      if (missingOwner) {
        res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
        return res.status(401).json({ error: 'Akun sesi tidak ditemukan. Silakan login kembali.' });
      }
      if (rbacError) {
        return res.status(403).json({
          error: rbacError,
          code: 'FORBIDDEN_ROLE',
        });
      }
      if (revisionConflict) {
        return res.status(409).json({
          error:
            'Data telah diperbarui dari sesi/tab lain. Muat ulang data terbaru agar tidak menimpa perubahan.',
          code: 'SYNC_REVISION_CONFLICT',
          currentRevision: (revisionConflict as { currentRevision: number }).currentRevision,
        });
      }
      if (periodLockViolations) {
        return res.status(422).json({
          error:
            'Periode tutup buku terkunci tidak boleh dimodifikasi tanpa membuka kembali periode terlebih dahulu.',
          code: 'PERIOD_LOCK_VIOLATION',
          details: (periodLockViolations as string[]).join(' | '),
          violations: periodLockViolations,
        });
      }

      res.json({
        success: true,
        syncRevision: nextRevision,
        selective: isSelective,
        appliedDomains,
      });
    } catch (error: unknown) {
      const errorObj =
        error && typeof error === 'object' ? (error as Record<string, unknown>) : null;
      if (errorObj?.isJournalValidation) {
        const validationErrors = Array.isArray(errorObj.validationErrors)
          ? errorObj.validationErrors.map((v) => String(v))
          : [];
        return res.status(422).json({
          error:
            'Validasi jurnal double-entry gagal: entri tidak seimbang atau baris jurnal yatim.',
          code: 'JOURNAL_VALIDATION_FAILED',
          details: validationErrors.slice(0, 5).join(' | '),
          validationErrors,
        });
      }
      const safeErr = formatSafeServerError(error);
      console.error('POST /sync Error:', safeErr);
      const pgCode = getErrorCode(error) || '500';
      res.status(500).json({
        error: 'Failed to save data',
        details: 'Gagal menyimpan data ke database server. Silakan coba kembali.',
        code: pgCode,
        sqlState: pgCode,
      });
    }
  }
);
