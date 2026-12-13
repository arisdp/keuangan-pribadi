import React, { useState } from 'react';
import {
  DEFAULT_AUDIT_SECTIONS,
  DEFAULT_DAY_BOOK_MODES,
  DEFAULT_DOCUMENT_TYPES,
  DEFAULT_MASTER_REFERENCE_CATALOG,
  DEFAULT_PARTY_TYPES,
  DEFAULT_PETTY_CASH_SUPPORTING_DOCS,
  DEFAULT_TDS_PAYMENT_NATURES,
  MasterReferenceCatalog,
  SerializableLoanProviderPreset,
} from '../utils/masterReferenceCatalog';
import { formatterIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';
import {
  Database,
  Plus,
  Trash2,
  RotateCcw,
  Coins,
  Building2,
  Target,
  CreditCard,
  Receipt,
  Scale,
  Check,
} from 'lucide-react';

interface MasterReferenceCatalogPanelProps {
  catalog: MasterReferenceCatalog;
  onUpdateCatalog: (next: MasterReferenceCatalog) => void;
  onResetCatalog?: () => void;
}

type CatalogSectionKey =
  | 'debt'
  | 'investment'
  | 'fixed-asset'
  | 'savings-goal'
  | 'loan-providers'
  | 'tax'
  | 'audit-docs';

export const MasterReferenceCatalogPanel: React.FC<MasterReferenceCatalogPanelProps> = ({
  catalog,
  onUpdateCatalog,
  onResetCatalog,
}) => {
  const [section, setSection] = useState<CatalogSectionKey>('debt');

  // Simple list inputs
  const [newDebtCat, setNewDebtCat] = useState('');
  const [newInvCat, setNewInvCat] = useState('');
  const [newInvUnitVal, setNewInvUnitVal] = useState('');
  const [newInvUnitLabel, setNewInvUnitLabel] = useState('');
  const [newFixedCatName, setNewFixedCatName] = useState('');
  const [newFixedCatRate, setNewFixedCatRate] = useState('-10');
  const [newGoalVal, setNewGoalVal] = useState('');
  const [newGoalLabel, setNewGoalLabel] = useState('');
  const [newDocType, setNewDocType] = useState('');
  const [newAuditSection, setNewAuditSection] = useState('');
  const [newTdsNature, setNewTdsNature] = useState('');
  const [newDayBookMode, setNewDayBookMode] = useState('');
  const [newPartyType, setNewPartyType] = useState('');
  const [newPettyCashDoc, setNewPettyCashDoc] = useState('');

  // Loan provider preset inputs
  const [newProviderLabel, setNewProviderLabel] = useState('');
  const [newProviderCategory, setNewProviderCategory] = useState(
    catalog.debtCategories[0] || 'PayLater / Fintech'
  );
  const [newProviderRate, setNewProviderRate] = useState('1.5');
  const [newProviderAdmin, setNewProviderAdmin] = useState('1.0');
  const [newProviderAdminMode, setNewProviderAdminMode] = useState<'deduct_disbursement' | 'add_to_bill'>(
    'deduct_disbursement'
  );
  const [newProviderTenors, setNewProviderTenors] = useState('3, 6, 12');

  // Tax PTKP inputs
  const [newPtkpCode, setNewPtkpCode] = useState('');
  const [newPtkpLabel, setNewPtkpLabel] = useState('');
  const [newPtkpValue, setNewPtkpValue] = useState('54000000');

  const notifySaved = (msg: string) => {
    showToast({
      type: 'success',
      title: 'Master Data Disimpan ke PostgreSQL',
      message: msg,
      duration: 3000,
    });
  };

  const handleAddDebtCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newDebtCat.trim();
    if (!clean) return;
    if (catalog.debtCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      showToast({ type: 'warning', title: 'Duplikat', message: `Kategori utang "${clean}" sudah ada.` });
      return;
    }
    onUpdateCatalog({ ...catalog, debtCategories: [...catalog.debtCategories, clean] });
    setNewDebtCat('');
    notifySaved(`Kategori utang "${clean}" ditambahkan.`);
  };

  const handleDeleteDebtCategory = (cat: string) => {
    if (catalog.debtCategories.length <= 1) return;
    onUpdateCatalog({
      ...catalog,
      debtCategories: catalog.debtCategories.filter((c) => c !== cat),
    });
    notifySaved(`Kategori utang "${cat}" dihapus.`);
  };

  const handleAddInvestmentCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newInvCat.trim();
    if (!clean) return;
    if (catalog.investmentCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      showToast({ type: 'warning', title: 'Duplikat', message: `Kategori investasi "${clean}" sudah ada.` });
      return;
    }
    onUpdateCatalog({ ...catalog, investmentCategories: [...catalog.investmentCategories, clean] });
    setNewInvCat('');
    notifySaved(`Kategori investasi "${clean}" ditambahkan.`);
  };

  const handleDeleteInvestmentCategory = (cat: string) => {
    if (catalog.investmentCategories.length <= 1) return;
    onUpdateCatalog({
      ...catalog,
      investmentCategories: catalog.investmentCategories.filter((c) => c !== cat),
    });
    notifySaved(`Kategori investasi "${cat}" dihapus.`);
  };

  const handleAddInvestmentUnit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = newInvUnitVal.trim();
    if (!val) return;
    const label = newInvUnitLabel.trim() || val;
    if (catalog.investmentUnits.some((u) => u.value.toLowerCase() === val.toLowerCase())) {
      showToast({ type: 'warning', title: 'Duplikat', message: `Satuan "${val}" sudah ada.` });
      return;
    }
    onUpdateCatalog({
      ...catalog,
      investmentUnits: [...catalog.investmentUnits, { value: val, label }],
    });
    setNewInvUnitVal('');
    setNewInvUnitLabel('');
    notifySaved(`Satuan unit "${val}" ditambahkan.`);
  };

  const handleDeleteInvestmentUnit = (val: string) => {
    if (catalog.investmentUnits.length <= 1) return;
    onUpdateCatalog({
      ...catalog,
      investmentUnits: catalog.investmentUnits.filter((u) => u.value !== val),
    });
    notifySaved(`Satuan unit "${val}" dihapus.`);
  };

  const handleAddFixedAssetCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFixedCatName.trim();
    const rate = parseFloat(newFixedCatRate);
    if (!name || Number.isNaN(rate)) return;
    if (catalog.fixedAssetCategories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      showToast({ type: 'warning', title: 'Duplikat', message: `Kategori aset tetap "${name}" sudah ada.` });
      return;
    }
    onUpdateCatalog({
      ...catalog,
      fixedAssetCategories: [...catalog.fixedAssetCategories, { name, defaultAnnualRatePct: rate }],
    });
    setNewFixedCatName('');
    notifySaved(`Kategori aset tetap "${name}" (${rate}%/thn) ditambahkan.`);
  };

  const handleUpdateFixedAssetRate = (name: string, nextRate: number) => {
    onUpdateCatalog({
      ...catalog,
      fixedAssetCategories: catalog.fixedAssetCategories.map((c) =>
        c.name === name ? { ...c, defaultAnnualRatePct: nextRate } : c
      ),
    });
  };

  const handleDeleteFixedAssetCategory = (name: string) => {
    if (catalog.fixedAssetCategories.length <= 1) return;
    onUpdateCatalog({
      ...catalog,
      fixedAssetCategories: catalog.fixedAssetCategories.filter((c) => c.name !== name),
    });
    notifySaved(`Kategori aset tetap "${name}" dihapus.`);
  };

  const handleAddSavingsGoalCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const val = newGoalVal.trim();
    if (!val) return;
    const label = newGoalLabel.trim() || val;
    if (catalog.savingsGoalCategories.some((c) => c.value.toLowerCase() === val.toLowerCase())) {
      showToast({ type: 'warning', title: 'Duplikat', message: `Kategori target "${val}" sudah ada.` });
      return;
    }
    onUpdateCatalog({
      ...catalog,
      savingsGoalCategories: [...catalog.savingsGoalCategories, { value: val, label }],
    });
    setNewGoalVal('');
    setNewGoalLabel('');
    notifySaved(`Kategori target tabungan "${val}" ditambahkan.`);
  };

  const handleDeleteSavingsGoalCategory = (val: string) => {
    if (catalog.savingsGoalCategories.length <= 1) return;
    onUpdateCatalog({
      ...catalog,
      savingsGoalCategories: catalog.savingsGoalCategories.filter((c) => c.value !== val),
    });
    notifySaved(`Kategori target "${val}" dihapus.`);
  };

  const handleAddLoanProvider = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newProviderLabel.trim();
    if (!label) return;
    const slug = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `provider-${Date.now()}`;
    if (catalog.loanProviderPresets.some((p) => p.id === slug)) {
      showToast({ type: 'warning', title: 'Duplikat', message: `Preset penyedia "${label}" sudah ada.` });
      return;
    }
    const parsedTenors = newProviderTenors
      .split(',')
      .map((s) => Math.max(1, Math.round(Number(s.trim()) || 0)))
      .filter((n) => n > 0);
    const tenors = parsedTenors.length > 0 ? Array.from(new Set(parsedTenors)).sort((a, b) => a - b) : [3, 6, 12];
    const rate = Math.max(0, Number(newProviderRate) || 0);
    const admin = Math.max(0, Number(newProviderAdmin) || 0);

    const newPreset: SerializableLoanProviderPreset = {
      id: slug,
      label,
      shortLabel: label.slice(0, 14),
      defaultName: label,
      defaultCategory: newProviderCategory || 'PayLater / Fintech',
      defaultPurpose: 'consumptive',
      tenors,
      defaultTenor: tenors[Math.min(1, tenors.length - 1)],
      ruleSummary: `Bunga flat ${rate}%/bln · Biaya admin ${admin}% (${
        newProviderAdminMode === 'deduct_disbursement' ? 'dipotong saat cair' : 'ke tagihan'
      })`,
      tenorRules: [
        {
          monthlyFlatRatePct: rate,
          adminFeePct: admin,
          adminFeeMode: newProviderAdminMode,
        },
      ],
    };

    const withoutCustom = catalog.loanProviderPresets.filter((p) => p.id !== 'custom');
    const customItem = catalog.loanProviderPresets.find((p) => p.id === 'custom');
    const nextList = customItem ? [...withoutCustom, newPreset, customItem] : [...withoutCustom, newPreset];

    onUpdateCatalog({ ...catalog, loanProviderPresets: nextList });
    setNewProviderLabel('');
    notifySaved(`Penyedia pinjaman "${label}" ditambahkan ke database.`);
  };

  const handleDeleteLoanProvider = (id: string) => {
    if (id === 'custom') return;
    onUpdateCatalog({
      ...catalog,
      loanProviderPresets: catalog.loanProviderPresets.filter((p) => p.id !== id),
    });
    notifySaved(`Preset penyedia "${id}" dihapus.`);
  };

  const handleAddPtkp = (e: React.FormEvent) => {
    e.preventDefault();
    const code = newPtkpCode.trim().toUpperCase();
    const val = Math.max(0, Number(newPtkpValue) || 0);
    if (!code || val <= 0) return;
    if (catalog.taxConfig.ptkpList.some((p) => p.code.toUpperCase() === code)) {
      showToast({ type: 'warning', title: 'Duplikat', message: `Kode PTKP "${code}" sudah ada.` });
      return;
    }
    const label = newPtkpLabel.trim() || `${code} (${formatterIDR.format(val)})`;
    onUpdateCatalog({
      ...catalog,
      taxConfig: {
        ...catalog.taxConfig,
        ptkpList: [...catalog.taxConfig.ptkpList, { code, label, value: val }],
      },
    });
    setNewPtkpCode('');
    setNewPtkpLabel('');
    notifySaved(`PTKP "${code}" ditambahkan.`);
  };

  const handleDeletePtkp = (code: string) => {
    if (catalog.taxConfig.ptkpList.length <= 1) return;
    onUpdateCatalog({
      ...catalog,
      taxConfig: {
        ...catalog.taxConfig,
        ptkpList: catalog.taxConfig.ptkpList.filter((p) => p.code !== code),
      },
    });
    notifySaved(`PTKP "${code}" dihapus.`);
  };

  const tabs: Array<{ id: CatalogSectionKey; label: string; count: number; icon: React.ReactNode }> = [
    { id: 'debt', label: 'Kategori Utang', count: catalog.debtCategories.length, icon: <CreditCard className="h-3.5 w-3.5" /> },
    { id: 'investment', label: 'Investasi & Unit', count: catalog.investmentCategories.length + catalog.investmentUnits.length, icon: <Coins className="h-3.5 w-3.5" /> },
    { id: 'fixed-asset', label: 'Aset Tetap', count: catalog.fixedAssetCategories.length, icon: <Building2 className="h-3.5 w-3.5" /> },
    { id: 'savings-goal', label: 'Target Tabungan', count: catalog.savingsGoalCategories.length, icon: <Target className="h-3.5 w-3.5" /> },
    { id: 'loan-providers', label: 'Penyedia Pinjaman', count: catalog.loanProviderPresets.length, icon: <Receipt className="h-3.5 w-3.5" /> },
    { id: 'tax', label: 'Tarif Pajak & PTKP', count: catalog.taxConfig.ptkpList.length, icon: <Scale className="h-3.5 w-3.5" /> },
    {
      id: 'audit-docs',
      label: 'Dokumen & Seksi Audit',
      count:
        (catalog.documentTypes || DEFAULT_DOCUMENT_TYPES).length +
        (catalog.auditSections || DEFAULT_AUDIT_SECTIONS).length,
      icon: <Database className="h-3.5 w-3.5" />,
    },
  ];

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 space-y-5 animate-fadeIn">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-indigo-600 text-white rounded-xl shadow-xs shrink-0">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-extrabold text-slate-800 dark:text-slate-100 text-base">
              Master Referensi &amp; Preset (Tersimpan di PostgreSQL)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Seluruh daftar kategori utang, instrumen &amp; satuan investasi, aset tetap, target tabungan, penyedia pinjaman, dan PTKP/Pajak dikelola dari database tanpa perlu mengubah kode aplikasi.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (onResetCatalog) {
              onResetCatalog();
            } else {
              onUpdateCatalog(DEFAULT_MASTER_REFERENCE_CATALOG);
            }
            notifySaved('Master referensi dikembalikan ke bawaan standar.');
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Bawaan
        </button>
      </div>

      {/* Sub-navigation pills */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSection(t.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
              section === t.id
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
            <span
              className={`px-1.5 py-0.2 rounded-md text-[10px] font-mono ${
                section === t.id ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {t.count}
            </span>
          </button>
        ))}
      </div>

      {/* SECTION 1: DEBT CATEGORIES */}
      {section === 'debt' && (
        <div className="space-y-4">
          <form onSubmit={handleAddDebtCategory} className="flex gap-2">
            <input
              type="text"
              value={newDebtCat}
              onChange={(e) => setNewDebtCat(e.target.value)}
              placeholder="Tambah kategori utang baru (mis. Pinjaman Koperasi)..."
              className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Tambah
            </button>
          </form>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3">
            {catalog.debtCategories.map((cat) => (
              <div
                key={cat}
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 min-w-0"
              >
                <span className="break-words sm:truncate min-w-0">{cat}</span>
                {catalog.debtCategories.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleDeleteDebtCategory(cat)}
                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    title="Hapus"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 2: INVESTMENT CATEGORIES & UNITS */}
      {section === 'investment' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Kategori Instrumen Investasi
            </h4>
            <form onSubmit={handleAddInvestmentCategory} className="flex gap-2">
              <input
                type="text"
                value={newInvCat}
                onChange={(e) => setNewInvCat(e.target.value)}
                placeholder="Mis. Deposito Berjangka / ETF..."
                className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Tambah
              </button>
            </form>
            <div className="space-y-1.5">
              {catalog.investmentCategories.map((cat) => (
                <div
                  key={cat}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  <span>{cat}</span>
                  {catalog.investmentCategories.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteInvestmentCategory(cat)}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Satuan Unit Investasi
            </h4>
            <form onSubmit={handleAddInvestmentUnit} className="flex flex-wrap gap-2">
              <input
                type="text"
                value={newInvUnitVal}
                onChange={(e) => setNewInvUnitVal(e.target.value)}
                placeholder="Kode (mis. Ounce)"
                className="w-32 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
              />
              <input
                type="text"
                value={newInvUnitLabel}
                onChange={(e) => setNewInvUnitLabel(e.target.value)}
                placeholder="Label tampilan (opsional)"
                className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Tambah
              </button>
            </form>
            <div className="space-y-1.5">
              {catalog.investmentUnits.map((u) => (
                <div
                  key={u.value}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200"
                >
                  <span>
                    <strong className="font-bold">{u.value}</strong>
                    {u.label !== u.value && <span className="text-slate-400 ml-1.5">({u.label})</span>}
                  </span>
                  {catalog.investmentUnits.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteInvestmentUnit(u.value)}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: FIXED ASSET CATEGORIES */}
      {section === 'fixed-asset' && (
        <div className="space-y-4">
          <form onSubmit={handleAddFixedAssetCategory} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newFixedCatName}
              onChange={(e) => setNewFixedCatName(e.target.value)}
              placeholder="Kategori aset tetap baru (mis. Perabotan / Furnitur)..."
              className="flex-1 min-w-[200px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
            />
            <input
              type="number"
              step="0.5"
              value={newFixedCatRate}
              onChange={(e) => setNewFixedCatRate(e.target.value)}
              className="w-28 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 dark:text-slate-100"
              title="Laju tahunan default (%): negatif = penyusutan, positif = apresiasi"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Tambah
            </button>
          </form>
          <div className="space-y-2">
            {catalog.fixedAssetCategories.map((item) => (
              <div
                key={item.name}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs"
              >
                <span className="font-bold text-slate-700 dark:text-slate-200">{item.name}</span>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-slate-400">Laju/thn (%):</span>
                  <input
                    type="number"
                    step="0.5"
                    value={item.defaultAnnualRatePct}
                    onChange={(e) => handleUpdateFixedAssetRate(item.name, Number(e.target.value) || 0)}
                    className="w-20 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-right"
                  />
                  {catalog.fixedAssetCategories.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteFixedAssetCategory(item.name)}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 4: SAVINGS GOAL CATEGORIES */}
      {section === 'savings-goal' && (
        <div className="space-y-4">
          <form onSubmit={handleAddSavingsGoalCategory} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newGoalVal}
              onChange={(e) => setNewGoalVal(e.target.value)}
              placeholder="Kode/Nama kategori (mis. Haji / Umrah)"
              className="w-56 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
            />
            <input
              type="text"
              value={newGoalLabel}
              onChange={(e) => setNewGoalLabel(e.target.value)}
              placeholder="Label tampilan (opsional)"
              className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Tambah
            </button>
          </form>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3">
            {catalog.savingsGoalCategories.map((g) => (
              <div
                key={g.value}
                className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 min-w-0"
              >
                <span className="break-words sm:truncate min-w-0">{g.label}</span>
                {catalog.savingsGoalCategories.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleDeleteSavingsGoalCategory(g.value)}
                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 5: LOAN PROVIDER PRESETS */}
      {section === 'loan-providers' && (
        <div className="space-y-4">
          <form onSubmit={handleAddLoanProvider} className="grid grid-cols-1 md:grid-cols-6 gap-2 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
            <input
              type="text"
              value={newProviderLabel}
              onChange={(e) => setNewProviderLabel(e.target.value)}
              placeholder="Nama penyedia (mis. Akulaku)"
              className="md:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
              required
            />
            <select
              value={newProviderCategory}
              onChange={(e) => setNewProviderCategory(e.target.value)}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs font-semibold"
            >
              {catalog.debtCategories.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
            <input
              type="number"
              step="0.05"
              value={newProviderRate}
              onChange={(e) => setNewProviderRate(e.target.value)}
              placeholder="Bunga %/bln"
              title="Bunga flat per bulan (%)"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono"
            />
            <input
              type="number"
              step="0.1"
              value={newProviderAdmin}
              onChange={(e) => setNewProviderAdmin(e.target.value)}
              placeholder="Admin %"
              title="Biaya admin (%)"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Tambah
            </button>
            <div className="md:col-span-3 flex items-center gap-2 text-[11px]">
              <span className="text-slate-500 font-semibold">Tenor (bln):</span>
              <input
                type="text"
                value={newProviderTenors}
                onChange={(e) => setNewProviderTenors(e.target.value)}
                className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-mono"
              />
            </div>
            <div className="md:col-span-3 flex items-center gap-2 text-[11px]">
              <span className="text-slate-500 font-semibold">Mode Admin:</span>
              <select
                value={newProviderAdminMode}
                onChange={(e) => setNewProviderAdminMode(e.target.value as 'deduct_disbursement' | 'add_to_bill')}
                className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold"
              >
                <option value="deduct_disbursement">Dipotong Saat Pencairan</option>
                <option value="add_to_bill">Ditambahkan ke Tagihan</option>
              </select>
            </div>
          </form>

          <div className="space-y-2">
            {catalog.loanProviderPresets.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-slate-800 dark:text-slate-100">{p.label}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 font-bold">
                      {p.defaultCategory}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      Tenor: {p.tenors.join(', ')} bln
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">{p.ruleSummary}</p>
                </div>
                {p.id !== 'custom' && (
                  <button
                    type="button"
                    onClick={() => handleDeleteLoanProvider(p.id)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                    title="Hapus preset penyedia"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 6: TAX CONFIG & PTKP */}
      {section === 'tax' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
            <label className="space-y-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">Biaya Jabatan (%)</span>
              <input
                type="number"
                step="0.5"
                value={catalog.taxConfig.jabatanRatePct}
                onChange={(e) =>
                  onUpdateCatalog({
                    ...catalog,
                    taxConfig: { ...catalog.taxConfig, jabatanRatePct: Number(e.target.value) || 0 },
                  })
                }
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono font-bold"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">Maks. Biaya Jabatan/Thn</span>
              <input
                type="number"
                step="100000"
                value={catalog.taxConfig.jabatanMaxAnnual}
                onChange={(e) =>
                  onUpdateCatalog({
                    ...catalog,
                    taxConfig: { ...catalog.taxConfig, jabatanMaxAnnual: Number(e.target.value) || 0 },
                  })
                }
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono font-bold"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">Tarif Final UMKM (%)</span>
              <input
                type="number"
                step="0.1"
                value={catalog.taxConfig.umkmFinalRatePct}
                onChange={(e) =>
                  onUpdateCatalog({
                    ...catalog,
                    taxConfig: { ...catalog.taxConfig, umkmFinalRatePct: Number(e.target.value) || 0 },
                  })
                }
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono font-bold"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">Norma Freelance NPPN (%)</span>
              <input
                type="number"
                step="1"
                value={catalog.taxConfig.freelanceNormPct}
                onChange={(e) =>
                  onUpdateCatalog({
                    ...catalog,
                    taxConfig: { ...catalog.taxConfig, freelanceNormPct: Number(e.target.value) || 0 },
                  })
                }
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono font-bold"
              />
            </label>
          </div>

          <form onSubmit={handleAddPtkp} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newPtkpCode}
              onChange={(e) => setNewPtkpCode(e.target.value)}
              placeholder="Kode (mis. K/I/0)"
              className="w-32 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-mono font-bold"
            />
            <input
              type="text"
              value={newPtkpLabel}
              onChange={(e) => setNewPtkpLabel(e.target.value)}
              placeholder="Keterangan PTKP"
              className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold"
            />
            <input
              type="number"
              step="500000"
              value={newPtkpValue}
              onChange={(e) => setNewPtkpValue(e.target.value)}
              placeholder="Nominal/Thn"
              className="w-36 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-mono font-bold"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" /> Tambah PTKP
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {catalog.taxConfig.ptkpList.map((ptkp) => (
              <div
                key={ptkp.code}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-mono font-extrabold text-indigo-700 dark:text-indigo-300 mr-2">{ptkp.code}</span>
                  <span className="text-slate-600 dark:text-slate-300 truncate">{formatterIDR.format(ptkp.value)}</span>
                </div>
                {catalog.taxConfig.ptkpList.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleDeletePtkp(ptkp.code)}
                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'audit-docs' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Document Types */}
          <div className="space-y-3">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Jenis Dokumen Sumber ({(catalog.documentTypes || DEFAULT_DOCUMENT_TYPES).length})
            </h4>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const val = newDocType.trim();
                const list = catalog.documentTypes || DEFAULT_DOCUMENT_TYPES;
                if (!val || list.some((x) => x.toLowerCase() === val.toLowerCase())) return;
                onUpdateCatalog({ ...catalog, documentTypes: [...list, val] });
                setNewDocType('');
                notifySaved(`Jenis dokumen "${val}" ditambahkan.`);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newDocType}
                onChange={(e) => setNewDocType(e.target.value)}
                placeholder="Tambah jenis dokumen (mis. Polis Asuransi)"
                className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Tambah
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {(catalog.documentTypes || DEFAULT_DOCUMENT_TYPES).map((dt) => (
                <span
                  key={dt}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  <span>{dt}</span>
                  {(catalog.documentTypes || DEFAULT_DOCUMENT_TYPES).length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCatalog({
                          ...catalog,
                          documentTypes: (catalog.documentTypes || DEFAULT_DOCUMENT_TYPES).filter(
                            (x) => x !== dt
                          ),
                        })
                      }
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>

          {/* Audit Sections */}
          <div className="space-y-3">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Seksi Berkas Audit ({(catalog.auditSections || DEFAULT_AUDIT_SECTIONS).length})
            </h4>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const val = newAuditSection.trim();
                const list = catalog.auditSections || DEFAULT_AUDIT_SECTIONS;
                if (!val || list.some((x) => x.toLowerCase() === val.toLowerCase())) return;
                onUpdateCatalog({ ...catalog, auditSections: [...list, val] });
                setNewAuditSection('');
                notifySaved(`Seksi audit "${val}" ditambahkan.`);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newAuditSection}
                onChange={(e) => setNewAuditSection(e.target.value)}
                placeholder="Tambah seksi audit kustom..."
                className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Tambah
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {(catalog.auditSections || DEFAULT_AUDIT_SECTIONS).map((sec) => (
                <span
                  key={sec}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  <span>{sec}</span>
                  {(catalog.auditSections || DEFAULT_AUDIT_SECTIONS).length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCatalog({
                          ...catalog,
                          auditSections: (catalog.auditSections || DEFAULT_AUDIT_SECTIONS).filter(
                            (x) => x !== sec
                          ),
                        })
                      }
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>

          {/* TDS / PPh Payment Natures */}
          <div className="space-y-3">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Objek Bukti Potong Pajak / TDS ({(catalog.tdsPaymentNatures || DEFAULT_TDS_PAYMENT_NATURES).length})
            </h4>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const val = newTdsNature.trim();
                const list = catalog.tdsPaymentNatures || DEFAULT_TDS_PAYMENT_NATURES;
                if (!val || list.some((x) => x.toLowerCase() === val.toLowerCase())) return;
                onUpdateCatalog({ ...catalog, tdsPaymentNatures: [...list, val] });
                setNewTdsNature('');
                notifySaved(`Objek TDS/PPh "${val}" ditambahkan.`);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newTdsNature}
                onChange={(e) => setNewTdsNature(e.target.value)}
                placeholder="Tambah objek PPh (mis. Royalti / PPh 23)"
                className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Tambah
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {(catalog.tdsPaymentNatures || DEFAULT_TDS_PAYMENT_NATURES).map((nat) => (
                <span
                  key={nat}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  <span>{nat}</span>
                  {(catalog.tdsPaymentNatures || DEFAULT_TDS_PAYMENT_NATURES).length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCatalog({
                          ...catalog,
                          tdsPaymentNatures: (
                            catalog.tdsPaymentNatures || DEFAULT_TDS_PAYMENT_NATURES
                          ).filter((x) => x !== nat),
                        })
                      }
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>

          {/* Day Book Modes */}
          <div className="space-y-3">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Mode Pembayaran Day Book ({(catalog.dayBookModes || DEFAULT_DAY_BOOK_MODES).length})
            </h4>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const val = newDayBookMode.trim();
                const list = catalog.dayBookModes || DEFAULT_DAY_BOOK_MODES;
                if (!val || list.some((x) => x.toLowerCase() === val.toLowerCase())) return;
                onUpdateCatalog({ ...catalog, dayBookModes: [...list, val] });
                setNewDayBookMode('');
                notifySaved(`Mode Day Book "${val}" ditambahkan.`);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newDayBookMode}
                onChange={(e) => setNewDayBookMode(e.target.value)}
                placeholder="Tambah mode pembayaran (mis. BI-FAST)"
                className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Tambah
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {(catalog.dayBookModes || DEFAULT_DAY_BOOK_MODES).map((m) => (
                <span
                  key={m}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  <span>{m}</span>
                  {(catalog.dayBookModes || DEFAULT_DAY_BOOK_MODES).length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCatalog({
                          ...catalog,
                          dayBookModes: (
                            catalog.dayBookModes || DEFAULT_DAY_BOOK_MODES
                          ).filter((x) => x !== m),
                        })
                      }
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>

          {/* Party Types (Rekonsiliasi Pihak) */}
          <div className="space-y-3">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Jenis Pihak Rekonsiliasi ({(catalog.partyTypes || DEFAULT_PARTY_TYPES).length})
            </h4>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const val = newPartyType.trim();
                const list = catalog.partyTypes || DEFAULT_PARTY_TYPES;
                if (!val || list.some((x) => x.toLowerCase() === val.toLowerCase())) return;
                onUpdateCatalog({ ...catalog, partyTypes: [...list, val] });
                setNewPartyType('');
                notifySaved(`Jenis pihak "${val}" ditambahkan.`);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newPartyType}
                onChange={(e) => setNewPartyType(e.target.value)}
                placeholder="Tambah jenis pihak (mis. Leasing / Fintech)"
                className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3.5 py-2 bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Tambah
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {(catalog.partyTypes || DEFAULT_PARTY_TYPES).map((pt) => (
                <span
                  key={pt}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  <span>{pt}</span>
                  {(catalog.partyTypes || DEFAULT_PARTY_TYPES).length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCatalog({
                          ...catalog,
                          partyTypes: (catalog.partyTypes || DEFAULT_PARTY_TYPES).filter(
                            (x) => x !== pt
                          ),
                        })
                      }
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>

          {/* Petty Cash Supporting Docs */}
          <div className="space-y-3">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Dokumen Pendukung Kas Kecil ({(catalog.pettyCashSupportingDocs || DEFAULT_PETTY_CASH_SUPPORTING_DOCS).length})
            </h4>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const val = newPettyCashDoc.trim();
                const list = catalog.pettyCashSupportingDocs || DEFAULT_PETTY_CASH_SUPPORTING_DOCS;
                if (!val || list.some((x) => x.toLowerCase() === val.toLowerCase())) return;
                onUpdateCatalog({ ...catalog, pettyCashSupportingDocs: [...list, val] });
                setNewPettyCashDoc('');
                notifySaved(`Dokumen pendukung kas kecil "${val}" ditambahkan.`);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newPettyCashDoc}
                onChange={(e) => setNewPettyCashDoc(e.target.value)}
                placeholder="Tambah dokumen pendukung (mis. Struk Parkir / E-Receipt)"
                className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Tambah
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {(catalog.pettyCashSupportingDocs || DEFAULT_PETTY_CASH_SUPPORTING_DOCS).map((doc) => (
                <span
                  key={doc}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  <span>{doc}</span>
                  {(catalog.pettyCashSupportingDocs || DEFAULT_PETTY_CASH_SUPPORTING_DOCS).length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCatalog({
                          ...catalog,
                          pettyCashSupportingDocs: (
                            catalog.pettyCashSupportingDocs || DEFAULT_PETTY_CASH_SUPPORTING_DOCS
                          ).filter((x) => x !== doc),
                        })
                      }
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
