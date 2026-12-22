import type { Dispatch, SetStateAction } from 'react';
import {
  CategoryNode,
  DEFAULT_CATEGORY_HIERARCHY,
  resolveCategoryIdByName,
} from '../categoryHierarchy';
import type { AccountCOA } from '../coaUtils';
import { getAccountCoaMapping } from '../coaUtils';
import type {
  Account,
  Debt,
  EmergencyFundTransaction,
  InvestmentAsset,
  KprCoaMappingConfig,
  MonthlyClosingStatement,
  Transaction,
  User,
} from '../types';
import {
  applyAccountBalanceChange,
  applyCreditBillPayment,
  getAccountCreditBill,
  getTransactionAccountDelta,
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  resolveDebtInstallmentAccounting,
} from '../utils/accountingEngine';
import { recordAuditEvent } from '../utils/auditLogger';
import { formatCurrencyIDR } from '../utils/formatters';
import { computeGoldAwareBuyUpdate } from '../utils/goldPricing';
import { resolveEffectiveKprCoaMapping } from '../utils/kprPresets';
import { findLockedClosingForDate } from '../utils/monthlyClosingAudit';
import {
  enqueueOfflineTransaction,
  loadOfflineTransactionQueue,
} from '../utils/offlineQueueEngine';
import { showToast } from '../utils/toast';
import type { WorkspacePermissionAction } from '../utils/workspaceEntityEngine';

export type AddTransactionInput = Omit<Transaction, 'id'> & {
  id?: string;
  linkedDebtId?: string;
  linkedDebtAction?: 'create' | 'pay';
  linkedInvestmentId?: string;
  linkedInvestmentAction?: 'buy' | 'sell';
  linkedFixedAssetId?: string;
  linkedFixedAssetAction?: 'buy';
  unitPrice?: number;
  units?: number;
  unitName?: string;
  newDebtDetails?: {
    name: string;
    interestRate: number;
    minPayment: number;
    purpose: 'productive' | 'consumptive';
    category: string;
    disbursementMode: 'cash' | 'direct_asset' | 'direct_expense';
    disbursementCoaCode?: string;
  };
  newInvestmentDetails?: {
    name: string;
    category: string;
    unitPrice?: number;
    buybackUnitPrice?: number;
    units?: number;
    unitName?: string;
  };
};

export interface UseTransactionCreationHandlerParams {
  currentUser: User | null;
  accounts: Account[];
  debts: Debt[];
  investments: InvestmentAsset[];
  masterCategories?: CategoryNode[];
  coaList: AccountCOA[];
  kprCoaMapping: KprCoaMappingConfig;
  monthlyClosings: MonthlyClosingStatement[];
  canPerform: (action: WorkspacePermissionAction) => boolean;
  setTransactions: Dispatch<SetStateAction<Transaction[]>>;
  setAccounts: Dispatch<SetStateAction<Account[]>>;
  setEmergencyTransactions: Dispatch<SetStateAction<EmergencyFundTransaction[]>>;
  setDebts: Dispatch<SetStateAction<Debt[]>>;
  setInvestments: Dispatch<SetStateAction<InvestmentAsset[]>>;
  setOfflinePendingCount: Dispatch<SetStateAction<number>>;
}

/**
 * Extracted from App.tsx: encapsulates single-transaction creation, offline capture queueing,
 * locked-period guards, debt/KPR installment splitting, emergency-fund mirroring, and
 * gold-aware investment buy/sell cost-basis accounting.
 */
