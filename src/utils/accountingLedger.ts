import { getAccountCoaMapping, AccountCOA, DEFAULT_COA_LIST } from '../coaUtils';
import { CategoryNode, DEFAULT_CATEGORY_HIERARCHY } from '../categoryHierarchy';
import { Account, Debt, InvestmentAsset, JournalEntry, JournalLine, Transaction } from '../types';
import { DEFAULT_KPR_COA_MAPPING, resolveTransactionCoaCodes } from './kprPresets';
import { getInvestmentEffectiveMarketValue } from './goldPricing';
import {
  isCreditAccount,
  isKprDebtRecord,
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  parseLocalDate,
  toLocalYYYYMMDD,
} from './accountingEngine';

export interface JournalLedger {
  entries: JournalEntry[];
  lines: JournalLine[];
}

export interface CoaLedgerBalance {
  coaCode: string;
  debitTotal: number;
  creditTotal: number;
  balance: number;
}

export interface AdjustmentAccrualWindow {
  effectiveStartDate: string;
  durationDays: number;
  previousAdjustmentDate: string | null;
}

export const TRANSFER_CLEARING_CODE = '1190';
const LIABILITY_CODE = '2300';
const OPENING_EQUITY_CODE = '3100';
export const INVESTMENT_MTM_ASSET_CODE = '1580';
export const INVESTMENT_OCI_EQUITY_CODE = '3300';
const INVESTMENT_FEE_EXPENSE_CODE = '5910';

const getAmount = (value: unknown): number => {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.abs(amount) : 0;
};

const getAccountCode = (accountId: string | undefined, accounts: Account[], coaList: AccountCOA[]): string => {
  const account = accounts.find((item) => item.id === accountId);
  return account ? getAccountCoaMapping(account, coaList).code : '1200';
};

const makeEntry = (
  id: string,
  date: string,
  description: string,
  debitCode: string,
  creditCode: string,
  amount: number,
  sourceType: JournalEntry['sourceType'],
  transactionId?: string,
  evidenceReference?: string,
  evidenceConfirmedAt?: string,
  reconciliationActualBalance?: number
): JournalLedger => ({
  entries: [{
    id,
    date,
    description,
    transactionId,
    sourceType,
    evidenceReference,
    evidenceConfirmedAt,
    reconciliationActualBalance,
  }],
  lines: [
    { id: `${id}-debit`, journalEntryId: id, lineNumber: 1, coaCode: debitCode, debit: amount, credit: 0, transactionId },
    { id: `${id}-credit`, journalEntryId: id, lineNumber: 2, coaCode: creditCode, debit: 0, credit: amount, transactionId },
  ],
});

const combineLedgers = (ledgers: JournalLedger[]): JournalLedger => ({
  entries: ledgers.flatMap((ledger) => ledger.entries),
  lines: ledgers.flatMap((ledger) => ledger.lines),
});

