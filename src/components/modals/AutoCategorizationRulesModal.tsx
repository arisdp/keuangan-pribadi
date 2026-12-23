import React, { useMemo, useState } from 'react';
import {
  Check,
  Play,
  Plus,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  Account,
  CategorizationRule,
  CategorizationRuleMatchMode,
  Transaction,
  TransactionType,
} from '../../types';
import {
  DEFAULT_STARTER_CATEGORIZATION_RULES,
  matchCategorizationRule,
} from '../../utils/smartWorkflowEngine';
import { showToast } from '../../utils/toast';

interface AutoCategorizationRulesModalProps {
  isOpen: boolean;
  onClose: () => void;
  rules: CategorizationRule[];
  onUpdateRules: (nextRules: CategorizationRule[]) => void;
  onApplyRulesRetroactively: () => number;
  transactions: Transaction[];
  accounts: Account[];
  categories: string[];
}

export const AutoCategorizationRulesModal: React.FC<AutoCategorizationRulesModalProps> = ({
  isOpen,
  onClose,
  rules,
  onUpdateRules,
  onApplyRulesRetroactively,
  transactions,
  accounts,
  categories,
}) => {
  const [name, setName] = useState('');
  const [pattern, setPattern] = useState('');
  const [matchMode, setMatchMode] = useState<CategorizationRuleMatchMode>('contains');
  const [applyToType, setApplyToType] = useState<TransactionType | 'all'>('expense');
  const [targetCategory, setTargetCategory] = useState(categories[0] || 'Makanan & Minuman');
  const [targetAccountId, setTargetAccountId] = useState('');
  const [isReimbursableDefault, setIsReimbursableDefault] = useState(false);
  const [reimbursableCounterpartyDefault, setReimbursableCounterpartyDefault] = useState('');
  const [priority, setPriority] = useState(50);

  const liveHitCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    (transactions || []).forEach((tx) => {
      if (tx.isAdjustment) return;
      const hit = matchCategorizationRule(tx.description || '', tx.type, rules);
      if (hit) {
        counts[hit.rule.id] = (counts[hit.rule.id] || 0) + 1;
      }
    });
    return counts;
  }, [transactions, rules]);

  const draftPreviewHits = useMemo(() => {
    if (!pattern.trim()) return 0;
    const tempRule: CategorizationRule = {
      id: '__preview__',
      name: name || 'Draft',
      pattern: pattern.trim(),
      matchMode,
      applyToType,
      targetCategory,
      isActive: true,
      priority: 1,
      createdAt: '',
    };
    return (transactions || []).filter(
      (tx) => !tx.isAdjustment && Boolean(matchCategorizationRule(tx.description || '', tx.type, [tempRule]))
    ).length;
  }, [pattern, matchMode, applyToType, targetCategory, name, transactions]);

  if (!isOpen) return null;

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pattern.trim() || !targetCategory.trim()) {
      showToast({ type: 'error', title: 'Kata kunci pola dan kategori tujuan wajib diisi.' });
      return;
    }
    const newRule: CategorizationRule = {
      id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim() || `Aturan ${targetCategory.trim()}`,
      pattern: pattern.trim(),
      matchMode,
      applyToType,
      targetCategory: targetCategory.trim(),
      targetAccountId: targetAccountId || undefined,
      isReimbursableDefault: applyToType === 'expense' ? isReimbursableDefault : false,
      reimbursableCounterpartyDefault:
        applyToType === 'expense' && isReimbursableDefault
          ? reimbursableCounterpartyDefault.trim() || 'Kantor / Rekan'
          : undefined,
      isActive: true,
      priority: Number(priority) || 50,
      createdAt: new Date().toISOString(),
    };
    onUpdateRules([newRule, ...rules]);
    setName('');
    setPattern('');
    setIsReimbursableDefault(false);
    setReimbursableCounterpartyDefault('');
    showToast({ type: 'success', title: `Aturan "${newRule.name}" disimpan.` });
  };

  const handleToggleRule = (id: string) => {
    onUpdateRules(
      rules.map((r) => (r.id === id ? { ...r, isActive: !r.isActive, updatedAt: new Date().toISOString() } : r))
    );
  };

  const handleDeleteRule = (id: string) => {
    onUpdateRules(rules.filter((r) => r.id !== id));
    showToast({ type: 'info', title: 'Aturan dihapus.' });
  };

  const handleLoadStarters = () => {
    const existingIds = new Set(rules.map((r) => r.id));
    const toAdd = DEFAULT_STARTER_CATEGORIZATION_RULES.filter((r) => !existingIds.has(r.id));
    if (toAdd.length === 0) {
      showToast({ type: 'info', title: 'Semua aturan bawaan sudah tersedia.' });
      return;
    }
    onUpdateRules([...rules, ...toAdd]);
    showToast({ type: 'success', title: `${toAdd.length} aturan siap pakai ditambahkan.` });
  };

  const handleRetroApply = () => {
    const count = onApplyRulesRetroactively();
    if (count > 0) {
      showToast({
        type: 'success',
        title: `${count} transaksi lama berhasil diperbarui mengikuti aturan aktif.`,
      });
    } else {
      showToast({ type: 'info', title: 'Semua transaksi yang cocok sudah sesuai aturan aktif.' });
    }
  };

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Aturan Auto-Kategorisasi Permanen"
        className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200 bg-slate-50/70">
          <div>
            <h2 className="text-base font-bold text-slate-900">Aturan Auto-Kategorisasi Permanen</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Otomatis memetakan deskripsi mutasi bank & Catat Cepat ke kategori, dompet, atau tag Talangan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
            aria-label="Tutup modal aturan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Add New Rule Form */}
          <form onSubmit={handleAddRule} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Buat Aturan Baru</h3>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {pattern.trim() ? `Cocok dengan ${draftPreviewHits} transaksi saat ini` : 'Pisahkan beberapa kata kunci dengan tanda |'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te" className="block text-xs font-medium text-slate-700 mb-1">Nama Aturan</label>
                <input id="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Misal: Tagihan Listrik & Internet"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te-2" className="block text-xs font-medium text-slate-700 mb-1">Kata Kunci Deskripsi *</label>
                <input id="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te-2"
                  type="text"
                  required
                  value={pattern}
                  onChange={(e) => setPattern(e.target.value)}
                  placeholder="PLN|INDIHOME|BIZNET"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label htmlFor="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te-3" className="block text-xs font-medium text-slate-700 mb-1">Mode Cocok</label>
                <select id="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te-3"
                  value={matchMode}
                  onChange={(e) => setMatchMode(e.target.value as CategorizationRuleMatchMode)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                >
                  <option value="contains">Mengandung kata</option>
                  <option value="starts_with">Diawali kata</option>
                  <option value="exact">Persis sama</option>
                </select>
              </div>
              <div>
                <label htmlFor="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te-4" className="block text-xs font-medium text-slate-700 mb-1">Jenis Transaksi</label>
                <select id="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te-4"
                  value={applyToType}
                  onChange={(e) => setApplyToType(e.target.value as TransactionType | 'all')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                >
                  <option value="expense">Pengeluaran</option>
                  <option value="income">Pemasukan</option>
                  <option value="all">Semua Tipe</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te-5" className="block text-xs font-medium text-slate-700 mb-1">Kategori Tujuan *</label>
                <input id="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te-5"
                  list="auto-rule-category-options"
                  value={targetCategory}
                  onChange={(e) => setTargetCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                  placeholder="Pilih atau ketik kategori"
                />
                <datalist id="auto-rule-category-options">
                  {categories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te-6" className="block text-xs font-medium text-slate-700 mb-1">Dompet Default (Opsional)</label>
                <select id="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te-6"
                  value={targetAccountId}
                  onChange={(e) => setTargetAccountId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                >
                  <option value="">Biarkan sesuai transaksi</option>
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te-7" className="block text-xs font-medium text-slate-700 mb-1">Prioritas (kecil = duluan)</label>
                <input id="nw-autocategorizationrulesmodal-block-text-xs-font-medium-te-7"
                  type="number"
                  min={1}
                  max={999}
                  value={priority}
                  onChange={(e) => setPriority(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 font-mono tabular-nums"
                />
              </div>
            </div>

            {applyToType === 'expense' && (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isReimbursableDefault}
                    onChange={(e) => setIsReimbursableDefault(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  Otomatis tandai sebagai Talangan / Reimburse (Piutang)
                </label>
                {isReimbursableDefault && (
                  <input
                    type="text"
                    value={reimbursableCounterpartyDefault}
                    onChange={(e) => setReimbursableCounterpartyDefault(e.target.value)}
                    placeholder="Pihak pengganti (misal: Kantor)"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                  />
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={handleLoadStarters}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer"
              >
                <Tag className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                Muat Template Umum (PLN/Gojek/Makan)
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Simpan Aturan
              </button>
            </div>
          </form>

          {/* Existing Rules List */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Daftar Aturan Aktif ({rules.length})
              </h3>
              {rules.length > 0 && (
                <button
                  type="button"
                  onClick={handleRetroApply}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 text-xs font-semibold text-blue-700 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Terapkan ke Transaksi Lama
                </button>
              )}
            </div>

            {rules.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                Belum ada aturan permanen. Buat aturan di atas atau muat template umum agar impor bank dan Catat Cepat otomatis rapi.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white overflow-hidden">
                {[...rules]
                  .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100))
                  .map((rule) => (
                    <div
                      key={rule.id}
                      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${
                        rule.isActive ? 'bg-white' : 'bg-slate-50/70 opacity-65'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-slate-900">{rule.name}</span>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono text-slate-600">{rule.pattern}</span>
                          <span className="text-slate-400">·</span>
                          <span className="text-blue-700 font-medium">→ {rule.targetCategory}</span>
                          {rule.isReimbursableDefault && (
                            <>
                              <span className="text-slate-400">·</span>
                              <span className="text-amber-700 font-medium">
                                Talangan ({rule.reimbursableCounterpartyDefault || 'Piutang'})
                              </span>
                            </>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                          Prioritas #{rule.priority} · {rule.applyToType === 'all' ? 'Semua tipe' : rule.applyToType} · Cocok pada {liveHitCounts[rule.id] || 0} transaksi
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleRule(rule.id)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium border cursor-pointer ${
                            rule.isActive
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                          {rule.isActive ? 'Aktif' : 'Nonaktif'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRule(rule.id)}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          aria-label={`Hapus aturan ${rule.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
