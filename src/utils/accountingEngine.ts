import {
  Account,
  Debt,
  EmergencyFundTransaction,
  FixedAsset,
  InvestmentAsset,
  Transaction,
} from '../types';
import {
  CategoryNode,
  resolveCategoryReference,
  resolveDisplayCategoryName,
} from '../categoryHierarchy';
import {
  auditMultiCurrencyExposure,
  type MultiCurrencyExposureSummary,
} from './netWorthRollForwardAudit';
import {
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
} from './dateAndAmountUtils';
import {
  normalizeLedgerDateYYYYMMDD,
} from './accounting/ledgerDateUtils';
import {
  calculateCreditPaylaterBills,
  calculateMonthlyDebtService,
  calculateTotalEmergencyFund,
  calculateTotalLiquidCash,
  getCreditAccounts,
} from './accounting/accountBalanceEngine';
import {
  calculateCombinedPortfolioWealth,
} from './accounting/fixedAssetEngine';
import {
  calculateAccountGLBalance,
} from './accounting/ledgerIntegrityEngine';

export {
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  toLocalYYYYMMDD,
} from './dateAndAmountUtils';
export {
  ENGINE_DEFAULT_KPR_COA_MAPPING,
  resolveEffectiveKprCoaForEngine,
  isAnnualRestAnnuityDebt,
  resolveAnnualRestYearStartBalance,
  calculateKprInstallmentBreakdown,
  resolveDebtInstallmentAccounting,
  reconcileDebtAndPaymentBreakdown,
} from './kprReconciliationEngine';
export type {
  KprInstallmentSplitResult,
  DebtReconciliationPaymentPatch,
  DebtReconciliationPayload,
} from './kprReconciliationEngine';
export {
  normalizeLedgerDateYYYYMMDD,
  parseLocalDate,
  computeAdjustmentAccrualWindow,
} from './accounting/ledgerDateUtils';
export type { AdjustmentAccrualWindow } from './accounting/ledgerDateUtils';
export {
  isCreditAccount,
  getLiquidAccounts,
  getCreditAccounts,
  getAccountCreditBill,
  getCreditOverlimitAmount,
  calculateTotalLiquidCash,
  calculateCreditPaylaterBills,
  calculateTotalEmergencyFund,
  calculateTotalInvestments,
  calculateTotalDebts,
  calculateMonthlyDebtService,
  getTransactionAccountDelta,
  applyAccountBalanceChange,
  setAccountTargetBalance,
  updateAccountMetadataAndStartingBalance,
  applyTransactionsToAccounts,
  applyCreditBillPayment,
  createAccountRecord,
} from './accounting/accountBalanceEngine';
export {
  isKprDebtRecord,
  getKprPropertyGrossPrice,
  syncKprDebtsToFixedAssets,
  calculateFixedAssetValuation,
  calculateAssetDepreciation,
  calculateFixedAssetLifecycleMetrics,
  buildSyncedFixedAssetDepreciationAdjustment,
  buildBatchSyncedFixedAssetDepreciationAdjustments,
  computePendingYearEndFixedAssetDepreciations,
  calculateTotalFixedAssets,
  calculateCombinedPortfolioWealth,
} from './accounting/fixedAssetEngine';
export type {
  FixedAssetValuationResult,
  FixedAssetDepreciationResult,
  CalculateAssetDepreciationOptions,
  BatchFixedAssetDepreciationDraftEntry,
  BatchFixedAssetDepreciationResult,
  FixedAssetLifecycleMetrics,
  SyncedFixedAssetDepreciationResult,
  BatchSyncedFixedAssetDepreciationResult,
  PendingYearEndDepreciationResult,
  CombinedPortfolioWealthSummary,
} from './accounting/fixedAssetEngine';
export {
  auditLedgerIntegrity,
  calculateAccountGLBalance,
  reassignOrphanTransactionWithBalanceSync,
  removeDuplicateTransactionsWithBalanceSync,
  previewSafeAnomalyCleanupImpact,
  scanLedgerAnomalies,
} from './accounting/ledgerIntegrityEngine';
export type {
  OrphanTransactionIssue,
  DuplicateTransactionGroup,
  LedgerIntegrityAuditResult,
  AccountCleanupImpactPreview,
  AnomalyCleanupPreviewResult,
  ScannedLedgerAnomalyRow,
  LedgerAnomalyScanResult,
} from './accounting/ledgerIntegrityEngine';

/**
 * Klasifikasi sifat akuntansi transaksi agar Laba Rugi Operasional terpisah
 * dari pembayaran pokok utang, pencairan pinjaman, mutasi internal, dan swap aset.
 */
export type TransactionAccountingNature =
  | 'operating_income'
  | 'operating_expense'
  | 'internal_transfer'
  | 'debt_principal_pay'
  | 'debt_proceeds'
  | 'emergency_fund_transfer'
  | 'investment_buy'
  | 'investment_sell'
  | 'fixed_asset_buy'
  | 'equity_injection'
  | 'receivable_collection'
  | 'reimbursable_advance'
  | 'customer_advance'
  | 'non_cash_adjustment';

