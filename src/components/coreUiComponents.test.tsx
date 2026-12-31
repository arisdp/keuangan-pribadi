import assert from 'node:assert/strict';
import test from 'node:test';
import { PassThrough } from 'node:stream';
import type React from 'react';
import { renderToPipeableStream, renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_CATEGORY_HIERARCHY } from '../categoryHierarchy';
import type { Account, Debt, Transaction } from '../types';
import { scanLedgerAnomalies } from '../utils/accountingEngine';
import type { NetWorthSnapshot } from '../utils/portfolioValuationEngine';
import type { QuickAddTemplate } from '../utils/quickAddEngine';
import { AccountsTab } from './master/AccountsTab';
import { MasterCategoryManager } from './master/MasterCategoryManager';
import { AccountingIntegrityModal } from './modals/AccountingIntegrityModal';
import { QuickTransactionModal } from './modals/QuickTransactionModal';
import { IntegrityReport } from './reports/IntegrityReport';
import { ReportsTab } from './reports/ReportsTab';
import { ClosingChecklistTab } from './reports/closing/ClosingChecklistTab';
import { SourceDocumentsTab } from './reports/closing/SourceDocumentsTab';
import { AuditPreparationTab } from './reports/closing/AuditPreparationTab';
import { DebtCreationFormCard } from './debt/DebtCreationFormCard';
import { DebtWhatIfSimulatorCard } from './debt/DebtWhatIfSimulatorCard';
import { TransactionNaturalInputBar } from './transactions/TransactionNaturalInputBar';
import {
  buildYearEndClosingDraft,
  computeMonthlyClosingSnapshot,
  createDraftMonthlyClosing,
  evaluateMonthlyClosingGates,
  summarizeAuditReadiness,
} from '../utils/monthlyClosingAudit';
import { DEFAULT_MASTER_REFERENCE_CATALOG } from '../utils/masterReferenceCatalog';
import { toLoanProviderPresets } from '../utils/loanProviderPresets';

const SAMPLE_ACCOUNTS: Account[] = [
  {
    id: 'acc-bca',
    name: 'BCA Tabungan Utama',
    type: 'bank',
    startingBalance: 20_000_000,
    currentBalance: 25_000_000,
    currency: 'IDR',
  },
  {
    id: 'acc-cc',
    name: 'BCA Visa Platinum',
    type: 'credit-card',
    startingBalance: 10_000_000,
    creditLimit: 10_000_000,
    currentBalance: 8_500_000,
    usedLimit: 1_500_000,
    dueDay: 15,
    currency: 'IDR',
  },
];

const SAMPLE_TRANSACTIONS: Transaction[] = [
  {
    id: 'tx-salary',
    date: '2026-03-05',
    accountId: 'acc-bca',
    type: 'income',
    category: 'Gaji & Tunjangan',
    description: 'Gaji Maret',
    amount: 10_000_000,
  },
  {
    id: 'tx-food',
    date: '2026-03-10',
    accountId: 'acc-bca',
    type: 'expense',
    category: 'Makan & Minum',
    description: 'Belanja bulanan',
    amount: 5_000_000,
  },
  {
    id: 'tx-cc-spend',
    date: '2026-03-12',
    accountId: 'acc-cc',
    type: 'expense',
    category: 'Belanja Pribadi',
    description: 'Pembelian kartu kredit',
    amount: 1_500_000,
  },
];

test('UI Component: AccountsTab renders 4+8 layout, reconciles credit card balances without COA warnings, and shows transaction history', () => {
  const html = renderToStaticMarkup(
    <AccountsTab
      accounts={SAMPLE_ACCOUNTS}
      transactions={SAMPLE_TRANSACTIONS}
      journalLines={[]}
      onUpdateAccountBalance={() => {}}
      onAddAccountWithNumber={() => {}}
      onDeleteAccount={() => {}}
    />
  );

  assert.ok(html.includes('Rekening &amp; Dompet'), 'Expected Accounts card heading');
  assert.ok(html.includes('Tambah Rekening'), 'Expected Add Account dashed CTA');
  assert.ok(html.includes('Riwayat Transaksi'), 'Expected right-column transaction history table');
  assert.ok(html.includes('BCA Tabungan Utama'), 'Expected bank account rendered');
  assert.ok(html.includes('BCA Visa Platinum'), 'Expected credit card name rendered');
  assert.ok(html.includes('Saldo Sesuai'), 'Expected reconciled credit card status badge');
  assert.equal(html.includes('Cek COA'), false, 'Should not display retired COA warning');
});

