import type { Dispatch, SetStateAction } from 'react';
import type {
  Account,
  Debt,
  KprCoaMappingConfig,
  MonthlyClosingStatement,
  Transaction,
} from '../types';
import {
  CategoryNode,
  DEFAULT_CATEGORY_HIERARCHY,
  resolveCategoryIdByName,
} from '../categoryHierarchy';
import type { AccountCOA } from '../coaUtils';
import {
  applyTransactionsToAccounts,
  DebtReconciliationPayload,
  isCreditAccount,
  normalizeAbsAmount,
  reconcileDebtAndPaymentBreakdown,
  toLocalYYYYMMDD,
} from '../utils/accountingEngine';
import { resolveEffectiveKprCoaMapping } from '../utils/kprPresets';
import { findLockedClosingForDate } from '../utils/monthlyClosingAudit';
import { recordAuditEvent } from '../utils/auditLogger';
import { formatCurrencyIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';

export type DebtBankLinkInput =
  | string
  | {
      accountId: string;
      linkAccount?: boolean;
      disbursementMode?: 'cash' | 'direct_asset' | 'direct_expense';
      disbursementCoaCode?: string;
      transactionType?: 'income' | 'expense';
      postKprInitialCostsToJournal?: boolean;
      disbursementCashAmount?: number;
    };

export interface UseDebtAndKprHandlersParams {
  accounts: Account[];
  debts: Debt[];
  transactions: Transaction[];
  masterCategories?: CategoryNode[];
  coaList: AccountCOA[];
  kprCoaMapping: KprCoaMappingConfig;
  monthlyClosings: MonthlyClosingStatement[];
  setAccounts: Dispatch<SetStateAction<Account[]>>;
  setDebts: Dispatch<SetStateAction<Debt[]>>;
  setTransactions: Dispatch<SetStateAction<Transaction[]>>;
  requireWritePermission: (actionLabel: string) => boolean;
  generateUniqueId: (prefix: string) => string;
}

export function useDebtAndKprHandlers({
  accounts,
  debts,
  transactions,
  masterCategories = DEFAULT_CATEGORY_HIERARCHY,
  coaList: _coaList,
  kprCoaMapping,
  monthlyClosings,
  setAccounts,
  setDebts,
  setTransactions,
  requireWritePermission,
  generateUniqueId,
}: UseDebtAndKprHandlersParams) {
  const handleUpdateCreditAccountDetails = (
    accountId: string,
    updates: { startingBalance?: number; initialDebt?: number; openingDate?: string; name?: string }
  ) => {
    setAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id !== accountId) return acc;
        const safeStart =
          updates.startingBalance !== undefined
            ? normalizeAbsAmount(updates.startingBalance)
            : acc.startingBalance;
        const safeDebt =
          updates.initialDebt !== undefined
            ? normalizeAbsAmount(updates.initialDebt)
            : acc.initialDebt;
        const safeDate = updates.openingDate !== undefined ? updates.openingDate : acc.openingDate;
        const safeName = updates.name !== undefined ? updates.name : acc.name;
        const creditAccount = isCreditAccount(acc);
        const prevStart = normalizeAbsAmount(acc.creditLimit ?? acc.startingBalance);
        const prevInitDebt = normalizeAbsAmount(acc.initialDebt ?? 0);
        const nextInitDebt = creditAccount ? normalizeAbsAmount(safeDebt ?? prevInitDebt) : 0;
        const deltaStart = safeStart - prevStart;
        const deltaInitDebt = nextInitDebt - prevInitDebt;
        const nextCurrentBalance = creditAccount
          ? acc.currentBalance + deltaStart - deltaInitDebt
          : acc.currentBalance + deltaStart;
        const nextUsedLimit = creditAccount
          ? Math.max(0, safeStart - nextCurrentBalance)
          : acc.usedLimit;
        return {
          ...acc,
          name: safeName,
          startingBalance: safeStart,
          currentBalance: nextCurrentBalance,
          creditLimit: creditAccount ? safeStart : acc.creditLimit,
          initialDebt: creditAccount ? nextInitDebt : acc.initialDebt,
          usedLimit: nextUsedLimit,
          openingDate: safeDate,
          openingBalanceEntryId: acc.openingBalanceEntryId || `opening-${acc.id}`,
        };
      })
    );
  };

  const handleAddDebt = (newDebt: Omit<Debt, 'id'>, bankLink?: DebtBankLinkInput) => {
    if (!requireWritePermission('menambah data utang atau KPR')) return;
    const normalizedDebtBalance = normalizeAbsAmount(newDebt.balance);
    const normalizedDebtMinPayment = normalizeAbsAmount(newDebt.minPayment);
    const normalizedDownPayment = normalizeAbsAmount(newDebt.downPayment);
    const debtStartDate = newDebt.startDate || toLocalYYYYMMDD();
    const lockedDebtPeriod = findLockedClosingForDate(debtStartDate, monthlyClosings);
    if (lockedDebtPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedDebtPeriod.closingNumber} Terkunci`,
        message: `Pencatatan utang baru bertanggal ${debtStartDate} diblokir karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }
    const debtId = generateUniqueId('debt');
    recordAuditEvent({
      domain: 'debt',
      action: 'debt.created',
      summary: `Mencatat fasilitas utang "${newDebt.name}" sebesar ${formatCurrencyIDR(normalizedDebtBalance)}.`,
      entityId: debtId,
      metadata: {
        category: newDebt.category,
        balance: normalizedDebtBalance,
        interestRate: newDebt.interestRate,
      },
    });
    const d: Debt = {
      ...newDebt,
      balance: normalizedDebtBalance,
      minPayment: normalizedDebtMinPayment,
      ...(newDebt.downPayment !== undefined ? { downPayment: normalizedDownPayment } : {}),
      id: debtId,
    };
    setDebts((prev) => [...prev, d]);

    const shouldLinkAccount =
      typeof bankLink === 'string'
        ? Boolean(bankLink.trim())
        : Boolean(bankLink?.accountId && bankLink.linkAccount !== false);

    const resolvedAccountId = shouldLinkAccount
      ? typeof bankLink === 'string'
        ? bankLink
        : bankLink?.accountId
      : undefined;

    const shouldPostKprInitialCosts =
      typeof bankLink === 'object' && Boolean(bankLink?.postKprInitialCostsToJournal);

    if (resolvedAccountId) {
      const targetAcc = accounts.find((a) => a.id === resolvedAccountId);
      if (targetAcc) {
        const todayStr = toLocalYYYYMMDD();
        const isKprDebt = newDebt.category === 'KPR / Properti' || Boolean(newDebt.kprScheme);
        const effKprCoa = resolveEffectiveKprCoaMapping(kprCoaMapping, newDebt.kprCoaSnapshot);

        const disbursementMode: 'cash' | 'direct_asset' | 'direct_expense' =
          typeof bankLink === 'object' && bankLink?.disbursementMode
            ? bankLink.disbursementMode
            : typeof bankLink === 'object' && bankLink?.transactionType === 'income'
              ? 'cash'
              : isKprDebt
                ? 'direct_asset'
                : 'cash';

        const isDirect =
          disbursementMode === 'direct_asset' || disbursementMode === 'direct_expense';

        const resolvedCashDisbursementAmount =
          !isDirect &&
          typeof bankLink === 'object' &&
          typeof bankLink.disbursementCashAmount === 'number' &&
          bankLink.disbursementCashAmount > 0
            ? normalizeAbsAmount(bankLink.disbursementCashAmount)
            : normalizedDebtBalance;

        const primaryCat = isKprDebt
          ? effKprCoa.disbursementIncomeCategory || 'Pencairan KPR'
          : 'Penerimaan Utang Baru';
        const primaryCatId = resolveCategoryIdByName(primaryCat, masterCategories, 'income');

        const primaryTx: Transaction = {
          id: generateUniqueId('tx-debt'),
          date: todayStr,
          accountId: targetAcc.id,
          type: 'income',
          category: primaryCat,
          ...(primaryCatId ? { categoryId: primaryCatId } : {}),
          financialImpact:
            disbursementMode === 'direct_expense'
              ? 'expense'
              : disbursementMode === 'direct_asset'
                ? 'asset'
                : 'liability',
          description: isDirect
            ? isKprDebt
              ? `Pencairan KPR: ${newDebt.name} (Langsung Perolehan Properti)`
              : `Pencairan Pinjaman: ${newDebt.name} (Diteruskan langsung untuk ${disbursementMode === 'direct_asset' ? 'aset' : 'biaya'})`
            : isKprDebt
              ? `Pencairan KPR: ${newDebt.name} ke ${targetAcc.name}`
              : resolvedCashDisbursementAmount !== normalizedDebtBalance
                ? `Pencairan Bersih ${newDebt.name} ke ${targetAcc.name} (Total kewajiban ${formatCurrencyIDR(normalizedDebtBalance)})`
                : `Pencairan Pinjaman: ${newDebt.name} ke ${targetAcc.name}`,
          amount: resolvedCashDisbursementAmount,
          linkedDebtId: debtId,
          linkedDebtAction: 'create',
          debtDisbursementMode: disbursementMode,
        };

        const generatedTxs: Transaction[] = [primaryTx];
        // If upfront loan disbursement admin/provision fee was deducted from loan proceeds,
        // post companion non-cash direct_expense tx so Liability === Principal on Day 0.
        const upfrontLoanFeeDiff = !isDirect
          ? Math.round(normalizedDebtBalance - resolvedCashDisbursementAmount)
          : 0;
        if (upfrontLoanFeeDiff > 0) {
          const feeCat = 'Biaya Admin & Provisi Pinjaman';
          const feeCatId = resolveCategoryIdByName(feeCat, masterCategories, 'expense');
          generatedTxs.push({
            id: generateUniqueId('tx-debt-fee'),
            date: todayStr,
            accountId: targetAcc.id,
            type: 'income',
            category: feeCat,
            ...(feeCatId ? { categoryId: feeCatId } : {}),
            financialImpact: 'expense',
            description: `Biaya Admin Pencairan Pinjaman (Potong Plafon): ${newDebt.name}`,
            amount: upfrontLoanFeeDiff,
            linkedDebtId: debtId,
            linkedDebtAction: 'create',
            debtDisbursementMode: 'direct_expense',
          });
        }
        let totalInitialCashOutflow = 0;

        if (isKprDebt && shouldPostKprInitialCosts) {
          const dpAmount = Math.round(normalizedDownPayment);
          if (dpAmount > 0) {
            const dpCat = 'Uang Muka (DP) KPR';
            const dpCatId = resolveCategoryIdByName(dpCat, masterCategories, 'expense');
            generatedTxs.push({
              id: generateUniqueId('tx-kpr-dp'),
              date: todayStr,
              accountId: targetAcc.id,
              type: 'expense',
              category: dpCat,
              ...(dpCatId ? { categoryId: dpCatId } : {}),
              financialImpact: 'asset',
              description: `Uang Muka (DP) Properti KPR: ${newDebt.name}`,
              amount: dpAmount,
              linkedDebtId: debtId,
            });
            totalInitialCashOutflow += dpAmount;
          }

          if (newDebt.kprFeesSummary) {
            const provisiLegalFee = Math.round(
              normalizeAbsAmount(newDebt.kprFeesSummary.provisiFee) +
                normalizeAbsAmount(newDebt.kprFeesSummary.adminFee) +
                normalizeAbsAmount(newDebt.kprFeesSummary.appraisalFee) +
                normalizeAbsAmount(newDebt.kprFeesSummary.notaryAjbFee)
            );
            if (provisiLegalFee > 0) {
              const provCat = 'Biaya Provisi & Admin KPR';
              const provCatId = resolveCategoryIdByName(provCat, masterCategories, 'expense');
              generatedTxs.push({
                id: generateUniqueId('tx-kpr-admin'),
                date: todayStr,
                accountId: targetAcc.id,
                type: 'expense',
                category: provCat,
                ...(provCatId ? { categoryId: provCatId } : {}),
                financialImpact: 'expense',
                description: `Biaya Provisi, Admin, Appraisal & Notaris KPR: ${newDebt.name}`,
                amount: provisiLegalFee,
                linkedDebtId: debtId,
              });
              totalInitialCashOutflow += provisiLegalFee;
            }

            const taxInsuranceFee = Math.round(
              normalizeAbsAmount(newDebt.kprFeesSummary.bphtbTax) +
                normalizeAbsAmount(newDebt.kprFeesSummary.insuranceFee)
            );
            if (taxInsuranceFee > 0) {
              const taxCat = 'Pajak Properti (BPHTB & PBB)';
              const taxCatId = resolveCategoryIdByName(taxCat, masterCategories, 'expense');
              generatedTxs.push({
                id: generateUniqueId('tx-kpr-tax'),
                date: todayStr,
                accountId: targetAcc.id,
                type: 'expense',
                category: taxCat,
                ...(taxCatId ? { categoryId: taxCatId } : {}),
                financialImpact: 'expense',
                description: `BPHTB & Asuransi Akad KPR: ${newDebt.name}`,
                amount: taxInsuranceFee,
                linkedDebtId: debtId,
              });
              totalInitialCashOutflow += taxInsuranceFee;
            }
          }
        }

        setTransactions((prev) => [...generatedTxs, ...prev]);
        setAccounts((prevAccounts) =>
          applyTransactionsToAccounts(prevAccounts, generatedTxs, 'apply')
        );

        const initialFeeNote =
          totalInitialCashOutflow > 0
            ? ` + ${generatedTxs.length - 1} transaksi DP & biaya akad (${formatCurrencyIDR(totalInitialCashOutflow)})`
            : '';

        showToast({
          type: 'success',
          title: 'Hutang & Rekening Tersinkronisasi',
          message: isDirect
            ? `Hutang "${newDebt.name}" dicatat dan diteruskan langsung ke ${disbursementMode === 'direct_asset' ? 'aset' : 'biaya'} (${formatCurrencyIDR(normalizedDebtBalance)})${initialFeeNote}. Saldo kas fisik ${targetAcc.name} tidak berubah.`
            : resolvedCashDisbursementAmount !== normalizedDebtBalance
              ? `Hutang "${newDebt.name}" dicatat (${formatCurrencyIDR(normalizedDebtBalance)}) dan dana cair bersih ${formatCurrencyIDR(resolvedCashDisbursementAmount)} masuk ke ${targetAcc.name}${initialFeeNote}.`
              : `Hutang "${newDebt.name}" dicatat dan dana cair sebesar ${formatCurrencyIDR(normalizedDebtBalance)} masuk ke ${targetAcc.name}${initialFeeNote}.`,
          duration: 4500,
        });
      } else {
        showToast({
          type: 'warning',
          title: 'Akun Terhubung Tidak Ditemukan',
          message: `Hutang "${newDebt.name}" disimpan, namun akun bank tujuan tidak ditemukan untuk sinkronisasi saldo.`,
          duration: 5000,
        });
      }
    }
  };

  const handleDeleteDebt = (id: string) => {
    if (!requireWritePermission('menghapus data utang')) return;
    const targetDebt = debts.find((d) => d.id === id);
    setDebts((prev) => prev.filter((d) => d.id !== id));
    recordAuditEvent({
      domain: 'debt',
      action: 'debt.deleted',
      severity: 'warning',
      summary: `Menghapus data utang "${targetDebt?.name || id}".`,
      entityId: id,
    });
  };

  const handleReconcileDebt = (payload: DebtReconciliationPayload) => {
    if (!requireWritePermission('merekonsiliasi saldo utang / KPR')) return;
    const targetDebt = debts.find((d) => d.id === payload.debtId);
    if (!targetDebt) {
      showToast({
        type: 'warning',
        title: 'Utang Tidak Ditemukan',
        message: 'Data utang/KPR yang ingin dikoreksi tidak ditemukan.',
        duration: 4000,
      });
      return;
    }

    let effectivePaymentCorrection = payload.paymentCorrection ?? null;
    let skippedLockedTxDate: string | null = null;
    if (effectivePaymentCorrection?.transactionId) {
      const targetTx = transactions.find(
        (t) =>
          t.id === effectivePaymentCorrection?.transactionId &&
          t.linkedDebtId === targetDebt.id &&
          t.linkedDebtAction === 'pay'
      );
      if (targetTx && findLockedClosingForDate(targetTx.date, monthlyClosings)) {
        skippedLockedTxDate = targetTx.date;
        effectivePaymentCorrection = null;
      }
    }

    const wantsGlAdjustment = payload.postGlAdjustment ?? true;
    const effectiveAdjustmentDate =
      payload.adjustmentDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.adjustmentDate)
        ? payload.adjustmentDate
        : toLocalYYYYMMDD();
    let effectivePostGlAdjustment = wantsGlAdjustment;
    let skippedLockedAdjDate: string | null = null;
    if (
      wantsGlAdjustment &&
      findLockedClosingForDate(effectiveAdjustmentDate, monthlyClosings)
    ) {
      skippedLockedAdjDate = effectiveAdjustmentDate;
      effectivePostGlAdjustment = false;
    }

    const result = reconcileDebtAndPaymentBreakdown({
      debt: targetDebt,
      transactions,
      targetBalance: payload.targetBalance,
      kprAnnuityMethod: payload.kprAnnuityMethod,
      kprInitialPrincipal: payload.kprInitialPrincipal,
      interestRate: payload.interestRate,
      minPayment: payload.minPayment,
      paymentCorrection: effectivePaymentCorrection,
      baseCoaMapping: kprCoaMapping,
      postGlAdjustment: effectivePostGlAdjustment,
      adjustmentDate: effectiveAdjustmentDate,
    });

    setDebts((prev) =>
      prev.map((d) => (d.id === targetDebt.id ? result.updatedDebt : d))
    );

    if (result.correctedTransaction || result.glAdjustmentTransaction) {
      setTransactions(result.updatedTransactions);
    }

    recordAuditEvent({
      domain: 'debt',
      action: 'debt.reconciled',
      severity: 'info',
      summary: `Rekonsiliasi saldo "${targetDebt.name}" dari ${formatCurrencyIDR(targetDebt.balance)} menjadi ${formatCurrencyIDR(result.updatedDebt.balance)}${
        result.correctedTransaction?.linkedKprBreakdown
          ? ` + koreksi rincian bayar ${result.correctedTransaction.date} (Pokok ${formatCurrencyIDR(result.correctedTransaction.linkedKprBreakdown.principalPart ?? 0)} / Bunga ${formatCurrencyIDR(result.correctedTransaction.linkedKprBreakdown.interestPart ?? 0)})`
          : ''
      }${result.glAdjustmentTransaction ? ` + jurnal penyesuaian GL ${formatCurrencyIDR(result.glAdjustmentTransaction.amount)}` : ''}.`,
      entityId: targetDebt.id,
      metadata: {
        previousBalance: targetDebt.balance,
        newBalance: result.updatedDebt.balance,
        kprAnnuityMethod: result.updatedDebt.kprAnnuityMethod,
        correctedTxId: result.correctedTransaction?.id,
        glAdjustmentTxId: result.glAdjustmentTransaction?.id,
      },
    });

    if (skippedLockedTxDate || skippedLockedAdjDate) {
      const lockedNotes = [
        skippedLockedTxDate
          ? `transaksi cicilan tgl ${skippedLockedTxDate} berada pada periode Tutup Buku terkunci`
          : null,
        skippedLockedAdjDate
          ? `jurnal penyesuaian GL tgl ${skippedLockedAdjDate} dibatalkan karena periode tersebut sudah dikunci`
          : null,
      ]
        .filter(Boolean)
        .join(' dan ');
      showToast({
        type: 'warning',
        title: 'Saldo Utang Diperbarui (Sebagian Terkunci)',
        message: `Saldo pokok "${targetDebt.name}" diperbarui ke ${formatCurrencyIDR(result.updatedDebt.balance)}, namun ${lockedNotes}.`,
        duration: 6000,
      });
    } else {
      const txDetail = result.correctedTransaction?.linkedKprBreakdown
        ? ` Rincian cicilan ${result.correctedTransaction.date} dikoreksi menjadi Pokok ${formatCurrencyIDR(result.correctedTransaction.linkedKprBreakdown.principalPart ?? 0)} & Bunga ${formatCurrencyIDR(result.correctedTransaction.linkedKprBreakdown.interestPart ?? 0)}.`
        : '';
      showToast({
        type: 'success',
        title: 'Saldo & Rincian Utang Diselaraskan',
        message: `"${targetDebt.name}" diperbarui ke ${formatCurrencyIDR(result.updatedDebt.balance)} dan otomatis tersinkron ke database.${txDetail} Saldo rekening kas/bank Anda tetap aman tidak berubah.`,
        duration: 5500,
      });
    }
  };

  return {
    handleUpdateCreditAccountDetails,
    handleAddDebt,
    handleDeleteDebt,
    handleReconcileDebt,
  };
}
