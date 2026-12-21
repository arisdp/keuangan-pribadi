import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HandCoins,
  Layers,
  Trash2,
  X,
} from 'lucide-react';
import { Account, Transaction } from '../../types';
import {
  BulkEditTransactionPatch,
  buildReimbursementSummary,
} from '../../utils/smartWorkflowEngine';
import { formatterIDR } from '../../utils/formatters';
import { showToast } from '../../utils/toast';

interface ReimbursementPanelProps {
  transactions: Transaction[];
  accounts: Account[];
  onSettleReimbursement: (sourceTx: Transaction, receivingAccountId: string) => void;
}

export const ReimbursementTrackerPanel: React.FC<ReimbursementPanelProps> = ({
  transactions,
  accounts,
  onSettleReimbursement,
}) => {
  const summary = useMemo(() => buildReimbursementSummary(transactions), [transactions]);
  const [expanded, setExpanded] = useState(false);
  const liquidAccounts = useMemo(
    () => accounts.filter((a) => a.type !== 'credit-card' && a.type !== 'paylater'),
    [accounts]
  );
  const [selectedWalletId, setSelectedWalletId] = useState<string>(
    liquidAccounts[0]?.id || accounts[0]?.id || ''
  );

  if (summary.pendingCount === 0 && summary.reimbursedCount === 0) return null;

  return (
    <div className="rounded-2xl border border-amber-200/80 bg-amber-50/40 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <HandCoins className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900">
              Talangan / Reimburse Aktif (Piutang COA 1150)
            </div>
            <div className="text-xs text-slate-600 font-mono tabular-nums">
              Belum diganti: <strong className="text-amber-800">{formatterIDR.format(summary.totalPendingAmount)}</strong> ({summary.pendingCount} item)
              {summary.reimbursedCount > 0 && (
                <> · Sudah diganti: {formatterIDR.format(summary.totalReimbursedAmount)} ({summary.reimbursedCount})</>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 cursor-pointer whitespace-nowrap"
        >
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {expanded ? 'Sembunyikan Daftar' : `Kelola ${summary.pendingCount} Talangan`}
        </button>
      </div>

      {expanded && (
        <div className="space-y-3 pt-2 border-t border-amber-200/70">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              Pengeluaran talangan tidak mengurangi anggaran pribadi atau Laba Rugi, melainkan dicatat sebagai Piutang 1150 sampai diganti.
            </span>
            <label className="inline-flex items-center gap-1.5 shrink-0">
              <span>Dompet Penerima Penggantian:</span>
              <select
                value={selectedWalletId || liquidAccounts[0]?.id || ''}
                onChange={(e) => setSelectedWalletId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900"
              >
                {(liquidAccounts.length > 0 ? liquidAccounts : accounts).map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {summary.pendingItems.length === 0 ? (
            <p className="text-xs text-emerald-700 font-medium">
              Semua talangan sudah diganti dan lunas.
            </p>
          ) : (
            <div className="divide-y divide-amber-200/60 rounded-xl border border-amber-200 bg-white overflow-hidden">
              {summary.pendingItems.map((tx) => (
                <div
                  key={tx.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {tx.description}
                    </div>
                    <div className="text-xs text-slate-500">
                      {tx.date} · Pihak: <span className="font-medium text-slate-700">{tx.reimbursementCounterparty || 'Umum / Rekan'}</span> · {tx.category}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-bold font-mono tabular-nums text-amber-800">
                      {formatterIDR.format(Math.abs(tx.amount))}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const targetWallet = selectedWalletId || liquidAccounts[0]?.id || accounts[0]?.id;
                        if (!targetWallet) {
                          showToast({
                            type: 'error',
                            title: 'Pilih dompet penerima penggantian terlebih dahulu.',
                          });
                          return;
                        }
                        onSettleReimbursement(tx, targetWallet);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Tandai Diganti
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface BulkTransactionToolbarProps {
  selectedCount: number;
  categories: string[];
  accounts: Account[];
  onClearSelection: () => void;
  onApplyBulkEdit: (patch: BulkEditTransactionPatch) => void;
  onBulkDelete?: () => void;
}

export const BulkTransactionToolbar: React.FC<BulkTransactionToolbarProps> = ({
  selectedCount,
  categories,
  accounts,
  onClearSelection,
  onApplyBulkEdit,
  onBulkDelete,
}) => {
  const [targetCategory, setTargetCategory] = useState('');
  const [targetAccountId, setTargetAccountId] = useState('');
  const [talanganAction, setTalanganAction] = useState<'keep' | 'mark' | 'unmark'>('keep');
  const [counterparty, setCounterparty] = useState('');

  if (selectedCount === 0) return null;

  const handleApply = () => {
    const patch: BulkEditTransactionPatch = {};
    if (targetCategory.trim()) patch.category = targetCategory.trim();
    if (targetAccountId) patch.accountId = targetAccountId;
    if (talanganAction === 'mark') {
      patch.isReimbursable = true;
      patch.reimbursementCounterparty = counterparty.trim() || 'Kantor / Rekan';
    } else if (talanganAction === 'unmark') {
      patch.isReimbursable = false;
    }

    if (
      !patch.category &&
      !patch.accountId &&
      typeof patch.isReimbursable !== 'boolean'
    ) {
      showToast({
        type: 'info',
        title: 'Pilih minimal satu perubahan massal (Kategori, Dompet, atau Talangan).',
      });
      return;
    }

    onApplyBulkEdit(patch);
    setTargetCategory('');
    setTargetAccountId('');
    setTalanganAction('keep');
    setCounterparty('');
  };

  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-3 flex flex-wrap items-center gap-2.5">
      <div className="flex items-center gap-2 text-xs font-bold text-blue-900 mr-1">
        <Layers className="w-4 h-4 text-blue-700" />
        <span className="font-mono tabular-nums">{selectedCount}</span> dipilih
      </div>

      <select
        value={targetCategory}
        onChange={(e) => setTargetCategory(e.target.value)}
        className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
        aria-label="Ubah kategori massal"
      >
        <option value="">Ubah Kategori...</option>
        {categories.map((cat) => (
          <option key={cat} value={cat}>
            {cat}
          </option>
        ))}
      </select>

      <select
        value={targetAccountId}
        onChange={(e) => setTargetAccountId(e.target.value)}
        className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
        aria-label="Ubah dompet massal"
      >
        <option value="">Ubah Dompet...</option>
        {accounts.map((acc) => (
          <option key={acc.id} value={acc.id}>
            {acc.name}
          </option>
        ))}
      </select>

      <select
        value={talanganAction}
        onChange={(e) => setTalanganAction(e.target.value as 'keep' | 'mark' | 'unmark')}
        className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs text-slate-900"
        aria-label="Status talangan massal"
      >
        <option value="keep">Status Talangan...</option>
        <option value="mark">Tandai Talangan (1150)</option>
        <option value="unmark">Hapus Tag Talangan</option>
      </select>

      {talanganAction === 'mark' && (
        <input
          type="text"
          value={counterparty}
          onChange={(e) => setCounterparty(e.target.value)}
          placeholder="Pihak pengganti (misal: Kantor)"
          className="rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 w-44"
        />
      )}

      <button
        type="button"
        onClick={handleApply}
        className="rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
      >
        Terapkan Massal
      </button>

      {onBulkDelete && (
        <button
          type="button"
          onClick={onBulkDelete}
          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 cursor-pointer whitespace-nowrap"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Hapus ({selectedCount})
        </button>
      )}

      <button
        type="button"
        onClick={onClearSelection}
        className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
        Batal Pilih
      </button>
    </div>
  );
};
