import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Car,
  Check,
  ChevronDown,
  Copy,
  Database,
  Home,
  RefreshCw,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Account,
  CategoryBudget,
  Debt,
  EmergencyFundTransaction,
  FixedAsset,
  InvestmentAsset,
  SavingsGoal,
  Transaction,
  User,
} from '../../types';
import {
  readScopedLocalStorage,
  removeScopedLocalStorage,
  resolveUserStorageScope,
  writeScopedLocalStorage,
} from '../../utils/userStorageScope';
import {
  BackupDetailsDrawer,
  FinancialSummaryModalButton,
  MiniSparklineStatsRow,
  SpringGlowCard,
} from '../ui/SpringGlowCard';

export interface PostgresHydrationScreenProps {
  currentUser: User;
  pgHydrationError: string | null;
  pgReloadCounter: number;
  onRetryHydration: () => void;
  onLogout: () => void;
  accounts: Account[];
  transactions: Transaction[];
  budgets: CategoryBudget[];
  debts: Debt[];
  investments: InvestmentAsset[];
  fixedAssets: FixedAsset[];
  emergencyTransactions: EmergencyFundTransaction[];
  savingsGoals: SavingsGoal[];
  totalEmergencyBalance: number;
  formatCurrencyIDR: (amount: number) => string;
}