export function buildTransactionJournal(
  transaction: Transaction,
  accounts: Account[],
  coaList: AccountCOA[] = DEFAULT_COA_LIST,
  masterCategories: CategoryNode[] = DEFAULT_CATEGORY_HIERARCHY
): JournalLedger {
  const amount = getAmount(transaction.amount);
  const sourceCode = getAccountCode(transaction.accountId, accounts, coaList);
  const transactionId = transaction.id;
  const date = transaction.date;
  const description = transaction.description || transaction.category;
  if (
    transaction.adjustmentType === 'reconciliation' &&
    (!transaction.reconciliationEvidenceReference?.trim() || !transaction.reconciliationEvidenceConfirmedAt?.trim())
  ) {
    return { entries: [], lines: [] };
  }

  if (transaction.linkedDebtAction === 'create') {
    const liabilityCode = transaction.coaCreditCode ||
      (/kpr|properti/i.test(transaction.category) ? '2310' : LIABILITY_CODE);
    const isCashDisbursement = transaction.debtDisbursementMode !== 'direct_asset' &&
      transaction.debtDisbursementMode !== 'direct_expense';
    const debitCode = isCashDisbursement
      ? sourceCode
      : transaction.debtDisbursementCoaCode || (transaction.debtDisbursementMode === 'direct_asset' ? '1610' : '5900');
    return makeEntry(
      `journal-${transactionId}`,
      date,
      description,
      debitCode,
      liabilityCode,
      amount,
      'transaction',
      transactionId
    );
  }

  if (transaction.linkedDebtAction === 'pay' && transaction.linkedDebtId?.startsWith('acc-debt-')) {
    const liabilityAccountId = transaction.linkedDebtId.slice('acc-debt-'.length);
    const liabilityCode = getAccountCode(liabilityAccountId, accounts, coaList);
    return makeEntry(
      `journal-${transactionId}`,
      date,
      description,
      liabilityCode,
      sourceCode,
      amount,
      'transaction',
      transactionId
    );
  }

  if (transaction.linkedDebtAction === 'pay' && transaction.linkedKprBreakdown) {
    const { principalPart: principal, interestPart: interest } =
      normalizeDebtPaymentBreakdown(amount, transaction.linkedKprBreakdown);
    const entries: JournalLedger[] = [];
    if (principal > 0) {
      entries.push(makeEntry(
        `journal-${transactionId}-principal`,
        date,
        `${description} — pokok`,
        transaction.linkedKprBreakdown.principalCoaCode || transaction.coaDebitCode || LIABILITY_CODE,
        sourceCode,
        principal,
        'transaction',
        transactionId
      ));
    }
    if (interest > 0) {
      entries.push(makeEntry(
        `journal-${transactionId}-interest`,
        date,
        `${description} — bunga`,
        transaction.linkedKprBreakdown.interestCoaCode || '5810',
        sourceCode,
        interest,
        'transaction',
        transactionId
      ));
    }
    if (entries.length > 0) return combineLedgers(entries);
  }

  if (transaction.linkedDebtAction === 'pay' && transaction.linkedDebtId) {
    const liabilityCode = transaction.coaDebitCode ||
      (/kpr|properti/i.test(transaction.category) ? '2310' : LIABILITY_CODE);
    return makeEntry(
      `journal-${transactionId}`,
      date,
      description,
      liabilityCode,
      transaction.coaCreditCode || sourceCode,
      amount,
      'transaction',
      transactionId
    );
  }

  const catLower = (transaction.category || '').trim().toLowerCase();
  const isTransferCategory =
    catLower === 'mutasi keluar' || catLower === 'mutasi masuk' || catLower === 'transfer antar akun';

  if (transaction.linkedAccountId) {
    const linkedCode = getAccountCode(transaction.linkedAccountId, accounts, coaList);
    const isTransferOut = catLower === 'mutasi keluar' || transaction.type === 'expense';
    return makeEntry(
      `journal-${transactionId}`,
      date,
      description,
      isTransferOut ? linkedCode : sourceCode,
      isTransferOut ? sourceCode : linkedCode,
      amount,
      'transaction',
      transactionId
    );
  }

  if (isTransferCategory) {
    const isTransferOut = catLower === 'mutasi keluar' || transaction.type === 'expense';
    return makeEntry(
      `journal-${transactionId}`,
      date,
      description,
      isTransferOut ? TRANSFER_CLEARING_CODE : sourceCode,
      isTransferOut ? sourceCode : TRANSFER_CLEARING_CODE,
      amount,
      'transaction',
      transactionId
    );
  }

  let debitCode: string;
  let creditCode: string;
  if (
    transaction.linkedFixedAssetAction === 'buy' ||
    catLower === 'uang muka (dp) kpr' ||
    catLower === 'perolehan properti & kpr' ||
    catLower === 'dp kpr'
  ) {
    debitCode =
      transaction.coaDebitCode ||
      (catLower.includes('kpr') || catLower.includes('properti') ? '1600' : '1610');
    creditCode = sourceCode;
  } else if (transaction.linkedInvestmentAction === 'sell' || catLower === 'penjualan investasi') {
    if (transaction.investmentCostBasis !== undefined) {
      const costBasis = getAmount(transaction.investmentCostBasis);
      const netProceeds = amount;
      const feeOrTax = getAmount(transaction.investmentFeeOrTax);
      const grossProceeds = netProceeds + feeOrTax;
      const assetCode = transaction.coaCreditCode || '1500';
      const gain = Math.max(0, grossProceeds - costBasis);
      const loss = Math.max(0, costBasis - grossProceeds);
      const id = `journal-${transactionId}`;
      const lines: JournalLine[] = [
        { id: `${id}-cash`, journalEntryId: id, lineNumber: 1, coaCode: sourceCode, debit: netProceeds, credit: 0, transactionId },
      ];
      if (feeOrTax > 0) {
        lines.push({
          id: `${id}-fee`,
          journalEntryId: id,
          lineNumber: lines.length + 1,
          coaCode: INVESTMENT_FEE_EXPENSE_CODE,
          debit: feeOrTax,
          credit: 0,
          transactionId,
        });
      }
      if (costBasis > 0) {
        lines.push({
          id: `${id}-asset`,
          journalEntryId: id,
          lineNumber: lines.length + 1,
          coaCode: assetCode,
          debit: 0,
          credit: costBasis,
          transactionId,
        });
      }
      if (gain > 0) {
        lines.push({ id: `${id}-gain`, journalEntryId: id, lineNumber: lines.length + 1, coaCode: '4320', debit: 0, credit: gain, transactionId });
      } else if (loss > 0) {
        lines.push({ id: `${id}-loss`, journalEntryId: id, lineNumber: lines.length + 1, coaCode: '5970', debit: loss, credit: 0, transactionId });
      }
      return {
        entries: [{ id, date, description, transactionId, sourceType: 'transaction' }],
        lines,
      };
    }
    const feeOrTaxNoBasis = getAmount(transaction.investmentFeeOrTax);
    if (feeOrTaxNoBasis > 0) {
      const id = `journal-${transactionId}`;
      const assetCode = transaction.coaCreditCode || '1500';
      return {
        entries: [{ id, date, description, transactionId, sourceType: 'transaction' }],
        lines: [
          { id: `${id}-cash`, journalEntryId: id, lineNumber: 1, coaCode: sourceCode, debit: amount, credit: 0, transactionId },
          { id: `${id}-fee`, journalEntryId: id, lineNumber: 2, coaCode: INVESTMENT_FEE_EXPENSE_CODE, debit: feeOrTaxNoBasis, credit: 0, transactionId },
          { id: `${id}-asset`, journalEntryId: id, lineNumber: 3, coaCode: assetCode, debit: 0, credit: amount + feeOrTaxNoBasis, transactionId },
        ],
      };
    }
    debitCode = sourceCode;
    creditCode = transaction.coaCreditCode || '1500';
  } else if (transaction.linkedInvestmentAction === 'buy' || transaction.type === 'investment') {
    debitCode = transaction.coaDebitCode || '1500';
    creditCode = sourceCode;
  } else if (catLower === 'tabungan darurat' || transaction.type === 'saving') {
    debitCode = transaction.coaDebitCode || '1400';
    creditCode = sourceCode;
  } else if (catLower === 'pencairan dana darurat' || catLower === 'penarikan dana darurat') {
    debitCode = sourceCode;
    creditCode = transaction.coaCreditCode || '1400';
  } else if (catLower === 'modal awal keuangan' || catLower === 'modal awal') {
    debitCode = sourceCode;
    creditCode = transaction.coaCreditCode || '3100';
  } else if (transaction.type === 'expense' && transaction.isReimbursable) {
    // Reimbursable / Talangan outlay creates a receivable (1150) rather than an operating expense
    debitCode = transaction.coaDebitCode || '1150';
    creditCode = transaction.coaCreditCode || sourceCode;
  } else if (
    transaction.type === 'income' &&
    transaction.receiptType &&
    transaction.receiptType !== 'operating_income'
  ) {
    // AC6 (SOP Trap #1): Non-income cash receipts credit Balance Sheet accounts, not 4xxx Revenue
    debitCode = transaction.coaDebitCode || sourceCode;
    if (transaction.receiptType === 'receivable_collection') {
      creditCode = transaction.coaCreditCode || '1150';
    } else if (transaction.receiptType === 'customer_advance') {
      creditCode = transaction.coaCreditCode || '2190';
    } else if (transaction.receiptType === 'loan_proceeds') {
      creditCode = transaction.coaCreditCode || '2300';
    } else {
      creditCode = transaction.coaCreditCode || '3100';
    }
  } else if (transaction.coaDebitCode && transaction.coaCreditCode) {
    debitCode = transaction.coaDebitCode;
    creditCode = transaction.coaCreditCode;
  } else {
    const resolved = resolveTransactionCoaCodes(
      transaction,
      accounts,
      coaList,
      DEFAULT_KPR_COA_MAPPING,
      masterCategories
    );
    debitCode = resolved.debitCode;
    creditCode = resolved.creditCode;
  }

  return makeEntry(
    `journal-${transactionId}`,
    date,
    description,
    debitCode,
    creditCode,
    amount,
    transaction.isAdjustment ? 'adjustment' : 'transaction',
    transactionId,
    transaction.reconciliationEvidenceReference,
    transaction.reconciliationEvidenceConfirmedAt,
    transaction.reconciliationActualBalance
  );
}