const DEBT_PAY_CATEGORIES = new Set([
  'cicilan / pelunasan utang',
  'cicilan kpr',
  'pelunasan utang',
  'pembayaran utang',
  'bayar cicilan',
  'bayar hutang',
  'pembayaran kpr',
  'pembayaran pokok kpr',
  'pembayaran kartu kredit',
  'pelunasan kartu kredit',
  'pembayaran paylater',
  'pelunasan paylater',
  'pelunasan pokok pinjaman / kta',
]);

const FIXED_ASSET_BUY_CATEGORIES = new Set([
  'pembelian aset tetap',
  'uang muka (dp) kpr',
  'perolehan properti & kpr',
  'dp kpr',
]);

const DEBT_PROCEEDS_CATEGORIES = new Set([
  'penerimaan utang baru',
  'pengeluaran pencairan pinjaman',
  'pencairan utang',
  'pencairan pinjaman',
  'pencairan kpr',
]);

const EMERGENCY_CATEGORIES = new Set([
  'tabungan darurat',
  'pencairan dana darurat',
  'penarikan dana darurat',
]);

const EQUITY_CATEGORIES = new Set([
  'modal awal keuangan',
  'modal awal',
]);

export function classifyTransaction(
  tx: Pick<
    Transaction,
    | 'type'
    | 'receiptType'
    | 'category'
    | 'categoryId'
    | 'linkedDebtAction'
    | 'linkedInvestmentAction'
    | 'linkedFixedAssetAction'
    | 'linkedFixedAssetId'
    | 'isAdjustment'
    | 'adjustmentType'
    | 'isReimbursable'
  >,
  masterCategories?: CategoryNode[]
): TransactionAccountingNature {
  const catLower = (tx.category || '').trim().toLowerCase();

  if (
    tx.isAdjustment ||
    catLower === 'depresiasi aset investasi' ||
    catLower === 'penyusutan aset tetap' ||
    catLower === 'akrual bunga utang'
  ) {
    return 'non_cash_adjustment';
  }

  // Reimbursable / Talangan expense posts as pending receivable instead of inflating operating expense
  if (tx.type === 'expense' && tx.isReimbursable) {
    return 'reimbursable_advance';
  }

  // AC6 (SOP Trap #1 — receipt-accounting): A cash receipt is NOT automatically sales/operating income
  if (tx.type === 'income' && tx.receiptType && tx.receiptType !== 'operating_income') {
    if (tx.receiptType === 'receivable_collection') return 'receivable_collection';
    if (tx.receiptType === 'customer_advance') return 'customer_advance';
    if (tx.receiptType === 'loan_proceeds') return 'debt_proceeds';
    if (tx.receiptType === 'capital_injection') return 'equity_injection';
  }

  // Explicit domain linkage flags always take precedence over category labels
  if (tx.linkedDebtAction === 'pay') return 'debt_principal_pay';
  if (tx.linkedDebtAction === 'create') return 'debt_proceeds';
  if (tx.linkedFixedAssetAction === 'buy' || Boolean(tx.linkedFixedAssetId)) return 'fixed_asset_buy';
  if (tx.linkedInvestmentAction === 'sell') return 'investment_sell';
  if (tx.linkedInvestmentAction === 'buy') return 'investment_buy';

  // Category Single Reference: resolve durable systemRole from masterCategories (survives category renames)
  if (masterCategories && masterCategories.length > 0) {
    const resolved = resolveCategoryReference(
      { categoryId: tx.categoryId, category: tx.category, type: tx.type },
      masterCategories
    );
    const role = resolved.isMatched ? resolved.systemRole : undefined;
    if (role) {
      switch (role) {
        case 'internal_transfer':
        case 'internal_transfer_in':
        case 'internal_transfer_out':
          return 'internal_transfer';
        case 'debt_principal_pay':
          return 'debt_principal_pay';
        case 'debt_proceeds':
          return 'debt_proceeds';
        case 'opening_equity':
          return 'equity_injection';
        case 'emergency_fund_add':
        case 'emergency_fund_withdraw':
          return 'emergency_fund_transfer';
        case 'fixed_asset_buy':
          return 'fixed_asset_buy';
        case 'investment_sell':
          return 'investment_sell';
        case 'investment_buy':
          return 'investment_buy';
        case 'fixed_asset_depreciation':
        case 'investment_depreciation':
        case 'debt_interest_accrual':
        case 'reconciliation_adjustment':
          return 'non_cash_adjustment';
        case 'reimbursable_advance':
          return tx.type === 'expense' ? 'reimbursable_advance' : 'operating_income';
        case 'receivable_collection':
          return tx.type === 'income' ? 'receivable_collection' : 'operating_expense';
        case 'debt_interest_expense':
        case 'investment_fee':
        case 'investment_loss':
          return 'operating_expense';
        case 'investment_gain':
          return 'operating_income';
      }
    }
  }

  if (
    catLower === 'mutasi masuk' ||
    catLower === 'mutasi keluar' ||
    catLower === 'transfer antar akun' ||
    catLower.startsWith('mutasi ')
  ) {
    return 'internal_transfer';
  }

  if (DEBT_PAY_CATEGORIES.has(catLower)) {
    return 'debt_principal_pay';
  }

  if (DEBT_PROCEEDS_CATEGORIES.has(catLower)) {
    return 'debt_proceeds';
  }

  if (EQUITY_CATEGORIES.has(catLower)) {
    return 'equity_injection';
  }

  if (tx.type === 'saving' || EMERGENCY_CATEGORIES.has(catLower)) {
    return 'emergency_fund_transfer';
  }

  if (FIXED_ASSET_BUY_CATEGORIES.has(catLower)) {
    return 'fixed_asset_buy';
  }

  if (catLower === 'penjualan investasi') {
    return 'investment_sell';
  }

  if (tx.type === 'investment') {
    return 'investment_buy';
  }

  return tx.type === 'income' ? 'operating_income' : 'operating_expense';
}