function renderHtmlAsync(element: React.ReactElement): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const stream = new PassThrough();
    stream.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    stream.on('error', reject);

    const { pipe } = renderToPipeableStream(element, {
      onAllReady() {
        pipe(stream);
      },
      onError(err) {
        reject(err);
      },
    });
  });
}

test('UI Component: ReportsTab balance-sheet renders classical Neraca Saldo powered by Master Kategori without dev jargon', async () => {
  const html = await renderHtmlAsync(
    <ReportsTab
      transactions={SAMPLE_TRANSACTIONS}
      accounts={SAMPLE_ACCOUNTS}
      journalLines={[]}
      budgets={[]}
      debts={[]}
      investments={[]}
      emergencyTransactions={[]}
      masterCategories={DEFAULT_CATEGORY_HIERARCHY}
      initialReport="balance-sheet"
      uiMode="advanced"
    />
  );

  assert.ok(html.includes('Neraca Saldo'), 'Expected classical Neraca Saldo accounting table');
  assert.ok(html.includes('Total Debit'), 'Expected Debit column footer');
  assert.ok(html.includes('Total Kredit'), 'Expected Kredit column footer');
  assert.ok(html.includes('SEIMBANG'), 'Expected balanced equation badge');
  assert.equal(html.includes('Single Source of Truth'), false, 'Must not expose dev jargon');
  assert.equal(html.includes('Verifikasi Mutasi Jujur'), false, 'Must not expose dev jargon');
  assert.equal(html.includes('Master COA'), false, 'Must not reference retired Master COA');
});

test('UI Component: IntegrityReport displays Net Worth Roll-Forward audit and FX drift warnings cleanly', () => {
  const priorSnapshot: NetWorthSnapshot = {
    id: 'nws-2026-01-31',
    date: '2026-01-31',
    monthKey: '2026-01',
    netWorth: 20_000_000,
    totalAssets: 50_000_000,
    totalDebts: 30_000_000,
    liquidCash: 50_000_000,
    investmentValue: 0,
    fixedAssetValue: 0,
    emergencyFundValue: 0,
    source: 'manual',
  };

  // Manual debt drop (30M -> 10M) without any transaction + stale USD FX rate
  const accountsWithFx: Account[] = [
    {
      id: 'acc-idr',
      name: 'BCA Utama',
      type: 'bank',
      startingBalance: 35_000_000,
      currentBalance: 35_000_000,
      currency: 'IDR',
    },
    {
      id: 'acc-usd',
      name: 'Dompet USD',
      type: 'bank',
      startingBalance: 15_000_000,
      currentBalance: 15_000_000,
      currency: 'USD',
      foreignBalance: 1000,
      fxRateToIdr: 15_000,
    },
  ];
  const editedDebts: Debt[] = [
    {
      id: 'debt-1',
      name: 'Pinjaman KTA',
      category: 'KTA',
      balance: 10_000_000,
      interestRate: 12,
      minPayment: 2_000_000,
      purpose: 'consumptive',
    },
  ];

  const html = renderToStaticMarkup(
    <IntegrityReport
      accounts={accountsWithFx}
      transactions={[]}
      debts={editedDebts}
      investments={[]}
      masterCategories={DEFAULT_CATEGORY_HIERARCHY}
      netWorthSnapshots={[priorSnapshot]}
      fxRates={{ USD: 16_500 }}
      onUpdateAccounts={() => {}}
    />
  );

  assert.ok(html.includes('Pemeriksaan Konsistensi Data'));
  assert.ok(html.includes('Pemeriksaan Perubahan Kekayaan Bersih'));
  assert.ok(html.includes('Selisih Perubahan Kekayaan Bersih'));
  assert.ok(html.includes('Kurs Rekening Valas'));
  assert.equal(html.includes('Master COA'), false);
});

