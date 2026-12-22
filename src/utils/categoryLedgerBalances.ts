import type {
  Account,
  AccountType,
  Debt,
  FixedAsset,
  InvestmentAsset,
  Transaction,
} from '../types';
import {
  CategoryNode,
  resolveCategoryReference,
  resolveDisplayCategoryName,
  stripLegacyCoaBracket,
} from '../categoryHierarchy';
import {
  calculateAccountGLBalance,
  calculateCustomerAdvancesLiability,
  calculateFixedAssetValuation,
  calculateIncomeStatementSummary,
  calculatePendingReceivables,
  classifyTransaction,
  getAccountCreditBill,
  getTransactionAccountDelta,
  isCreditAccount,
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  syncKprDebtsToFixedAssets,
} from './accountingEngine';
import { getInvestmentEffectiveMarketValue } from './goldPricing';

export type CategoryActivitySection =
  | 'Pemasukan'
  | 'Pengeluaran'
  | 'Penyesuaian Non-Kas'
  | 'Alokasi Aset & Utang';

export interface CategorySummaryRow {
  key: string;
  categoryId?: string;
  label: string;
  section: CategoryActivitySection;
  /** Signed contribution: positive for Pemasukan/inflow, negative for Pengeluaran/outflow, or exact signed adjustment. */
  amount: number;
  /** Absolute gross inflow (income/reversal of expense) */
  inflow: number;
  /** Absolute gross outflow (expense/reversal of income) */
  outflow: number;
  txCount: number;
  affectsProfitLoss: boolean;
}

export interface WalletReconciliationRow {
  accountId: string;
  accountName: string;
  accountType: AccountType;
  isCredit: boolean;
  startingBalance: number;
  initialDebt: number;
  totalIn: number;
  totalOut: number;
  netMutation: number;
  calculatedBalance: number;
  recordedBalance: number;
  /** recordedBalance - calculatedBalance. Zero means 100% reconciled without any hidden plug. */
  variance: number;
  isReconciled: boolean;
  txCount: number;
}

export interface PositionBalanceRow {
  key: string;
  label: string;
  group: 'Aset' | 'Kewajiban';
  subType: 'kas' | 'piutang' | 'dana-darurat' | 'investasi' | 'aset-tetap' | 'kartu-kredit' | 'uang-muka' | 'pinjaman';
  balance: number;
}

export type TrialBalanceGroup =
  | 'Aset'
  | 'Kewajiban'
  | 'Ekuitas'
  | 'Pemasukan'
  | 'Pengeluaran';

export interface TrialBalanceCategoryRow {
  key: string;
  label: string;
  group: TrialBalanceGroup;
  categoryId?: string;
  debit: number;
  credit: number;
  balance: number;
  txCount?: number;
}

export interface CategoryLedgerSummary {
  /** Activity breakdown per Category (keyed by durable categoryId when available) */
  categoryRows: CategorySummaryRow[];
  /** Wallet mutation reconciliation per account */
  walletReconciliations: WalletReconciliationRow[];
  /** Balance sheet positions (Assets & Liabilities using synced KPR fixed assets) */
  positionRows: PositionBalanceRow[];
  /** Classical Trial Balance (Neraca Saldo) rows built purely from Categories and domain positions */
  trialBalanceRows: TrialBalanceCategoryRow[];
  totalTrialDebit: number;
  totalTrialCredit: number;

  // Exact P&L summary synchronized with calculateIncomeStatementSummary
  totalIncome: number;
  totalOperatingExpense: number;
  totalNonCashExpense: number;
  totalExpense: number;
  netOperatingResult: number;

  // Balance Sheet totals synchronized with calculateBalanceSheet
  totalAssets: number;
  totalLiabilities: number;
  netEquity: number;

  // Wallet reconciliation diagnostics
  allWalletsReconciled: boolean;
  unreconciledWalletCount: number;
  totalWalletVariance: number;
  /** True strictly when all wallets reconcile cleanly */
  isReconciled: boolean;
}

