import { and, eq, gte, inArray, notInArray, sql } from 'drizzle-orm';
import {
  accounts,
  budgets,
  debtPayments,
  debts,
  fixedAssets,
  investmentPriceHistory,
  investments,
  transactions,
} from '../db/schema';
import { encryptTableRow } from './fieldEncryption';
import { safeNullableInt, safeNullableNumberString, safeNumberString } from './schemaMigration';
import { asRecordArray } from './payloadValidators';
import {
  deduplicateById,
  resolveSyncTransactionAccountId,
  SYNC_BATCH_SIZE,
  type SyncTxClient,
  type UnknownRecord,
  type UserScopedIdResolver,
} from './syncPayloadUtils';

export interface SyncAccountScopeResult {
  validAccountIds: Set<string>;
  fallbackAccountId?: string;
}

export async function syncAccountsDomain(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<SyncAccountScopeResult> {
  const { tx, userId, body, ensureUserScopedId } = params;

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
        openingBalanceEntryId: a.openingBalanceEntryId ? String(a.openingBalanceEntryId) : null,
        dueDay: safeNullableInt(a.dueDay),
        interestRate: safeNullableNumberString(a.interestRate),
        minPayment: safeNullableNumberString(a.minPayment),
        coaCode: a.coaCode ? String(a.coaCode) : null,
        entityId: 'personal',
      },
      userId
    )
  );

  const uniqueAccounts = deduplicateById(mappedAccounts as Array<typeof accounts.$inferInsert>);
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

  return {
    validAccountIds: new Set(incomingAccIds),
    fallbackAccountId: incomingAccIds[0],
  };
}

export async function syncTransactionsDomain(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  validAccountIds: ReadonlySet<string>;
  fallbackAccountId?: string;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<void> {
  const { tx, userId, body, validAccountIds, fallbackAccountId, ensureUserScopedId } = params;
  if (!Array.isArray(body.transactions)) return;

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
        typeof t.categoryId === 'string' && t.categoryId.trim() ? t.categoryId.trim() : null,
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
      linkedInvestmentAction: t.linkedInvestmentAction ? String(t.linkedInvestmentAction) : null,
      investmentCostBasis: safeNullableNumberString(t.investmentCostBasis),
      investmentFeeOrTax: safeNullableNumberString(t.investmentFeeOrTax),
      investmentTaxTreatment: t.investmentTaxTreatment ? String(t.investmentTaxTreatment) : null,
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
      linkedFixedAssetAction: t.linkedFixedAssetAction ? String(t.linkedFixedAssetAction) : null,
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
      debtDisbursementMode: t.debtDisbursementMode ? String(t.debtDisbursementMode) : null,
      debtDisbursementCoaCode: t.debtDisbursementCoaCode ? String(t.debtDisbursementCoaCode) : null,
      entityId: 'personal',
      receiptStorageKey: t.receiptStorageKey ? String(t.receiptStorageKey) : null,
      receiptStorageProvider: t.receiptStorageProvider ? String(t.receiptStorageProvider) : null,
    };
  });

  const uniqueTransactions = deduplicateById(mappedTransactions).map((row) =>
    encryptTableRow('transactions', row, userId)
  );
  const incomingTxIds = uniqueTransactions.map((t) => t.id);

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
        .where(and(eq(transactions.userId, userId), gte(transactions.date, syncWindowSinceDate)));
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
      .where(and(eq(transactions.userId, userId), notInArray(transactions.id, incomingTxIds)));
  }
}

export async function syncBudgetsDomain(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<void> {
  const { tx, userId, body, ensureUserScopedId } = params;
  const mappedBudgets: Array<typeof budgets.$inferInsert> = asRecordArray(body.budgets).map(
    (b, idx) => ({
      id: ensureUserScopedId(
        typeof b.id === 'string' ? b.id : undefined,
        `b_${String(b.category || 'cat')}`,
        idx
      ),
      userId,
      category: String(b.category || 'Umum'),
      categoryId:
        typeof b.categoryId === 'string' && b.categoryId.trim() ? b.categoryId.trim() : null,
      type: String(b.type || 'expense'),
      limitAmount: safeNumberString(b.limitAmount ?? b.limit, '0'),
    })
  );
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

export async function syncDebtsDomain(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<void> {
  const { tx, userId, body, ensureUserScopedId } = params;
  const rawDebts = asRecordArray(body.debts);
  const mappedDebts: Array<typeof debts.$inferInsert> = rawDebts.map((d, idx) => ({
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
  }));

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
    if (validDebtIds.has(parentDebtId) && Array.isArray(rawDebt.paymentHistory)) {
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
      await tx.delete(debtPayments).where(inArray(debtPayments.debtId, incomingDebtIds));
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

export async function syncInvestmentsDomain(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<void> {
  const { tx, userId, body, ensureUserScopedId } = params;
  const rawInvestments = asRecordArray(body.investments);
  const mappedInvestments: Array<typeof investments.$inferInsert> = rawInvestments.map((i, idx) => ({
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

export async function syncFixedAssetsDomain(params: {
  tx: SyncTxClient;
  userId: string;
  body: UnknownRecord;
  ensureUserScopedId: UserScopedIdResolver;
}): Promise<void> {
  const { tx, userId, body, ensureUserScopedId } = params;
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
    linkedDebtId: fa.linkedDebtId ? ensureUserScopedId(String(fa.linkedDebtId), 'debt', 0) : null,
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