test('UI Component: MasterCategoryManager renders clean category hierarchy without retired COA sub-tabs', () => {
  const html = renderToStaticMarkup(
    <MasterCategoryManager
      categories={DEFAULT_CATEGORY_HIERARCHY}
      accounts={SAMPLE_ACCOUNTS}
      transactions={SAMPLE_TRANSACTIONS}
      onUpdateCategories={() => {}}
      onResetToDefault={() => {}}
    />
  );

  assert.ok(html.includes('Master Kategori'));
  assert.equal(html.includes('Interactive D3 Tree'), false);
  assert.equal(html.includes('Referensi Sheet Setup'), false);
  assert.equal(html.includes('Pohon Relasi COA'), false);
  assert.equal(html.includes('Buka Master COA'), false);
});

test('UI Component: QuickTransactionModal displays synced custom presets alongside 1-tap templates', () => {
  const customPresets: QuickAddTemplate[] = [
    {
      id: 'tpl-1',
      label: 'Token Listrik',
      mode: 'expense',
      amount: 200_000,
      accountId: 'acc-bca',
      category: 'Listrik & Air',
      description: 'Beli token listrik',
      createdAt: '2026-03-01T00:00:00.000Z',
    },
  ];

  const html = renderToStaticMarkup(
    <QuickTransactionModal
      isOpen={true}
      initialMode="expense"
      accounts={SAMPLE_ACCOUNTS}
      masterCategories={DEFAULT_CATEGORY_HIERARCHY}
      quickAddPresets={customPresets}
      onUpdateQuickAddPresets={() => {}}
      onClose={() => {}}
      onAddTransaction={() => true}
      onTransferFunds={() => true}
      onOpenFullForm={() => {}}
    />
  );

  assert.ok(html.includes('Template 1-Ketuk'));
  assert.ok(html.includes('Token Listrik'));
  assert.ok(html.includes('Kopi'));
  assert.equal(html.includes('\u2014'), false, 'No em dashes allowed in UI copy');
});

