import { Debt, KprCoaMappingConfig, Transaction } from '../types';
import {
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  toLocalYYYYMMDD,
} from './dateAndAmountUtils';

export const ENGINE_DEFAULT_KPR_COA_MAPPING: KprCoaMappingConfig = {
  propertyAssetCode: '1600',
  principalLiabilityCode: '2310',
  interestExpenseCode: '5810',
  accruedInterestCode: '2390',
  provisiAdminLegalCode: '5820',
  taxInsuranceCode: '5830',
  disbursementIncomeCategory: 'Pencairan KPR',
  principalPaymentCategory: 'Cicilan KPR',
  interestExpenseCategory: 'Beban Bunga KPR',
};

export function resolveEffectiveKprCoaForEngine(
  baseMapping?: Partial<KprCoaMappingConfig>,
  debtSnapshot?: Partial<KprCoaMappingConfig>
): KprCoaMappingConfig {
  const base: KprCoaMappingConfig = {
    ...ENGINE_DEFAULT_KPR_COA_MAPPING,
    ...(baseMapping || {}),
  };
  if (!debtSnapshot) return base;
  return {
    propertyAssetCode: debtSnapshot.propertyAssetCode || base.propertyAssetCode,
    principalLiabilityCode: debtSnapshot.principalLiabilityCode || base.principalLiabilityCode,
    interestExpenseCode: debtSnapshot.interestExpenseCode || base.interestExpenseCode,
    accruedInterestCode: debtSnapshot.accruedInterestCode || base.accruedInterestCode,
    provisiAdminLegalCode: debtSnapshot.provisiAdminLegalCode || base.provisiAdminLegalCode,
    taxInsuranceCode: debtSnapshot.taxInsuranceCode || base.taxInsuranceCode,
    disbursementIncomeCategory: debtSnapshot.disbursementIncomeCategory || base.disbursementIncomeCategory,
    principalPaymentCategory: debtSnapshot.principalPaymentCategory || base.principalPaymentCategory,
    interestExpenseCategory: debtSnapshot.interestExpenseCategory || base.interestExpenseCategory,
  };
}

export interface KprInstallmentSplitResult {
  isKpr: boolean;
  scheme: 'annuity' | 'tiered' | 'flat';
  activeAnnualRate: number;
  phaseLabel: 'Fixed' | 'Floating' | 'Flat' | 'Anuitas' | 'Anuitas Tahunan (FLPP)';
  elapsedMonths: number;
  paymentAmount: number;
  principalPart: number;
  interestPart: number;
  remainingBalanceAfter: number;
  effectiveCoa: KprCoaMappingConfig;
  principalDebitCode: string;
  interestExpenseCode: string;
  interestExpenseCategory: string;
  creditAccountCoaCode?: string;
}

export function isAnnualRestAnnuityDebt(debt: {
  kprScheme?: 'annuity' | 'tiered' | 'flat';
  kprAnnuityMethod?: 'monthly' | 'annual';
  interestRate?: number;
  fixedRate?: number;
  propertyPrice?: number;
  downPayment?: number;
  tenorMonths?: number;
  minPayment?: number;
}): boolean {
  const scheme = debt.kprScheme || 'annuity';
  if (scheme !== 'annuity') return false;
  if (debt.kprAnnuityMethod === 'annual') return true;
  if (debt.kprAnnuityMethod === 'monthly') return false;

  const initialPrincipal =
    debt.propertyPrice && debt.downPayment !== undefined
      ? Math.max(0, debt.propertyPrice - debt.downPayment)
      : 0;
  const rate = Math.max(0, Number(debt.interestRate ?? debt.fixedRate) || 0);
  const tenor = Math.max(0, Math.round(debt.tenorMonths || 0));
  const minPay = Number(debt.minPayment || 0);
  if (initialPrincipal <= 0 || rate <= 0 || tenor < 12 || minPay <= 0) return false;

  const years = tenor / 12;
  const i = rate / 100;
  const annualFactor = Math.pow(1 + i, years);
  const annualRestMonthly =
    Math.ceil(((initialPrincipal * (i * annualFactor)) / (annualFactor - 1)) / 12 / 100) * 100;

  const r = rate / 100 / 12;
  const monthlyFactor = Math.pow(1 + r, tenor);
  const monthlyRestMonthly = (initialPrincipal * (r * monthlyFactor)) / (monthlyFactor - 1);

  const diffAnnual = Math.abs(minPay - annualRestMonthly);
  const diffMonthly = Math.abs(minPay - monthlyRestMonthly);
  return diffAnnual <= 500 && diffAnnual < diffMonthly;
}