export function buildJournalLedger(
  transactions: Transaction[],
  accounts: Account[],
  coaList: AccountCOA[] = DEFAULT_COA_LIST,
  debts: Debt[] = [],
  masterCategories: CategoryNode[] = DEFAULT_CATEGORY_HIERARCHY,
  investments: InvestmentAsset[] = []
): JournalLedger {
  const safeTransactions = transactions || [];

  // Deduplicate paired transfer legs when both legs carry linkedAccountId so a transfer
  // between two accounts posts exactly one balanced Dr. Dest / Cr. Source journal entry.
  const skippedPairedTransferInIds = new Set<string>();
  safeTransactions.forEach((outTx) => {
    const catLower = (outTx.category || '').trim().toLowerCase();
    if (catLower !== 'mutasi keluar' || !outTx.linkedAccountId) return;
    const outAmt = getAmount(outTx.amount);
    const matchedIn = safeTransactions.find(
      (inTx) =>
        inTx.id !== outTx.id &&
        !skippedPairedTransferInIds.has(inTx.id) &&
        (inTx.category || '').trim().toLowerCase() === 'mutasi masuk' &&
        inTx.accountId === outTx.linkedAccountId &&
        inTx.linkedAccountId === outTx.accountId &&
        inTx.date === outTx.date &&
        Math.abs(getAmount(inTx.amount) - outAmt) < 0.005
    );
    if (matchedIn) {
      skippedPairedTransferInIds.add(matchedIn.id);
    }
  });

  const transactionLedgers = safeTransactions
    .filter((tx) => !skippedPairedTransferInIds.has(tx.id))
    .map((transaction) =>
      buildTransactionJournal(transaction, accounts, coaList, masterCategories)
    );
  const openingLedgers = (accounts || []).flatMap((account) => {
    const creditAccount = isCreditAccount(account);
    const openingAmount = creditAccount
      ? getAmount(account.initialDebt)
      : getAmount(account.startingBalance);
    if (openingAmount === 0) return [];
    const accountCode = getAccountCode(account.id, accounts, coaList);
    const id = account.openingBalanceEntryId || `opening-${account.id}`;
    const ledger = creditAccount
      ? makeEntry(id, account.openingDate || '', `Saldo awal kewajiban — ${account.name}`, OPENING_EQUITY_CODE, accountCode, openingAmount, 'opening_balance')
      : makeEntry(id, account.openingDate || '', `Saldo awal — ${account.name}`, accountCode, OPENING_EQUITY_CODE, openingAmount, 'opening_balance');
    return [ledger];
  });

  const openingDebtLedgers = (debts || []).flatMap((debt) => {
    const cleanNameLower = (debt.name || '').trim().toLowerCase();
    const hasCreateTx = safeTransactions.some(
      (tx) =>
        tx.linkedDebtAction === 'create' &&
        (tx.linkedDebtId === debt.id ||
          (!tx.linkedDebtId && cleanNameLower && (tx.description || '').toLowerCase().includes(cleanNameLower)))
    );
    if (hasCreateTx) return [];

    const paidPrincipalFromTxs = safeTransactions.reduce((sum, tx) => {
      if (tx.linkedDebtAction !== 'pay' || tx.linkedDebtId !== debt.id) return sum;
      if (tx.linkedKprBreakdown) {
        return sum + normalizeDebtPaymentBreakdown(tx.amount, tx.linkedKprBreakdown).principalPart;
      }
      return sum + getAmount(tx.amount);
    }, 0);

    const accruedInterestFromAdjustments = safeTransactions.reduce((sum, tx) => {
      if (
        tx.isAdjustment &&
        tx.adjustmentType === 'debt_interest_accrual' &&
        tx.linkedDebtId === debt.id
      ) {
        return sum + getAmount(tx.amount);
      }
      return sum;
    }, 0);

    const openingDebtPrincipal = Math.max(
      0,
      getAmount(debt.balance) + paidPrincipalFromTxs - accruedInterestFromAdjustments
    );
    if (openingDebtPrincipal <= 0) return [];

    const isKpr = isKprDebtRecord(debt);
    const liabilityCode = isKpr
      ? debt.kprCoaSnapshot?.principalLiabilityCode || '2310'
      : LIABILITY_CODE;
    const debitCode = isKpr
      ? debt.kprCoaSnapshot?.propertyAssetCode || '1600'
      : OPENING_EQUITY_CODE;
    const entryLabel = isKpr
      ? `Saldo awal kewajiban KPR — ${debt.name}`
      : `Saldo awal kewajiban pinjaman — ${debt.name}`;

    return [
      makeEntry(
        `opening-debt-${debt.id}`,
        debt.startDate || '',
        entryLabel,
        debitCode,
        liabilityCode,
        openingDebtPrincipal,
        'opening_balance'
      ),
    ];
  });

  // Personal Investment Opening Cost Basis (Dr 1500 / Cr 3100) + Mark-to-Market Fair Value (1580 <-> 3300 OCI)
  // Ensures Balance Sheet (COA 1500 + 1580 + 1590) reconciles 100% with Portfolio Market Value & Dashboard Net Worth
  // while keeping P&L (4xxx/5xxx) strictly pure realized income/expense.
  const allInvNamesLower = (investments || [])
    .map((item) => ({ id: item.id, nameLower: (item.name || '').trim().toLowerCase() }))
    .filter((item) => Boolean(item.nameLower))
    .sort((a, b) => b.nameLower.length - a.nameLower.length);

  const investmentLedgers = (investments || []).flatMap((inv) => {
    if (!inv) return [];
    const entries: JournalLedger[] = [];
    const nameLower = (inv.name || '').trim().toLowerCase();

    const matchesInvestment = (tx: Transaction): boolean => {
      if (tx.linkedInvestmentId) return tx.linkedInvestmentId === inv.id;
      if (!nameLower) return false;
      const descLower = (tx.description || '').toLowerCase();
      if (!descLower.includes(nameLower)) return false;
      // Prevent substring collision (e.g. "Emas" matching "Beli Emas Antam" when "Emas Antam" exists)
      const bestMatch = allInvNamesLower.find((cand) => descLower.includes(cand.nameLower));
      return bestMatch?.id === inv.id;
    };

    let buyCostFromTxs = 0;
    let sellCostFromTxs = 0;
    let legacyDep1590Net = 0;

    safeTransactions.forEach((tx) => {
      if (!matchesInvestment(tx)) return;
      const amt = getAmount(tx.amount);
      if (tx.isAdjustment) {
        if (tx.adjustmentType === 'investment_depreciation') {
          legacyDep1590Net += amt;
        } else if (tx.adjustmentType === 'reversal') {
          if (tx.coaDebitCode === '1590') legacyDep1590Net -= amt;
          else if (tx.coaCreditCode === '1590') legacyDep1590Net += amt;
        }
        return;
      }
      const txCatLower = (tx.category || '').trim().toLowerCase();
      if (tx.linkedInvestmentAction === 'sell' || txCatLower === 'penjualan investasi') {
        // Legacy sell without investmentCostBasis: cap cost credit at buyCostFromTxs so gain does not fabricate opening-inv
        const sellBasis =
          tx.investmentCostBasis !== undefined
            ? getAmount(tx.investmentCostBasis)
            : Math.min(amt, Math.max(0, buyCostFromTxs - sellCostFromTxs));
        sellCostFromTxs += sellBasis;
      } else if (tx.linkedInvestmentAction === 'buy' || tx.type === 'investment') {
        buyCostFromTxs += amt;
      }
    });

    const currentCostBasis =
      inv.initialCapital !== undefined ? getAmount(inv.initialCapital) : getAmount(inv.balance);
    const netCostFromTxs = buyCostFromTxs - sellCostFromTxs;
    const openingCostBasis = Math.round((currentCostBasis - netCostFromTxs) * 100) / 100;

    if (openingCostBasis > 0.005) {
      entries.push(
        makeEntry(
          `opening-inv-${inv.id}`,
          inv.dateAdded || '',
          `Saldo awal investasi — ${inv.name}`,
          '1500',
          OPENING_EQUITY_CODE,
          openingCostBasis,
          'opening_balance'
        )
      );
    }

    const glCarryingBeforeMtm =
      netCostFromTxs + Math.max(0, openingCostBasis) - legacyDep1590Net;
    const targetMarketValue = getAmount(getInvestmentEffectiveMarketValue(inv));
    const fairValueDelta = Math.round((targetMarketValue - glCarryingBeforeMtm) * 100) / 100;

    if (fairValueDelta > 0.005) {
      entries.push(
        makeEntry(
          `mtm-inv-${inv.id}`,
          '',
          `Penyesuaian nilai pasar (MTM) — ${inv.name}`,
          INVESTMENT_MTM_ASSET_CODE,
          INVESTMENT_OCI_EQUITY_CODE,
          fairValueDelta,
          'adjustment'
        )
      );
    } else if (fairValueDelta < -0.005) {
      entries.push(
        makeEntry(
          `mtm-inv-${inv.id}`,
          '',
          `Penyesuaian nilai pasar (MTM) — ${inv.name}`,
          INVESTMENT_OCI_EQUITY_CODE,
          INVESTMENT_MTM_ASSET_CODE,
          Math.abs(fairValueDelta),
          'adjustment'
        )
      );
    }

    return entries;
  });

  return combineLedgers([
    ...openingLedgers,
    ...openingDebtLedgers,
    ...investmentLedgers,
    ...transactionLedgers,
  ]);
}

