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
  dayBookEntries,
  tdsBookingPayments,
  partyLedgerReconciliations,
  pettyCashEntries,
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
      allDayBookEntries,
      allTdsBookingPayments,
      allPartyReconciliations,
      allPettyCashEntries,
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
      db.select().from(dayBookEntries).where(eq(dayBookEntries.userId, userId)),
      db.select().from(tdsBookingPayments).where(eq(tdsBookingPayments.userId, userId)),
      db.select().from(partyLedgerReconciliations).where(eq(partyLedgerReconciliations.userId, userId)),
      db.select().from(pettyCashEntries).where(eq(pettyCashEntries.userId, userId)),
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
      allDayBookEntries.length > 0 ||
      allTdsBookingPayments.length > 0 ||
      allPartyReconciliations.length > 0 ||
      allPettyCashEntries.length > 0 ||
      Boolean(masterCfg);

    res.json({
      hasSavedState,
      role: userRole,
      syncRevision: Number(masterCfg?.syncRevision ?? 1),
      fieldEncryptionActive: true,
      dedicatedEncryptionKeyConfigured: isDedicatedEncryptionKeyConfigured(),
      accounts: allAccounts.map((row) => decryptTableRow('accounts', mapToNum(row), userId)),
      transactions: allTransactions.map((row) =>
        decryptTableRow('transactions', mapToNum(row), userId)
      ),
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
      dayBookEntries: allDayBookEntries.map((row) =>
        decryptTableRow('day_book_entries', mapToNum(row), userId)
      ),
      tdsBookingPayments: allTdsBookingPayments.map((row) =>
        decryptTableRow('tds_booking_payments', mapToNum(row), userId)
      ),
      partyReconciliations: allPartyReconciliations.map((row) =>
        decryptTableRow('party_ledger_reconciliations', mapToNum(row), userId)
      ),
      pettyCashEntries: allPettyCashEntries.map((row) => {
        const mapped = decryptTableRow('petty_cash_entries', mapToNum(row), userId);
        return {
          ...mapped,
          physicalCount: mapped.physicalCount !== undefined ? mapped.physicalCount : null,
          countVariance: mapped.countVariance !== undefined ? mapped.countVariance : null,
        };
      }),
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

          // 2. TRANSACTIONS (only when dirty)
          if (shouldSync('transactions')) {
            await tx.delete(transactions).where(eq(transactions.userId, userId));
            if (fallbackAccountId) {
              const mappedTransactions = (body.transactions || []).map((t: any, idx: number) => {
                const mappedAccId = t.accountId ? ensureUserScopedId(t.accountId, 'acc', 0) : null;
                const finalAccId =
                  mappedAccId && validAccountIds.has(mappedAccId)
                    ? mappedAccId
                    : fallbackAccountId;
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
                  isAdjustment: Boolean(t.isAdjustment),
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
                  reconciliationActualBalance:
                    t.reconciliationActualBalance != null
                      ? Number(t.reconciliationActualBalance)
                      : null,
                  reconciliationRecordedBalance:
                    t.reconciliationRecordedBalance != null
                      ? Number(t.reconciliationRecordedBalance)
                      : null,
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
              if (uniqueTransactions.length > 0) {
                await tx
                  .insert(transactions)
                  .values(uniqueTransactions as any)
                  .onConflictDoNothing();
              }
            }
          }

          // 3. JOURNAL ENTRIES & LINES (only when dirty)
          if (shouldSync('journal') && hasJournalPayload) {
            await tx.delete(journalEntries).where(eq(journalEntries.userId, userId));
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
                    reconciliationActualBalance:
                      entry.reconciliationActualBalance != null
                        ? Number(entry.reconciliationActualBalance)
                        : null,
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
            if (mappedEntries.length > 0) {
              await tx
                .insert(journalEntries)
                .values(mappedEntries as any)
                .onConflictDoNothing();
            }
            if (mappedLines.length > 0) {
              await tx
                .insert(journalLines)
                .values(mappedLines as any)
                .onConflictDoNothing();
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

          // 15. DAY BOOK ENTRIES (only when dirty)
          if (shouldSync('dayBookEntries') && Array.isArray(body.dayBookEntries)) {
            await tx.delete(dayBookEntries).where(eq(dayBookEntries.userId, userId));
            if (body.dayBookEntries.length > 0) {
              const mappedDayBook = deduplicateById(
                body.dayBookEntries.map((entry: any, idx: number) => ({
                  id: ensureUserScopedId(entry.id, 'db', idx),
                  userId,
                  entryNumber: String(entry.entryNumber || `DB-${idx + 1}`),
                  entryDate: String(entry.entryDate || new Date().toISOString().split('T')[0]),
                  rowType: String(entry.rowType || 'Day Summary'),
                  bookSection: String(entry.bookSection || 'All Books'),
                  transactionReference: entry.transactionReference
                    ? String(entry.transactionReference)
                    : null,
                  voucherNumber: entry.voucherNumber ? String(entry.voucherNumber) : null,
                  party: entry.party ? String(entry.party) : null,
                  narration: entry.narration ? String(entry.narration) : null,
                  mode: entry.mode ? String(entry.mode) : null,
                  cashIn: safeNumberString(entry.cashIn, '0'),
                  cashOut: safeNumberString(entry.cashOut, '0'),
                  openingCashBalance: safeNumberString(entry.openingCashBalance, '0'),
                  cashClosingBalance: safeNumberString(entry.cashClosingBalance, '0'),
                  bankIn: safeNumberString(entry.bankIn, '0'),
                  bankOut: safeNumberString(entry.bankOut, '0'),
                  openingBankBalance: safeNumberString(entry.openingBankBalance, '0'),
                  bankClosingBalance: safeNumberString(entry.bankClosingBalance, '0'),
                  digitalIn: safeNumberString(entry.digitalIn, '0'),
                  digitalOut: safeNumberString(entry.digitalOut, '0'),
                  openingDigitalBalance: safeNumberString(entry.openingDigitalBalance, '0'),
                  digitalClosingBalance: safeNumberString(entry.digitalClosingBalance, '0'),
                  countedCashBalance: safeNullableNumberString(entry.countedCashBalance),
                  countedBankBalance: safeNullableNumberString(entry.countedBankBalance),
                  countedDigitalBalance: safeNullableNumberString(entry.countedDigitalBalance),
                  debitCreditPresentation: String(entry.debitCreditPresentation || ''),
                  sourceDocuments: entry.sourceDocuments ? String(entry.sourceDocuments) : null,
                  duplicateCheck: String(entry.duplicateCheck || 'Not Checked'),
                  balanceDifference: safeNullableNumberString(entry.balanceDifference),
                  reconciliationStatus: String(entry.reconciliationStatus || 'Unknown'),
                  preparedBy: entry.preparedBy ? String(entry.preparedBy) : null,
                  reviewedBy: entry.reviewedBy ? String(entry.reviewedBy) : null,
                  entryVerified: String(entry.entryVerified || 'Not started'),
                  notes: entry.notes ? String(entry.notes) : null,
                  updatedAt: entry.updatedAt ? String(entry.updatedAt) : new Date().toISOString(),
                }))
              ).map((row) => encryptTableRow('day_book_entries', row, userId));
              if (mappedDayBook.length > 0) {
                await tx
                  .insert(dayBookEntries)
                  .values(mappedDayBook as any)
                  .onConflictDoNothing();
              }
            }
          }

          // 16. TDS BOOKING PAYMENTS (only when dirty)
          if (shouldSync('tdsBookingPayments') && Array.isArray(body.tdsBookingPayments)) {
            await tx.delete(tdsBookingPayments).where(eq(tdsBookingPayments.userId, userId));
            if (body.tdsBookingPayments.length > 0) {
              const mappedTds = deduplicateById(
                body.tdsBookingPayments.map((rec: any, idx: number) => ({
                  id: ensureUserScopedId(rec.id, 'tds', idx),
                  userId,
                  tdsRecordNumber: String(rec.tdsRecordNumber || `TDS-${idx + 1}`),
                  taxPeriod: String(rec.taxPeriod || ''),
                  natureOfPayment: String(rec.natureOfPayment || 'Lainnya'),
                  payeeName: String(rec.payeeName || ''),
                  payeePan: rec.payeePan ? String(rec.payeePan) : null,
                  transactionReference: rec.transactionReference
                    ? String(rec.transactionReference)
                    : null,
                  linkedTransactionId: rec.linkedTransactionId
                    ? ensureUserScopedId(rec.linkedTransactionId, 'tx', 0)
                    : null,
                  paymentDate: String(rec.paymentDate || new Date().toISOString().split('T')[0]),
                  grossPaymentBase: safeNumberString(rec.grossPaymentBase, '0'),
                  tdsRatePct: safeNumberString(rec.tdsRatePct, '0'),
                  tdsDeducted: safeNumberString(rec.tdsDeducted, '0'),
                  deductedOn: rec.deductedOn ? String(rec.deductedOn) : null,
                  tdsPayableLedger: String(rec.tdsPayableLedger || 'Utang Pajak / PPh'),
                  depositDate: rec.depositDate ? String(rec.depositDate) : null,
                  challanBankReference: rec.challanBankReference
                    ? String(rec.challanBankReference)
                    : null,
                  amountDeposited: safeNumberString(rec.amountDeposited, '0'),
                  returnFiledDate: rec.returnFiledDate ? String(rec.returnFiledDate) : null,
                  returnReference: rec.returnReference ? String(rec.returnReference) : null,
                  ledgerReconciliation: String(rec.ledgerReconciliation || 'Pending'),
                  varianceAmount: safeNumberString(rec.varianceAmount, '0'),
                  reconciliationFrequency: String(rec.reconciliationFrequency || 'Monthly'),
                  preparedBy: rec.preparedBy ? String(rec.preparedBy) : null,
                  reviewedBy: rec.reviewedBy ? String(rec.reviewedBy) : null,
                  status: String(rec.status || 'Not started'),
                  notes: rec.notes ? String(rec.notes) : null,
                  updatedAt: rec.updatedAt ? String(rec.updatedAt) : new Date().toISOString(),
                }))
              ).map((row) => encryptTableRow('tds_booking_payments', row, userId));
              if (mappedTds.length > 0) {
                await tx
                  .insert(tdsBookingPayments)
                  .values(mappedTds as any)
                  .onConflictDoNothing();
              }
            }
          }

          // 17. PARTY LEDGER RECONCILIATIONS (only when dirty)
          if (shouldSync('partyReconciliations') && Array.isArray(body.partyReconciliations)) {
            await tx
              .delete(partyLedgerReconciliations)
              .where(eq(partyLedgerReconciliations.userId, userId));
            if (body.partyReconciliations.length > 0) {
              const mappedPartyRecon = deduplicateById(
                body.partyReconciliations.map((rec: any, idx: number) => ({
                  id: ensureUserScopedId(rec.id, 'plr', idx),
                  userId,
                  reconciliationNumber: String(rec.reconciliationNumber || `PLR-${idx + 1}`),
                  periodStart: String(rec.periodStart || new Date().toISOString().split('T')[0]),
                  periodEnd: String(rec.periodEnd || new Date().toISOString().split('T')[0]),
                  partyType: String(rec.partyType || 'Bank'),
                  partyName: String(rec.partyName || 'Tanpa Nama Pihak'),
                  partyPanVat: rec.partyPanVat ? String(rec.partyPanVat) : null,
                  ledgerBalance: safeNumberString(rec.ledgerBalance, '0'),
                  statementBalance: safeNumberString(rec.statementBalance, '0'),
                  difference: safeNumberString(rec.difference, '0'),
                  missingInvoices: rec.missingInvoices ? String(rec.missingInvoices) : null,
                  missingReceiptsPayments: rec.missingReceiptsPayments
                    ? String(rec.missingReceiptsPayments)
                    : null,
                  duplicateEntries: rec.duplicateEntries ? String(rec.duplicateEntries) : null,
                  creditDebitNotes: rec.creditDebitNotes ? String(rec.creditDebitNotes) : null,
                  unadjustedAdvances: rec.unadjustedAdvances
                    ? String(rec.unadjustedAdvances)
                    : null,
                  confirmationSent: String(rec.confirmationSent || 'No'),
                  confirmationDate: rec.confirmationDate ? String(rec.confirmationDate) : null,
                  confirmationStatus: String(rec.confirmationStatus || 'Not Sent'),
                  differenceReason: rec.differenceReason ? String(rec.differenceReason) : null,
                  adjustmentRequired: String(rec.adjustmentRequired || 'No'),
                  adjustmentEntry: rec.adjustmentEntry ? String(rec.adjustmentEntry) : null,
                  adjustmentDate: rec.adjustmentDate ? String(rec.adjustmentDate) : null,
                  adjustedBy: rec.adjustedBy ? String(rec.adjustedBy) : null,
                  reconciliationFrequency: String(rec.reconciliationFrequency || 'Monthly'),
                  reviewedBy: rec.reviewedBy ? String(rec.reviewedBy) : null,
                  status: String(rec.status || 'Not started'),
                  notes: rec.notes ? String(rec.notes) : null,
                  updatedAt: rec.updatedAt ? String(rec.updatedAt) : new Date().toISOString(),
                }))
              ).map((row) => encryptTableRow('party_ledger_reconciliations', row, userId));
              if (mappedPartyRecon.length > 0) {
                await tx
                  .insert(partyLedgerReconciliations)
                  .values(mappedPartyRecon as any)
                  .onConflictDoNothing();
              }
            }
          }

          // 18. PETTY CASH ENTRIES (only when dirty)
          if (shouldSync('pettyCashEntries') && Array.isArray(body.pettyCashEntries)) {
            await tx.delete(pettyCashEntries).where(eq(pettyCashEntries.userId, userId));
            if (body.pettyCashEntries.length > 0) {
              const mappedPettyCash = deduplicateById(
                body.pettyCashEntries.map((entry: any, idx: number) => ({
                  id: ensureUserScopedId(entry.id, 'pc', idx),
                  userId,
                  entryNumber: String(entry.entryNumber || `PC-${idx + 1}`),
                  entryDate: String(entry.entryDate || new Date().toISOString().split('T')[0]),
                  entryType: String(entry.entryType || 'Payment'),
                  payee: String(entry.payee || ''),
                  purpose: String(entry.purpose || ''),
                  cashOut: safeNumberString(entry.cashOut, '0'),
                  cashIn: safeNumberString(entry.cashIn, '0'),
                  runningCashBalance: safeNumberString(entry.runningCashBalance, '0'),
                  cashLimit: safeNumberString(entry.cashLimit, '0'),
                  withinLimit: String(entry.withinLimit || 'Yes'),
                  custodian: String(entry.custodian || ''),
                  supportingDocument: entry.supportingDocument
                    ? String(entry.supportingDocument)
                    : null,
                  documentReference: entry.documentReference
                    ? String(entry.documentReference)
                    : null,
                  voucherNumber: entry.voucherNumber ? String(entry.voucherNumber) : null,
                  approvedBy: entry.approvedBy ? String(entry.approvedBy) : null,
                  physicalCountDate: entry.physicalCountDate
                    ? String(entry.physicalCountDate)
                    : null,
                  physicalCount:
                    entry.physicalCount === null ||
                    entry.physicalCount === undefined ||
                    entry.physicalCount === ''
                      ? null
                      : safeNumberString(entry.physicalCount, '0'),
                  countVariance:
                    entry.countVariance === null ||
                    entry.countVariance === undefined ||
                    entry.countVariance === ''
                      ? null
                      : safeNumberString(entry.countVariance, '0'),
                  varianceStatus: String(entry.varianceStatus || 'Not counted'),
                  investigationNotes: entry.investigationNotes
                    ? String(entry.investigationNotes)
                    : null,
                  ledgerAccount: String(entry.ledgerAccount || '1110 - Kas Kecil'),
                  entryVerified: String(entry.entryVerified || 'No'),
                  notes: entry.notes ? String(entry.notes) : null,
                  updatedAt: entry.updatedAt ? String(entry.updatedAt) : new Date().toISOString(),
                }))
              ).map((row) => encryptTableRow('petty_cash_entries', row, userId));
              if (mappedPettyCash.length > 0) {
                await tx
                  .insert(pettyCashEntries)
                  .values(mappedPettyCash as any)
                  .onConflictDoNothing();
              }
            }
          }

          // 19. USER MASTER CONFIGS & ATOMIC REVISION BUMP
          if (shouldSync('masterConfig')) {
            const scopedInvestmentGoals = Array.isArray(body.investmentGoals)
              ? body.investmentGoals.map((g: any) => ({
                  ...g,
                  linkedAssetId: g?.linkedAssetId
                    ? ensureUserScopedId(g.linkedAssetId, 'inv', 0)
                    : undefined,
                }))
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