test('UI Component: Stage 3 decomposed Closing, Debt, and Transaction sub-components render cleanly', () => {
  const snapshot = computeMonthlyClosingSnapshot({
    periodKey: '2026-03',
    transactions: SAMPLE_TRANSACTIONS,
    accounts: SAMPLE_ACCOUNTS,
    debts: [],
    investments: [],
    fixedAssets: [],
    masterCategories: DEFAULT_CATEGORY_HIERARCHY,
    sourceDocuments: [],
  });
  const draftClosing = createDraftMonthlyClosing({
    periodKey: '2026-03',
    snapshot,
    preparedBy: 'Pengguna Uji',
  });
  const gateEval = evaluateMonthlyClosingGates(draftClosing, {
    mode: 'personal',
    trialBalanceBalanced: snapshot.trialBalanceBalanced,
  });
  const yearEnd = buildYearEndClosingDraft({
    fiscalYear: '2026',
    transactions: SAMPLE_TRANSACTIONS,
    accounts: SAMPLE_ACCOUNTS,
    debts: [],
    masterCategories: DEFAULT_CATEGORY_HIERARCHY,
  });

  const closingHtml = renderToStaticMarkup(
    <ClosingChecklistTab
      selectedPeriodKey="2026-03"
      onSelectPeriodKey={() => {}}
      onShiftSelectedMonth={() => {}}
      closingForm={draftClosing}
      setClosingForm={() => {}}
      liveSnapshot={snapshot}
      gateEval={gateEval}
      isSelectedPeriodLocked={false}
      isPersonalMode={true}
      monthlyClosings={[]}
      yearEndClosing={yearEnd}
      canPostYearEndClosing={false}
      onRefreshSnapshotFigures={() => {}}
      onMarkAllGatesVerified={() => {}}
      onSaveDraftClosing={() => {}}
      onCloseAndLockPeriod={() => {}}
      onReopenPeriod={() => true}
      onPostYearEndClosing={() => {}}
      onExportClosingPackPdf={() => {}}
      onExportClosingCsv={() => {}}
    />
  );
  assert.ok(closingHtml.includes('Periode Tutup Buku'));
  assert.equal(closingHtml.includes('\u2014'), false);

  const docsHtml = renderToStaticMarkup(
    <SourceDocumentsTab
      todayStr="2026-03-31"
      defaultFiscalYear="2026"
      selectedPeriodKey="2026-03"
      periodKeyLabel="2026-03"
      documentCoveragePct={0}
      currentUserName="Pengguna Uji"
      transactions={SAMPLE_TRANSACTIONS}
      sourceDocuments={[]}
      onUpdateSourceDocuments={() => {}}
      onExportDocsCsv={() => {}}
    />
  );
  assert.ok(docsHtml.includes('Total Arsip Dokumen'));
  assert.equal(docsHtml.includes('\u2014'), false);

  const auditHtml = renderToStaticMarkup(
    <AuditPreparationTab
      todayStr="2026-03-31"
      defaultFiscalYear="2026"
      currentUserName="Pengguna Uji"
      auditPreparationItems={[]}
      auditSummary={summarizeAuditReadiness([], '2026-03-31')}
      sourceDocuments={[]}
      onUpdateAuditPreparationItems={() => {}}
      onExportAuditCsv={() => {}}
    />
  );
  assert.ok(auditHtml.includes('Kesiapan Berkas Audit Pribadi'));
  assert.equal(auditHtml.includes('\u2014'), false);

  const formatterIDR = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });

  const debtFormHtml = renderToStaticMarkup(
    <DebtCreationFormCard
      effectiveLoanPresets={toLoanProviderPresets(DEFAULT_MASTER_REFERENCE_CATALOG.loanProviderPresets)}
      effectiveDebtCategories={DEFAULT_MASTER_REFERENCE_CATALOG.debtCategories}
      liquidAccounts={SAMPLE_ACCOUNTS.filter((a) => a.type !== 'credit-card')}
      totalDebtBalance={1_500_000}
      formatterIDR={formatterIDR}
      onSaveNewDebt={() => {}}
      onAlert={() => {}}
    />
  );
  assert.ok(debtFormHtml.includes('Tambah Catatan Utang Baru'));
  assert.equal(debtFormHtml.includes('\u2014'), false);

  const simHtml = renderToStaticMarkup(
    <DebtWhatIfSimulatorCard
      allDebts={[
        {
          id: 'debt-test-1',
          name: 'KTA Uji',
          category: 'KTA',
          balance: 10_000_000,
          interestRate: 12,
          minPayment: 1_000_000,
          purpose: 'consumptive',
        },
      ]}
      accounts={SAMPLE_ACCOUNTS}
      strategy="avalanche"
      selectedSimDebtId="all"
      onSelectSimDebtId={() => {}}
      simExtraMonthly={500_000}
      onChangeSimExtraMonthly={() => {}}
      simLumpSum={0}
      onChangeSimLumpSum={() => {}}
      formatterIDR={formatterIDR}
    />
  );
  assert.ok(simHtml.includes('Simulasi Percepatan Pelunasan Utang'));
  assert.equal(simHtml.includes('\u2014'), false);

  const nlHtml = renderToStaticMarkup(
    <TransactionNaturalInputBar
      accounts={SAMPLE_ACCOUNTS}
      budgets={[]}
      transactions={SAMPLE_TRANSACTIONS}
      masterCategories={DEFAULT_CATEGORY_HIERARCHY}
      onApplyParsedTransaction={() => {}}
    />
  );
  assert.ok(nlHtml.includes('Catat lewat kalimat'));
  assert.equal(nlHtml.includes('\u2014'), false);
});

test('UI Component: AccountingIntegrityModal renders wallet, category, anomaly, and log tabs with zero COA UI', () => {
  const html = renderToStaticMarkup(
    <AccountingIntegrityModal
      isOpen={true}
      onClose={() => {}}
      accounts={SAMPLE_ACCOUNTS}
      transactions={SAMPLE_TRANSACTIONS}
      masterCategories={DEFAULT_CATEGORY_HIERARCHY}
      ledgerScanResult={scanLedgerAnomalies(SAMPLE_TRANSACTIONS, SAMPLE_ACCOUNTS)}
      onHarmonize={() => {}}
    />
  );

  assert.ok(html.includes('Pemeriksaan Data &amp; Rekonsiliasi Saldo'));
  assert.ok(html.includes('1. Audit Kategori &amp; Dompet'));
  assert.ok(html.includes('2. Penyesuaian Saldo'));
  assert.equal(/\bCOA\b/.test(html), false, 'AccountingIntegrityModal must not mention COA');
  assert.equal(html.includes('Chart of Accounts'), false);
  assert.equal(html.includes('\u2014'), false, 'No em dashes allowed in UI copy');
});