export function resolveAnnualRestYearStartBalance(params: {
  initialPrincipal: number;
  remBalance: number;
  annualRatePct: number;
  monthlyPayment: number;
  tenorMonths?: number;
}): number {
  const { initialPrincipal, remBalance, annualRatePct, monthlyPayment, tenorMonths } = params;
  if (initialPrincipal <= 0 || annualRatePct <= 0 || monthlyPayment <= 0) {
    return remBalance;
  }
  if (remBalance >= initialPrincipal) {
    return initialPrincipal;
  }

  const maxYears = Math.max(1, Math.min(40, Math.ceil((tenorMonths || 240) / 12)));
  let yearStart = initialPrincipal;
  for (let year = 1; year <= maxYears; year++) {
    const monthlyInterest = Math.floor((yearStart * (annualRatePct / 100)) / 12);
    const monthlyPrincipal = Math.max(0, monthlyPayment - monthlyInterest);
    if (monthlyPrincipal <= 0) return yearStart;
    const yearEnd = Math.max(0, yearStart - monthlyPrincipal * 12);
    if (remBalance > yearEnd + 50 || year === maxYears) {
      return yearStart;
    }
    yearStart = yearEnd;
  }
  return remBalance;
}

export function calculateKprInstallmentBreakdown(params: {
  debt: Pick<
    Debt,
    | 'name'
    | 'category'
    | 'balance'
    | 'interestRate'
    | 'startDate'
    | 'kprScheme'
    | 'kprAnnuityMethod'
    | 'propertyPrice'
    | 'downPayment'
    | 'tenorMonths'
    | 'minPayment'
    | 'fixedRate'
    | 'fixedYears'
    | 'floatingRate'
    | 'kprCoaSnapshot'
  >;
  paymentAmount: number;
  paymentDate?: string;
  baseCoaMapping?: Partial<KprCoaMappingConfig>;
  creditAccountCoaCode?: string;
}): KprInstallmentSplitResult {
  const { debt, paymentAmount, paymentDate, baseCoaMapping, creditAccountCoaCode } = params;
  const effectiveCoa = resolveEffectiveKprCoaForEngine(baseCoaMapping, debt.kprCoaSnapshot);
  const isKpr =
    debt.category === 'KPR / Properti' ||
    Boolean(debt.kprScheme) ||
    /\bkpr\b/i.test(debt.name || '');

  const scheme: 'annuity' | 'tiered' | 'flat' = debt.kprScheme || 'annuity';
  const isAnnualRest = isKpr && isAnnualRestAnnuityDebt(debt);
  const rawRemBalance = Number(debt.balance);
  const remBalance = Number.isFinite(rawRemBalance) ? Math.max(0, rawRemBalance) : 0;
  const safePay = normalizeAbsAmount(paymentAmount);

  let elapsedMonths = 1;
  const payDateStr = (paymentDate || toLocalYYYYMMDD()).slice(0, 10);
  const startStr = (debt.startDate || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(startStr) && /^\d{4}-\d{2}-\d{2}$/.test(payDateStr)) {
    const [sy, sm] = startStr.split('-').map(Number);
    const [py, pm] = payDateStr.split('-').map(Number);
    elapsedMonths = Math.max(1, (py - sy) * 12 + (pm - sm) + 1);
  }

  let activeAnnualRate = Math.max(0, Number(debt.interestRate) || 0);
  let phaseLabel: 'Fixed' | 'Floating' | 'Flat' | 'Anuitas' | 'Anuitas Tahunan (FLPP)' = 'Anuitas';

  if (scheme === 'tiered') {
    const fixedMonths = Math.max(0, Math.round((debt.fixedYears || 0) * 12));
    if (fixedMonths > 0 && elapsedMonths <= fixedMonths) {
      activeAnnualRate = Math.max(0, Number(debt.fixedRate ?? debt.interestRate) || 0);
      phaseLabel = 'Fixed';
    } else {
      activeAnnualRate = Math.max(0, Number(debt.floatingRate ?? debt.interestRate) || 0);
      phaseLabel = 'Floating';
    }
  } else if (scheme === 'flat') {
    activeAnnualRate = Math.max(0, Number(debt.fixedRate ?? debt.interestRate) || 0);
    phaseLabel = 'Flat';
  } else if (isAnnualRest) {
    activeAnnualRate = Math.max(0, Number(debt.fixedRate ?? debt.interestRate) || 0);
    phaseLabel = 'Anuitas Tahunan (FLPP)';
  } else {
    activeAnnualRate = Math.max(0, Number(debt.interestRate ?? debt.fixedRate) || 0);
    phaseLabel = 'Anuitas';
  }

  let rawMonthlyInterest = 0;
  if (remBalance > 0 && activeAnnualRate > 0) {
    if (scheme === 'flat' && debt.propertyPrice && debt.downPayment !== undefined) {
      const initialPrincipal = Math.max(remBalance, debt.propertyPrice - debt.downPayment);
      rawMonthlyInterest = Math.round(initialPrincipal * (activeAnnualRate / 100 / 12));
    } else if (isAnnualRest) {
      const initialPrincipal =
        debt.propertyPrice && debt.downPayment !== undefined
          ? Math.max(0, debt.propertyPrice - debt.downPayment)
          : remBalance;
      const yearStartBalance = resolveAnnualRestYearStartBalance({
        initialPrincipal,
        remBalance,
        annualRatePct: activeAnnualRate,
        monthlyPayment: Number(debt.minPayment || safePay || 0),
        tenorMonths: debt.tenorMonths,
      });
      rawMonthlyInterest = Math.floor((yearStartBalance * (activeAnnualRate / 100)) / 12);
    } else {
      rawMonthlyInterest = Math.round(remBalance * (activeAnnualRate / 100 / 12));
    }
  }

  const interestPart = safePay > 0 ? Math.min(safePay, Math.max(0, rawMonthlyInterest)) : 0;
  const principalPart = Math.min(remBalance, Math.max(0, safePay - interestPart));
  const remainingBalanceAfter = Math.max(0, remBalance - principalPart);

  return {
    isKpr,
    scheme,
    activeAnnualRate,
    phaseLabel,
    elapsedMonths,
    paymentAmount: safePay,
    principalPart,
    interestPart,
    remainingBalanceAfter,
    effectiveCoa,
    principalDebitCode: isKpr ? effectiveCoa.principalLiabilityCode : '2300',
    interestExpenseCode: isKpr ? effectiveCoa.interestExpenseCode : '5810',
    interestExpenseCategory: isKpr ? effectiveCoa.interestExpenseCategory : 'Beban Bunga Pinjaman / KPR',
    creditAccountCoaCode,
  };
}