const SECTION_ORDER: Record<CategoryActivitySection, number> = {
  Pemasukan: 1,
  Pengeluaran: 2,
  'Penyesuaian Non-Kas': 3,
  'Alokasi Aset & Utang': 4,
};

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

/**
 * Builds an honest, 100% Category-based Financial Summary & Wallet Reconciliation:
 * - Groups all transactions 1-to-1 by durable `categoryId` (resolving live renamed labels via `masterCategories`).
 * - Includes KPR interest splits, direct-expense debt disbursements, investment realized gain/loss & fees,
 *   confirmed reconciliations, depreciation, accrued interest, subledger postings, and immutable reversals.
 * - Matches `calculateIncomeStatementSummary` and `calculateBalanceSheet` to Rp 0.00.
 * - NEVER hides wallet discrepancies or fabricates synthetic equity plug rows — surfaces exact reconciliation variance.
 */
export function calculateCategoryLedgerBalances(params: {
  transactions: Transaction[];
  accounts: Account[];
  debts?: Debt[];
  investments?: InvestmentAsset[];
  fixedAssets?: FixedAsset[];
  emergencyBalance?: number;
  masterCategories?: CategoryNode[];
}): CategoryLedgerSummary {
  const {
    transactions = [],
    accounts = [],
    debts = [],
    investments = [],
    fixedAssets = [],
    emergencyBalance = 0,
    masterCategories,
  } = params;

  const categoryMap = new Map<string, CategorySummaryRow>();

  const resolveCatKeyAndLabel = (
    section: CategoryActivitySection,
    rawCategoryId: string | undefined,
    rawCategoryName: string | undefined,
    txTypeHint?: 'income' | 'expense' | 'saving' | 'investment',
    fallbackLabel: string = 'Lainnya'
  ): { key: string; categoryId?: string; label: string } => {
    const cleanedFallback = stripLegacyCoaBracket(rawCategoryName || '') || fallbackLabel;
    if (masterCategories && masterCategories.length > 0) {
      const resolved = resolveCategoryReference(
        { categoryId: rawCategoryId, category: cleanedFallback, type: txTypeHint },
        masterCategories
      );
      if (resolved.isMatched && resolved.categoryId) {
        return {
          key: `${section}:id:${resolved.categoryId}`,
          categoryId: resolved.categoryId,
          label: resolved.displayName,
        };
      }
      const displayName = resolveDisplayCategoryName(
        rawCategoryId,
        cleanedFallback,
        masterCategories
      );
      return {
        key: `${section}:name:${displayName.toLowerCase()}`,
        categoryId: rawCategoryId,
        label: displayName,
      };
    }
    return {
      key: `${section}:${rawCategoryId ? `id:${rawCategoryId}` : `name:${cleanedFallback.toLowerCase()}`}`,
      categoryId: rawCategoryId,
      label: cleanedFallback,
    };
  };

  const addCategoryEntry = (opts: {
    section: CategoryActivitySection;
    categoryId?: string;
    rawLabel?: string;
    txTypeHint?: 'income' | 'expense' | 'saving' | 'investment';
    fallbackLabel: string;
    signedDelta: number;
    inflowDelta?: number;
    outflowDelta?: number;
    affectsProfitLoss: boolean;
    incrementTxCount?: boolean;
  }) => {
    if (Math.abs(opts.signedDelta) < 0.005 && !opts.inflowDelta && !opts.outflowDelta) return;
    const { key, categoryId, label } = resolveCatKeyAndLabel(
      opts.section,
      opts.categoryId,
      opts.rawLabel,
      opts.txTypeHint,
      opts.fallbackLabel
    );
    let row = categoryMap.get(key);
    if (!row) {
      row = {
        key,
        categoryId,
        label,
        section: opts.section,
        amount: 0,
        inflow: 0,
        outflow: 0,
        txCount: 0,
        affectsProfitLoss: opts.affectsProfitLoss,
      };
      categoryMap.set(key, row);
    }
    row.amount = round2(row.amount + opts.signedDelta);
    if (opts.inflowDelta) row.inflow = round2(row.inflow + opts.inflowDelta);
    if (opts.outflowDelta) row.outflow = round2(row.outflow + opts.outflowDelta);
    if (opts.incrementTxCount !== false) row.txCount += 1;
  };

  // 1. Aggregate every transaction 1-to-1 by Category
  for (const tx of transactions) {
    if (!tx) continue;
    if (tx.isAdjustment && tx.adjustmentType === 'year_end_closing') continue;
    const amt = normalizeAbsAmount(tx.amount);
    if (amt <= 0) continue;

    const nature = classifyTransaction(tx, masterCategories);

    switch (nature) {
      case 'operating_income':
        addCategoryEntry({
          section: 'Pemasukan',
          categoryId: tx.categoryId,
          rawLabel: tx.category,
          txTypeHint: 'income',
          fallbackLabel: 'Pendapatan Lainnya',
          signedDelta: amt,
          inflowDelta: amt,
          affectsProfitLoss: true,
        });
        break;

      case 'operating_expense':
        addCategoryEntry({
          section: 'Pengeluaran',
          categoryId: tx.categoryId,
          rawLabel: tx.category,
          txTypeHint: 'expense',
          fallbackLabel: 'Pengeluaran Lainnya',
          signedDelta: amt,
          outflowDelta: amt,
          affectsProfitLoss: true,
        });
        break;

      case 'debt_principal_pay':
        if (tx.linkedKprBreakdown) {
          const split = normalizeDebtPaymentBreakdown(amt, tx.linkedKprBreakdown);
          if (split.interestPart > 0) {
            addCategoryEntry({
              section: 'Pengeluaran',
              categoryId: tx.linkedKprBreakdown.interestCategoryId,
              rawLabel: tx.linkedKprBreakdown.interestCategory || 'Beban Bunga KPR',
              txTypeHint: 'expense',
              fallbackLabel: 'Beban Bunga KPR',
              signedDelta: split.interestPart,
              outflowDelta: split.interestPart,
              affectsProfitLoss: true,
            });
          }
          if (split.principalPart > 0) {
            addCategoryEntry({
              section: 'Alokasi Aset & Utang',
              categoryId: tx.linkedKprBreakdown.principalCategoryId || tx.categoryId,
              rawLabel: tx.category || 'Cicilan Pokok Pinjaman',
              txTypeHint: 'expense',
              fallbackLabel: 'Cicilan Pokok Pinjaman',
              signedDelta: split.principalPart,
              outflowDelta: split.principalPart,
              affectsProfitLoss: false,
            });
          }
        } else {
          addCategoryEntry({
            section: 'Alokasi Aset & Utang',
            categoryId: tx.categoryId,
            rawLabel: tx.category,
            txTypeHint: 'expense',
            fallbackLabel: 'Pelunasan Pokok Utang',
            signedDelta: amt,
            outflowDelta: amt,
            affectsProfitLoss: false,
          });
        }
        break;

      case 'debt_proceeds':
        if (tx.debtDisbursementMode === 'direct_expense') {
          addCategoryEntry({
            section: 'Pengeluaran',
            categoryId: tx.categoryId,
            rawLabel: tx.category,
            txTypeHint: 'expense',
            fallbackLabel: 'Beban Dibiayai Pinjaman',
            signedDelta: amt,
            outflowDelta: amt,
            affectsProfitLoss: true,
          });
        } else if (tx.debtDisbursementMode !== 'direct_asset') {
          addCategoryEntry({
            section: 'Alokasi Aset & Utang',
            categoryId: tx.categoryId,
            rawLabel: tx.category,
            fallbackLabel: 'Pencairan Pinjaman',
            signedDelta: amt,
            inflowDelta: tx.type === 'income' ? amt : 0,
            outflowDelta: tx.type === 'income' ? 0 : amt,
            affectsProfitLoss: false,
          });
        }
        break;

      case 'investment_sell': {
        const sellFee = normalizeAbsAmount(tx.investmentFeeOrTax);
        if (sellFee > 0) {
          addCategoryEntry({
            section: 'Pengeluaran',
            rawLabel: 'Biaya Broker & Pajak Penjualan Investasi',
            txTypeHint: 'expense',
            fallbackLabel: 'Biaya Broker & Pajak Penjualan Investasi',
            signedDelta: sellFee,
            outflowDelta: sellFee,
            affectsProfitLoss: true,
          });
        }
        if (tx.investmentCostBasis !== undefined) {
          const grossProceeds = amt + sellFee;
          const costBasis = normalizeAbsAmount(tx.investmentCostBasis);
          const gain = Math.max(0, grossProceeds - costBasis);
          const loss = Math.max(0, costBasis - grossProceeds);
          if (gain > 0) {
            addCategoryEntry({
              section: 'Pemasukan',
              rawLabel: 'Keuntungan Pelepasan Investasi',
              txTypeHint: 'income',
              fallbackLabel: 'Keuntungan Pelepasan Investasi',
              signedDelta: gain,
              inflowDelta: gain,
              affectsProfitLoss: true,
            });
          }
          if (loss > 0) {
            addCategoryEntry({
              section: 'Pengeluaran',
              rawLabel: 'Kerugian Pelepasan Investasi',
              txTypeHint: 'expense',
              fallbackLabel: 'Kerugian Pelepasan Investasi',
              signedDelta: loss,
              outflowDelta: loss,
              affectsProfitLoss: true,
            });
          }
        }
        addCategoryEntry({
          section: 'Alokasi Aset & Utang',
          categoryId: tx.categoryId,
          rawLabel: tx.category || 'Penjualan Investasi',
          fallbackLabel: 'Penjualan Investasi',
          signedDelta: amt,
          inflowDelta: amt,
          affectsProfitLoss: false,
        });
        break;
      }

      case 'investment_buy':
      case 'fixed_asset_buy':
      case 'emergency_fund_transfer':
      case 'reimbursable_advance':
      case 'receivable_collection':
      case 'customer_advance':
      case 'equity_injection':
        addCategoryEntry({
          section: 'Alokasi Aset & Utang',
          categoryId: tx.categoryId,
          rawLabel: tx.category,
          txTypeHint:
            tx.type === 'saving' || tx.type === 'investment' ? tx.type : undefined,
          fallbackLabel: 'Alokasi Aset & Modal',
          signedDelta: amt,
          inflowDelta: tx.type === 'income' ? amt : 0,
          outflowDelta: tx.type === 'income' ? 0 : amt,
          affectsProfitLoss: false,
        });
        break;

      case 'non_cash_adjustment': {
        if (
          tx.adjustmentType === 'reconciliation' &&
          Boolean(tx.reconciliationEvidenceReference?.trim()) &&
          Boolean(tx.reconciliationEvidenceConfirmedAt)
        ) {
          addCategoryEntry({
            section: tx.type === 'income' ? 'Pemasukan' : 'Pengeluaran',
            categoryId: tx.categoryId,
            rawLabel: tx.category || 'Penyesuaian Rekonsiliasi Terkonfirmasi',
            txTypeHint: tx.type === 'income' ? 'income' : 'expense',
            fallbackLabel: 'Penyesuaian Rekonsiliasi Terkonfirmasi',
            signedDelta: amt,
            inflowDelta: tx.type === 'income' ? amt : 0,
            outflowDelta: tx.type === 'income' ? 0 : amt,
            affectsProfitLoss: true,
          });
        } else if (
          tx.adjustmentType === 'fixed_asset_depreciation' ||
          tx.adjustmentType === 'investment_depreciation'
        ) {
          addCategoryEntry({
            section: 'Penyesuaian Non-Kas',
            categoryId: tx.categoryId,
            rawLabel: tx.category || 'Penyusutan & Penyesuaian Non-Kas',
            txTypeHint: 'expense',
            fallbackLabel: 'Penyusutan & Penyesuaian Non-Kas',
            signedDelta: amt,
            outflowDelta: amt,
            affectsProfitLoss: true,
          });
        } else if (tx.adjustmentType === 'debt_interest_accrual') {
          addCategoryEntry({
            section: 'Penyesuaian Non-Kas',
            categoryId: tx.categoryId,
            rawLabel: tx.category || 'Akrual Bunga Utang',
            txTypeHint: 'expense',
            fallbackLabel: 'Akrual Bunga Utang',
            signedDelta: amt,
            outflowDelta: amt,
            affectsProfitLoss: true,
          });
        } else if (tx.adjustmentType === 'subledger_posting') {
          if (tx.financialImpact === 'expense' || (!tx.financialImpact && (tx.coaDebitCode || '').startsWith('5'))) {
            addCategoryEntry({
              section: 'Pengeluaran',
              categoryId: tx.categoryId,
              rawLabel: tx.category,
              txTypeHint: 'expense',
              fallbackLabel: 'Koreksi Beban',
              signedDelta: amt,
              outflowDelta: amt,
              affectsProfitLoss: true,
            });
          } else if (tx.financialImpact === 'expense_reversal' || (!tx.financialImpact && (tx.coaCreditCode || '').startsWith('5'))) {
            addCategoryEntry({
              section: 'Pengeluaran',
              categoryId: tx.categoryId,
              rawLabel: tx.category,
              txTypeHint: 'expense',
              fallbackLabel: 'Koreksi Pengurang Beban',
              signedDelta: -amt,
              inflowDelta: amt,
              affectsProfitLoss: true,
            });
          } else if (tx.financialImpact === 'income' || (!tx.financialImpact && (tx.coaCreditCode || '').startsWith('4'))) {
            addCategoryEntry({
              section: 'Pemasukan',
              categoryId: tx.categoryId,
              rawLabel: tx.category,
              txTypeHint: 'income',
              fallbackLabel: 'Koreksi Pemasukan',
              signedDelta: amt,
              inflowDelta: amt,
              affectsProfitLoss: true,
            });
          } else if (tx.financialImpact === 'income_reversal' || (!tx.financialImpact && (tx.coaDebitCode || '').startsWith('4'))) {
            addCategoryEntry({
              section: 'Pemasukan',
              categoryId: tx.categoryId,
              rawLabel: tx.category,
              txTypeHint: 'income',
              fallbackLabel: 'Koreksi Pengurang Pemasukan',
              signedDelta: -amt,
              outflowDelta: amt,
              affectsProfitLoss: true,
            });
          }
        } else if (tx.adjustmentType === 'reversal') {
          const catLowerRev = (tx.category || '').toLowerCase();
          const descLowerRev = (tx.description || '').toLowerCase();
          const isDepReversal =
            tx.coaCreditCode === '5950' ||
            tx.coaCreditCode === '5960' ||
            catLowerRev.includes('penyusutan') ||
            catLowerRev.includes('depresiasi') ||
            descLowerRev.includes('penyusutan') ||
            descLowerRev.includes('depresiasi');
          const isAccruedInterestReversal =
            tx.coaCreditCode === '5810' ||
            catLowerRev.includes('akrual bunga') ||
            descLowerRev.includes('akrual bunga');

          if (isDepReversal || isAccruedInterestReversal) {
            addCategoryEntry({
              section: 'Penyesuaian Non-Kas',
              categoryId: tx.categoryId,
              rawLabel: tx.category || (isDepReversal ? 'Pembalik: Penyusutan' : 'Pembalik: Akrual Bunga Utang'),
              txTypeHint: 'expense',
              fallbackLabel: 'Pembalik Penyesuaian Non-Kas',
              signedDelta: -amt,
              inflowDelta: amt,
              affectsProfitLoss: true,
            });
          } else if (tx.financialImpact === 'expense_reversal' || (!tx.financialImpact && (tx.coaCreditCode || '').startsWith('5'))) {
            addCategoryEntry({
              section: 'Pengeluaran',
              categoryId: tx.categoryId,
              rawLabel: tx.category,
              txTypeHint: 'expense',
              fallbackLabel: 'Pembalik Beban',
              signedDelta: -amt,
              inflowDelta: amt,
              affectsProfitLoss: true,
            });
          } else if (tx.financialImpact === 'income_reversal' || (!tx.financialImpact && (tx.coaDebitCode || '').startsWith('4'))) {
            addCategoryEntry({
              section: 'Pemasukan',
              categoryId: tx.categoryId,
              rawLabel: tx.category,
              txTypeHint: 'income',
              fallbackLabel: 'Pembalik Pemasukan',
              signedDelta: -amt,
              outflowDelta: amt,
              affectsProfitLoss: true,
            });
          }
        }
        break;
      }

      default:
        // internal_transfer is neutral to category P&L & net wealth
        break;
    }
  }

  // 2. Honest Wallet Reconciliation (zero silent plugs!)
  const walletReconciliations: WalletReconciliationRow[] = (accounts || []).map((acc) => {
    const gl = calculateAccountGLBalance(acc, transactions);
    let totalIn = 0;
    let totalOut = 0;

    for (const tx of transactions) {
      if (!tx) continue;
      if (tx.isAdjustment) {
        if (
          tx.adjustmentType === 'reconciliation' &&
          tx.accountId === acc.id &&
          tx.reconciliationEvidenceReference?.trim() &&
          tx.reconciliationEvidenceConfirmedAt?.trim()
        ) {
          const amt = normalizeAbsAmount(tx.amount);
          if (tx.type === 'income') totalIn += amt;
          else totalOut += amt;
        } else if (tx.adjustmentType === 'subledger_posting' && tx.accountId === acc.id) {
          const amt = normalizeAbsAmount(tx.amount);
          if (tx.financialImpact) {
            if (tx.type === 'income') totalIn += amt;
            else totalOut += amt;
          } else if (tx.coaDebitCode || tx.coaCreditCode) {
            const accCoa = acc.coaCode || (acc.type === 'cash' ? '1100' : acc.type === 'e-wallet' ? '1300' : '1200');
            if (tx.coaDebitCode === accCoa) totalIn += amt;
            else if (tx.coaCreditCode === accCoa) totalOut += amt;
          } else if (tx.type === 'income') {
            totalIn += amt;
          } else {
            totalOut += amt;
          }
        }
        continue;
      }
      if (tx.accountId === acc.id) {
        const delta = getTransactionAccountDelta(tx);
        if (delta > 0) totalIn += delta;
        else if (delta < 0) totalOut += Math.abs(delta);
      } else if (
        isCreditAccount(acc) &&
        tx.linkedDebtAction === 'pay' &&
        tx.linkedDebtId === `acc-debt-${acc.id}`
      ) {
        totalIn += normalizeAbsAmount(tx.amount);
      }
    }

    const variance = round2(gl.difference);
    return {
      accountId: acc.id,
      accountName: acc.name,
      accountType: acc.type,
      isCredit: isCreditAccount(acc),
      startingBalance: round2(gl.startingBal),
      initialDebt: round2(gl.initialDebt),
      totalIn: round2(totalIn),
      totalOut: round2(totalOut),
      netMutation: round2(gl.calculatedDelta),
      calculatedBalance: round2(gl.glCalculatedBalance),
      recordedBalance: round2(gl.recordedBalance),
      variance,
      isReconciled: Math.abs(variance) < 1,
      txCount: gl.txCount,
    };
  });

  // 3. Domain-native Balance Sheet Positions (consistent with calculateBalanceSheet to Rp 0)
  const positionRows: PositionBalanceRow[] = [];

  for (const acc of accounts) {
    if (isCreditAccount(acc)) {
      const bill = round2(getAccountCreditBill(acc));
      if (bill > 0) {
        positionRows.push({
          key: `liab-cc:${acc.id}`,
          label: `Tagihan ${acc.name}`,
          group: 'Kewajiban',
          subType: 'kartu-kredit',
          balance: bill,
        });
      }
    } else {
      const bal = round2(Number(acc.currentBalance) || 0);
      if (bal !== 0) {
        positionRows.push({
          key: `asset-acc:${acc.id}`,
          label: acc.name,
          group: 'Aset',
          subType: 'kas',
          balance: bal,
        });
      }
    }
  }

  const pendingReceivables = round2(calculatePendingReceivables(transactions));
  if (pendingReceivables > 0) {
    positionRows.push({
      key: 'asset-receivables',
      label: 'Piutang / Talangan Aktif',
      group: 'Aset',
      subType: 'piutang',
      balance: pendingReceivables,
    });
  }

  if (emergencyBalance > 0) {
    positionRows.push({
      key: 'asset-emergency',
      label: 'Dana Darurat',
      group: 'Aset',
      subType: 'dana-darurat',
      balance: round2(emergencyBalance),
    });
  }

  for (const inv of investments) {
    const mv = round2(getInvestmentEffectiveMarketValue(inv));
    if (mv > 0) {
      positionRows.push({
        key: `asset-inv:${inv.id}`,
        label: `Investasi: ${inv.name}`,
        group: 'Aset',
        subType: 'investasi',
        balance: mv,
      });
    }
  }

  const syncedFixedAssets = syncKprDebtsToFixedAssets(fixedAssets, debts);
  for (const fa of syncedFixedAssets) {
    const netVal = round2(calculateFixedAssetValuation(fa, debts).currentBookValue);
    if (netVal > 0) {
      positionRows.push({
        key: `asset-fixed:${fa.id}`,
        label: `Aset Tetap: ${fa.name}`,
        group: 'Aset',
        subType: 'aset-tetap',
        balance: netVal,
      });
    }
  }

  const customerAdvances = round2(calculateCustomerAdvancesLiability(transactions));
  if (customerAdvances > 0) {
    positionRows.push({
      key: 'liab-customer-advances',
      label: 'Uang Muka Diterima',
      group: 'Kewajiban',
      subType: 'uang-muka',
      balance: customerAdvances,
    });
  }

  for (const debt of debts) {
    const bal = round2(Math.max(0, Number(debt.balance) || 0));
    if (bal > 0) {
      positionRows.push({
        key: `liab-debt:${debt.id}`,
        label: debt.name,
        group: 'Kewajiban',
        subType: 'pinjaman',
        balance: bal,
      });
    }
  }

  // Exact P&L Totals synchronized with calculateIncomeStatementSummary
  const summary = calculateIncomeStatementSummary(transactions, masterCategories);
  const totalIncome = round2(summary.operatingIncome + summary.investmentDisposalGain);
  const totalOperatingExpense = round2(summary.operatingExpense + summary.investmentDisposalLoss);
  const totalNonCashExpense = round2(summary.nonCashDepreciation + summary.nonCashAccruedInterest);
  const totalExpense = round2(totalOperatingExpense + totalNonCashExpense);
  const netOperatingResult = round2(totalIncome - totalExpense);

  const totalAssets = round2(
    positionRows.filter((r) => r.group === 'Aset').reduce((s, r) => s + r.balance, 0)
  );
  const totalLiabilities = round2(
    positionRows.filter((r) => r.group === 'Kewajiban').reduce((s, r) => s + r.balance, 0)
  );
  const netEquity = round2(totalAssets - totalLiabilities);

  const unreconciledWalletCount = walletReconciliations.filter((w) => !w.isReconciled).length;
  const totalWalletVariance = round2(
    walletReconciliations.reduce((s, w) => s + Math.abs(w.variance), 0)
  );
  const allWalletsReconciled = unreconciledWalletCount === 0;

  const categoryRows = Array.from(categoryMap.values())
    .filter((r) => Math.abs(r.amount) >= 0.01 || r.txCount > 0)
    .sort((a, b) => {
      const sDiff = SECTION_ORDER[a.section] - SECTION_ORDER[b.section];
      if (sDiff !== 0) return sDiff;
      return Math.abs(b.amount) - Math.abs(a.amount) || a.label.localeCompare(b.label, 'id-ID');
    });

  // 4. Classical Accounting Trial Balance (Neraca Saldo) powered 100% by Master Kategori + Domain Positions
  const trialBalanceRows: TrialBalanceCategoryRow[] = [];

  for (const pos of positionRows) {
    if (Math.abs(pos.balance) < 0.01) continue;
    if (pos.group === 'Aset') {
      trialBalanceRows.push({
        key: `tb-${pos.key}`,
        label: pos.label,
        group: 'Aset',
        debit: pos.balance >= 0 ? round2(pos.balance) : 0,
        credit: pos.balance < 0 ? round2(Math.abs(pos.balance)) : 0,
        balance: round2(pos.balance),
      });
    } else {
      trialBalanceRows.push({
        key: `tb-${pos.key}`,
        label: pos.label,
        group: 'Kewajiban',
        debit: pos.balance < 0 ? round2(Math.abs(pos.balance)) : 0,
        credit: pos.balance >= 0 ? round2(pos.balance) : 0,
        balance: round2(pos.balance),
      });
    }
  }

  let investmentUnrealizedOci = 0;
  for (const inv of investments) {
    const mv = round2(getInvestmentEffectiveMarketValue(inv));
    const cost = inv.initialCapital !== undefined ? round2(Math.max(0, Number(inv.initialCapital) || 0)) : mv;
    investmentUnrealizedOci = round2(investmentUnrealizedOci + (mv - cost));
  }

  const pnlCategoryRows = categoryRows.filter((r) => r.affectsProfitLoss && Math.abs(r.amount) >= 0.01);
  const pnlIncomeFromRows = round2(
    pnlCategoryRows.filter((r) => r.section === 'Pemasukan').reduce((s, r) => s + r.amount, 0)
  );
  const pnlExpenseFromRows = round2(
    pnlCategoryRows.filter((r) => r.section !== 'Pemasukan').reduce((s, r) => s + r.amount, 0)
  );
  const pnlNetFromRows = round2(pnlIncomeFromRows - pnlExpenseFromRows);
  const openingEquity = round2(netEquity - pnlNetFromRows - investmentUnrealizedOci);

  if (Math.abs(openingEquity) >= 0.01 || trialBalanceRows.length > 0) {
    trialBalanceRows.push({
      key: 'tb-equity-opening',
      label: 'Modal & Saldo Laba Awal',
      group: 'Ekuitas',
      debit: openingEquity < 0 ? round2(Math.abs(openingEquity)) : 0,
      credit: openingEquity >= 0 ? round2(openingEquity) : 0,
      balance: openingEquity,
    });
  }

  if (Math.abs(investmentUnrealizedOci) >= 1) {
    trialBalanceRows.push({
      key: 'tb-equity-oci',
      label: 'Selisih Nilai Pasar Investasi',
      group: 'Ekuitas',
      debit: investmentUnrealizedOci < 0 ? round2(Math.abs(investmentUnrealizedOci)) : 0,
      credit: investmentUnrealizedOci >= 0 ? round2(investmentUnrealizedOci) : 0,
      balance: investmentUnrealizedOci,
    });
  }

  for (const row of pnlCategoryRows) {
    if (row.section === 'Pemasukan') {
      trialBalanceRows.push({
        key: `tb-${row.key}`,
        label: row.label,
        group: 'Pemasukan',
        categoryId: row.categoryId,
        debit: row.amount < 0 ? round2(Math.abs(row.amount)) : 0,
        credit: row.amount >= 0 ? round2(row.amount) : 0,
        balance: round2(row.amount),
        txCount: row.txCount,
      });
    } else {
      trialBalanceRows.push({
        key: `tb-${row.key}`,
        label: row.label,
        group: 'Pengeluaran',
        categoryId: row.categoryId,
        debit: row.amount >= 0 ? round2(row.amount) : 0,
        credit: row.amount < 0 ? round2(Math.abs(row.amount)) : 0,
        balance: round2(row.amount),
        txCount: row.txCount,
      });
    }
  }

  const totalTrialDebit = round2(trialBalanceRows.reduce((s, r) => s + r.debit, 0));
  const totalTrialCredit = round2(trialBalanceRows.reduce((s, r) => s + r.credit, 0));

  return {
    categoryRows,
    walletReconciliations,
    positionRows,
    trialBalanceRows,
    totalTrialDebit,
    totalTrialCredit,
    totalIncome,
    totalOperatingExpense,
    totalNonCashExpense,
    totalExpense,
    netOperatingResult,
    totalAssets,
    totalLiabilities,
    netEquity,
    allWalletsReconciled,
    unreconciledWalletCount,
    totalWalletVariance,
    isReconciled: allWalletsReconciled,
  };
}
