import React, { useState, useMemo, useCallback } from 'react';
import {
  Account,
  Transaction,
  InvestmentAsset,
  Debt,
  CategoryBudget,
  FixedAsset,
  EmergencyFundTransaction,
} from '../../types';
import { CategoryNode, resolveCategoryReference } from '../../categoryHierarchy';
import type { NetWorthSnapshot } from '../../utils/portfolioValuationEngine';
import { revalueForeignCurrencyAccounts } from '../../utils/currencyFxEngine';
import {
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Info,
  CheckCircle2,
  RefreshCw,
  Search,
  Download,
  ExternalLink,
  Activity,
  FileCheck2,
} from 'lucide-react';

import {
  auditLedgerIntegrity,
  auditMultiCurrencyExposure,
  auditNetWorthRollForward,
  calculateAccountGLBalance,
  LedgerAnomalyScanResult,
  reassignOrphanTransactionWithBalanceSync,
  removeDuplicateTransactionsWithBalanceSync,
  toLocalYYYYMMDD,
} from '../../utils/accountingEngine';
import { formatterIDR } from '../../utils/formatters';

export type DiscrepancySeverity = 'critical' | 'warning' | 'info';
export type DiscrepancyCategory = 'accounts' | 'transactions' | 'investments' | 'categories' | 'debts';

export interface DiscrepancyItem {
  id: string;
  category: DiscrepancyCategory;
  severity: DiscrepancySeverity;
  title: string;
  description: string;
  affectedRecordName: string;
  affectedRecordId?: string;
  recordType?: string;
  expectedValue?: string | number;
  actualValue?: string | number;
  variance?: number;
  autoFixable?: boolean;
  fixType?:
    | 'reconcile-account'
    | 'remove-orphan-tx'
    | 'remove-duplicate-tx'
    | 'add-missing-cat'
    | 'reconcile-investment'
    | 'revalue-fx-accounts';
  payload?: {
    accountId?: string;
    targetBalance?: number;
    txIndex?: number;
    transactionId?: string;
    duplicateIndices?: number[];
    categoryName?: string;
    investmentId?: string;
    kind?: string;
    type?: string;
    reason?: string;
    [key: string]: unknown;
  };
}

interface IntegrityReportProps {
  accounts: Account[];
  transactions: Transaction[];
  investments?: InvestmentAsset[];
  fixedAssets?: FixedAsset[];
  emergencyTransactions?: EmergencyFundTransaction[];
  netWorthSnapshots?: NetWorthSnapshot[];
  fxRates?: Record<string, number>;
  masterCategories?: CategoryNode[];
  debts?: Debt[];
  budgets?: CategoryBudget[];
  onOpenIntegrityModal?: () => void;
  onOpenModalFix?: () => void;
  onCaptureNetWorthSnapshot?: () => void;
  onHarmonizeCategories?: (missingCategories: string[]) => void;
  onUpdateAccounts?: (updatedAccounts: Account[]) => void;
  onUpdateTransactions?: (updatedTransactions: Transaction[]) => void;
  onUpdateInvestments?: (updatedInvestments: InvestmentAsset[]) => void;
  ledgerScanResult?: LedgerAnomalyScanResult;
  onRescanLedger?: () => LedgerAnomalyScanResult | void;
  className?: string;
}