export function resolveDebtInstallmentAccounting(params: {
  tx: Pick<
    Transaction,
    'amount' | 'date' | 'coaDebitCode' | 'coaCreditCode' | 'linkedKprBreakdown'
  >;
  debt: Debt;
  baseCoaMapping?: Partial<KprCoaMappingConfig>;
  sourceAccountCoaCode: string;
}): {
  linkedKprBreakdown?: Transaction['linkedKprBreakdown'];
  coaDebitCode?: string;
  coaCreditCode?: string;
  principalPayAmount: number;
  interestExpenseAmount: number;
} {
  const { tx, debt, baseCoaMapping, sourceAccountCoaCode } = params;
  const safeAmt = normalizeAbsAmount(tx.amount);
  const effectiveCoa = resolveEffectiveKprCoaForEngine(baseCoaMapping, debt.kprCoaSnapshot);
  const isKpr =
    debt.category === 'KPR / Properti' ||
    Boolean(debt.kprScheme) ||
    /\bkpr\b/i.test(debt.name || '');

  const principalCoaCode = isKpr ? effectiveCoa.principalLiabilityCode : '2300';
  const interestCoaCode = isKpr ? effectiveCoa.interestExpenseCode : '5810';
  const interestCategory = isKpr ? effectiveCoa.interestExpenseCategory : 'Beban Bunga Pinjaman / KPR';

  if (tx.linkedKprBreakdown) {
    const { principalPart, interestPart } = normalizeDebtPaymentBreakdown(safeAmt, tx.linkedKprBreakdown);
    return {
      linkedKprBreakdown: {
        principalPart,
        interestPart,
        principalCoaCode: tx.linkedKprBreakdown.principalCoaCode || principalCoaCode,
        interestCoaCode: tx.linkedKprBreakdown.interestCoaCode || interestCoaCode,
        interestCategory: tx.linkedKprBreakdown.interestCategory || interestCategory,
      },
      coaDebitCode: tx.coaDebitCode || (isKpr ? effectiveCoa.principalLiabilityCode : undefined),
      coaCreditCode: tx.coaCreditCode || (isKpr ? sourceAccountCoaCode : undefined),
      principalPayAmount: principalPart,
      interestExpenseAmount: interestPart,
    };
  }

  const split = calculateKprInstallmentBreakdown({
    debt,
    paymentAmount: safeAmt,
    paymentDate: tx.date,
    baseCoaMapping,
    creditAccountCoaCode: sourceAccountCoaCode,
  });

  const shouldAttachBreakdown = isKpr || (debt.interestRate || 0) > 0;
  if (!shouldAttachBreakdown) {
    return {
      coaDebitCode: tx.coaDebitCode,
      coaCreditCode: tx.coaCreditCode,
      principalPayAmount: safeAmt,
      interestExpenseAmount: 0,
    };
  }

  return {
    linkedKprBreakdown: {
      principalPart: split.principalPart,
      interestPart: split.interestPart,
      principalCoaCode: split.principalDebitCode,
      interestCoaCode: split.interestExpenseCode,
      interestCategory: split.interestExpenseCategory,
    },
    coaDebitCode: tx.coaDebitCode || (isKpr ? split.principalDebitCode : undefined),
    coaCreditCode: tx.coaCreditCode || (isKpr ? sourceAccountCoaCode : undefined),
    principalPayAmount: split.principalPart,
    interestExpenseAmount: split.interestPart,
  };
}

