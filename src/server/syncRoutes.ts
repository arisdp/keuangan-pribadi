import express from 'express';
import { db } from '../db';
import { and, eq, inArray, notInArray, sql } from 'drizzle-orm';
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
import { canRolePerformAction } from '../utils/workspaceEntityEngine';
import type { WorkspaceRole } from '../types';

export const syncRouter = express.Router();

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

function mapToNum(obj: any) {
  const result: any = {};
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

// Full state sync GET
syncRouter.get('/sync', async (req, res) => {
  try {
    const userId = (req as any).userId as string;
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

    const [
      allAccounts,
      allTransactions,
      allBudgets,
      allDebts,
      allInvestments,
      allFixedAssets,
      allRecurringTxs,
      allSavingsGoals,
      efConfigs,
      allEfTxs,
      masterConfigRows,
      allJournalEntries,
      allJournalLines,
      allMonthlyClosings,
      allSourceDocuments,
      allAuditPrepItems,
    ] = await Promise.all([
      db.select().from(accounts).where(eq(accounts.userId, userId)),
      db.select().from(transactions).where(eq(transactions.userId, userId)),
      db.select().from(budgets).where(eq(budgets.userId, userId)),
      db.select().from(debts).where(eq(debts.userId, userId)),
      db.select().from(investments).where(eq(investments.userId, userId)),
      db.select().from(fixedAssets).where(eq(fixedAssets.userId, userId)),
      db.select().from(recurringTransactions).where(eq(recurringTransactions.userId, userId)),
      db.select().from(savingsGoals).where(eq(savingsGoals.userId, userId)),
      db.select().from(emergencyFundConfigs).where(eq(emergencyFundConfigs.userId, userId)),
      db.select().from(emergencyFundTransactions).where(eq(emergencyFundTransactions.userId, userId)),
      db.select().from(userMasterConfigs).where(eq(userMasterConfigs.userId, userId)),
      db.select().from(journalEntries).where(eq(journalEntries.userId, userId)),
      db.select().from(journalLines).where(eq(journalLines.userId, userId)),
      db.select().from(monthlyClosingStatements).where(eq(monthlyClosingStatements.userId, userId)),
      db.select().from(sourceDocumentFilings).where(eq(sourceDocumentFilings.userId, userId)),
      db.select().from(auditPreparationItems).where(eq(auditPreparationItems.userId, userId)),
    ]);

    const userInvestmentIds = allInvestments.map((i) => i.id);
    const userDebtIds = allDebts.map((d) => d.id);

    const allInvestmentPriceHistories =
      userInvestmentIds.length > 0
        ? await db
            .select()
            .from(investmentPriceHistory)
            .where(inArray(investmentPriceHistory.assetId, userInvestmentIds))
        : [];
    const allDebtPayments =
      userDebtIds.length > 0
        ? await db.select().from(debtPayments).where(inArray(debtPayments.debtId, userDebtIds))
        : [];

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
      allTransactions.length > 0 ||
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
      syncRevision: Number(masterCfg?.syncRevision ?? 1),
      fieldEncryptionActive: true,
      dedicatedEncryptionKeyConfigured: isDedicatedEncryptionKeyConfigured(),
      accounts: allAccounts.map((row) => decryptTableRow('accounts', mapToNum(row), userId)),
      transactions: allTransactions.map((row) => {
        const mapped = decryptTableRow('transactions', mapToNum(row), userId);
        return {
          ...mapped,
          accountId: mapped.accountId ?? '',
        };
      }),
      budgets: allBudgets.map((b: any) => {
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
      journalEntries: allJournalEntries.map((row) =>
        decryptTableRow('journal_entries', mapToNum(row), userId)
      ),
      journalLines: allJournalLines.map(mapToNum),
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
    });
  } catch (error: any) {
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
  createRequireWorkspacePermission('write_transaction'),
  async (req, res) => {
    try {
      const userId = (req as any).userId as string;
      const userRole = ((req as any).workspaceRole || 'owner') as WorkspaceRole;
      const body = req.body || {};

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
              body.journalEntries,
              body.journalLines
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
              const incomingByKey = new Map<string, any>(
                body.monthlyClosings.map((c: any) => [String(c?.periodKey || ''), c])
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
            const mappedAccounts = (body.accounts || []).map((a: any, idx: number) =>
              encryptTableRow(
                'accounts',
                {
                  id: ensureUserScopedId(a.id, 'acc', idx),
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

            const uniqueAccounts = deduplicateById(mappedAccounts);
            for (const accRow of uniqueAccounts as Record<string, any>[]) {
              await tx
                .insert(accounts)
                .values(accRow as any)
                .onConflictDoUpdate({
                  target: accounts.id,
                  set: {
                    name: accRow.name,
                    type: accRow.type,
                    startingBalance: accRow.startingBalance,
                    currentBalance: accRow.currentBalance,
                    accountNumber: accRow.accountNumber,
                    creditLimit: accRow.creditLimit,
                    usedLimit: accRow.usedLimit,
                    initialDebt: accRow.initialDebt,
                    openingDate: accRow.openingDate,
                    openingBalanceEntryId: accRow.openingBalanceEntryId,
                    dueDay: accRow.dueDay,
                    interestRate: accRow.interestRate,
                    minPayment: accRow.minPayment,
                    coaCode: accRow.coaCode,
                    entityId: accRow.entityId,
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
            const mappedTransactions = body.transactions.map((t: any, idx: number) => {
              const isAdj = Boolean(t.isAdjustment);
              const finalAccId = resolveSyncTransactionAccountId({
                rawAccountId: t.accountId,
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
                id: ensureUserScopedId(t.id, 'tx', idx),
                userId,
                date: String(t.date || new Date().toISOString().split('T')[0]),
                accountId: finalAccId,
                type: String(t.type || 'expense'),
                receiptType: t.receiptType ? String(t.receiptType) : null,
                category: String(t.category || 'Lainnya'),
                description: String(t.description || ''),
                amount: safeNumberString(t.amount, '0'),
                linkedDebtId: mappedLinkedDebtId,
                linkedDebtAction: t.linkedDebtAction ? String(t.linkedDebtAction) : null,
                linkedInvestmentId: t.linkedInvestmentId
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
                linkedFixedAssetId: t.linkedFixedAssetId
                  ? ensureUserScopedId(t.linkedFixedAssetId, 'fa', 0)
                  : null,
                linkedFixedAssetAction: t.linkedFixedAssetAction
                  ? String(t.linkedFixedAssetAction)
                  : null,
                linkedEmergencyTxId: t.linkedEmergencyTxId
                  ? ensureUserScopedId(t.linkedEmergencyTxId, 'etx', 0)
                  : null,
                unitPrice: safeNullableNumberString(t.unitPrice),
                units: safeNullableNumberString(t.units),
                unitName: t.unitName ? String(t.unitName) : null,
                isAdjustment: isAdj,
                adjustmentType: t.adjustmentType ? String(t.adjustmentType) : null,
                reversalOfTxId: t.reversalOfTxId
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
                linkedAccountId: t.linkedAccountId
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
                .values(chunk as any)
                .onConflictDoUpdate({
                  target: transactions.id,
                  set: {
                    date: sql`excluded.date`,
                    accountId: sql`excluded.account_id`,
                    type: sql`excluded.type`,
                    receiptType: sql`excluded.receipt_type`,
                    category: sql`excluded.category`,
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

            if (incomingTxIds.length === 0) {
              await tx.delete(transactions).where(eq(transactions.userId, userId));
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
            const mappedEntries = deduplicateById(
              (body.journalEntries as any[]).map((entry, idx) =>
                encryptTableRow(
                  'journal_entries',
                  {
                    id: ensureUserScopedId(entry.id, 'journal', idx),
                    userId,
                    transactionId: entry.transactionId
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
            const mappedLines = deduplicateById(
              (body.journalLines as any[]).map((line, idx) => ({
                id: ensureUserScopedId(line.id, 'journal-line', idx),
                userId,
                journalEntryId: ensureUserScopedId(line.journalEntryId, 'journal', 0),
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
                .values(chunk as any)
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

            // Remove deleted journal entries first (cascades their lines), then sync active lines cleanly
            if (incomingEntryIds.length === 0) {
              await tx.delete(journalEntries).where(eq(journalEntries.userId, userId));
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
              await tx.delete(journalLines).where(eq(journalLines.userId, userId));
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
                .values(chunk as any)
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

          // 4. BUDGETS (only when dirty)
          if (shouldSync('budgets')) {
            await tx.delete(budgets).where(eq(budgets.userId, userId));
            const mappedBudgets = (body.budgets || []).map((b: any, idx: number) => ({
              id: ensureUserScopedId(b.id, `b_${b.category || 'cat'}`, idx),
              userId,
              category: String(b.category || 'Umum'),
              type: String(b.type || 'expense'),
              limitAmount: safeNumberString(b.limitAmount ?? b.limit, '0'),
            }));
            const uniqueBudgets = deduplicateById(mappedBudgets);
            if (uniqueBudgets.length > 0) {
              await tx
                .insert(budgets)
                .values(uniqueBudgets as any)
                .onConflictDoNothing();
            }
          }

          // 5. DEBTS & DEBT PAYMENTS (only when dirty)
          if (shouldSync('debts')) {
            await tx.execute(sql`
              DELETE FROM debt_payments
              WHERE debt_id IN (SELECT id FROM debts WHERE user_id = ${userId});
            `);
            await tx.delete(debts).where(eq(debts.userId, userId));

            const mappedDebts = (body.debts || []).map((d: any, idx: number) => ({
              id: ensureUserScopedId(d.id, 'debt', idx),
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
            }));
            const uniqueDebts = deduplicateById(mappedDebts);
            if (uniqueDebts.length > 0) {
              await tx
                .insert(debts)
                .values(uniqueDebts as any)
                .onConflictDoNothing();
            }
            const validDebtIds = new Set(uniqueDebts.map((d) => d.id));
            const mappedPayments: any[] = [];
            for (const rawDebt of body.debts || []) {
              const parentDebtId = ensureUserScopedId(rawDebt.id, 'debt', 0);
              if (
                validDebtIds.has(parentDebtId) &&
                rawDebt.paymentHistory &&
                Array.isArray(rawDebt.paymentHistory)
              ) {
                for (let phIdx = 0; phIdx < rawDebt.paymentHistory.length; phIdx++) {
                  const ph = rawDebt.paymentHistory[phIdx];
                  mappedPayments.push({
                    id: ensureUserScopedId(ph.id, 'ph', phIdx),
                    debtId: parentDebtId,
                    date: String(ph.date || new Date().toISOString().split('T')[0]),
                    amountPaid: safeNumberString(ph.amountPaid ?? ph.amount, '0'),
                  });
                }
              }
            }
            const uniquePayments = deduplicateById(mappedPayments);
            if (uniquePayments.length > 0) {
              await tx
                .insert(debtPayments)
                .values(uniquePayments as any)
                .onConflictDoNothing();
            }
          }

          // 6. INVESTMENTS & PRICE HISTORY (only when dirty)
          if (shouldSync('investments')) {
            await tx.execute(sql`
              DELETE FROM investment_price_history
              WHERE asset_id IN (SELECT id FROM investments WHERE user_id = ${userId});
            `);
            await tx.delete(investments).where(eq(investments.userId, userId));

            const mappedInvestments = (body.investments || []).map((i: any, idx: number) => ({
              id: ensureUserScopedId(i.id, 'inv', idx),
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
            if (uniqueInvestments.length > 0) {
              await tx
                .insert(investments)
                .values(uniqueInvestments as any)
                .onConflictDoNothing();
            }
            const validInvIds = new Set(uniqueInvestments.map((i) => i.id));
            const mappedPriceHistories: any[] = [];
            for (const rawInv of body.investments || []) {
              const parentAssetId = ensureUserScopedId(rawInv.id, 'inv', 0);
              if (
                validInvIds.has(parentAssetId) &&
                rawInv.priceHistory &&
                Array.isArray(rawInv.priceHistory)
              ) {
                for (let iphIdx = 0; iphIdx < rawInv.priceHistory.length; iphIdx++) {
                  const ph = rawInv.priceHistory[iphIdx];
                  mappedPriceHistories.push({
                    id: ensureUserScopedId(ph.id, 'iph', iphIdx),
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
            if (uniquePriceHistories.length > 0) {
              await tx
                .insert(investmentPriceHistory)
                .values(uniquePriceHistories as any)
                .onConflictDoNothing();
            }
          }

          // 7. FIXED ASSETS (only when dirty)
          if (shouldSync('fixedAssets')) {
            await tx.delete(fixedAssets).where(eq(fixedAssets.userId, userId));
            const mappedFixedAssets = (body.fixedAssets || []).map((fa: any, idx: number) => ({
              id: ensureUserScopedId(fa.id, 'fa', idx),
              userId,
              name: String(fa.name || 'Aset Tetap'),
              category: String(fa.category || 'Lainnya'),
              purchasePrice: safeNumberString(fa.purchasePrice, '0'),
              acquisitionDate: String(fa.acquisitionDate || new Date().toISOString().split('T')[0]),
              annualRatePct: safeNumberString(fa.annualRatePct, '0'),
              rateEffectiveDate: fa.rateEffectiveDate ? String(fa.rateEffectiveDate) : null,
              fundingMode: String(fa.fundingMode || 'direct_record'),
              linkedAccountId: fa.linkedAccountId
                ? ensureUserScopedId(fa.linkedAccountId, 'acc', 0)
                : null,
              linkedTransactionId: fa.linkedTransactionId
                ? ensureUserScopedId(fa.linkedTransactionId, 'tx', 0)
                : null,
              linkedDebtId: fa.linkedDebtId ? ensureUserScopedId(fa.linkedDebtId, 'debt', 0) : null,
              isKprLinked: Boolean(fa.isKprLinked),
              kprPaidPrincipalLock: safeNullableNumberString(fa.kprPaidPrincipalLock),
              kprIsPaidOff: Boolean(fa.kprIsPaidOff),
              manualAdjustments: Array.isArray(fa.manualAdjustments) ? fa.manualAdjustments : [],
              notes: fa.notes ? String(fa.notes) : null,
            }));
            const uniqueFixedAssets = deduplicateById(mappedFixedAssets).map((row) =>
              encryptTableRow('fixed_assets', row, userId)
            );
            if (uniqueFixedAssets.length > 0) {
              await tx
                .insert(fixedAssets)
                .values(uniqueFixedAssets as any)
                .onConflictDoNothing();
            }
          }

          // 8. RECURRING TRANSACTIONS (only when dirty)
          if (shouldSync('recurringTransactions')) {
            await tx
              .delete(recurringTransactions)
              .where(eq(recurringTransactions.userId, userId));
            if (fallbackAccountId) {
              const mappedRecurring = (body.recurringTransactions || []).map(
                (r: any, idx: number) => {
                  const mappedAccId = r.accountId ? ensureUserScopedId(r.accountId, 'acc', 0) : null;
                  const finalAccId =
                    mappedAccId && validAccountIds.has(mappedAccId)
                      ? mappedAccId
                      : fallbackAccountId;
                  return {
                    id: ensureUserScopedId(r.id, 'rec', idx),
                    userId,
                    title: String(r.title || 'Transaksi Rutin'),
                    type: String(r.type || 'expense'),
                    category: String(r.category || 'Lainnya'),
                    amount: safeNumberString(r.amount, '0'),
                    accountId: finalAccId,
                    frequency: String(r.frequency || 'monthly'),
                    dayOfMonth: safeInt(r.dayOfMonth, 1),
                    isActive: Boolean(r.isActive ?? true),
                    description: r.description ? String(r.description) : null,
                    lastProcessedDate: r.lastProcessedDate ? String(r.lastProcessedDate) : null,
                  };
                }
              );
              const uniqueRecurring = deduplicateById(mappedRecurring).map((row) =>
                encryptTableRow('recurring_transactions', row, userId)
              );
              if (uniqueRecurring.length > 0) {
                await tx
                  .insert(recurringTransactions)
                  .values(uniqueRecurring as any)
                  .onConflictDoNothing();
              }
            }
          }

          // 9. SAVINGS GOALS (only when dirty)
          if (shouldSync('savingsGoals')) {
            await tx.delete(savingsGoals).where(eq(savingsGoals.userId, userId));
            const mappedSavingsGoals = (body.savingsGoals || []).map((sg: any, idx: number) => ({
              id: ensureUserScopedId(sg.id, 'sg', idx),
              userId,
              title: String(sg.title || 'Target'),
              targetAmount: safeNumberString(sg.targetAmount, '0'),
              currentAmount: safeNumberString(sg.currentAmount, '0'),
              targetDate: String(sg.targetDate || new Date().toISOString().split('T')[0]),
              category: sg.category ? String(sg.category) : null,
              notes: sg.notes ? String(sg.notes) : null,
            }));
            const uniqueSavingsGoals = deduplicateById(mappedSavingsGoals).map((row) =>
              encryptTableRow('savings_goals', row, userId)
            );
            if (uniqueSavingsGoals.length > 0) {
              await tx
                .insert(savingsGoals)
                .values(uniqueSavingsGoals as any)
                .onConflictDoNothing();
            }
          }

          // 10. EMERGENCY FUND CONFIG (only when dirty)
          if (shouldSync('emergencyConfig') && body.emergencyConfig) {
            await tx.delete(emergencyFundConfigs).where(eq(emergencyFundConfigs.userId, userId));
            await tx
              .insert(emergencyFundConfigs)
              .values({
                userId,
                jobStability: String(body.emergencyConfig.jobStability || 'medium'),
                dependents: safeInt(body.emergencyConfig.dependents, 0),
                monthlyExpense: safeNumberString(body.emergencyConfig.monthlyExpense, '0'),
              })
              .onConflictDoNothing();
          }

          // 11. EMERGENCY FUND TRANSACTIONS (only when dirty)
          if (shouldSync('emergencyTransactions')) {
            await tx
              .delete(emergencyFundTransactions)
              .where(eq(emergencyFundTransactions.userId, userId));
            const mappedEfTxs = (body.emergencyTransactions || []).map((et: any, idx: number) => ({
              id: ensureUserScopedId(et.id, 'etx', idx),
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
            if (uniqueEfTxs.length > 0) {
              await tx
                .insert(emergencyFundTransactions)
                .values(uniqueEfTxs as any)
                .onConflictDoNothing();
            }
          }

          // 12. MONTHLY CLOSINGS (only when dirty)
          if (shouldSync('monthlyClosings') && Array.isArray(body.monthlyClosings)) {
            await tx
              .delete(monthlyClosingStatements)
              .where(eq(monthlyClosingStatements.userId, userId));
            if (body.monthlyClosings.length > 0) {
              const mappedClosings = deduplicateById(
                body.monthlyClosings.map((mc: any, idx: number) => ({
                  id: ensureUserScopedId(mc.id, 'mc', idx),
                  userId,
                  closingNumber: String(mc.closingNumber || `CL-${mc.periodKey || idx}`),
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
              if (mappedClosings.length > 0) {
                await tx
                  .insert(monthlyClosingStatements)
                  .values(mappedClosings as any)
                  .onConflictDoNothing();
              }
            }
          }

          // 13. SOURCE DOCUMENTS (only when dirty)
          if (shouldSync('sourceDocuments') && Array.isArray(body.sourceDocuments)) {
            await tx.delete(sourceDocumentFilings).where(eq(sourceDocumentFilings.userId, userId));
            if (body.sourceDocuments.length > 0) {
              const mappedDocs = deduplicateById(
                body.sourceDocuments.map((doc: any, idx: number) => ({
                  id: ensureUserScopedId(doc.id, 'doc', idx),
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
                    ? ensureUserScopedId(doc.linkedTransactionId, 'tx', 0)
                    : null,
                  documentAvailability: String(doc.documentAvailability || 'Original on file'),
                  verificationStatus: String(doc.verificationStatus || 'Not started'),
                  verifiedBy: doc.verifiedBy ? String(doc.verifiedBy) : null,
                  verifiedDate: doc.verifiedDate ? String(doc.verifiedDate) : null,
                  notes: doc.notes ? String(doc.notes) : null,
                  updatedAt: doc.updatedAt ? String(doc.updatedAt) : new Date().toISOString(),
                }))
              ).map((row) => encryptTableRow('source_document_filings', row, userId));
              if (mappedDocs.length > 0) {
                await tx
                  .insert(sourceDocumentFilings)
                  .values(mappedDocs as any)
                  .onConflictDoNothing();
              }
            }
          }

          // 14. AUDIT PREPARATION ITEMS (only when dirty)
          if (shouldSync('auditPreparationItems') && Array.isArray(body.auditPreparationItems)) {
            await tx.delete(auditPreparationItems).where(eq(auditPreparationItems.userId, userId));
            if (body.auditPreparationItems.length > 0) {
              const mappedAuditItems = deduplicateById(
                body.auditPreparationItems.map((item: any, idx: number) => ({
                  id: ensureUserScopedId(item.id, 'aud', idx),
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
              if (mappedAuditItems.length > 0) {
                await tx
                  .insert(auditPreparationItems)
                  .values(mappedAuditItems as any)
                  .onConflictDoNothing();
              }
            }
          }

          // 15. USER MASTER CONFIGS & ATOMIC REVISION BUMP (including cross-device categorizationRules, fxRates, and uiMode)
          if (shouldSync('masterConfig')) {
            const scopedInvestmentGoals = Array.isArray(body.investmentGoals)
              ? body.investmentGoals.map((g: any) => ({
                  ...g,
                  linkedAssetId: g?.linkedAssetId
                    ? ensureUserScopedId(g.linkedAssetId, 'inv', 0)
                    : undefined,
                }))
              : null;

            const normalizedUiMode =
              body.uiMode === 'personal' || body.uiMode === 'advanced' ? body.uiMode : null;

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
    } catch (error: any) {
      if (error?.isJournalValidation) {
        return res.status(422).json({
          error:
            'Validasi jurnal double-entry gagal: entri tidak seimbang atau baris jurnal yatim.',
          code: 'JOURNAL_VALIDATION_FAILED',
          details: (error.validationErrors || []).slice(0, 5).join(' | '),
          validationErrors: error.validationErrors || [],
        });
      }
      const safeErr = formatSafeServerError(error);
      console.error('POST /sync Error:', safeErr);
      const pgCode =
        typeof error?.code === 'string'
          ? error.code
          : typeof error?.cause?.code === 'string'
            ? error.cause.code
            : '500';
      res.status(500).json({
        error: 'Failed to save data',
        details: 'Gagal menyimpan data ke database server. Silakan coba kembali.',
        code: pgCode,
        sqlState: pgCode,
      });
    }
  }
);