export function calculateCoaLedgerBalances(lines: JournalLine[], coaList: AccountCOA[] = DEFAULT_COA_LIST): CoaLedgerBalance[] {
  const totals = new Map<string, { debitTotal: number; creditTotal: number }>();
  (lines || []).forEach((line) => {
    const total = totals.get(line.coaCode) || { debitTotal: 0, creditTotal: 0 };
    total.debitTotal += getAmount(line.debit);
    total.creditTotal += getAmount(line.credit);
    totals.set(line.coaCode, total);
  });
  return Array.from(totals, ([coaCode, total]) => {
    const coa = coaList.find((item) => item.code === coaCode);
    const balance = coa?.normalBalance === 'Kredit'
      ? total.creditTotal - total.debitTotal
      : total.debitTotal - total.creditTotal;
    return { coaCode, ...total, balance };
  });
}

export function areJournalLinesBalanced(lines: JournalLine[], tolerance = 0.005): boolean {
  const totalsByEntry = new Map<string, { debit: number; credit: number }>();
  (lines || []).forEach((line) => {
    const totals = totalsByEntry.get(line.journalEntryId) || { debit: 0, credit: 0 };
    totals.debit += getAmount(line.debit);
    totals.credit += getAmount(line.credit);
    totalsByEntry.set(line.journalEntryId, totals);
  });
  return Array.from(totalsByEntry.values()).every(
    ({ debit, credit }) => Math.abs(debit - credit) <= tolerance
  );
}