export const IntegrityReport: React.FC<IntegrityReportProps> = ({
  accounts = [],
  transactions = [],
  investments = [],
  fixedAssets = [],
  emergencyTransactions = [],
  netWorthSnapshots = [],
  fxRates,
  masterCategories = [],
  debts = [],
  budgets = [],
  onOpenIntegrityModal,
  onOpenModalFix,
  onCaptureNetWorthSnapshot,
  onHarmonizeCategories,
  onUpdateAccounts,
  onUpdateTransactions,
  onUpdateInvestments,
  ledgerScanResult,
  onRescanLedger,
  className = '',
}) => {
  const [activeTab, setActiveTab] = useState<DiscrepancyCategory | 'all'>('all');
  const [severityFilter, setSeverityFilter] = useState<DiscrepancySeverity | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [orphanReassignTargets, setOrphanReassignTargets] = useState<Record<number, string>>({});

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4500);
  }, []);

  // Set of lowercase master category names for quick lookup
  const allMasterCategoryNames = useMemo(() => {
    const names = new Set<string>();
    const traverse = (nodes: CategoryNode[]) => {
      nodes.forEach((node) => {
        if (node?.name) {
          names.add(node.name.toLowerCase().trim());
        }
        if (node?.children) traverse(node.children);
      });
    };
    if (Array.isArray(masterCategories)) {
      traverse(masterCategories);
    }
    return names;
  }, [masterCategories]);

  const rollForwardAudit = useMemo(
    () =>
      auditNetWorthRollForward({
        accounts,
        transactions,
        debts,
        investments,
        fixedAssets,
        emergencyTransactions,
        snapshots: netWorthSnapshots,
        masterCategories,
        fxRates,
      }),
    [
      accounts,
      transactions,
      debts,
      investments,
      fixedAssets,
      emergencyTransactions,
      netWorthSnapshots,
      masterCategories,
      fxRates,
    ]
  );

  const fxExposureAudit = useMemo(
    () => auditMultiCurrencyExposure(accounts, fxRates),
    [accounts, fxRates]
  );

  // Comprehensive Discrepancy Scanning Engine (100% Category + Wallet + Equity Roll-Forward + FX)
  const discrepancies = useMemo<DiscrepancyItem[]>(() => {
    const list: DiscrepancyItem[] = [];
    const safeAccounts = Array.isArray(accounts) ? accounts : [];
    const safeTransactions = Array.isArray(transactions) ? transactions : [];
    const safeInvestments = Array.isArray(investments) ? investments : [];
    const safeDebts = Array.isArray(debts) ? debts : [];
    const safeBudgets = Array.isArray(budgets) ? budgets : [];

    const accountMap = new Map<string, Account>();
    safeAccounts.forEach((acc) => {
      if (acc?.id) accountMap.set(acc.id, acc);
    });

    // 1. ACCOUNT BALANCES & WALLET RECONCILIATION CHECKS (zero COA mapping checks)
    safeAccounts.forEach((acc) => {
      if (!acc) return;
      const gl = calculateAccountGLBalance(acc, safeTransactions);
      const glBalance = gl.glCalculatedBalance;
      const recordedBal = gl.recordedBalance;
      const variance = gl.difference;

      if (Math.abs(variance) > 0) {
        list.push({
          id: `disc-acc-bal-${acc.id}`,
          category: 'accounts',
          severity: Math.abs(variance) >= 100000 ? 'critical' : 'warning',
          title: `Selisih Saldo Dompet "${acc.name}"`,
          description: `Saldo terhitung dari mutasi Rp ${glBalance.toLocaleString('id-ID')} berbeda dengan saldo tercatat Rp ${recordedBal.toLocaleString('id-ID')} (Selisih: ${variance > 0 ? '+' : ''}Rp ${variance.toLocaleString('id-ID')}).`,
          affectedRecordName: acc.name,
          affectedRecordId: acc.id,
          recordType: acc.type,
          expectedValue: formatterIDR.format(glBalance),
          actualValue: formatterIDR.format(recordedBal),
          variance,
          autoFixable: false,
          fixType: 'reconcile-account',
          payload: { accountId: acc.id, targetBalance: glBalance },
        });
      }

      // Check Negative Cash Balances
      if ((acc.type === 'cash' || acc.type === 'bank' || acc.type === 'e-wallet') && recordedBal < 0) {
        list.push({
          id: `disc-acc-neg-${acc.id}`,
          category: 'accounts',
          severity: 'warning',
          title: `Saldo Kas Negatif pada "${acc.name}"`,
          description: `Rekening kas/bank memiliki saldo minus ${formatterIDR.format(recordedBal)}.`,
          affectedRecordName: acc.name,
          affectedRecordId: acc.id,
          recordType: acc.type,
          actualValue: formatterIDR.format(recordedBal),
        });
      }
    });

    // 2. TRANSACTION DATASET CHECKS (Orphan Account References & Duplicate Ledger Entries via accountingEngine)
    const ledgerAudit = auditLedgerIntegrity(safeTransactions, safeAccounts);
    ledgerAudit.orphanTransactions.forEach((orphan) => {
      const tx = orphan.transaction;
      list.push({
        id: `disc-tx-orphan-${orphan.index}-${tx.id || 'noid'}`,
        category: 'transactions',
        severity: 'critical',
        title:
          orphan.reason === 'missing_account_id'
            ? 'Transaksi Tanpa Referensi Akun'
            : 'Transaksi Yatim - Akun Tidak Ditemukan',
        description:
          orphan.reason === 'missing_account_id'
            ? `Transaksi "${tx.description || tx.category || 'Tanpa Keterangan'}" (${tx.date}, ${formatterIDR.format(tx.amount)}) tidak memiliki ID rekening yang valid.`
            : `Transaksi "${tx.description || tx.category || 'Tanpa Keterangan'}" (${tx.date}, ${formatterIDR.format(tx.amount)}) mereferensikan Account ID "${tx.accountId}" yang tidak ada di sistem.`,
        affectedRecordName: tx.description || tx.category || tx.id || 'Transaksi Yatim',
        affectedRecordId: tx.id,
        expectedValue: 'Account ID Valid',
        actualValue: tx.accountId || '(Kosong)',
        autoFixable: true,
        fixType: 'remove-orphan-tx',
        payload: { transactionId: tx.id, txIndex: orphan.index, reason: orphan.reason },
      });
    });

    ledgerAudit.duplicateIdGroups.forEach((grp) => {
      const sample = grp.items[0]?.transaction;
      list.push({
        id: `disc-tx-dup-id-${grp.groupKey}`,
        category: 'transactions',
        severity: 'critical',
        title: `ID Transaksi Duplikat di Buku Besar (${grp.items.length}x)`,
        description: `${grp.fingerprintLabel} · Nominal ${formatterIDR.format(sample?.amount || 0)} muncul ${grp.items.length} kali dengan ID yang sama.`,
        affectedRecordName: sample?.description || sample?.category || sample?.id || 'ID Duplikat',
        affectedRecordId: sample?.id,
        expectedValue: '1 Entri Unik',
        actualValue: `${grp.items.length} Entri Identik`,
        autoFixable: true,
        fixType: 'remove-duplicate-tx',
        payload: { duplicateIndices: grp.duplicateIndices, kind: grp.kind },
      });
    });

    ledgerAudit.sameDayDuplicateGroups.forEach((grp) => {
      const sample = grp.items[0]?.transaction;
      list.push({
        id: `disc-tx-dup-sameday-${grp.groupKey}`,
        category: 'transactions',
        severity: 'warning',
        title: `Potensi Entri Identik di Hari Sama (${grp.items.length}x)`,
        description: `${grp.fingerprintLabel} · Nominal ${formatterIDR.format(sample?.amount || 0)} tercatat ${grp.items.length} kali pada tanggal yang sama.`,
        affectedRecordName: sample?.description || sample?.category || sample?.id || 'Entri Ganda',
        affectedRecordId: sample?.id,
        expectedValue: '1 Entri per Kejadian',
        actualValue: `${grp.items.length} Entri Identik`,
        autoFixable: true,
        fixType: 'remove-duplicate-tx',
        payload: { duplicateIndices: grp.duplicateIndices, kind: grp.kind },
      });
    });

    const missingCategoriesSeen = new Set<string>();
    safeTransactions.forEach((tx) => {
      if (!tx) return;

      // Check Unmapped Category (by durable categoryId + aliases + name)
      const catName = (tx.category || '').trim();
      const resolvedCat =
        masterCategories.length > 0
          ? resolveCategoryReference(
              { categoryId: tx.categoryId, category: catName, type: tx.type },
              masterCategories
            )
          : null;
      if (
        catName &&
        allMasterCategoryNames.size > 0 &&
        !resolvedCat?.isMatched &&
        !allMasterCategoryNames.has(catName.toLowerCase())
      ) {
        if (!missingCategoriesSeen.has(catName.toLowerCase())) {
          missingCategoriesSeen.add(catName.toLowerCase());
          list.push({
            id: `disc-tx-cat-${catName}`,
            category: 'categories',
            severity: 'warning',
            title: `Kategori "${catName}" Belum Terdaftar`,
            description: `Kategori "${catName}" digunakan dalam transaksi tetapi belum terdaftar dalam Master Kategori.`,
            affectedRecordName: catName,
            recordType: tx.type,
            autoFixable: true,
            fixType: 'add-missing-cat',
            payload: { categoryName: catName, type: tx.type },
          });
        }
      }

      // Check Broken Investment Links
      if (tx.linkedInvestmentId && safeInvestments.length > 0) {
        const invExists = safeInvestments.some((i) => i.id === tx.linkedInvestmentId);
        if (!invExists) {
          list.push({
            id: `disc-tx-link-inv-${tx.id}`,
            category: 'transactions',
            severity: 'warning',
            title: `Relasi Investasi Putus pada Transaksi`,
            description: `Transaksi "${tx.description || tx.id}" terhubung ke ID Investasi "${tx.linkedInvestmentId}" yang telah dihapus.`,
            affectedRecordName: tx.description || tx.id,
            affectedRecordId: tx.id,
          });
        }
      }

      // Check Broken Debt Links (supports both loan/KPR debts and acc-debt-* credit/paylater accounts)
      if (tx.linkedDebtId) {
        const isAccountDebt = tx.linkedDebtId.startsWith('acc-debt-');
        const targetExists = isAccountDebt
          ? safeAccounts.some((a) => a.id === tx.linkedDebtId!.replace('acc-debt-', ''))
          : safeDebts.length === 0 || safeDebts.some((d) => d.id === tx.linkedDebtId);
        if (!targetExists) {
          list.push({
            id: `disc-tx-link-debt-${tx.id}`,
            category: 'transactions',
            severity: 'warning',
            title: isAccountDebt
              ? 'Relasi Tagihan Kartu Kredit / PayLater Putus'
              : 'Relasi Utang Putus pada Transaksi',
            description: `Transaksi "${tx.description || tx.id}" terhubung ke ID Utang/Tagihan "${tx.linkedDebtId}" yang telah dihapus.`,
            affectedRecordName: tx.description || tx.id,
            affectedRecordId: tx.id,
          });
        }
      }

      // Invalid Transaction Amounts
      if (typeof tx.amount !== 'number' || isNaN(tx.amount) || tx.amount <= 0) {
        list.push({
          id: `disc-tx-invalid-amt-${tx.id}`,
          category: 'transactions',
          severity: 'info',
          title: `Nominal Transaksi Tidak Valid`,
          description: `Transaksi "${tx.description || tx.id}" (${tx.date}) memiliki nominal nol atau tidak valid.`,
          affectedRecordName: tx.description || tx.id,
          affectedRecordId: tx.id,
          actualValue: String(tx.amount),
        });
      }
    });

    // 3. INVESTMENT DATASET CHECKS
    safeInvestments.forEach((inv) => {
      if (!inv) return;
      const unitPrice = inv.currentUnitPrice || inv.unitPrice || inv.purchaseUnitPrice || 0;
      const quantity = inv.quantity || inv.units || 0;

      if (quantity > 0 && unitPrice > 0) {
        const calculatedValuation = quantity * unitPrice;
        const recordedBal = inv.balance || 0;
        const diff = Math.abs(calculatedValuation - recordedBal);

        if (diff > 1000) {
          list.push({
            id: `disc-inv-val-${inv.id}`,
            category: 'investments',
            severity: 'warning',
            title: `Discrepancy Valuasi Investasi "${inv.name}"`,
            description: `Valuasi terhitung (${quantity} ${inv.unitName || 'unit'} @ Rp ${unitPrice.toLocaleString('id-ID')} = Rp ${calculatedValuation.toLocaleString('id-ID')}) tidak cocok dengan saldo tercatat Rp ${recordedBal.toLocaleString('id-ID')}.`,
            affectedRecordName: inv.name,
            affectedRecordId: inv.id,
            expectedValue: formatterIDR.format(calculatedValuation),
            actualValue: formatterIDR.format(recordedBal),
            variance: recordedBal - calculatedValuation,
            autoFixable: true,
            fixType: 'reconcile-investment',
            payload: { investmentId: inv.id, targetBalance: calculatedValuation },
          });
        }
      } else if (quantity > 0 && unitPrice <= 0) {
        list.push({
          id: `disc-inv-noprice-${inv.id}`,
          category: 'investments',
          severity: 'info',
          title: `Harga Unit Belum Didefinisikan pada "${inv.name}"`,
          description: `Portofolio memiliki ${quantity} ${inv.unitName || 'unit'} tetapi harga per unit (Current Price) belum ditentukan.`,
          affectedRecordName: inv.name,
          affectedRecordId: inv.id,
        });
      }
    });

    // 4. DEBT & BUDGET CHECKS
    safeDebts.forEach((debt) => {
      if (!debt) return;
      if (debt.balance < 0) {
        list.push({
          id: `disc-debt-neg-${debt.id}`,
          category: 'debts',
          severity: 'warning',
          title: `Saldo Utang Negatif pada "${debt.name}"`,
          description: `Saldo kewajiban bernilai negatif (${formatterIDR.format(debt.balance)}).`,
          affectedRecordName: debt.name,
          affectedRecordId: debt.id,
          actualValue: formatterIDR.format(debt.balance),
        });
      }
    });

    safeBudgets.forEach((b) => {
      if (!b) return;
      const resolvedBudgetCat =
        masterCategories.length > 0
          ? resolveCategoryReference(
              { categoryId: b.categoryId, category: b.category, type: b.type },
              masterCategories
            )
          : null;
      if (
        b.category &&
        allMasterCategoryNames.size > 0 &&
        !resolvedBudgetCat?.isMatched &&
        !allMasterCategoryNames.has(b.category.toLowerCase())
      ) {
        list.push({
          id: `disc-budget-cat-${b.category}`,
          category: 'categories',
          severity: 'info',
          title: `Anggaran Menggunakan Kategori Belum Terdaftar`,
          description: `Anggaran diset untuk kategori "${b.category}" yang tidak ada pada Master Kategori.`,
          affectedRecordName: b.category,
        });
      }
    });

    // 5. NET WORTH ROLL-FORWARD AUDIT (detects unrecorded changes to debts/emergency/wallets between snapshots)
    if (rollForwardAudit.status === 'discrepancy') {
      const absVar = Math.abs(rollForwardAudit.unexplainedVariance);
      list.push({
        id: `disc-nw-rollforward-${rollForwardAudit.baselineDate || 'period'}`,
        category: 'accounts',
        severity: absVar >= 100000 ? 'critical' : 'warning',
        title: `Selisih Perubahan Kekayaan Bersih sejak ${rollForwardAudit.baselineDate}`,
        description: `${rollForwardAudit.summary}${
          rollForwardAudit.possibleCauses.length > 0
            ? ` Kemungkinan penyebab: ${rollForwardAudit.possibleCauses[0]}`
            : ''
        }`,
        affectedRecordName: `Snapshot ${rollForwardAudit.baselineDate} ke ${rollForwardAudit.asOfDate}`,
        expectedValue: formatterIDR.format(rollForwardAudit.expectedNetWorthChange),
        actualValue: formatterIDR.format(rollForwardAudit.observedNetWorthChange),
        variance: rollForwardAudit.unexplainedVariance,
        autoFixable: false,
      });
    }

    // 6. MULTI-CURRENCY (VALAS) FX CONSISTENCY CHECK
    fxExposureAudit.unrevaluedAccounts.forEach((fxItem) => {
      list.push({
        id: `disc-fx-drift-${fxItem.accountId}`,
        category: 'accounts',
        severity: Math.abs(fxItem.driftIdr) >= 100000 ? 'warning' : 'info',
        title: `Kurs Rekening Valas "${fxItem.accountName}" (${fxItem.currency}) Perlu Diperbarui`,
        description: `Saldo ${fxItem.foreignBalance.toLocaleString('id-ID')} ${fxItem.currency} tercatat Rp ${fxItem.recordedIdrBalance.toLocaleString('id-ID')}, sedangkan nilai berdasarkan kurs aktif Rp ${fxItem.currentFxRate.toLocaleString('id-ID')} adalah Rp ${fxItem.expectedIdrBalance.toLocaleString('id-ID')}.`,
        affectedRecordName: fxItem.accountName,
        affectedRecordId: fxItem.accountId,
        expectedValue: formatterIDR.format(fxItem.expectedIdrBalance),
        actualValue: formatterIDR.format(fxItem.recordedIdrBalance),
        variance: fxItem.driftIdr,
        autoFixable: Boolean(onUpdateAccounts && fxRates),
        fixType: 'revalue-fx-accounts',
      });
    });

    return list;
  }, [
    accounts,
    transactions,
    investments,
    debts,
    budgets,
    masterCategories,
    allMasterCategoryNames,
    rollForwardAudit,
    fxExposureAudit,
    onUpdateAccounts,
    fxRates,
  ]);

  // Handle Manual Trigger for Re-scan
  const handleTriggerReScan = () => {
    setIsScanning(true);
    if (onRescanLedger) {
      onRescanLedger();
    }
    setTimeout(() => {
      setIsScanning(false);
      showToast('Pemeriksaan data selesai diperbarui.');
    }, 450);
  };

  // Filtered Discrepancies
  const filteredDiscrepancies = useMemo(() => {
    return discrepancies.filter((item) => {
      const matchCategory = activeTab === 'all' || item.category === activeTab;
      const matchSeverity = severityFilter === 'all' || item.severity === severityFilter;
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.affectedRecordName.toLowerCase().includes(q);

      return matchCategory && matchSeverity && matchSearch;
    });
  }, [discrepancies, activeTab, severityFilter, searchQuery]);

  // Overall Integrity Metrics
  const metrics = useMemo(() => {
    const totalDiscrepancies = discrepancies.length;
    const criticalCount = discrepancies.filter((d) => d.severity === 'critical').length;
    const warningCount = discrepancies.filter((d) => d.severity === 'warning').length;
    const infoCount = discrepancies.filter((d) => d.severity === 'info').length;
    const fixableCount = discrepancies.filter((d) => d.autoFixable).length;

    const totalRecords = accounts.length + transactions.length + investments.length + debts.length;
    // Score calculation (100 minus weighted penalties)
    const penalty = criticalCount * 15 + warningCount * 5 + infoCount * 1;
    const healthScore = Math.max(0, Math.min(100, 100 - penalty));

    return {
      totalDiscrepancies,
      criticalCount,
      warningCount,
      infoCount,
      fixableCount,
      totalRecords,
      healthScore,
    };
  }, [discrepancies, accounts.length, transactions.length, investments.length, debts.length]);

  // Single Orphan Reassignment Handler
  const handleReassignOrphanTx = (item: DiscrepancyItem) => {
    const txIndex = item.payload?.txIndex;
    if (typeof txIndex !== 'number' || !onUpdateTransactions) return;
    const defaultTarget =
      accounts.find((a) => a.type === 'bank' || a.type === 'cash' || a.type === 'e-wallet')?.id ||
      accounts[0]?.id ||
      '';
    const targetAccId = orphanReassignTargets[txIndex] || defaultTarget;
    if (!targetAccId) return;

    const { updatedTransactions, updatedAccounts, changed } = reassignOrphanTransactionWithBalanceSync(
      transactions,
      accounts,
      txIndex,
      targetAccId
    );
    if (!changed) return;

    onUpdateTransactions(updatedTransactions);
    if (onUpdateAccounts) {
      onUpdateAccounts(updatedAccounts);
    }
    const targetAccName = accounts.find((a) => a.id === targetAccId)?.name || targetAccId;
    showToast(`Transaksi "${item.affectedRecordName}" dialihkan ke rekening "${targetAccName}" dan saldo disinkronkan.`);
  };

  // Single Discrepancy Auto-Fix Handler
  const handleFixSingleDiscrepancy = (item: DiscrepancyItem) => {
    if (!item.autoFixable || !item.fixType) return;

    if (item.fixType === 'reconcile-account') {
      // Saldo tidak boleh diubah langsung tanpa bukti rekonsiliasi.
      // Arahkan pengguna ke jurnal penyesuaian (adjusting entry) yang ter-evidensi.
      showToast(
        `Selisih saldo akun "${item.affectedRecordName}" memerlukan Jurnal Penyesuaian berbuktikan. Gunakan menu "Adjusting Entries" untuk membuat entri koreksi yang sah.`
      );
      if (onOpenIntegrityModal) {
        onOpenIntegrityModal();
      }
      return;
    } else if (item.fixType === 'remove-orphan-tx' && onUpdateTransactions) {
      const { txIndex, transactionId } = item.payload || {};
      if (typeof txIndex === 'number') {
        const res = removeDuplicateTransactionsWithBalanceSync(transactions, accounts, [txIndex]);
        onUpdateTransactions(res.updatedTransactions);
        if (onUpdateAccounts) {
          onUpdateAccounts(res.updatedAccounts);
        }
      } else {
        const updated = transactions.filter((t) => t.id !== transactionId);
        onUpdateTransactions(updated);
      }
      showToast(`Transaksi tanpa rekening "${item.affectedRecordName}" dihapus.`);
    } else if (
      item.fixType === 'remove-duplicate-tx' &&
      Array.isArray(item.payload?.duplicateIndices) &&
      onUpdateTransactions
    ) {
      const { updatedTransactions, updatedAccounts, removedCount } = removeDuplicateTransactionsWithBalanceSync(
        transactions,
        accounts,
        item.payload.duplicateIndices
      );
      onUpdateTransactions(updatedTransactions);
      if (onUpdateAccounts) {
        onUpdateAccounts(updatedAccounts);
      }
      showToast(`Berhasil menghapus ${removedCount} salinan duplikat dan menyinkronkan saldo rekening.`);
    } else if (item.fixType === 'add-missing-cat' && item.payload?.categoryName && onHarmonizeCategories) {
      onHarmonizeCategories([item.payload.categoryName]);
      showToast(`Kategori "${item.payload.categoryName}" ditambahkan ke Master Kategori.`);
    } else if (
      item.fixType === 'reconcile-investment' &&
      item.payload?.investmentId &&
      typeof item.payload.targetBalance === 'number' &&
      onUpdateInvestments
    ) {
      const { investmentId, targetBalance } = item.payload;
      const updated = investments.map((inv) =>
        inv.id === investmentId ? { ...inv, balance: targetBalance } : inv
      );
      onUpdateInvestments(updated);
      showToast(`Nilai pasar investasi "${item.affectedRecordName}" disesuaikan ke ${formatterIDR.format(targetBalance)}.`);
    } else if (item.fixType === 'revalue-fx-accounts' && onUpdateAccounts && fxRates) {
      const { accounts: revalued, revaluedCount } = revalueForeignCurrencyAccounts(accounts, fxRates);
      if (revaluedCount > 0) {
        onUpdateAccounts(revalued);
        showToast(`Kurs ${revaluedCount} rekening valas berhasil diperbarui ke kurs aktif.`);
      }
    }
  };

  // Bulk Fix All Discrepancies
  const handleBulkFixAll = () => {
    const fixableItems = discrepancies.filter((d) => d.autoFixable);
    if (fixableItems.length === 0) return;

    let updatedAccounts = [...accounts];
    let updatedTransactions = [...transactions];
    let updatedInvestments = [...investments];
    const missingCatsToAdd: string[] = [];
    const duplicateIndicesToRemove: number[] = [];
    const orphanIndicesToRemove: number[] = [];

    fixableItems.forEach((item) => {
      if (item.fixType === 'remove-duplicate-tx' && Array.isArray(item.payload?.duplicateIndices)) {
        duplicateIndicesToRemove.push(...item.payload.duplicateIndices);
      } else if (item.fixType === 'remove-orphan-tx' && typeof item.payload?.txIndex === 'number') {
        orphanIndicesToRemove.push(item.payload.txIndex);
      }
    });

    const allRemovedTxIndices = Array.from(new Set([...duplicateIndicesToRemove, ...orphanIndicesToRemove]));
    if (allRemovedTxIndices.length > 0) {
      const dedupRes = removeDuplicateTransactionsWithBalanceSync(
        updatedTransactions,
        updatedAccounts,
        allRemovedTxIndices
      );
      updatedTransactions = dedupRes.updatedTransactions;
      updatedAccounts = dedupRes.updatedAccounts;
    }

    let shouldRevalueFx = false;
    fixableItems.forEach((item) => {
      if (item.fixType === 'reconcile-account') {
        // Selisih saldo dompet diselesaikan melalui penyesuaian berbukti agar jejak audit tetap rapi.
      } else if (item.fixType === 'add-missing-cat' && item.payload?.categoryName) {
        missingCatsToAdd.push(item.payload.categoryName);
      } else if (
        item.fixType === 'reconcile-investment' &&
        item.payload?.investmentId &&
        typeof item.payload.targetBalance === 'number'
      ) {
        const targetInvId = item.payload.investmentId;
        const targetInvBalance = item.payload.targetBalance;
        updatedInvestments = updatedInvestments.map((inv) =>
          inv.id === targetInvId ? { ...inv, balance: targetInvBalance } : inv
        );
      } else if (item.fixType === 'revalue-fx-accounts') {
        shouldRevalueFx = true;
      }
    });

    if (shouldRevalueFx && fxRates) {
      const revalued = revalueForeignCurrencyAccounts(updatedAccounts, fxRates);
      updatedAccounts = revalued.accounts;
    }

    if (onUpdateAccounts && updatedAccounts !== accounts) {
      onUpdateAccounts(updatedAccounts);
    }
    if (onUpdateTransactions && updatedTransactions !== transactions) {
      onUpdateTransactions(updatedTransactions);
    }
    if (onUpdateInvestments && updatedInvestments !== investments) {
      onUpdateInvestments(updatedInvestments);
    }
    if (onHarmonizeCategories && missingCatsToAdd.length > 0) {
      onHarmonizeCategories(missingCatsToAdd);
    }

    showToast(`${fixableItems.filter(i => i.fixType !== 'reconcile-account').length} masalah data diperbaiki otomatis.${fixableItems.filter(i => i.fixType === 'reconcile-account').length > 0 ? ` (${fixableItems.filter(i => i.fixType === 'reconcile-account').length} selisih saldo perlu penyesuaian berbukti di menu Penyesuaian Non-Kas.)` : ''}`);
  };

  // Export Audit Summary CSV
  const handleExportCSV = () => {
    if (filteredDiscrepancies.length === 0) {
      showToast('Tidak ada anomali untuk diekspor.');
      return;
    }

    const headers = ['Dataset', 'Tingkat Bahaya', 'Judul Anomali', 'Deskripsi Rincian', 'Nama Rekor', 'Nilai Ekspektasi', 'Nilai Aktual'];
    const rows = filteredDiscrepancies.map((d) => [
      `"${d.category}"`,
      `"${d.severity}"`,
      `"${d.title.replace(/"/g, '""')}"`,
      `"${d.description.replace(/"/g, '""')}"`,
      `"${d.affectedRecordName.replace(/"/g, '""')}"`,
      `"${d.expectedValue || '-'}"`,
      `"${d.actualValue || '-'}"`,
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Integrity_Report_Audit_${toLocalYYYYMMDD()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-5 py-3 rounded-xl shadow-lg border border-slate-700 flex items-center gap-3 text-xs font-bold animate-fadeIn">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Main Header Card */}
      <div className="p-6 bg-slate-900 text-white rounded-xl border border-slate-700/80 shadow-xs space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-700/60 pb-5">
          <div className="flex items-center gap-3.5">
            <div
              className={`p-3.5 rounded-xl border ${
                metrics.healthScore >= 90
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                  : metrics.healthScore >= 70
                  ? 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                  : 'bg-rose-500/20 text-rose-400 border-rose-500/30'
              }`}
            >
              {metrics.healthScore >= 90 ? <ShieldCheck className="h-7 w-7" /> : <ShieldAlert className="h-7 w-7" />}
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black tracking-tight flex items-center gap-2.5">
                <span>Pemeriksaan Konsistensi Data</span>
                <span
                  className={`px-3 py-0.5 text-xs font-bold rounded-md border ${
                    metrics.healthScore >= 90
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : metrics.healthScore >= 70
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                  }`}
                >
                  {metrics.healthScore}% {metrics.healthScore >= 90 ? 'Sehat' : 'Perlu Dicek'}
                </span>
              </h2>
              <p className="text-xs text-slate-300 font-medium">
                Memeriksa kesesuaian saldo rekening, transaksi, investasi, utang, dan kategori.
                {ledgerScanResult ? (
                  <span className="font-mono tabular-nums text-slate-200">
                    {' '}
                    · {ledgerScanResult.totalLedgerAnomalies} transaksi perlu diperiksa
                    {ledgerScanResult.scannedAt ? ` · Diperiksa ${ledgerScanResult.scannedAt}` : ''}
                  </span>
                ) : null}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={handleTriggerReScan}
              disabled={isScanning}
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-extrabold rounded-lg border border-slate-700 transition cursor-pointer flex items-center gap-2"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
              <span>Periksa Ulang</span>
            </button>

            {(onOpenModalFix || onOpenIntegrityModal) && (
              <button
                type="button"
                onClick={onOpenModalFix || onOpenIntegrityModal}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-extrabold rounded-lg transition cursor-pointer flex items-center gap-2"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Buka Panel Perbaikan</span>
              </button>
            )}
          </div>
        </div>

        {/* Dashboard Stat Overview Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="p-4 bg-slate-800/70 rounded-xl border border-slate-700/60 space-y-1">
            <div className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-blue-400" />
              <span>Skor Kesehatan Data</span>
            </div>
            <div className="text-2xl font-black font-mono tabular-nums text-emerald-400">{metrics.healthScore}%</div>
            <div className="text-xs text-slate-300 font-medium">Dari {metrics.totalRecords} data diperiksa</div>
          </div>

          <div className="p-4 bg-slate-800/70 rounded-xl border border-slate-700/60 space-y-1">
            <div className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>Masalah Penting</span>
            </div>
            <div className="text-2xl font-black font-mono tabular-nums text-rose-400">{metrics.criticalCount}</div>
            <div className="text-xs text-slate-300 font-medium">Perlu segera diperbaiki</div>
          </div>

          <div className="p-4 bg-slate-800/70 rounded-xl border border-slate-700/60 space-y-1">
            <div className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Peringatan</span>
            </div>
            <div className="text-2xl font-black font-mono tabular-nums text-amber-400">{metrics.warningCount}</div>
            <div className="text-xs text-slate-300 font-medium">Selisih saldo &amp; kategori belum terdaftar</div>
          </div>

          <div className="p-4 bg-slate-800/70 rounded-xl border border-slate-700/60 space-y-1">
            <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Bisa Diperbaiki Otomatis</span>
            </div>
            <div className="text-2xl font-black font-mono tabular-nums text-emerald-400">{metrics.fixableCount}</div>
            <div className="text-xs text-slate-300 font-medium">Perbaikan cepat 1 klik</div>
          </div>
        </div>

        {/* Net Worth Roll-Forward & Valas Consistency Strip */}
        <div className="p-4 bg-slate-800/70 rounded-xl border border-slate-700/60 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-slate-200">
                Pemeriksaan Perubahan Kekayaan Bersih
              </span>
              <span
                className={`px-2 py-0.5 rounded-md font-bold text-xs ${
                  rollForwardAudit.status === 'consistent'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    : rollForwardAudit.status === 'discrepancy'
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                    : 'bg-slate-700 text-slate-300 border border-slate-600'
                }`}
              >
                {rollForwardAudit.status === 'consistent'
                  ? 'Konsisten'
                  : rollForwardAudit.status === 'discrepancy'
                  ? `Selisih ${formatterIDR.format(Math.abs(rollForwardAudit.unexplainedVariance))}`
                  : 'Menunggu Snapshot Awal'}
              </span>
              {fxExposureAudit.hasForeignAccounts && (
                <span
                  className={`px-2 py-0.5 rounded-md font-bold text-xs ${
                    fxExposureAudit.unrevaluedAccounts.length === 0
                      ? 'bg-blue-500/20 text-blue-200 border border-blue-500/30'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  }`}
                >
                  Valas: {fxExposureAudit.foreignAccountCount} rekening
                  {fxExposureAudit.unrevaluedAccounts.length > 0
                    ? ` (${fxExposureAudit.unrevaluedAccounts.length} kurs berubah)`
                    : ' (kurs sesuai)'}
                </span>
              )}
            </div>
            <p className="text-slate-300 leading-relaxed">{rollForwardAudit.summary}</p>
            {rollForwardAudit.hasSnapshotBaseline && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-300 font-mono tabular-nums pt-0.5">
                <span>Aktual: {formatterIDR.format(rollForwardAudit.observedNetWorthChange)}</span>
                <span>Surplus: {formatterIDR.format(rollForwardAudit.operatingSurplus)}</span>
                <span>Valuasi Aset: {formatterIDR.format(rollForwardAudit.valuationDelta)}</span>
                {rollForwardAudit.fxRevaluationDelta !== 0 && (
                  <span>Selisih Kurs: {formatterIDR.format(rollForwardAudit.fxRevaluationDelta)}</span>
                )}
                <span>Selisih: {formatterIDR.format(rollForwardAudit.unexplainedVariance)}</span>
              </div>
            )}
          </div>

          {rollForwardAudit.status === 'baseline_needed' && onCaptureNetWorthSnapshot && (
            <button
              type="button"
              onClick={onCaptureNetWorthSnapshot}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-lg transition cursor-pointer shrink-0 whitespace-nowrap"
            >
              Simpan Snapshot Sekarang
            </button>
          )}
        </div>

        {/* Auto-Fix Banner Action */}
        {metrics.fixableCount > 0 && (
          <div className="p-4 bg-emerald-950/70 border border-emerald-500/40 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <FileCheck2 className="h-5 w-5 text-emerald-400 shrink-0" />
              <div>
                <strong className="text-emerald-300 font-bold">Perbaikan Otomatis Tersedia</strong>
                <p className="text-slate-300 text-xs">
                  Sistem menemukan <strong>{metrics.fixableCount} temuan</strong> yang dapat dirapikan otomatis (perbarui kurs valas, hapus transaksi ganda/tanpa rekening, dan daftarkan kategori).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleBulkFixAll}
              className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-xs rounded-lg transition cursor-pointer shrink-0 flex items-center gap-1.5"
            >
              <FileCheck2 className="h-3.5 w-3.5" />
              <span>Perbaiki Semua ({metrics.fixableCount})</span>
            </button>
          </div>
        )}
      </div>

      {/* Filter and Control Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Dataset Tabs */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-3 py-1.5 rounded-md text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua ({discrepancies.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('accounts')}
              className={`px-3 py-1.5 rounded-md text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'accounts'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Akun & Saldo ({discrepancies.filter((d) => d.category === 'accounts').length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('transactions')}
              className={`px-3 py-1.5 rounded-md text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'transactions'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Transaksi ({discrepancies.filter((d) => d.category === 'transactions').length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('investments')}
              className={`px-3 py-1.5 rounded-md text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'investments'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Investasi ({discrepancies.filter((d) => d.category === 'investments').length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('categories')}
              className={`px-3 py-1.5 rounded-md text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'categories'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Kategori Transaksi ({discrepancies.filter((d) => d.category === 'categories').length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Search Input */}
            <div className="relative flex-1 sm:w-60">
              <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari anomali..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* Severity Filter Dropdown */}
            <select
              value={severityFilter}
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'all' || val === 'critical' || val === 'warning' || val === 'info') {
                  setSeverityFilter(val);
                }
              }}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="all">Semua Severity</option>
              <option value="critical">Critical</option>
              <option value="warning">Warning</option>
              <option value="info">Info</option>
            </select>

            <button
              type="button"
              onClick={handleExportCSV}
              title="Ekspor Laporan Audit ke CSV"
              className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition cursor-pointer border border-slate-200"
            >
              <Download className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Discrepancy Items List */}
      <div className="space-y-3">
        {filteredDiscrepancies.length > 0 ? (
          filteredDiscrepancies.map((item) => (
            <div
              key={item.id}
              className={`p-5 rounded-xl border transition shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                item.severity === 'critical'
                  ? 'bg-rose-50/70 border-rose-200'
                  : item.severity === 'warning'
                  ? 'bg-amber-50/70 border-amber-200'
                  : 'bg-blue-50/70 border-blue-200'
              }`}
            >
              <div className="flex items-start gap-3.5 min-w-0 flex-1">
                <div
                  className={`p-2.5 rounded-lg shrink-0 mt-0.5 ${
                    item.severity === 'critical'
                      ? 'bg-rose-600 text-white'
                      : item.severity === 'warning'
                      ? 'bg-amber-700 text-white'
                      : 'bg-blue-600 text-white'
                  }`}
                >
                  {item.severity === 'critical' ? (
                    <ShieldAlert className="h-5 w-5" />
                  ) : item.severity === 'warning' ? (
                    <AlertTriangle className="h-5 w-5" />
                  ) : (
                    <Info className="h-5 w-5" />
                  )}
                </div>

                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-2 py-0.5 text-xs font-bold uppercase rounded-md border ${
                        item.severity === 'critical'
                          ? 'bg-rose-100 text-rose-800 border-rose-300'
                          : item.severity === 'warning'
                          ? 'bg-amber-100 text-amber-800 border-amber-300'
                          : 'bg-blue-100 text-blue-800 border-blue-300'
                      }`}
                    >
                      {item.severity}
                    </span>

                    <span className="px-2 py-0.5 text-xs font-bold uppercase rounded-md bg-slate-200 text-slate-700">
                      {item.category}
                    </span>

                    <h4 className="font-extrabold text-slate-900 text-xs sm:text-sm">
                      {item.title}
                    </h4>
                  </div>

                  <p className="text-xs text-slate-600 font-medium leading-relaxed">
                    {item.description}
                  </p>

                  {(item.expectedValue !== undefined || item.actualValue !== undefined) && (
                    <div className="flex items-center gap-4 text-xs font-mono pt-1 text-slate-700">
                      {item.expectedValue !== undefined && (
                        <div>
                          <span className="text-slate-600">Ekspektasi (GL/Calculated):</span>{' '}
                          <strong className="text-emerald-700">{item.expectedValue}</strong>
                        </div>
                      )}
                      {item.actualValue !== undefined && (
                        <div>
                          <span className="text-slate-600">Aktual Tercatat:</span>{' '}
                          <strong className="text-rose-700">{item.actualValue}</strong>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 shrink-0 self-end md:self-center">
                {item.fixType === 'remove-orphan-tx' &&
                  typeof item.payload?.txIndex === 'number' &&
                  accounts.length > 0 &&
                  onUpdateTransactions && (
                    <>
                      <select
                        value={
                          (typeof item.payload?.txIndex === 'number'
                            ? orphanReassignTargets[item.payload.txIndex]
                            : undefined) ||
                          accounts.find((a) => a.type === 'bank' || a.type === 'cash' || a.type === 'e-wallet')?.id ||
                          accounts[0]?.id ||
                          ''
                        }
                        onChange={(e) => {
                          const txIdx = item.payload?.txIndex;
                          if (typeof txIdx !== 'number') return;
                          const val = e.target.value;
                          setOrphanReassignTargets((prev) => ({ ...prev, [txIdx]: val }));
                        }}
                        className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        {accounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleReassignOrphanTx(item)}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold rounded-lg shadow-xs transition cursor-pointer whitespace-nowrap"
                      >
                        Alihkan Akun
                      </button>
                    </>
                  )}
                {item.autoFixable && (
                  <button
                    type="button"
                    onClick={() => handleFixSingleDiscrepancy(item)}
                    className={`px-3.5 py-1.5 text-white text-xs font-extrabold rounded-lg shadow-xs transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                      item.fixType === 'remove-orphan-tx' || item.fixType === 'remove-duplicate-tx'
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-emerald-700 hover:bg-emerald-800'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      {item.fixType === 'remove-orphan-tx'
                        ? 'Hapus'
                        : item.fixType === 'remove-duplicate-tx'
                        ? 'Hapus Salinan'
                        : 'Auto-Fix'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          ))
        ) : (
          <div className="p-10 bg-white rounded-xl border border-slate-200 text-center space-y-3">
            <div className="w-12 h-12 bg-emerald-100 text-emerald-700 rounded-xl flex items-center justify-center mx-auto">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <h4 className="font-extrabold text-slate-800 text-sm">
                Dataset Bebas dari Anomali
              </h4>
              <p className="text-xs text-slate-600 max-w-md mx-auto font-medium">
                Tidak ditemukan selisih saldo, transaksi yatim, atau kategori unmapped pada filter yang dipilih. Seluruh struktur jurnal dan pembukuan dalam keadaan seimbang.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