export function isOperatingIncome(tx: Transaction, masterCategories?: CategoryNode[]): boolean {
  return classifyTransaction(tx, masterCategories) === 'operating_income';
}

export function isOperatingExpense(tx: Transaction, masterCategories?: CategoryNode[]): boolean {
  return classifyTransaction(tx, masterCategories) === 'operating_expense';
}

export interface TransactionOperatingExpenseDetail {
  amount: number;
  category: string;
  categoryId?: string;
  isKprInterest: boolean;
}

/**
 * Menghitung kontribusi biaya operasional bersih suatu transaksi agar KPR bunga,
 * pencairan utang langsung beban, fee jual investasi, dan penyesuaian rekonsiliasi
 * terkonfirmasi ikut tercatat seragam di seluruh dasbor, proyeksi, dan penasihat AI.
 */
export function getOperatingExpenseDetail(
  tx: Transaction,
  kprInterestCategoryFallback: string = 'Beban Bunga KPR',
  masterCategories?: CategoryNode[]
): TransactionOperatingExpenseDetail | null {
  if (!tx) return null;
  const amt = normalizeAbsAmount(tx.amount);
  const nature = classifyTransaction(tx, masterCategories);

  if (nature === 'operating_expense') {
    if (amt <= 0) return null;
    const displayCat = masterCategories
      ? resolveDisplayCategoryName(tx.categoryId, tx.category || 'Lainnya', masterCategories)
      : String(tx.category || '').trim() || 'Lainnya';
    return {
      amount: amt,
      category: displayCat || 'Lainnya',
      categoryId: tx.categoryId,
      isKprInterest: false,
    };
  }
  if (nature === 'debt_principal_pay' && tx.linkedKprBreakdown) {
    const { interestPart } = normalizeDebtPaymentBreakdown(amt, tx.linkedKprBreakdown);
    if (interestPart <= 0) return null;
    const rawIntCat = String(tx.linkedKprBreakdown.interestCategory || kprInterestCategoryFallback).trim() || 'Beban Bunga KPR';
    const displayCat = masterCategories
      ? resolveDisplayCategoryName(tx.linkedKprBreakdown.interestCategoryId, rawIntCat, masterCategories)
      : rawIntCat;
    return {
      amount: interestPart,
      category: displayCat || 'Beban Bunga KPR',
      categoryId: tx.linkedKprBreakdown.interestCategoryId,
      isKprInterest: true,
    };
  }
  if (nature === 'debt_proceeds' && tx.debtDisbursementMode === 'direct_expense') {
    if (amt <= 0) return null;
    const rawCat = String(tx.category || 'Beban Dibiayai Pinjaman').trim() || 'Beban Dibiayai Pinjaman';
    const displayCat = masterCategories
      ? resolveDisplayCategoryName(tx.categoryId, rawCat, masterCategories)
      : rawCat;
    return {
      amount: amt,
      category: displayCat,
      categoryId: tx.categoryId,
      isKprInterest: false,
    };
  }
  if (nature === 'investment_sell') {
    const sellFee = normalizeAbsAmount(tx.investmentFeeOrTax);
    if (sellFee <= 0) return null;
    return {
      amount: sellFee,
      category: 'Biaya Broker & Pajak Investasi',
      isKprInterest: false,
    };
  }
  if (
    nature === 'non_cash_adjustment' &&
    tx.adjustmentType === 'reconciliation' &&
    tx.type !== 'income' &&
    Boolean(tx.reconciliationEvidenceReference?.trim()) &&
    Boolean(tx.reconciliationEvidenceConfirmedAt)
  ) {
    if (amt <= 0) return null;
    const rawCat = String(tx.category || 'Penyesuaian Rekonsiliasi').trim() || 'Penyesuaian Rekonsiliasi';
    const displayCat = masterCategories
      ? resolveDisplayCategoryName(tx.categoryId, rawCat, masterCategories)
      : rawCat;
    return {
      amount: amt,
      category: displayCat,
      categoryId: tx.categoryId,
      isKprInterest: false,
    };
  }
  return null;
}

export function isInternalTransfer(
  tx: Pick<Transaction, 'category' | 'categoryId' | 'type' | 'linkedDebtAction' | 'linkedInvestmentAction'>,
  masterCategories?: CategoryNode[]
): boolean {
  return classifyTransaction(tx, masterCategories) === 'internal_transfer';
}

export interface IncomeStatementSummary {
  operatingIncome: number;
  operatingExpense: number;
  netOperatingProfit: number;
  investmentDisposalGain: number;
  investmentDisposalLoss: number;
  investmentSellFees: number;
  debtPrincipalPayments: number;
  debtProceedsIn: number;
  debtProceedsOut: number;
  investmentPurchases: number;
  investmentSales: number;
  fixedAssetPurchases: number;
  emergencyAdditions: number;
  emergencyWithdrawals: number;
  nonCashAdjustments: number;
  nonCashDepreciation: number;
  nonCashAccruedInterest: number;
  kprInterestExpense: number;
}