export function computeAdjustmentAccrualWindow(params: {
  assetStartDate?: string;
  cutoffDate: string;
  periodKey: string;
  previousPostedDates: string[];
}): AdjustmentAccrualWindow {
  const { assetStartDate, cutoffDate, periodKey, previousPostedDates } = params;
  const cutoffObj = parseLocalDate(cutoffDate);
  const monthStart = periodKey && periodKey.length >= 7 ? `${periodKey.slice(0, 7)}-01` : cutoffDate;

  const priorDates = (previousPostedDates || [])
    .filter((d) => Boolean(d) && d < cutoffDate && d.slice(0, 7) !== periodKey)
    .sort();
  const previousAdjustmentDate = priorDates.length > 0 ? priorDates[priorDates.length - 1] : null;

  let effectiveStartDate = monthStart;
  if (previousAdjustmentDate) {
    const prevObj = parseLocalDate(previousAdjustmentDate);
    if (prevObj) {
      prevObj.setDate(prevObj.getDate() + 1);
      const nextDayStr = toLocalYYYYMMDD(prevObj);
      effectiveStartDate = assetStartDate && assetStartDate > nextDayStr ? assetStartDate : nextDayStr;
    }
  } else if (assetStartDate && assetStartDate > monthStart) {
    effectiveStartDate = assetStartDate;
  }

  const startObj = parseLocalDate(effectiveStartDate);
  if (!startObj || !cutoffObj || startObj.getTime() > cutoffObj.getTime()) {
    return {
      effectiveStartDate,
      durationDays: 0,
      previousAdjustmentDate,
    };
  }

  const durationDays = Math.max(
    1,
    Math.floor((cutoffObj.getTime() - startObj.getTime()) / (1000 * 60 * 60 * 24)) + 1
  );

  return {
    effectiveStartDate,
    durationDays,
    previousAdjustmentDate,
  };
}