export interface DebtReconciliationPaymentPatch {
  transactionId: string;
  interestPart: number;
}

export interface DebtReconciliationPayload {
  debtId: string;
  targetBalance: number;
  kprAnnuityMethod?: 'monthly' | 'annual';
  kprInitialPrincipal?: number;
  interestRate?: number;
  minPayment?: number;
  paymentCorrection?: DebtReconciliationPaymentPatch | null;
  postGlAdjustment?: boolean;
  adjustmentDate?: string;
}

/**
 * Menyelaraskan saldo pokok utang/KPR, metode anuitas, dan porsi pokok vs bunga transaksi
 * sekaligus membuat jurnal penyesuaian non-kas GL (2300/2310 vs 3100) untuk selisih historis
 * tanpa mengubah saldo rekening kas/bank.
 */
export function reconcileDebtAndPaymentBreakdown(params: {
  debt: Debt;
  transactions: Transaction[];
  targetBalance: number;
  kprAnnuityMethod?: 'monthly' | 'annual';
  kprInitialPrincipal?: number;
  interestRate?: number;
  minPayment?: number;
  paymentCorrection?: DebtReconciliationPaymentPatch | null;
  baseCoaMapping?: Partial<KprCoaMappingConfig>;
  postGlAdjustment?: boolean;
  adjustmentDate?: string;
}): {
  updatedDebt: Debt;
  updatedTransactions: Transaction[];
  correctedTransaction: Transaction | null;
  glAdjustmentTransaction: Transaction | null;
  balanceDelta: number;
} {
  const {
    debt,
    transactions,
    targetBalance,
    kprAnnuityMethod,
    kprInitialPrincipal,
    interestRate,
    minPayment,
    paymentCorrection,
    baseCoaMapping,
    postGlAdjustment = true,
    adjustmentDate,
  } = params;

  const prevBalance = Math.max(0, Math.round(Number(debt.balance) || 0));
  const safeTargetBalance = Math.max(
    0,
    Math.round(Number.isFinite(Number(targetBalance)) ? Number(targetBalance) : prevBalance)
  );
  const balanceDelta = safeTargetBalance - prevBalance;

  const isKpr =
    debt.category === 'KPR / Properti' ||
    Boolean(debt.kprScheme) ||
    /\bkpr\b/i.test(debt.name || '');

  const updatedDebt: Debt = {
    ...debt,
    balance: safeTargetBalance,
  };

  if (kprAnnuityMethod && isKpr && (debt.kprScheme || 'annuity') === 'annuity') {
    updatedDebt.kprAnnuityMethod = kprAnnuityMethod;
    if (!updatedDebt.kprScheme) {
      updatedDebt.kprScheme = 'annuity';
    }
  }

  if (
    isKpr &&
    kprInitialPrincipal !== undefined &&
    Number.isFinite(Number(kprInitialPrincipal)) &&
    Number(kprInitialPrincipal) > 0
  ) {
    const safePlafon = Math.round(Number(kprInitialPrincipal));
    const currentPlafon =
      debt.propertyPrice && debt.downPayment !== undefined
        ? Math.max(0, Math.round(debt.propertyPrice - debt.downPayment))
        : null;
    if (currentPlafon !== safePlafon) {
      if (debt.propertyPrice && debt.propertyPrice >= safePlafon) {
        updatedDebt.downPayment = Math.max(0, Math.round(debt.propertyPrice - safePlafon));
      } else {
        const existingDp = Math.max(0, Math.round(Number(debt.downPayment) || 0));
        updatedDebt.propertyPrice = safePlafon + existingDp;
        updatedDebt.downPayment = existingDp;
      }
    }
  }

  if (interestRate !== undefined && Number.isFinite(Number(interestRate)) && Number(interestRate) >= 0) {
    const safeRate = Math.max(0, Number(interestRate));
    updatedDebt.interestRate = safeRate;
    if (isKpr && (debt.kprScheme || 'annuity') === 'annuity' && debt.fixedRate !== undefined) {
      updatedDebt.fixedRate = safeRate;
    }
  }

  if (minPayment !== undefined && Number.isFinite(Number(minPayment)) && Number(minPayment) >= 0) {
    updatedDebt.minPayment = Math.round(Number(minPayment));
  }

  let correctedTransaction: Transaction | null = null;
  let glAdjustmentTransaction: Transaction | null = null;
  let updatedTransactions = transactions;
  let principalChangeFromPaymentPatch = 0;

  if (paymentCorrection && paymentCorrection.transactionId) {
    const targetIdx = transactions.findIndex(
      (t) =>
        t.id === paymentCorrection.transactionId &&
        t.linkedDebtId === debt.id &&
        t.linkedDebtAction === 'pay'
    );
    if (targetIdx >= 0) {
      const originalTx = transactions[targetIdx];
      const safeAmount = normalizeAbsAmount(originalTx.amount);
      const prevPrincipalPart = originalTx.linkedKprBreakdown
        ? normalizeDebtPaymentBreakdown(safeAmount, originalTx.linkedKprBreakdown).principalPart
        : safeAmount;
      const safeInterest = Math.min(
        safeAmount,
        Math.max(0, Math.round(Number(paymentCorrection.interestPart) || 0))
      );
      const safePrincipal = Math.max(0, safeAmount - safeInterest);
      principalChangeFromPaymentPatch = safePrincipal - prevPrincipalPart;

      const effectiveCoa = resolveEffectiveKprCoaForEngine(baseCoaMapping, updatedDebt.kprCoaSnapshot);
      const principalCoaCode =
        originalTx.linkedKprBreakdown?.principalCoaCode ||
        (isKpr ? effectiveCoa.principalLiabilityCode : '2300');
      const interestCoaCode =
        originalTx.linkedKprBreakdown?.interestCoaCode ||
        (isKpr ? effectiveCoa.interestExpenseCode : '5810');
      const interestCategory =
        originalTx.linkedKprBreakdown?.interestCategory ||
        (isKpr ? effectiveCoa.interestExpenseCategory : 'Beban Bunga Pinjaman / KPR');

      const nextTx: Transaction = {
        ...originalTx,
        linkedKprBreakdown: {
          principalPart: safePrincipal,
          interestPart: safeInterest,
          principalCoaCode,
          interestCoaCode,
          interestCategory,
        },
      };

      correctedTransaction = nextTx;
      updatedTransactions = transactions.map((t, idx) => (idx === targetIdx ? nextTx : t));
    }
  }

  const glResidualDelta = Math.round(balanceDelta + principalChangeFromPaymentPatch);
  if (postGlAdjustment && Math.abs(glResidualDelta) >= 1) {
    const effectiveCoa = resolveEffectiveKprCoaForEngine(baseCoaMapping, updatedDebt.kprCoaSnapshot);
    const liabilityCoaCode = isKpr ? effectiveCoa.principalLiabilityCode : '2300';
    const absDelta = Math.abs(glResidualDelta);
    const isReduction = glResidualDelta < 0;
    const adjDate =
      adjustmentDate && /^\d{4}-\d{2}-\d{2}$/.test(adjustmentDate)
        ? adjustmentDate
        : toLocalYYYYMMDD();

    glAdjustmentTransaction = {
      id: `adj-debt-recon-${debt.id}-${Date.now()}`,
      date: adjDate,
      accountId: '',
      type: isReduction ? 'income' : 'expense',
      category: 'Penyesuaian Saldo Historis Utang',
      description: `Penyesuaian Non-Kas GL Rekonsiliasi Utang "${debt.name}" (${isReduction ? '-' : '+'}Rp ${absDelta.toLocaleString('id-ID')})`,
      amount: absDelta,
      isAdjustment: true,
      adjustmentType: 'reconciliation',
      linkedDebtId: debt.id,
      coaDebitCode: isReduction ? liabilityCoaCode : '3100',
      coaCreditCode: isReduction ? '3100' : liabilityCoaCode,
      reconciliationEvidenceReference: `RECON-DEBT-${debt.id}-${adjDate}`,
      reconciliationEvidenceConfirmedAt: new Date().toISOString(),
      reconciliationActualBalance: safeTargetBalance,
      reconciliationRecordedBalance: prevBalance,
    };

    updatedTransactions = [glAdjustmentTransaction, ...updatedTransactions];
  }

  return {
    updatedDebt,
    updatedTransactions,
    correctedTransaction,
    glAdjustmentTransaction,
    balanceDelta,
  };
}