export function useTransactionCreationHandler({
  currentUser,
  accounts,
  debts,
  investments,
  masterCategories = DEFAULT_CATEGORY_HIERARCHY,
  coaList,
  kprCoaMapping,
  monthlyClosings,
  canPerform,
  setTransactions,
  setAccounts,
  setEmergencyTransactions,
  setDebts,
  setInvestments,
  setOfflinePendingCount,
}: UseTransactionCreationHandlerParams) {
  const handleAddTransaction = (newTx: AddTransactionInput): boolean => {
    if (!canPerform('write_transaction')) {
      showToast({
        type: 'warning',
        title: 'Mode Auditor (Hanya Baca)',
        message: 'Peran Auditor tidak diizinkan menambahkan transaksi baru.',
        duration: 4500,
      });
      return false;
    }

    // Offline capture queue: when browser has no connectivity, save transaction locally and replay once back online
    if (typeof navigator !== 'undefined' && !navigator.onLine && currentUser?.username) {
      enqueueOfflineTransaction(currentUser.username, newTx);
      setOfflinePendingCount(loadOfflineTransactionQueue(currentUser.username).length);
      showToast({
        type: 'info',
        title: 'Disimpan di Antrean Offline',
        message: `"${newTx.description || newTx.category}" tersimpan secara lokal dan otomatis disinkronkan saat koneksi kembali.`,
        duration: 4500,
      });
      return true;
    }

    // Period Lock Guard: block creating entries inside a closed & locked monthly period
    const lockedPeriod = findLockedClosingForDate(newTx.date, monthlyClosings);
    if (lockedPeriod) {
      recordAuditEvent({
        domain: 'closing_audit',
        action: 'period_lock.blocked_create',
        severity: 'warning',
        summary: `Penambahan transaksi ${newTx.date} diblokir oleh periode terkunci ${lockedPeriod.closingNumber}.`,
        metadata: { date: newTx.date, closingNumber: lockedPeriod.closingNumber },
      });
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Transaksi bertanggal ${newTx.date} tidak dapat ditambahkan karena periode ${lockedPeriod.periodKey} sudah ditutup (Done). Buka kembali periode di Laporan -> Tutup Buku & Paket Audit bila diperlukan.`,
        duration: 6000,
      });
      return false;
    }

    // Normalisasi Math.abs sejak gerbang masuk agar validasi & delta saldo selalu konsisten
    const normalizedAmount = normalizeAbsAmount(newTx.amount);

    // Protection & validation for unified Debt / KPR installment payment or payoff
    let payTargetLabel = '';
    let isFullDebtPayoff = false;
    let resolvedDebtAccounting: ReturnType<typeof resolveDebtInstallmentAccounting> | null = null;
    if (newTx.linkedDebtAction === 'pay') {
      if (!newTx.linkedDebtId) {
        showToast({
          type: 'warning',
          title: 'Pilih Target Hutang / KPR',
          message: 'Silakan pilih hutang atau cicilan KPR yang ingin dibayar terlebih dahulu.',
          duration: 4500,
        });
        return false;
      }

      if (normalizedAmount <= 0) {
        showToast({
          type: 'warning',
          title: 'Nominal Tidak Valid',
          message: 'Masukkan nominal pembayaran cicilan yang lebih besar dari Rp 0.',
          duration: 4500,
        });
        return false;
      }

      const paymentSource = accounts.find((a) => a.id === newTx.accountId);
      if (!paymentSource) {
        showToast({
          type: 'error',
          title: 'Akun Sumber Tidak Valid',
          message: 'Silakan pilih rekening sumber dana yang valid untuk membayar cicilan.',
          duration: 5000,
        });
        return false;
      }

      if (paymentSource.currentBalance < normalizedAmount) {
        showToast({
          type: 'error',
          title: 'Dana Tidak Mencukupi',
          message: `Saldo ${paymentSource.name} (${formatCurrencyIDR(paymentSource.currentBalance)}) tidak cukup untuk membayar cicilan sebesar ${formatCurrencyIDR(normalizedAmount)}.`,
          duration: 6000,
        });
        return false;
      }

      if (newTx.linkedDebtId.startsWith('acc-debt-')) {
        const targetAccId = newTx.linkedDebtId.replace('acc-debt-', '');
        if (targetAccId === paymentSource.id) {
          showToast({
            type: 'warning',
            title: 'Rekening Pembayar Sama',
            message: 'Pilih rekening kas/bank lain sebagai sumber dana pembayaran tagihan ini.',
            duration: 5000,
          });
          return false;
        }
        const targetDebtAcc = accounts.find((a) => a.id === targetAccId);
        if (!targetDebtAcc) {
          showToast({
            type: 'error',
            title: 'Tagihan Tidak Ditemukan',
            message: 'Data tagihan kartu kredit/paylater tidak ditemukan.',
            duration: 5000,
          });
          return false;
        }
        const currentDebtBal = getAccountCreditBill(targetDebtAcc);
        if (normalizedAmount > currentDebtBal) {
          showToast({
            type: 'warning',
            title: 'Nominal Melebihi Sisa Tagihan',
            message: `Nominal bayar (${formatCurrencyIDR(normalizedAmount)}) melebihi sisa tagihan "${targetDebtAcc.name}" (${formatCurrencyIDR(currentDebtBal)}).`,
            duration: 5000,
          });
          return false;
        }
        payTargetLabel = targetDebtAcc.name;
        isFullDebtPayoff = currentDebtBal - normalizedAmount <= 0;
      } else {
        const matchedDebt = debts.find((d) => d.id === newTx.linkedDebtId);
        if (!matchedDebt) {
          showToast({
            type: 'error',
            title: 'Hutang Tidak Ditemukan',
            message: 'Data hutang atau KPR yang dipilih tidak tersedia atau sudah dihapus.',
            duration: 5000,
          });
          return false;
        }
        const bankCoa = getAccountCoaMapping(paymentSource, coaList);
        resolvedDebtAccounting = resolveDebtInstallmentAccounting({
          tx: {
            amount: normalizedAmount,
            date: newTx.date,
            coaDebitCode: newTx.coaDebitCode,
            coaCreditCode: newTx.coaCreditCode,
            linkedKprBreakdown: newTx.linkedKprBreakdown,
          },
          debt: matchedDebt,
          baseCoaMapping: kprCoaMapping,
          sourceAccountCoaCode: bankCoa.code,
        });
        const principalPayAmt = resolvedDebtAccounting.principalPayAmount;
        const uncappedPrincipalPay = Math.max(
          0,
          normalizedAmount - resolvedDebtAccounting.interestExpenseAmount
        );
        if (uncappedPrincipalPay > matchedDebt.balance + 0.01 || principalPayAmt > matchedDebt.balance + 0.01) {
          showToast({
            type: 'warning',
            title: 'Pokok Melebihi Sisa Hutang',
            message: `Porsi pokok pembayaran (${formatCurrencyIDR(uncappedPrincipalPay)}) melebihi sisa pokok "${matchedDebt.name}" (${formatCurrencyIDR(matchedDebt.balance)}).`,
            duration: 5000,
          });
          return false;
        }
        payTargetLabel = matchedDebt.name;
        isFullDebtPayoff = matchedDebt.balance - principalPayAmt <= 0;
      }
    }

    const txUnitPrice = newTx.unitPrice || newTx.newInvestmentDetails?.unitPrice;
    const txUnits = newTx.units || newTx.newInvestmentDetails?.units;
    const txUnitName = newTx.unitName || newTx.newInvestmentDetails?.unitName;

    const txId = newTx.id || `tx-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    // Pre-generate linked entity IDs so tx carries exact two-way references
    let resolvedDebtId = newTx.linkedDebtId;
    if (newTx.linkedDebtAction === 'create' && newTx.newDebtDetails && !resolvedDebtId) {
      resolvedDebtId = `debt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    }

    let resolvedInvestmentId = newTx.linkedInvestmentId;
    if (newTx.linkedInvestmentAction === 'buy' && newTx.newInvestmentDetails && !resolvedInvestmentId) {
      const nameLower = newTx.newInvestmentDetails.name.toLowerCase().trim();
      const existingInv = investments.find((inv) => inv.name.toLowerCase().trim() === nameLower);
      resolvedInvestmentId = existingInv
        ? existingInv.id
        : `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    }

    const isEmergencyAddition =
      newTx.category === 'Tabungan Darurat' && newTx.type === 'saving';
    const isEmergencyReduction = newTx.category === 'Pencairan Dana Darurat';
    const resolvedEmergencyTxId =
      isEmergencyAddition || isEmergencyReduction
        ? `etx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
        : undefined;

    let resolvedCoaDebitCode = resolvedDebtAccounting?.coaDebitCode || newTx.coaDebitCode;
    let resolvedCoaCreditCode = resolvedDebtAccounting?.coaCreditCode || newTx.coaCreditCode;
    if (
      (!resolvedCoaDebitCode || !resolvedCoaCreditCode) &&
      newTx.linkedDebtAction === 'pay' &&
      resolvedDebtId &&
      !resolvedDebtId.startsWith('acc-debt-')
    ) {
      const targetDebt = debts.find((d) => d.id === resolvedDebtId);
      const isKprDebt = Boolean(targetDebt && (targetDebt.category === 'KPR / Properti' || Boolean(targetDebt.kprScheme)));
      if (isKprDebt && targetDebt) {
        const payAcc = accounts.find((a) => a.id === newTx.accountId);
        const bankCoa = payAcc ? getAccountCoaMapping(payAcc, coaList) : { code: '1200', name: 'Bank' };
        const effKpr = resolveEffectiveKprCoaMapping(kprCoaMapping, targetDebt.kprCoaSnapshot);
        resolvedCoaDebitCode = effKpr.principalLiabilityCode;
        resolvedCoaCreditCode = bankCoa.code;
      }
    }

    const rawKprBreakdown = resolvedDebtAccounting?.linkedKprBreakdown ?? newTx.linkedKprBreakdown;
    const resolvedKprBreakdown = rawKprBreakdown
      ? {
          ...rawKprBreakdown,
          principalCategoryId:
            rawKprBreakdown.principalCategoryId ||
            resolveCategoryIdByName(newTx.category, masterCategories, 'expense'),
          interestCategoryId:
            rawKprBreakdown.interestCategoryId ||
            resolveCategoryIdByName(
              rawKprBreakdown.interestCategory ||
                kprCoaMapping.interestExpenseCategory ||
                'Beban Bunga KPR',
              masterCategories,
              'expense'
            ),
        }
      : undefined;
    if (
      newTx.linkedDebtAction === 'create' &&
      /kpr|properti/i.test(newTx.newDebtDetails?.category || newTx.category)
    ) {
      resolvedCoaCreditCode = resolvedCoaCreditCode || kprCoaMapping.principalLiabilityCode;
    }

    const soldInvestment =
      newTx.linkedInvestmentAction === 'sell'
        ? investments.find((investment) => investment.id === resolvedInvestmentId)
        : undefined;
    const soldInvestmentQuantity = soldInvestment?.quantity ?? soldInvestment?.units ?? 0;
    const sellFeeOrTax =
      newTx.linkedInvestmentAction === 'sell' ? normalizeAbsAmount(newTx.investmentFeeOrTax) : 0;
    const soldInvestmentPrice =
      txUnitPrice ||
      soldInvestment?.unitPrice ||
      soldInvestment?.currentUnitPrice ||
      (soldInvestmentQuantity > 0 ? soldInvestment.balance / soldInvestmentQuantity : 0);
    const soldQuantity =
      txUnits && txUnits > 0
        ? txUnits
        : soldInvestmentPrice > 0
          ? (normalizedAmount + sellFeeOrTax) / soldInvestmentPrice
          : 0;
    if (
      newTx.linkedInvestmentAction === 'sell' &&
      soldInvestment &&
      soldInvestmentQuantity > 0 &&
      soldQuantity > soldInvestmentQuantity + 1e-6
    ) {
      showToast({
        type: 'warning',
        title: 'Unit Penjualan Melebihi Kepemilikan',
        message: `Jumlah jual (${Number(soldQuantity.toFixed(4))} ${soldInvestment.unitName || 'Unit'}) melebihi kepemilikan "${soldInvestment.name}" (${Number(soldInvestmentQuantity.toFixed(4))} ${soldInvestment.unitName || 'Unit'}).`,
        duration: 5000,
      });
      return false;
    }
    const avgCostPerUnit =
      soldInvestment && soldInvestment.purchaseUnitPrice !== undefined && soldInvestment.purchaseUnitPrice > 0
        ? normalizeAbsAmount(soldInvestment.purchaseUnitPrice)
        : soldInvestment && soldInvestmentQuantity > 0
          ? normalizeAbsAmount(soldInvestment.initialCapital ?? soldInvestment.balance) / soldInvestmentQuantity
          : 0;
    const isFullLiquidation =
      Boolean(soldInvestment) &&
      soldInvestmentQuantity > 0 &&
      soldQuantity >= soldInvestmentQuantity - 1e-6;
    const investmentCostBasis =
      soldInvestment && soldQuantity > 0
        ? isFullLiquidation
          ? normalizeAbsAmount(soldInvestment.initialCapital ?? soldInvestment.balance)
          : Math.min(
              normalizeAbsAmount(soldInvestment.initialCapital ?? soldInvestment.balance),
              soldQuantity * avgCostPerUnit
            )
        : undefined;

    const resolvedCategoryId =
      newTx.categoryId || resolveCategoryIdByName(newTx.category, masterCategories, newTx.type);

    const tx: Transaction = {
      id: txId,
      date: newTx.date,
      accountId: newTx.accountId,
      type: newTx.type,
      ...(newTx.receiptType ? { receiptType: newTx.receiptType } : {}),
      category: newTx.category,
      ...(resolvedCategoryId ? { categoryId: resolvedCategoryId } : {}),
      ...(newTx.financialImpact ? { financialImpact: newTx.financialImpact } : {}),
      description: newTx.description,
      amount: normalizedAmount,
      ...(resolvedCoaDebitCode ? { coaDebitCode: resolvedCoaDebitCode } : {}),
      ...(resolvedCoaCreditCode ? { coaCreditCode: resolvedCoaCreditCode } : {}),
      ...(resolvedKprBreakdown ? { linkedKprBreakdown: resolvedKprBreakdown } : {}),
      linkedDebtId: resolvedDebtId,
      linkedDebtAction: newTx.linkedDebtAction,
      linkedInvestmentId: resolvedInvestmentId,
      linkedInvestmentAction: newTx.linkedInvestmentAction,
      linkedFixedAssetId: newTx.linkedFixedAssetId,
      linkedFixedAssetAction: newTx.linkedFixedAssetAction,
      linkedEmergencyTxId: resolvedEmergencyTxId,
      debtDisbursementMode: newTx.debtDisbursementMode,
      debtDisbursementCoaCode: newTx.debtDisbursementCoaCode,
      unitPrice: txUnitPrice,
      units: txUnits,
      unitName: txUnitName,
      ...(sellFeeOrTax > 0 ? { investmentFeeOrTax: sellFeeOrTax } : {}),
      ...(newTx.investmentTaxTreatment ? { investmentTaxTreatment: newTx.investmentTaxTreatment } : {}),
      ...(investmentCostBasis !== undefined ? { investmentCostBasis } : {}),
      ...(newTx.isReimbursable ? { isReimbursable: true } : {}),
      ...(newTx.reimbursementStatus ? { reimbursementStatus: newTx.reimbursementStatus } : {}),
      ...(newTx.reimbursementCounterparty ? { reimbursementCounterparty: newTx.reimbursementCounterparty } : {}),
      ...(newTx.linkedReimbursementSourceTxId
        ? { linkedReimbursementSourceTxId: newTx.linkedReimbursementSourceTxId }
        : {}),
      ...(newTx.receiptImageDataUrl ? { receiptImageDataUrl: newTx.receiptImageDataUrl } : {}),
      ...(newTx.receiptFileName ? { receiptFileName: newTx.receiptFileName } : {}),
      ...(newTx.receiptAttachedAt ? { receiptAttachedAt: newTx.receiptAttachedAt } : {}),
      ...(newTx.receiptNote ? { receiptNote: newTx.receiptNote } : {}),
      ...(newTx.originalCurrency ? { originalCurrency: newTx.originalCurrency } : {}),
      ...(newTx.originalAmount !== undefined ? { originalAmount: newTx.originalAmount } : {}),
      ...(newTx.fxRateToIdr !== undefined ? { fxRateToIdr: newTx.fxRateToIdr } : {}),
      ...(newTx.matchedRuleId ? { matchedRuleId: newTx.matchedRuleId } : {}),
    };

    setTransactions((prev) => [tx, ...prev]);

    // Update the associated account balance via unified engine
    setAccounts((prevAccounts) =>
      prevAccounts.map((acc) => {
        if (acc.id === tx.accountId) {
          return applyAccountBalanceChange(acc, getTransactionAccountDelta(tx));
        }
        return acc;
      })
    );

    // Interconnected accounting handlers

    // 1. DANA DARURAT Integration (Single entry with bidirectional link)
    if (resolvedEmergencyTxId && (isEmergencyAddition || isEmergencyReduction)) {
      const sourceAcc = accounts.find((a) => a.id === tx.accountId);
      const etx: EmergencyFundTransaction = {
        id: resolvedEmergencyTxId,
        date: tx.date,
        type: isEmergencyAddition ? 'addition' : 'reduction',
        amount: tx.amount,
        location: sourceAcc ? sourceAcc.name : 'Rekening Utama',
        description:
          tx.description ||
          (isEmergencyAddition ? 'Penyisihan Dana Darurat Bulanan' : 'Pencairan Dana Darurat'),
        linkedTransactionId: tx.id,
      };
      setEmergencyTransactions((prev) => [...prev, etx]);
    }

    // 2. HUTANG Integration
    if (newTx.linkedDebtAction === 'pay' && resolvedDebtId) {
      if (resolvedDebtId.startsWith('acc-debt-')) {
        const targetAccId = resolvedDebtId.replace('acc-debt-', '');
        setAccounts((prevAccounts) =>
          prevAccounts.map((acc) => {
            if (acc.id === targetAccId) {
              return applyCreditBillPayment(acc, tx.amount, 'pay');
            }
            return acc;
          })
        );
      } else {
        const principalPayAmt = tx.linkedKprBreakdown
          ? normalizeDebtPaymentBreakdown(tx.amount, tx.linkedKprBreakdown).principalPart
          : (resolvedDebtAccounting?.principalPayAmount ?? tx.amount);
        setDebts((prevDebts) =>
          prevDebts.map((d) => {
            if (d.id === resolvedDebtId) {
              return {
                ...d,
                balance: Math.max(0, d.balance - principalPayAmt),
              };
            }
            return d;
          })
        );
      }

      if (payTargetLabel) {
        showToast({
          type: 'success',
          title: isFullDebtPayoff ? 'Pelunasan Hutang / KPR Berhasil' : 'Pembayaran Cicilan Berhasil',
          message: isFullDebtPayoff
            ? `"${payTargetLabel}" sebesar ${formatCurrencyIDR(tx.amount)} telah lunas dan tercatat di Jurnal Transaksi.`
            : `Cicilan ${formatCurrencyIDR(tx.amount)} untuk "${payTargetLabel}" berhasil dicatat dan saldo hutang diperbarui.`,
          duration: 4500,
        });
      }
    } else if (newTx.linkedDebtAction === 'create' && newTx.newDebtDetails && resolvedDebtId) {
      const d: Debt = {
        id: resolvedDebtId,
        name: newTx.newDebtDetails.name,
        balance: tx.amount,
        interestRate: newTx.newDebtDetails.interestRate,
        minPayment: newTx.newDebtDetails.minPayment,
        purpose: newTx.newDebtDetails.purpose,
        category: newTx.newDebtDetails.category,
        dueDay: 15,
      };
      setDebts((prev) => [...prev, d]);
    }

    // 3. INVESTASI Integration
    if (newTx.linkedInvestmentAction === 'buy' && newTx.newInvestmentDetails) {
      setInvestments((prevInv) => {
        const nameLower = newTx.newInvestmentDetails!.name.toLowerCase().trim();
        const existingIndex = prevInv.findIndex(
          (inv) =>
            (resolvedInvestmentId && inv.id === resolvedInvestmentId) ||
            inv.name.toLowerCase().trim() === nameLower
        );

        let addedQty = 1;
        let buyUnitPrice = tx.amount;

        if (txUnits && txUnits > 0 && txUnitPrice && txUnitPrice > 0) {
          addedQty = txUnits;
          buyUnitPrice = txUnitPrice;
        } else if (txUnitPrice && txUnitPrice > 0) {
          buyUnitPrice = txUnitPrice;
          addedQty = tx.amount / txUnitPrice;
        } else if (txUnits && txUnits > 0) {
          addedQty = txUnits;
          buyUnitPrice = tx.amount / txUnits;
        }

        if (existingIndex > -1) {
          return prevInv.map((inv, idx) => {
            if (idx === existingIndex) {
              const buyUpdate = computeGoldAwareBuyUpdate({
                existing: inv,
                name: newTx.newInvestmentDetails!.name,
                category: newTx.newInvestmentDetails!.category,
                unitName: txUnitName || inv.unitName,
                buyAmount: tx.amount,
                addedQty,
                buyUnitPrice,
                buybackUnitPrice: newTx.newInvestmentDetails?.buybackUnitPrice,
              });
              const prevPrice = inv.currentUnitPrice ?? inv.unitPrice ?? buyUpdate.newAvgBuyPrice;
              const changePct =
                prevPrice > 0
                  ? ((buyUpdate.effectiveValuationUnitPrice - prevPrice) / prevPrice) * 100
                  : 0;
              const existingHist = inv.priceHistory || [];
              const nextHist = buyUpdate.shouldRecordValuationHistory
                ? [
                    ...existingHist.filter((ph) => ph.date !== tx.date),
                    {
                      id: `ph-buy-${tx.id}`,
                      assetId: inv.id,
                      assetName: inv.name,
                      date: tx.date,
                      unitPrice: buyUpdate.effectiveValuationUnitPrice,
                      ...(buyUpdate.isGold && buyUpdate.nextMarketBuyPrice
                        ? { buyUnitPrice: buyUpdate.nextMarketBuyPrice }
                        : {}),
                      previousUnitPrice: prevPrice,
                      changePercentage: Number(changePct.toFixed(2)),
                      note: buyUpdate.isGold
                        ? `Top Up DCA Emas (+${addedQty} ${txUnitName || inv.unitName || 'Gram'} · Update Buyback)`
                        : `Top Up DCA (+${addedQty} ${txUnitName || inv.unitName || 'Unit'})`,
                    },
                  ].sort((a, b) => a.date.localeCompare(b.date))
                : existingHist;

              return {
                ...inv,
                quantity: buyUpdate.newQty,
                units: buyUpdate.newQty,
                initialCapital: buyUpdate.newInitialCapital,
                purchaseUnitPrice: buyUpdate.newAvgBuyPrice,
                unitPrice: buyUpdate.effectiveValuationUnitPrice,
                currentUnitPrice: buyUpdate.effectiveValuationUnitPrice,
                ...(buyUpdate.isGold && buyUpdate.nextMarketBuyPrice !== undefined
                  ? { marketBuyPrice: buyUpdate.nextMarketBuyPrice }
                  : {}),
                balance: buyUpdate.newBalance,
                unitName: txUnitName || inv.unitName || (buyUpdate.isGold ? 'Gram' : 'Unit'),
                priceHistory: nextHist,
              };
            }
            return inv;
          });
        } else {
          const newInvId = resolvedInvestmentId || `inv-${Date.now()}`;
          const buyUpdate = computeGoldAwareBuyUpdate({
            existing: null,
            name: newTx.newInvestmentDetails!.name,
            category: newTx.newInvestmentDetails!.category,
            unitName: txUnitName,
            buyAmount: tx.amount,
            addedQty,
            buyUnitPrice,
            buybackUnitPrice: newTx.newInvestmentDetails?.buybackUnitPrice,
          });
          const invAsset: InvestmentAsset = {
            id: newInvId,
            name: newTx.newInvestmentDetails!.name,
            category: newTx.newInvestmentDetails!.category,
            balance: buyUpdate.newBalance,
            initialCapital: buyUpdate.newInitialCapital,
            dateAdded: tx.date,
            quantity: buyUpdate.newQty,
            units: buyUpdate.newQty,
            unitPrice: buyUpdate.effectiveValuationUnitPrice,
            currentUnitPrice: buyUpdate.effectiveValuationUnitPrice,
            purchaseUnitPrice: buyUpdate.newAvgBuyPrice,
            ...(buyUpdate.isGold && buyUpdate.nextMarketBuyPrice !== undefined
              ? { marketBuyPrice: buyUpdate.nextMarketBuyPrice }
              : {}),
            unitName: txUnitName || (buyUpdate.isGold ? 'Gram' : 'Unit'),
            priceHistory: [
              {
                id: `ph-init-${tx.id}`,
                assetId: newInvId,
                assetName: newTx.newInvestmentDetails!.name,
                date: tx.date,
                unitPrice: buyUpdate.effectiveValuationUnitPrice,
                ...(buyUpdate.isGold && buyUpdate.nextMarketBuyPrice
                  ? { buyUnitPrice: buyUpdate.nextMarketBuyPrice }
                  : {}),
                note: buyUpdate.isGold
                  ? newTx.newInvestmentDetails?.buybackUnitPrice
                    ? 'Pembelian Awal Emas (Harga Buyback Tercatat)'
                    : 'Pembelian Awal Emas'
                  : 'Pembelian Awal',
              },
            ],
          };
          return [...prevInv, invAsset];
        }
      });
    } else if (newTx.linkedInvestmentAction === 'sell' && newTx.linkedInvestmentId) {
      setInvestments((prevInv) =>
        prevInv.map((inv) => {
          if (inv.id === newTx.linkedInvestmentId) {
            const currentCap = inv.initialCapital !== undefined ? inv.initialCapital : inv.balance;
            const currentQty = inv.quantity ?? inv.units ?? 0;
            const effectivePrice =
              txUnitPrice ||
              inv.unitPrice ||
              inv.currentUnitPrice ||
              (currentQty > 0 ? inv.balance / currentQty : 0);
            const avgBuy =
              inv.purchaseUnitPrice && inv.purchaseUnitPrice > 0
                ? inv.purchaseUnitPrice
                : currentQty > 0
                  ? currentCap / currentQty
                  : 0;

            const soldQty =
              txUnits && txUnits > 0
                ? txUnits
                : effectivePrice > 0
                  ? (tx.amount + sellFeeOrTax) / effectivePrice
                  : 0;
            const newQty = Math.max(0, currentQty - soldQty);
            const removedCap = investmentCostBasis !== undefined ? investmentCostBasis : soldQty * avgBuy;
            const newCap = newQty <= 0.000001 ? 0 : Math.max(0, currentCap - removedCap);
            const newBalance = newQty <= 0.000001 ? 0 : Math.max(0, newQty * effectivePrice);
            const prevPrice = inv.currentUnitPrice ?? inv.unitPrice ?? effectivePrice;
            const changePct = prevPrice > 0 ? ((effectivePrice - prevPrice) / prevPrice) * 100 : 0;
            const existingHist = inv.priceHistory || [];
            const sameDayExisting = existingHist.find((ph) => ph.date === tx.date);
            const nextHist =
              effectivePrice > 0
                ? [
                    ...existingHist.filter((ph) => ph.date !== tx.date),
                    {
                      id: `ph-sell-${tx.id}`,
                      assetId: inv.id,
                      assetName: inv.name,
                      date: tx.date,
                      unitPrice: effectivePrice,
                      ...(sameDayExisting?.buyUnitPrice !== undefined
                        ? { buyUnitPrice: sameDayExisting.buyUnitPrice }
                        : inv.marketBuyPrice !== undefined
                          ? { buyUnitPrice: inv.marketBuyPrice }
                          : {}),
                      previousUnitPrice: prevPrice,
                      changePercentage: Number(changePct.toFixed(2)),
                      note: `Penjualan (-${Number(soldQty.toFixed(4))} ${inv.unitName || 'Unit'})`,
                    },
                  ].sort((a, b) => a.date.localeCompare(b.date))
                : existingHist;

            return {
              ...inv,
              quantity: newQty <= 0.000001 ? 0 : newQty,
              units: newQty <= 0.000001 ? 0 : newQty,
              initialCapital: newCap,
              balance: newBalance,
              currentUnitPrice: effectivePrice,
              unitPrice: effectivePrice,
              priceHistory: nextHist,
            };
          }
          return inv;
        })
      );
    } else if (tx.type === 'income' && resolvedInvestmentId && !newTx.linkedInvestmentAction) {
      setInvestments((prevInv) =>
        prevInv.map((inv) =>
          inv.id === resolvedInvestmentId
            ? { ...inv, dividendsOrInterest: (inv.dividendsOrInterest || 0) + tx.amount }
            : inv
        )
      );
    }

    recordAuditEvent({
      domain: 'transaction',
      action: 'transaction.created',
      summary: `Mencatat transaksi ${tx.type} (${tx.category}) sebesar ${formatCurrencyIDR(tx.amount)}.`,
      entityId: tx.id,
      metadata: {
        type: tx.type,
        category: tx.category,
        amount: tx.amount,
        date: tx.date,
        accountId: tx.accountId,
      },
    });

    return true;
  };

  return { handleAddTransaction };
}