export function reconcileCreditAccountBalances(
  account: Account,
  lines: JournalLine[],
  transactions?: Transaction[]
): {
  startingBalance: number;
  initialDebt: number;
  usedLimit: number;
  ledgerLiability: number;
  coaControlLiability: number;
} {
  const accountCode = account.coaCode || getAccountCoaMapping(account).code;
  const coaControlLiability =
    calculateCoaLedgerBalances(lines).find((balance) => balance.coaCode === accountCode)?.balance || 0;

  let ledgerLiability = coaControlLiability;
  if (Array.isArray(transactions)) {
    const openingEntryId = account.openingBalanceEntryId || `opening-${account.id}`;
    const accountTxIds = new Set(
      transactions
        .filter(
          (tx) =>
            tx.accountId === account.id ||
            tx.linkedAccountId === account.id ||
            (tx.linkedDebtAction === 'pay' && tx.linkedDebtId === `acc-debt-${account.id}`)
        )
        .map((tx) => tx.id)
    );

    const subLedgerLines = (lines || []).filter(
      (line) =>
        line.coaCode === accountCode &&
        (line.journalEntryId === openingEntryId ||
          (Boolean(line.transactionId) && accountTxIds.has(line.transactionId!)))
    );

    ledgerLiability = subLedgerLines.reduce(
      (sum, line) => sum + getAmount(line.credit) - getAmount(line.debit),
      0
    );
  }

  return {
    startingBalance: normalizeAbsAmount(account.startingBalance),
    initialDebt: normalizeAbsAmount(account.initialDebt),
    usedLimit: normalizeAbsAmount(account.usedLimit),
    ledgerLiability,
    coaControlLiability,
  };
}