export function calculateIncomeStatementSummary(
  transactions: Transaction[],
  masterCategories?: CategoryNode[]
): IncomeStatementSummary {
  let operatingIncome = 0;
  let operatingExpense = 0;
  let investmentDisposalGain = 0;
  let investmentDisposalLoss = 0;
  let investmentSellFees = 0;
  let debtPrincipalPayments = 0;
  let debtProceedsIn = 0;
  let debtProceedsOut = 0;
  let investmentPurchases = 0;
  let investmentSales = 0;
  let fixedAssetPurchases = 0;
  let emergencyAdditions = 0;
  let emergencyWithdrawals = 0;
  let nonCashAdjustments = 0;
  let nonCashDepreciation = 0;
  let nonCashAccruedInterest = 0;
  let kprInterestExpense = 0;

  (transactions || []).forEach((tx) => {
    const amt = normalizeAbsAmount(tx.amount);
    const nature = classifyTransaction(tx, masterCategories);
    switch (nature) {
      case 'operating_income':
        operatingIncome += amt;
        break;
      case 'operating_expense':
        operatingExpense += amt;
        break;
      case 'debt_principal_pay':
        if (tx.linkedKprBreakdown) {
          const { principalPart, interestPart } = normalizeDebtPaymentBreakdown(amt, tx.linkedKprBreakdown);
          operatingExpense += interestPart;
          kprInterestExpense += interestPart;
          debtPrincipalPayments += principalPart;
        } else {
          debtPrincipalPayments += amt;
        }
        break;
      case 'debt_proceeds':
        if (tx.debtDisbursementMode === 'direct_expense') {
          operatingExpense += amt;
        } else if (tx.debtDisbursementMode !== 'direct_asset') {
          if (tx.type === 'income') debtProceedsIn += amt;
          else debtProceedsOut += amt;
        }
        break;
      case 'investment_buy':
        investmentPurchases += amt;
        break;
      case 'investment_sell': {
        investmentSales += amt;
        const sellFee = normalizeAbsAmount(tx.investmentFeeOrTax);
        if (sellFee > 0) {
          investmentSellFees += sellFee;
          operatingExpense += sellFee;
        }
        if (tx.investmentCostBasis !== undefined) {
          const grossProceeds = amt + sellFee;
          investmentDisposalGain += Math.max(0, grossProceeds - normalizeAbsAmount(tx.investmentCostBasis));
          investmentDisposalLoss += Math.max(0, normalizeAbsAmount(tx.investmentCostBasis) - grossProceeds);
        }
        break;
      }
      case 'fixed_asset_buy':
        fixedAssetPurchases += amt;
        break;
      case 'emergency_fund_transfer':
        if (tx.type === 'income') emergencyWithdrawals += amt;
        else emergencyAdditions += amt;
        break;
      case 'non_cash_adjustment':
        if (
          tx.adjustmentType === 'reconciliation' &&
          Boolean(tx.reconciliationEvidenceReference?.trim()) &&
          Boolean(tx.reconciliationEvidenceConfirmedAt)
        ) {
          if (tx.type === 'income') operatingIncome += amt;
          else operatingExpense += amt;
        } else if (
          tx.adjustmentType === 'fixed_asset_depreciation' ||
          tx.adjustmentType === 'investment_depreciation'
        ) {
          nonCashDepreciation += amt;
          nonCashAdjustments += amt;
        } else if (tx.adjustmentType === 'debt_interest_accrual') {
          nonCashAccruedInterest += amt;
          nonCashAdjustments += amt;
        } else if (tx.adjustmentType === 'subledger_posting') {
          if (tx.financialImpact === 'expense') {
            operatingExpense += amt;
          } else if (tx.financialImpact === 'expense_reversal') {
            operatingExpense -= amt;
          } else if (tx.financialImpact === 'income') {
            operatingIncome += amt;
          } else if (tx.financialImpact === 'income_reversal') {
            operatingIncome -= amt;
          } else if (tx.financialImpact) {
            nonCashAdjustments += amt;
          } else {
            // Backward-compatible fallback for legacy unmigrated subledger objects
            const debitStarts5 = (tx.coaDebitCode || '').startsWith('5');
            const creditStarts4 = (tx.coaCreditCode || '').startsWith('4');
            const debitStarts4 = (tx.coaDebitCode || '').startsWith('4');
            const creditStarts5 = (tx.coaCreditCode || '').startsWith('5');
            if (debitStarts5) operatingExpense += amt;
            else if (creditStarts5) operatingExpense -= amt;
            if (creditStarts4) operatingIncome += amt;
            else if (debitStarts4) operatingIncome -= amt;
            if (!debitStarts5 && !creditStarts4 && !debitStarts4 && !creditStarts5) {
              nonCashAdjustments += amt;
            }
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

          if (isDepReversal) {
            nonCashDepreciation -= amt;
          } else if (isAccruedInterestReversal) {
            nonCashAccruedInterest -= amt;
          } else if (
            tx.financialImpact === 'expense_reversal' ||
            (!tx.financialImpact && (tx.coaCreditCode || '').startsWith('5'))
          ) {
            operatingExpense -= amt;
          } else if (
            tx.financialImpact === 'income_reversal' ||
            (!tx.financialImpact && (tx.coaDebitCode || '').startsWith('4'))
          ) {
            operatingIncome -= amt;
          }
          nonCashAdjustments -= amt;
        } else if (tx.adjustmentType !== 'year_end_closing') {
          nonCashAdjustments += amt;
        }
        break;
      default:
        break;
    }
  });

  return {
    operatingIncome,
    operatingExpense,
    netOperatingProfit: operatingIncome - operatingExpense,
    investmentDisposalGain,
    investmentDisposalLoss,
    investmentSellFees,
    debtPrincipalPayments,
    debtProceedsIn,
    debtProceedsOut,
    investmentPurchases,
    investmentSales,
    fixedAssetPurchases,
    emergencyAdditions,
    emergencyWithdrawals,
    nonCashAdjustments,
    nonCashDepreciation,
    nonCashAccruedInterest,
    kprInterestExpense,
  };
}

export interface CashFlowSummary {
  operatingInflows: number;
  operatingOutflows: number;
  netOperating: number;
  investmentInflows: number;
  investmentOutflows: number;
  fixedAssetOutflows: number;
  savingInflows: number;
  savingOutflows: number;
  netInvesting: number;
  financingInflows: number;
  financingOutflows: number;
  debtPaymentOutflows: number;
  debtProceedsInflows: number;
  equityInflows: number;
  nonCashCreditOutflows: number;
  netFinancing: number;
  netCashChange: number;
}

export function calculateCashFlowStatement(
  transactions: Transaction[],
  accounts: Account[] = [],
  masterCategories?: CategoryNode[]
): CashFlowSummary {
  const creditAccountIds = new Set(getCreditAccounts(accounts).map((a) => a.id));

  let operatingInflows = 0;
  let operatingOutflows = 0;
  let investmentInflows = 0;
  let investmentOutflows = 0;
  let fixedAssetOutflows = 0;
  let savingInflows = 0;
  let savingOutflows = 0;
  let debtProceedsInflows = 0;
  let equityInflows = 0;
  let debtPaymentOutflows = 0;
  let nonCashCreditOutflows = 0;

  (transactions || []).forEach((tx) => {
    const amt = normalizeAbsAmount(tx.amount);
    const nature = classifyTransaction(tx, masterCategories);
    const isCreditCharge = Boolean(tx.accountId && creditAccountIds.has(tx.accountId));
    const catLower = (tx.category || '').trim().toLowerCase();

    switch (nature) {
      case 'operating_income':
      case 'receivable_collection':
      case 'customer_advance':
        if (!isCreditCharge) operatingInflows += amt;
        break;
      case 'operating_expense':
      case 'reimbursable_advance':
        if (isCreditCharge) nonCashCreditOutflows += amt;
        else operatingOutflows += amt;
        break;
      case 'internal_transfer':
        // Mutasi antara rekening kas likuid dan kartu kredit/paylater memengaruhi kas riil (pembayaran/penarikan tagihan kredit)
        if (!isCreditCharge && tx.linkedAccountId && creditAccountIds.has(tx.linkedAccountId)) {
          if (tx.type === 'expense' || catLower === 'mutasi keluar') {
            debtPaymentOutflows += amt;
          } else if (tx.type === 'income' || catLower === 'mutasi masuk') {
            debtProceedsInflows += amt;
          }
        }
        break;
      case 'equity_injection':
        if (!isCreditCharge && tx.type === 'income') {
          equityInflows += amt;
        }
        break;
      case 'debt_principal_pay':
        if (tx.linkedKprBreakdown) {
          const { principalPart, interestPart } = normalizeDebtPaymentBreakdown(amt, tx.linkedKprBreakdown);
          if (isCreditCharge) {
            nonCashCreditOutflows += amt;
          } else {
            operatingOutflows += interestPart;
            debtPaymentOutflows += principalPart;
          }
        } else {
          if (isCreditCharge) nonCashCreditOutflows += amt;
          else debtPaymentOutflows += amt;
        }
        break;
      case 'debt_proceeds':
        if (tx.debtDisbursementMode === 'direct_asset' || tx.debtDisbursementMode === 'direct_expense') {
          break;
        }
        if (tx.type === 'income') {
          if (!isCreditCharge) debtProceedsInflows += amt;
        } else if (!isCreditCharge) debtPaymentOutflows += amt;
        break;
      case 'investment_buy':
        if (isCreditCharge) nonCashCreditOutflows += amt;
        else investmentOutflows += amt;
        break;
      case 'investment_sell':
        if (!isCreditCharge) investmentInflows += amt;
        break;
      case 'fixed_asset_buy':
        if (isCreditCharge) nonCashCreditOutflows += amt;
        else fixedAssetOutflows += amt;
        break;
      case 'emergency_fund_transfer':
        if (tx.type === 'income') {
          if (!isCreditCharge) savingInflows += amt;
        } else {
          if (isCreditCharge) nonCashCreditOutflows += amt;
          else savingOutflows += amt;
        }
        break;
      default:
        break;
    }
  });

  const netOperating = operatingInflows - operatingOutflows;
  const netInvesting =
    investmentInflows + savingInflows - (investmentOutflows + fixedAssetOutflows + savingOutflows);
  const financingInflows = debtProceedsInflows + equityInflows;
  const financingOutflows = debtPaymentOutflows;
  const netFinancing = financingInflows - financingOutflows;
  const netCashChange = netOperating + netInvesting + netFinancing;

  return {
    operatingInflows,
    operatingOutflows,
    netOperating,
    investmentInflows,
    investmentOutflows,
    fixedAssetOutflows,
    savingInflows,
    savingOutflows,
    netInvesting,
    financingInflows,
    financingOutflows,
    debtPaymentOutflows,
    debtProceedsInflows,
    equityInflows,
    nonCashCreditOutflows,
    netFinancing,
    netCashChange,
  };
}

export interface BalanceSheetSummary {
  liquidAssets: number;
  receivablesAssets?: number;
  otherAssets?: number;
  emergencyAssets: number;
  investmentAssets: number;
  investmentHistoricalCost?: number;
  investmentFairValueAdjustment?: number;
  investmentUnrealizedOci?: number;
  fixedAssetsBasis: number;
  fixedAssetsNetAdjustment: number;
  fixedAssetsValue: number;
  combinedInvestmentAndFixedAssets: number;
  totalAssets: number;
  creditCardPaylaterBills: number;
  otherCurrentLiabilities?: number;
  activeDebtsBalance: number;
  totalLiabilities: number;
  equity: number;
  isBalanced: boolean | null;
  totalDebits?: number;
  totalCredits?: number;
  fxExposure?: MultiCurrencyExposureSummary;
}

/**
 * Menghitung saldo Piutang / Talangan aktif langsung dari transaksi domain
 * tanpa bergantung pada COA 1150.
 */
export function calculatePendingReceivables(transactions: Transaction[] = []): number {
  let pendingReimbursable = 0;
  let unlinkedCollection = 0;
  const reimbursedSourceIds = new Set<string>();

  for (const tx of transactions || []) {
    if (!tx || tx.isAdjustment) continue;
    if (tx.type === 'expense' && tx.isReimbursable) {
      if (tx.reimbursementStatus === 'reimbursed') {
        reimbursedSourceIds.add(tx.id);
      } else {
        pendingReimbursable += normalizeAbsAmount(tx.amount);
      }
    }
  }

  for (const tx of transactions || []) {
    if (!tx || tx.isAdjustment) continue;
    if (tx.type === 'income' && tx.receiptType === 'receivable_collection') {
      if (tx.linkedReimbursementSourceTxId && reimbursedSourceIds.has(tx.linkedReimbursementSourceTxId)) {
        continue;
      }
      unlinkedCollection += normalizeAbsAmount(tx.amount);
    }
  }

  return Math.max(0, Math.round((pendingReimbursable - unlinkedCollection) * 100) / 100);
}

/**
 * Menghitung kewajiban Uang Muka Pelanggan / Pihak Lain langsung dari transaksi domain
 * tanpa bergantung pada COA 2190.
 */
export function calculateCustomerAdvancesLiability(transactions: Transaction[] = []): number {
  let total = 0;
  for (const tx of transactions || []) {
    if (!tx || tx.isAdjustment) continue;
    if (tx.type === 'income' && tx.receiptType === 'customer_advance') {
      total += normalizeAbsAmount(tx.amount);
    }
  }
  return Math.round(total * 100) / 100;
}

/**
 * Unified domain-native Balance Sheet engine (100% Category/Domain — zero COA).
 * Menjamin angka Neraca di Dashboard, Laporan Neraca, Rasio CFP, SPT, PDF, & Excel
 * identik hingga Rp 0 tanpa percabangan COA.
 */
export function calculateBalanceSheet(
  accounts: Account[],
  emergencyTransactions: EmergencyFundTransaction[],
  investments: InvestmentAsset[],
  debts: Debt[],
  fixedAssets: FixedAsset[] = [],
  transactions?: Transaction[],
  fxRates?: Record<string, number>
): BalanceSheetSummary {
  const liquidAssets = calculateTotalLiquidCash(accounts);
  const receivablesAssets = transactions ? calculatePendingReceivables(transactions) : 0;
  const emergencyAssets = calculateTotalEmergencyFund(emergencyTransactions);
  const combinedWealth = calculateCombinedPortfolioWealth(investments, fixedAssets, debts);
  const investmentAssets = combinedWealth.totalInvestmentValue;
  const investmentHistoricalCost = combinedWealth.totalInvestmentCost;
  const investmentFairValueAdjustment = combinedWealth.totalInvestmentGain;
  const investmentUnrealizedOci = combinedWealth.totalInvestmentGain;
  const fixedAssetsBasis = combinedWealth.totalFixedAssetBasis;
  const fixedAssetsNetAdjustment = combinedWealth.totalFixedAssetNetChange;
  const fixedAssetsValue = combinedWealth.totalFixedAssetBookValue;
  const combinedInvestmentAndFixedAssets = combinedWealth.totalCombinedWealth;
  const totalAssets =
    liquidAssets + receivablesAssets + emergencyAssets + investmentAssets + fixedAssetsValue;

  const creditCardPaylaterBills = calculateCreditPaylaterBills(accounts);
  const otherCurrentLiabilities = transactions
    ? calculateCustomerAdvancesLiability(transactions)
    : 0;
  const activeDebtsBalance = (debts || []).reduce((sum, d) => sum + Math.max(0, d.balance || 0), 0);
  const totalLiabilities = creditCardPaylaterBills + otherCurrentLiabilities + activeDebtsBalance;

  const equity = totalAssets - totalLiabilities;

  // Honest wallet reconciliation check: verified ONLY when transactions are supplied
  const isBalanced: boolean | null =
    transactions !== undefined
      ? (accounts || []).every(
          (acc) => Math.abs(calculateAccountGLBalance(acc, transactions).difference) < 1
        )
      : null;

  const fxExposure = auditMultiCurrencyExposure(accounts, fxRates);

  return {
    liquidAssets,
    receivablesAssets,
    otherAssets: 0,
    emergencyAssets,
    investmentAssets,
    investmentHistoricalCost,
    investmentFairValueAdjustment,
    investmentUnrealizedOci,
    fixedAssetsBasis,
    fixedAssetsNetAdjustment,
    fixedAssetsValue,
    combinedInvestmentAndFixedAssets,
    totalAssets,
    creditCardPaylaterBills,
    otherCurrentLiabilities,
    activeDebtsBalance,
    totalLiabilities,
    equity,
    isBalanced,
    ...(fxExposure.hasForeignAccounts ? { fxExposure } : {}),
  };
}

export {
  auditNetWorthRollForward,
  auditMultiCurrencyExposure,
} from './netWorthRollForwardAudit';
export type {
  NetWorthRollForwardInput,
  NetWorthRollForwardResult,
  MultiCurrencyAccountAuditItem,
  MultiCurrencyExposureSummary,
} from './netWorthRollForwardAudit';

export {
  calculateNetWorthHistory30Days,
  calculateNetWorthHistory6Months,
  calculateNetWorthTrendWithProjection,
} from './netWorthTrendEngine';
export type {
  NetWorthHistoryPoint,
  NetWorthMonthlyTrendPoint,
  NetWorthCombinedTrendPoint,
  NetWorthTrendWithProjectionResult,
} from './netWorthTrendEngine';

export interface CFPHealthRatiosResult {
  monthlyIncome: number;
  monthlyExpense: number;
  monthlySavingsAndInvest: number;
  monthlyDebtService: number;
  liquidCash: number;
  emergencyBalance: number;
  totalInvestmentValue: number;
  totalFixedAssetValue: number;
  totalAssets: number;
  totalLiabilities: number;
  currentLiabilities: number;
  netWorth: number;
  dtiRatio: number;
  dtiStatus: 'ideal' | 'warning' | 'danger';
  savingsRatio: number;
  savingsStatus: 'ideal' | 'warning' | 'danger';
  emergencyMonths: number;
  emergencyStatus: 'ideal' | 'warning' | 'danger';
  liquidityRatio: number;
  isLiquidityInfinite: boolean;
  liquidityStatus: 'ideal' | 'warning' | 'danger';
  solvencyRatio: number;
  healthScore: number;
}

export function calculateCFPFinancialHealthRatios(
  transactions: Transaction[],
  accounts: Account[],
  debts: Debt[],
  investments: InvestmentAsset[],
  emergencyTransactions: EmergencyFundTransaction[] = [],
  fixedAssets: FixedAsset[] = [],
  masterCategories?: CategoryNode[]
): CFPHealthRatiosResult {
  const now = new Date();
  const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const monthTxs = (transactions || []).filter((tx) => {
    const normalized = normalizeLedgerDateYYYYMMDD(tx.date);
    return Boolean(normalized && normalized.startsWith(currentYM));
  });
  const incSummary = calculateIncomeStatementSummary(monthTxs, masterCategories);

  const monthlyIncome = incSummary.operatingIncome;
  const monthlyExpense = incSummary.operatingExpense;
  // Hitung tabungan & investasi BERSIH (kurangi penarikan dana darurat & pencairan investasi)
  const monthlySavingsAndInvest = Math.max(
    0,
    incSummary.emergencyAdditions -
      incSummary.emergencyWithdrawals +
      incSummary.investmentPurchases -
      incSummary.investmentSales
  );

  // Fallback beban & pendapatan bulanan dari 3 bulan terakhir bila awal bulan berjalan masih 0
  let effectiveMonthlyExpense = monthlyExpense;
  let effectiveMonthlyIncome = monthlyIncome;
  if (effectiveMonthlyExpense <= 0 || effectiveMonthlyIncome <= 0) {
    const prev3YMs: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      prev3YMs.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    const prevSummaries = prev3YMs.map((ym) => {
      const txs = (transactions || []).filter((tx) => {
        const normalized = normalizeLedgerDateYYYYMMDD(tx.date);
        return Boolean(normalized && normalized.startsWith(ym));
      });
      return calculateIncomeStatementSummary(txs);
    });
    if (effectiveMonthlyExpense <= 0) {
      const prevMonthExpenses = prevSummaries.map((s) => s.operatingExpense).filter((v) => v > 0);
      if (prevMonthExpenses.length > 0) {
        effectiveMonthlyExpense =
          prevMonthExpenses.reduce((s, v) => s + v, 0) / prevMonthExpenses.length;
      }
    }
    if (effectiveMonthlyIncome <= 0) {
      const latestPrevIncome = prevSummaries.find((s) => s.operatingIncome > 0)?.operatingIncome || 0;
      if (latestPrevIncome > 0) {
        effectiveMonthlyIncome = latestPrevIncome;
      }
    }
  }

  const monthlyDebtService = calculateMonthlyDebtService(accounts, debts);

  const bs = calculateBalanceSheet(
    accounts,
    emergencyTransactions,
    investments,
    debts,
    fixedAssets,
    transactions
  );
  const liquidCash = bs.liquidAssets;
  const emergencyBalance = bs.emergencyAssets;
  const totalInvestmentValue = bs.investmentAssets;
  const totalFixedAssetValue = bs.fixedAssetsValue;
  const totalAssets = bs.totalAssets;

  const creditLiabilities = bs.creditCardPaylaterBills;
  const totalLiabilities = bs.totalLiabilities;
  const currentLiabilities = creditLiabilities + (bs.otherCurrentLiabilities || 0);

  const netWorth = bs.equity;

  // Jika ada kewajiban cicilan bulanan namun pendapatan 0 (termasuk 3 bulan terakhir), DTI berada pada zona bahaya (100%)
  const dtiRatio =
    effectiveMonthlyIncome > 0
      ? (monthlyDebtService / effectiveMonthlyIncome) * 100
      : monthlyDebtService > 0
      ? 100
      : 0;
  let dtiStatus: 'ideal' | 'warning' | 'danger' = 'ideal';
  if (dtiRatio > 40) dtiStatus = 'danger';
  else if (dtiRatio > 30) dtiStatus = 'warning';

  const savingsRatioDenominator =
    monthlyIncome > 0
      ? monthlyIncome
      : monthlySavingsAndInvest > 0 && effectiveMonthlyIncome > 0
      ? effectiveMonthlyIncome
      : 0;
  const savingsRatio =
    savingsRatioDenominator > 0 ? (monthlySavingsAndInvest / savingsRatioDenominator) * 100 : 0;
  let savingsStatus: 'ideal' | 'warning' | 'danger' = 'ideal';
  if (savingsRatio < 10) savingsStatus = 'danger';
  else if (savingsRatio < 20) savingsStatus = 'warning';

  const totalLiquidReserve = liquidCash + emergencyBalance;
  const emergencyMonths =
    effectiveMonthlyExpense > 0
      ? totalLiquidReserve / effectiveMonthlyExpense
      : totalLiquidReserve > 0
      ? 12
      : 0;
  let emergencyStatus: 'ideal' | 'warning' | 'danger' = 'ideal';
  if (emergencyMonths < 3) emergencyStatus = 'danger';
  else if (emergencyMonths < 6) emergencyStatus = 'warning';

  // Jika tidak ada utang lancar DAN kas likuid 0, rasio likuiditas adalah 0 (waspada), bukan 99/ideal
  const isLiquidityInfinite = currentLiabilities <= 0 && totalLiquidReserve > 0;
  const liquidityRatio =
    currentLiabilities > 0
      ? totalLiquidReserve / currentLiabilities
      : isLiquidityInfinite
      ? 99
      : 0;
  let liquidityStatus: 'ideal' | 'warning' | 'danger' = 'ideal';
  if (currentLiabilities <= 0 && totalLiquidReserve <= 0) {
    liquidityStatus = 'warning';
  } else if (liquidityRatio < 1.0) {
    liquidityStatus = 'danger';
  } else if (liquidityRatio < 1.5) {
    liquidityStatus = 'warning';
  }

  // Jika total aset 0 sementara utang masih ada, solvabilitas adalah -100% (insolven), bukan +100%
  const solvencyRatio =
    totalAssets > 0
      ? (netWorth / totalAssets) * 100
      : totalLiabilities > 0
      ? -100
      : 100;

  let score = 100;
  if (dtiStatus === 'danger') score -= 25;
  else if (dtiStatus === 'warning') score -= 12;

  if (savingsStatus === 'danger') score -= 25;
  else if (savingsStatus === 'warning') score -= 12;

  if (emergencyStatus === 'danger') score -= 25;
  else if (emergencyStatus === 'warning') score -= 12;

  if (liquidityStatus === 'danger') score -= 25;
  else if (liquidityStatus === 'warning') score -= 12;

  const healthScore = Math.max(0, Math.min(100, score));

  return {
    monthlyIncome,
    monthlyExpense,
    monthlySavingsAndInvest,
    monthlyDebtService,
    liquidCash,
    emergencyBalance,
    totalInvestmentValue,
    totalFixedAssetValue,
    totalAssets,
    totalLiabilities,
    currentLiabilities,
    netWorth,
    dtiRatio,
    dtiStatus,
    savingsRatio,
    savingsStatus,
    emergencyMonths,
    emergencyStatus,
    liquidityRatio,
    isLiquidityInfinite,
    liquidityStatus,
    solvencyRatio,
    healthScore,
  };
}

export {
  calculateWeeklyFinancialPriorities,
} from './weeklyFinancialPrioritiesEngine';
export type {
  WeeklyPrioritySeverity,
  WeeklyFinancialPriorityItem,
  WeeklyFinancialPrioritiesResult,
} from './weeklyFinancialPrioritiesEngine';

export {
  calculateMonthlyIncomeStatementSeries,
} from './monthlyIncomeSeriesEngine';
export type {
  MonthlyCategoryTransactionItem,
  MonthlyIncomeCategoryBreakdown,
  MonthlyIncomeStatementPoint,
  MonthlyIncomeStatementSeriesResult,
} from './monthlyIncomeSeriesEngine';