export const PostgresHydrationScreen: React.FC<PostgresHydrationScreenProps> = ({
  currentUser,
  pgHydrationError,
  pgReloadCounter,
  onRetryHydration,
  onLogout,
  accounts,
  transactions,
  budgets,
  debts,
  investments,
  fixedAssets,
  emergencyTransactions,
  savingsGoals,
  totalEmergencyBalance,
  formatCurrencyIDR,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [showPgCardMetadata, setShowPgCardMetadata] = useState<boolean>(false);
  const [pgCardStatus, setPgCardStatus] = useState<'Aktif' | 'Tertunda' | 'Selesai'>('Aktif');
  const [pgAssetSubCategory, setPgAssetSubCategory] = useState<'all' | 'properti' | 'kendaraan'>('all');
  const [pgCardNote, setPgCardNote] = useState<string>('');
  const [pgNoteSaveState, setPgNoteSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const pgNoteSaveTimerRef = useRef<number | null>(null);
  const pgNoteIdleTimerRef = useRef<number | null>(null);
  const [pgMetadataCopied, setPgMetadataCopied] = useState<boolean>(false);
  const [showPgStatusMenu, setShowPgStatusMenu] = useState<boolean>(false);
  const pgStatusMenuRef = useRef<HTMLDivElement | null>(null);

  const userStorageScope = resolveUserStorageScope(currentUser);

  useEffect(() => {
    if (!userStorageScope) return;
    const saved = readScopedLocalStorage('fin_pg_card_note_', userStorageScope, currentUser.username);
    setPgCardNote(saved ?? '');
  }, [userStorageScope, currentUser.username]);

  useEffect(() => {
    return () => {
      if (pgNoteSaveTimerRef.current !== null) window.clearTimeout(pgNoteSaveTimerRef.current);
      if (pgNoteIdleTimerRef.current !== null) window.clearTimeout(pgNoteIdleTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!showPgStatusMenu) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (pgStatusMenuRef.current && !pgStatusMenuRef.current.contains(event.target as Node)) {
        setShowPgStatusMenu(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowPgStatusMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showPgStatusMenu]);

  const syncUserId = currentUser.uid || `user-${currentUser.username}`;
  const statusOptions: Array<{
    value: 'Aktif' | 'Tertunda' | 'Selesai';
    badgeClass: string;
    dotClass: string;
    optionDotClass: string;
  }> = [
    {
      value: 'Aktif',
      badgeClass: 'bg-blue-500/10 border-blue-500/30 text-blue-300 hover:bg-blue-500/15 hover:border-blue-400/50',
      dotClass: 'bg-blue-400',
      optionDotClass: 'bg-blue-400',
    },
    {
      value: 'Tertunda',
      badgeClass: 'bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/15 hover:border-amber-400/50',
      dotClass: 'bg-amber-400',
      optionDotClass: 'bg-amber-400',
    },
    {
      value: 'Selesai',
      badgeClass: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/15 hover:border-emerald-400/50',
      dotClass: 'bg-emerald-400',
      optionDotClass: 'bg-emerald-400',
    },
  ];
  const activeStatusMeta = statusOptions.find((opt) => opt.value === pgCardStatus) || statusOptions[0];

  const propertyAssets = fixedAssets.filter(
    (asset) =>
      asset.category === 'Properti & Tanah' ||
      asset.category.toLowerCase().includes('properti') ||
      asset.category.toLowerCase().includes('tanah')
  );
  const vehicleAssets = fixedAssets.filter(
    (asset) =>
      asset.category === 'Kendaraan' ||
      asset.category.toLowerCase().includes('kendaraan')
  );
  const propertyAssetsCount = propertyAssets.length;
  const vehicleAssetsCount = vehicleAssets.length;
  const propertyAssetsTotal = propertyAssets.reduce(
    (sum, asset) => sum + (Number.isFinite(asset.purchasePrice) ? asset.purchasePrice : 0),
    0
  );
  const vehicleAssetsTotal = vehicleAssets.reduce(
    (sum, asset) => sum + (Number.isFinite(asset.purchasePrice) ? asset.purchasePrice : 0),
    0
  );
  const selectedAssetSubCategoryLabel =
    pgAssetSubCategory === 'properti'
      ? 'Properti & Tanah'
      : pgAssetSubCategory === 'kendaraan'
        ? 'Kendaraan'
        : 'Semua Aset';
  const selectedAssetSubCategoryItems =
    pgAssetSubCategory === 'properti'
      ? propertyAssets
      : pgAssetSubCategory === 'kendaraan'
        ? vehicleAssets
        : fixedAssets;
  const selectedAssetSubCategoryCount = selectedAssetSubCategoryItems.length;
  const selectedAssetSubCategoryTotal =
    pgAssetSubCategory === 'properti'
      ? propertyAssetsTotal
      : pgAssetSubCategory === 'kendaraan'
        ? vehicleAssetsTotal
        : fixedAssets.reduce(
            (sum, asset) => sum + (Number.isFinite(asset.purchasePrice) ? asset.purchasePrice : 0),
            0
          );

  const liquidCash = accounts
    .filter((a) => a.type !== 'credit-card' && a.type !== 'paylater')
    .reduce((sum, a) => sum + Math.max(0, Number(a.currentBalance) || 0), 0);
  const totalInvestments = investments.reduce(
    (sum, inv) => sum + Math.max(0, Number(inv.balance) || 0),
    0
  );
  const totalDebt = debts.reduce(
    (sum, d) => sum + Math.max(0, Number(d.balance) || 0),
    0
  );
  const totalFixedAssetCost = fixedAssets.reduce(
    (sum, asset) => sum + Math.max(0, Number(asset.purchasePrice) || 0),
    0
  );
  const netEstimate = liquidCash + totalEmergencyBalance + totalInvestments + totalFixedAssetCost - totalDebt;

  const sparklineItems = (() => {
    const now = new Date();
    const monthKeys: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      monthKeys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    const txCountByMonth = new Map<string, number>(monthKeys.map((k) => [k, 0]));
    const incomeByMonth = new Map<string, number>(monthKeys.map((k) => [k, 0]));

    transactions.forEach((tx) => {
      const ym = String(tx.date || '').slice(0, 7);
      if (!txCountByMonth.has(ym)) return;
      txCountByMonth.set(ym, (txCountByMonth.get(ym) || 0) + 1);
      if (tx.type === 'income') {
        incomeByMonth.set(
          ym,
          (incomeByMonth.get(ym) || 0) + Math.abs(Number(tx.amount) || 0)
        );
      }
    });

    const txSeries = monthKeys.map((k) => txCountByMonth.get(k) || 0);
    const incomeSeries = monthKeys.map((k) => incomeByMonth.get(k) || 0);

    const sortedEf = [...emergencyTransactions].sort((a, b) =>
      String(a.date || '').localeCompare(String(b.date || ''))
    );
    const efCumulative: number[] = [];
    let runningEf = 0;
    sortedEf.forEach((entry) => {
      const amt = Math.abs(Number(entry.amount) || 0);
      runningEf += entry.type === 'reduction' ? -amt : amt;
      efCumulative.push(Math.max(0, runningEf));
    });
    const efSeries =
      efCumulative.length >= 2
        ? efCumulative.slice(-6)
        : [0, Math.max(0, totalEmergencyBalance)];

    return [
      {
        label: 'Aktivitas Ledger',
        value: `${transactions.length} transaksi`,
        deltaLabel: '6 bln',
        tone: 'blue' as const,
        series: txSeries,
      },
      {
        label: 'Arus Masuk Bulan Ini',
        value: formatCurrencyIDR(incomeSeries[incomeSeries.length - 1] || 0),
        deltaLabel: `${accounts.length} rek`,
        tone: 'emerald' as const,
        series: incomeSeries,
      },
      {
        label: 'Tren Dana Darurat',
        value: formatCurrencyIDR(totalEmergencyBalance),
        deltaLabel: `${emergencyTransactions.length} mutasi`,
        tone: 'amber' as const,
        series: efSeries,
      },
    ];
  })();

  return (
    <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4 sm:p-6 md:p-8 font-sans">
      <SpringGlowCard
        accent="blue"
        className="max-w-2xl md:max-w-3xl lg:max-w-4xl w-full md:p-8 lg:p-9 text-left"
      >
        {/* Card Header Bar */}
        <div className="flex items-start justify-between gap-4 pb-5 mb-6 md:pb-6 md:mb-7 border-b border-slate-800/80">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
              {pgHydrationError ? (
                <AlertTriangle className="h-5 w-5 text-rose-400" />
              ) : (
                <Database className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-base md:text-lg font-extrabold text-white leading-snug">
                {pgHydrationError
                  ? 'Gagal Memuat Data dari Server'
                  : 'Memuat Data Keuangan Anda...'}
              </h2>
              <p className="text-xs font-medium text-slate-400 mt-0.5 truncate">
                Sinkronisasi Cloud · @{currentUser.username}
              </p>
            </div>
          </div>

          <div ref={pgStatusMenuRef} className="relative z-20 shrink-0">
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={showPgStatusMenu}
              onClick={() => setShowPgStatusMenu((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold tracking-wide transition-colors duration-150 cursor-pointer ${activeStatusMeta.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${activeStatusMeta.dotClass}`} />
              <span>{pgCardStatus}</span>
              <ChevronDown
                className={`h-3 w-3 opacity-80 transition-transform duration-150 ${
                  showPgStatusMenu ? 'rotate-180' : ''
                }`}
              />
            </button>

            <div
              role="listbox"
              aria-label="Pilih status kartu"
              className={`absolute right-0 mt-1.5 w-36 rounded-xl bg-slate-900/95 backdrop-blur-md border border-slate-700/80 shadow-xl p-1 text-left origin-top-right transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
                showPgStatusMenu
                  ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
                  : 'opacity-0 scale-95 -translate-y-1 pointer-events-none'
              }`}
            >
              {statusOptions.map((option) => {
                const isSelected = pgCardStatus === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      setPgCardStatus(option.value);
                      setShowPgStatusMenu(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-slate-800 text-white'
                        : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <span className={`h-1.5 w-1.5 rounded-full ${option.optionDotClass}`} />
                      <span>{option.value}</span>
                    </span>
                    {isSelected && <span className="text-xs text-blue-400 font-bold">✓</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Two-column internal layout */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8 lg:gap-10 items-stretch">
          <div className="flex flex-col justify-between gap-4 md:gap-5 min-w-0">
            <div className="p-4 md:p-5 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-3.5">
              {pgHydrationError ? (
                <>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Untuk menjaga konsistensi saldo dan mencegah perbedaan data antar komputer, aplikasi hanya memuat data langsung dari PostgreSQL.
                  </p>
                  <div className="p-3 bg-rose-950/60 border border-rose-800/60 rounded-xl text-xs font-mono text-rose-300 break-words">
                    {pgHydrationError}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={onRetryHydration}
                      className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl transition cursor-pointer flex items-center justify-center gap-2"
                    >
                      <RefreshCw className="h-4 w-4" />
                      <span>Coba Muat Ulang</span>
                    </button>
                    <button
                      type="button"
                      onClick={onLogout}
                      className="py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-xl border border-slate-700 transition cursor-pointer"
                    >
                      Keluar Akun
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Mengambil data rekening, transaksi, Master Kategori, dan portofolio aset terbaru untuk{' '}
                    <strong className="text-white">{currentUser.fullName || currentUser.username}</strong>.
                  </p>
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-blue-500/10 border border-blue-500/25 text-xs font-semibold text-blue-300">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-blue-400" />
                    <span>Sinkronisasi aktif dengan database</span>
                  </div>
                </>
              )}
            </div>

            <div className="p-4 md:p-5 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/70">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Ringkasan Sesi
                </span>
                <span className="font-mono text-xs tabular-nums text-slate-400">
                  Muat #{pgReloadCounter + 1}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-400">Pengguna</span>
                <span className="font-semibold text-slate-200 truncate">
                  @{currentUser.username}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-400">Mode Pencatatan</span>
                <span className="font-semibold text-blue-300">
                  Berbasis Master Kategori
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-400">Total Aset Tetap</span>
                <span className="font-mono tabular-nums font-semibold text-slate-200">
                  {fixedAssets.length} item
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-4 md:gap-5 min-w-0">
            <div className="p-4 md:p-5 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Sub-Kategori Aset
                </span>
                {pgAssetSubCategory !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => setPgAssetSubCategory('all')}
                    className="text-xs font-semibold text-blue-400 hover:text-blue-300 transition-colors cursor-pointer"
                  >
                    Tampilkan Semua
                  </button>
                ) : (
                  <span className="text-xs text-slate-500">Properti &amp; Kendaraan</span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 md:gap-3.5">
                <motion.button
                  type="button"
                  aria-pressed={pgAssetSubCategory === 'properti'}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                  onClick={() =>
                    setPgAssetSubCategory((prev) => (prev === 'properti' ? 'all' : 'properti'))
                  }
                  className={`flex items-start gap-2.5 p-3 md:p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    pgAssetSubCategory === 'properti'
                      ? 'bg-blue-500/15 border-blue-500/60 text-blue-100 ring-1 ring-blue-500/30 shadow-sm'
                      : 'bg-slate-900/85 border-slate-800 text-slate-300 hover:bg-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <span
                    className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
                      pgAssetSubCategory === 'properti'
                        ? 'bg-blue-500/20 text-blue-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Home className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-bold leading-tight truncate">
                      Properti
                    </span>
                    <span className="block text-xs font-mono tabular-nums text-slate-400 mt-1">
                      {propertyAssetsCount} aset
                    </span>
                    <span className="block text-[9.5px] font-mono tabular-nums text-slate-500 truncate mt-0.5">
                      {formatCurrencyIDR(propertyAssetsTotal)}
                    </span>
                  </span>
                </motion.button>

                <motion.button
                  type="button"
                  aria-pressed={pgAssetSubCategory === 'kendaraan'}
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                  onClick={() =>
                    setPgAssetSubCategory((prev) => (prev === 'kendaraan' ? 'all' : 'kendaraan'))
                  }
                  className={`flex items-start gap-2.5 p-3 md:p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    pgAssetSubCategory === 'kendaraan'
                      ? 'bg-amber-500/15 border-amber-500/60 text-amber-100 ring-1 ring-amber-500/30 shadow-sm'
                      : 'bg-slate-900/85 border-slate-800 text-slate-300 hover:bg-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <span
                    className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
                      pgAssetSubCategory === 'kendaraan'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Car className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-bold leading-tight truncate">
                      Kendaraan
                    </span>
                    <span className="block text-xs font-mono tabular-nums text-slate-400 mt-1">
                      {vehicleAssetsCount} aset
                    </span>
                    <span className="block text-[9.5px] font-mono tabular-nums text-slate-500 truncate mt-0.5">
                      {formatCurrencyIDR(vehicleAssetsTotal)}
                    </span>
                  </span>
                </motion.button>
              </div>

              <div className="pt-2.5 border-t border-slate-800/70 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-400">
                    Filter:{' '}
                    <strong className="font-semibold text-slate-200">
                      {selectedAssetSubCategoryLabel}
                    </strong>
                  </span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {selectedAssetSubCategoryCount} · {formatCurrencyIDR(selectedAssetSubCategoryTotal)}
                  </span>
                </div>
                {selectedAssetSubCategoryItems.length > 0 ? (
                  <div className="space-y-1 pt-0.5">
                    {selectedAssetSubCategoryItems.slice(0, 2).map((asset) => (
                      <div
                        key={asset.id}
                        className="flex items-center justify-between gap-2 text-xs px-2 py-1 rounded-lg bg-slate-900/70 border border-slate-800/70"
                      >
                        <span className="text-slate-300 truncate">{asset.name}</span>
                        <span className="font-mono tabular-nums text-slate-400 shrink-0">
                          {formatCurrencyIDR(asset.purchasePrice)}
                        </span>
                      </div>
                    ))}
                    {selectedAssetSubCategoryItems.length > 2 && (
                      <p className="text-[9.5px] text-slate-500 text-right">
                        +{selectedAssetSubCategoryItems.length - 2} aset lainnya
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Belum ada aset terdaftar pada kategori {selectedAssetSubCategoryLabel.toLowerCase()}.
                  </p>
                )}
              </div>
            </div>

            <div>
              <motion.button
                type="button"
                aria-expanded={showPgCardMetadata}
                aria-controls="pg-card-metadata-panel"
                whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
                transition={{ type: 'spring', stiffness: 520, damping: 28, mass: 0.7 }}
                onClick={() => setShowPgCardMetadata((prev) => !prev)}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-950/40 border border-slate-800/80 text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <span>{showPgCardMetadata ? 'Sembunyikan Detail Metadata' : 'Lihat Detail Metadata'}</span>
                <motion.span
                  className="inline-flex items-center justify-center"
                  animate={{
                    rotate: showPgCardMetadata ? 180 : 0,
                    scale: showPgCardMetadata ? 1.08 : 1,
                  }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { type: 'spring', stiffness: 440, damping: 19, mass: 0.65 }
                  }
                >
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                </motion.span>
              </motion.button>

              <AnimatePresence initial={false}>
                {showPgCardMetadata && (
                  <motion.div
                    id="pg-card-metadata-panel"
                    key="pg-card-metadata-panel"
                    initial={
                      prefersReducedMotion
                        ? { height: 'auto', opacity: 1, marginTop: 8 }
                        : { height: 0, opacity: 0, marginTop: 0 }
                    }
                    animate={{
                      height: 'auto',
                      opacity: 1,
                      marginTop: 8,
                      transition: prefersReducedMotion
                        ? { duration: 0 }
                        : {
                            height: { type: 'spring', stiffness: 280, damping: 21, mass: 0.9 },
                            marginTop: { type: 'spring', stiffness: 280, damping: 21, mass: 0.9 },
                            opacity: { duration: 0.2, ease: 'easeOut' },
                          },
                    }}
                    exit={
                      prefersReducedMotion
                        ? { height: 0, opacity: 0, marginTop: 0, transition: { duration: 0 } }
                        : {
                            height: 0,
                            opacity: 0,
                            marginTop: 0,
                            transition: {
                              height: { type: 'spring', stiffness: 360, damping: 28, mass: 0.8 },
                              marginTop: { type: 'spring', stiffness: 360, damping: 28, mass: 0.8 },
                              opacity: { duration: 0.16, ease: 'easeIn' },
                            },
                          }
                    }
                    className="overflow-hidden"
                  >
                    <motion.div
                      initial="collapsed"
                      animate="expanded"
                      exit="collapsed"
                      variants={{
                        collapsed: {
                          y: prefersReducedMotion ? 0 : -12,
                          scale: prefersReducedMotion ? 1 : 0.965,
                          opacity: 0,
                          transition: prefersReducedMotion
                            ? { duration: 0 }
                            : {
                                y: { type: 'spring', stiffness: 380, damping: 29, mass: 0.78 },
                                scale: { type: 'spring', stiffness: 380, damping: 29, mass: 0.78 },
                                opacity: { duration: 0.15, ease: 'easeIn' },
                                staggerChildren: 0.025,
                                staggerDirection: -1,
                              },
                        },
                        expanded: {
                          y: 0,
                          scale: 1,
                          opacity: 1,
                          transition: prefersReducedMotion
                            ? { duration: 0 }
                            : {
                                y: { type: 'spring', stiffness: 320, damping: 20, mass: 0.85 },
                                scale: { type: 'spring', stiffness: 320, damping: 20, mass: 0.85 },
                                opacity: { duration: 0.22, ease: 'easeOut' },
                                staggerChildren: 0.045,
                                delayChildren: 0.03,
                              },
                        },
                      }}
                      className="origin-top p-4 rounded-xl bg-slate-950/75 border border-slate-800/90 text-left space-y-2.5 text-xs"
                    >
                      <motion.div
                        variants={{
                          collapsed: { opacity: 0, y: prefersReducedMotion ? 0 : -6 },
                          expanded: {
                            opacity: 1,
                            y: 0,
                            transition: prefersReducedMotion
                              ? { duration: 0 }
                              : { type: 'spring', stiffness: 360, damping: 22, mass: 0.75 },
                          },
                        }}
                        className="space-y-2"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-slate-400">Status Kartu</span>
                          <span className="font-semibold text-slate-200">{pgCardStatus}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-slate-400">Sub-Kategori Aset</span>
                          <span className="font-semibold text-slate-200">{selectedAssetSubCategoryLabel}</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-slate-400">Akun Aktif</span>
                          <span className="font-semibold text-slate-200 truncate">
                            {currentUser.fullName || currentUser.username} (@{currentUser.username})
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-slate-400">ID Pengguna</span>
                          <span className="font-mono text-xs text-slate-300 truncate max-w-[190px]" title={syncUserId}>
                            {syncUserId}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-slate-400">Sumber Data</span>
                          <span className="font-mono text-xs text-blue-300">PostgreSQL Ledger</span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-slate-400">Percobaan Muat</span>
                          <span className="font-mono tabular-nums text-slate-300">#{pgReloadCounter + 1}</span>
                        </div>
                      </motion.div>

                      <motion.div
                        variants={{
                          collapsed: { opacity: 0, y: prefersReducedMotion ? 0 : -6 },
                          expanded: {
                            opacity: 1,
                            y: 0,
                            transition: prefersReducedMotion
                              ? { duration: 0 }
                              : { type: 'spring', stiffness: 360, damping: 22, mass: 0.75 },
                          },
                        }}
                        className="pt-2.5 mt-2 border-t border-slate-800/80 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="pg-card-custom-note"
                            className="text-xs font-semibold uppercase tracking-wider text-slate-400"
                          >
                            Catatan Kustom
                          </label>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs tabular-nums text-slate-500">
                              {pgCardNote.length}/200
                            </span>
                            {pgCardNote.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (pgNoteSaveTimerRef.current !== null) {
                                    window.clearTimeout(pgNoteSaveTimerRef.current);
                                  }
                                  if (pgNoteIdleTimerRef.current !== null) {
                                    window.clearTimeout(pgNoteIdleTimerRef.current);
                                  }
                                  setPgCardNote('');
                                  removeScopedLocalStorage(
                                    'fin_pg_card_note_',
                                    userStorageScope,
                                    currentUser.username
                                  );
                                  setPgNoteSaveState('saved');
                                  pgNoteIdleTimerRef.current = window.setTimeout(() => {
                                    setPgNoteSaveState('idle');
                                  }, 1500);
                                }}
                                className="text-xs font-semibold text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                              >
                                Hapus
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="relative">
                          <textarea
                            id="pg-card-custom-note"
                            rows={2}
                            maxLength={200}
                            value={pgCardNote}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setPgCardNote(nextVal);
                              setPgNoteSaveState('saving');
                              if (pgNoteSaveTimerRef.current !== null) {
                                window.clearTimeout(pgNoteSaveTimerRef.current);
                              }
                              if (pgNoteIdleTimerRef.current !== null) {
                                window.clearTimeout(pgNoteIdleTimerRef.current);
                              }
                              pgNoteSaveTimerRef.current = window.setTimeout(() => {
                                if (nextVal.length > 0) {
                                  writeScopedLocalStorage(
                                    'fin_pg_card_note_',
                                    userStorageScope,
                                    nextVal,
                                    currentUser.username
                                  );
                                } else {
                                  removeScopedLocalStorage(
                                    'fin_pg_card_note_',
                                    userStorageScope,
                                    currentUser.username
                                  );
                                }
                                setPgNoteSaveState('saved');
                                pgNoteIdleTimerRef.current = window.setTimeout(() => {
                                  setPgNoteSaveState('idle');
                                }, 1800);
                              }, 320);
                            }}
                            placeholder="Tambahkan catatan kustom untuk kartu ini..."
                            className="w-full rounded-lg bg-slate-900/90 border border-slate-700/80 px-2.5 pt-2 pb-6 text-xs text-slate-100 placeholder:text-slate-500 leading-relaxed resize-none focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500/60 transition"
                          />
                          <div
                            aria-live="polite"
                            className="pointer-events-none absolute bottom-1.5 right-2 flex items-center"
                          >
                            <AnimatePresence mode="wait" initial={false}>
                              {pgNoteSaveState === 'saving' ? (
                                <motion.span
                                  key="note-saving"
                                  initial={{ opacity: 0, y: 2 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={{ opacity: 0, y: -2 }}
                                  transition={{ duration: prefersReducedMotion ? 0 : 0.14 }}
                                  className="inline-flex items-center gap-1 text-[9.5px] font-medium text-blue-300"
                                >
                                  <RefreshCw className="h-2.5 w-2.5 animate-spin text-blue-400" />
                                  <span>Menyimpan...</span>
                                </motion.span>
                              ) : pgNoteSaveState === 'saved' ? (
                                <motion.span
                                  key="note-saved"
                                  initial={{ opacity: 0, scale: 0.92 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  exit={{ opacity: 0, y: -2 }}
                                  transition={
                                    prefersReducedMotion
                                      ? { duration: 0 }
                                      : { type: 'spring', stiffness: 460, damping: 24 }
                                  }
                                  className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-emerald-300"
                                >
                                  <Check className="h-2.5 w-2.5 text-emerald-400" />
                                  <span>Tersimpan</span>
                                </motion.span>
                              ) : pgCardNote.length > 0 ? (
                                <motion.span
                                  key="note-persisted"
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  exit={{ opacity: 0 }}
                                  transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
                                  className="inline-flex items-center gap-1 text-[9.5px] font-medium text-slate-500"
                                >
                                  <Check className="h-2.5 w-2.5 text-slate-500" />
                                  <span>Tersimpan otomatis</span>
                                </motion.span>
                              ) : null}
                            </AnimatePresence>
                          </div>
                        </div>
                      </motion.div>

                      <motion.div
                        variants={{
                          collapsed: { opacity: 0, y: prefersReducedMotion ? 0 : -6 },
                          expanded: {
                            opacity: 1,
                            y: 0,
                            transition: prefersReducedMotion
                              ? { duration: 0 }
                              : { type: 'spring', stiffness: 360, damping: 22, mass: 0.75 },
                          },
                        }}
                        className="pt-2.5 mt-2 border-t border-slate-800/80 space-y-1.5"
                      >
                        <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                          Pintasan Cepat
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                          <motion.button
                            type="button"
                            whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                            onClick={() => {
                              const summary = [
                                `Status: ${pgCardStatus}`,
                                `Akun: ${currentUser.fullName || currentUser.username} (@${currentUser.username})`,
                                `ID: ${syncUserId}`,
                                `Mode: Berbasis Master Kategori`,
                                `Percobaan: #${pgReloadCounter + 1}`,
                                pgCardNote.trim() ? `Catatan: ${pgCardNote.trim()}` : '',
                              ]
                                .filter(Boolean)
                                .join('\n');
                              if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                                navigator.clipboard.writeText(summary).catch(() => {});
                              }
                              setPgMetadataCopied(true);
                              window.setTimeout(() => setPgMetadataCopied(false), 1800);
                            }}
                            className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              pgMetadataCopied
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                : 'bg-slate-900/90 border-slate-700/80 text-slate-200 hover:bg-slate-800 hover:border-slate-600'
                            }`}
                          >
                            {pgMetadataCopied ? (
                              <Check className="h-3 w-3 shrink-0" />
                            ) : (
                              <Copy className="h-3 w-3 shrink-0 text-slate-400" />
                            )}
                            <span>{pgMetadataCopied ? 'Tersalin' : 'Salin Info'}</span>
                          </motion.button>

                          <motion.button
                            type="button"
                            whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                            onClick={onRetryHydration}
                            className="inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg bg-slate-900/90 border border-slate-700/80 text-slate-200 hover:bg-blue-500/15 hover:border-blue-500/40 hover:text-blue-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <RefreshCw className="h-3 w-3 shrink-0 text-blue-400" />
                            <span>Muat Ulang</span>
                          </motion.button>

                          <motion.button
                            type="button"
                            whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                            onClick={() =>
                              setPgCardStatus((prev) => (prev === 'Selesai' ? 'Aktif' : 'Selesai'))
                            }
                            className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              pgCardStatus === 'Selesai'
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/20'
                                : 'bg-slate-900/90 border-slate-700/80 text-slate-200 hover:bg-emerald-500/15 hover:border-emerald-500/40 hover:text-emerald-200'
                            }`}
                          >
                            <Check className="h-3 w-3 shrink-0 text-emerald-400" />
                            <span>{pgCardStatus === 'Selesai' ? 'Aktifkan' : 'Selesai'}</span>
                          </motion.button>
                        </div>
                      </motion.div>
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        <MiniSparklineStatsRow
          className="mt-6 pt-5 border-t border-slate-800/80"
          items={sparklineItems}
        />

        <BackupDetailsDrawer
          accent="blue"
          className="mt-3"
          title="Rincian Data Cadangan"
          summaryBadge={`${accounts.length} Rek · ${transactions.length} Tx`}
          metrics={[
            {
              label: 'Rekening & Transaksi',
              value: `${accounts.length} rek · ${transactions.length} tx`,
              hint: `${budgets.length} pos anggaran · ${debts.length} utang`,
            },
            {
              label: 'Dana Darurat & Target',
              value: formatCurrencyIDR(totalEmergencyBalance),
              hint: `${emergencyTransactions.length} mutasi · ${savingsGoals.length} target`,
            },
            {
              label: 'Portofolio & Aset Tetap',
              value: `${investments.length} inv · ${fixedAssets.length} aset`,
              hint: pgHydrationError ? 'Menunggu sinkronisasi ulang' : 'Cadangan cloud aktif',
            },
          ]}
          footerNote="Snapshot data cadangan terverifikasi otomatis bersama akun Anda dan siap dipulihkan kapan saja."
        />

        <FinancialSummaryModalButton
          accent="blue"
          className="mt-2.5"
          buttonLabel="Buka Ringkasan Data Finansial"
          buttonBadge={`${accounts.length} Rek · ${transactions.length} Tx`}
          modalTitle="Ringkasan Data Finansial Akun"
          modalSubtitle="Ikhtisar posisi kas likuid, dana darurat, portofolio investasi, aset tetap, dan kewajiban tersimpan."
          highlights={[
            {
              label: 'Estimasi Kekayaan Bersih',
              value: formatCurrencyIDR(netEstimate),
              note: 'Akumulasi kas, darurat, investasi & aset dikurangi utang',
              tone: netEstimate >= 0 ? 'emerald' : 'rose',
            },
            {
              label: 'Total Kas Likuid',
              value: formatCurrencyIDR(liquidCash),
              note: `${accounts.length} rekening terdaftar pada buku besar`,
              tone: 'blue',
            },
            {
              label: 'Saldo Dana Darurat',
              value: formatCurrencyIDR(totalEmergencyBalance),
              note: `${emergencyTransactions.length} catatan mutasi dana darurat`,
              tone: 'amber',
            },
            {
              label: 'Total Kewajiban Utang',
              value: formatCurrencyIDR(totalDebt),
              note: `${debts.length} fasilitas utang terdata`,
              tone: totalDebt > 0 ? 'rose' : 'emerald',
            },
          ]}
          breakdownTitle="Komponen Data Finansial Tersimpan"
          breakdownRows={[
            {
              label: 'Portofolio Investasi',
              value: formatCurrencyIDR(totalInvestments),
              meta: `${investments.length} instrumen investasi`,
            },
            {
              label: 'Nilai Perolehan Aset Tetap',
              value: formatCurrencyIDR(totalFixedAssetCost),
              meta: `${fixedAssets.length} aset tetap terdaftar`,
            },
            {
              label: 'Catatan Transaksi & Anggaran',
              value: `${transactions.length} transaksi`,
              meta: `${budgets.length} pos anggaran · ${savingsGoals.length} target tabungan`,
            },
          ]}
          footerNote="Ringkasan mencerminkan data aktual akun Anda yang sedang disinkronkan."
        />
      </SpringGlowCard>
    </div>
  );
};
