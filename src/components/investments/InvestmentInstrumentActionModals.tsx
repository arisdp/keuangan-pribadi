import React from 'react';
import { AlertTriangle, Calculator, Check, Edit2, Gift, RefreshCw, X } from 'lucide-react';
import type { Account, InvestmentAsset, Transaction } from '../../types';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import {
  applyAccountBalanceChange,
  getTransactionAccountDelta,
} from '../../utils/accountingEngine';
import { isGoldInvestmentAsset } from '../../utils/goldPricing';
import {
  DEFAULT_MASTER_REFERENCE_CATALOG,
  type MasterReferenceCatalog,
} from '../../utils/masterReferenceCatalog';

export interface InvestmentInstrumentActionModalsProps {
  investments: InvestmentAsset[];
  liquidCashAccounts: Account[];
  referenceCatalog: MasterReferenceCatalog;
  formatterIDR: Intl.NumberFormat;
  getDefaultUnitName: (cat: string) => string;
  hasAddTransactionHandler: boolean;
  editingAssetId: string | null;
  setEditingAssetId: (id: string | null) => void;
  editName: string;
  setEditName: (value: string) => void;
  editCategory: string;
  setEditCategory: (value: string) => void;
  editUnits: number;
  setEditUnits: (value: number) => void;
  editUnitName: string;
  setEditUnitName: (value: string) => void;
  editPurchaseUnitPrice: number;
  setEditPurchaseUnitPrice: (value: number) => void;
  editCurrentUnitPrice: number;
  setEditCurrentUnitPrice: (value: number) => void;
  editMarketBuyPrice: number;
  setEditMarketBuyPrice: (value: number) => void;
  saveEdit: () => void;
  updatePriceAssetId: string | null;
  setUpdatePriceAssetId: (id: string | null) => void;
  quickCurrentPrice: number;
  setQuickCurrentPrice: (value: number) => void;
  quickMarketBuyPrice: number;
  setQuickMarketBuyPrice: (value: number) => void;
  saveQuickPriceUpdate: () => void;
  topUpAssetId: string | null;
  setTopUpAssetId: (id: string | null) => void;
  topUpUnits: number;
  setTopUpUnits: (value: number) => void;
  topUpUnitPrice: number;
  setTopUpUnitPrice: (value: number) => void;
  topUpBuybackPrice: number;
  setTopUpBuybackPrice: (value: number) => void;
  topUpAccountId: string;
  setTopUpAccountId: (value: string) => void;
  saveTopUp: () => void;
  logDividendAssetId: string | null;
  setLogDividendAssetId: (id: string | null) => void;
  logDividendAmount: number;
  setLogDividendAmount: (value: number) => void;
  logDividendAccountId: string;
  setLogDividendAccountId: (value: string) => void;
  saveLogDividend: () => void;
  onAddTransaction?: (tx: Omit<Transaction, 'id'>) => boolean | void;
}

export const InvestmentInstrumentActionModals: React.FC<InvestmentInstrumentActionModalsProps> = ({
  investments,
  liquidCashAccounts,
  referenceCatalog,
  formatterIDR,
  getDefaultUnitName,
  hasAddTransactionHandler,
  editingAssetId,
  setEditingAssetId,
  editName,
  setEditName,
  editCategory,
  setEditCategory,
  editUnits,
  setEditUnits,
  editUnitName,
  setEditUnitName,
  editPurchaseUnitPrice,
  setEditPurchaseUnitPrice,
  editCurrentUnitPrice,
  setEditCurrentUnitPrice,
  editMarketBuyPrice,
  setEditMarketBuyPrice,
  saveEdit,
  updatePriceAssetId,
  setUpdatePriceAssetId,
  quickCurrentPrice,
  setQuickCurrentPrice,
  quickMarketBuyPrice,
  setQuickMarketBuyPrice,
  saveQuickPriceUpdate,
  topUpAssetId,
  setTopUpAssetId,
  topUpUnits,
  setTopUpUnits,
  topUpUnitPrice,
  setTopUpUnitPrice,
  topUpBuybackPrice,
  setTopUpBuybackPrice,
  topUpAccountId,
  setTopUpAccountId,
  saveTopUp,
  logDividendAssetId,
  setLogDividendAssetId,
  logDividendAmount,
  setLogDividendAmount,
  logDividendAccountId,
  setLogDividendAccountId,
  saveLogDividend,
}) => {
  return (
    <>
      {editingAssetId && (
        <div className="fixed inset-0 bg-slate-950/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg w-full max-w-md p-6 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3 mb-4">
              <h3 className="font-bold text-slate-800 text-sm uppercase flex items-center gap-2">
                <Edit2 className="h-4 w-4 text-blue-600" />
                Edit Detail Instrumen Investasi
              </h3>
              <button
                type="button"
                onClick={() => setEditingAssetId(null)}
                className="text-slate-500 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label
                  htmlFor="nw-investmenttab-block-text-xs-font-bold-text"
                  className="block text-xs font-bold text-slate-600 mb-1"
                >
                  Nama Instrumen Investasi
                </label>
                <input
                  id="nw-investmenttab-block-text-xs-font-bold-text"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-bold"
                />
              </div>

              <div>
                <label
                  htmlFor="nw-investmenttab-block-text-xs-font-bold-text-2"
                  className="block text-xs font-bold text-slate-600 mb-1"
                >
                  Kategori Aset
                </label>
                <select
                  id="nw-investmenttab-block-text-xs-font-bold-text-2"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-semibold"
                >
                  {Array.from(
                    new Set(
                      [
                        ...(referenceCatalog.investmentCategories.length > 0
                          ? referenceCatalog.investmentCategories
                          : DEFAULT_MASTER_REFERENCE_CATALOG.investmentCategories),
                        editCategory,
                      ].filter(Boolean)
                    )
                  ).map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="nw-investmenttab-block-text-xs-font-bold-text-3"
                    className="block text-xs font-bold text-slate-600 mb-1"
                  >
                    Jumlah Unit / Kuantitas
                  </label>
                  <input
                    id="nw-investmenttab-block-text-xs-font-bold-text-3"
                    type="number"
                    step="any"
                    value={editUnits}
                    onChange={(e) => setEditUnits(Number(e.target.value))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono font-bold text-slate-800"
                  />
                </div>

                <div>
                  <label
                    htmlFor="nw-investmenttab-block-text-xs-font-bold-text-4"
                    className="block text-xs font-bold text-slate-600 mb-1"
                  >
                    Nama Satuan (cth: Gram)
                  </label>
                  <input
                    id="nw-investmenttab-block-text-xs-font-bold-text-4"
                    type="text"
                    value={editUnitName}
                    onChange={(e) => setEditUnitName(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-semibold text-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Harga Beli Rata-Rata / {editUnitName || 'Unit'} (Rp)
                  </label>
                  <FormattedNumberInput
                    value={editPurchaseUnitPrice}
                    onChange={(_, numVal) => setEditPurchaseUnitPrice(numVal)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono font-bold text-slate-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    {isGoldInvestmentAsset({
                      category: editCategory,
                      name: editName,
                      unitName: editUnitName,
                    })
                      ? `Harga Jual / Buyback per ${editUnitName || 'Gram'} (Rp)`
                      : 'Harga Satuan Hari Ini (Rp)'}
                  </label>
                  <FormattedNumberInput
                    value={editCurrentUnitPrice}
                    onChange={(_, numVal) => setEditCurrentUnitPrice(numVal)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono font-bold text-blue-700"
                  />
                </div>
              </div>

              {isGoldInvestmentAsset({
                category: editCategory,
                name: editName,
                unitName: editUnitName,
              }) && (
                <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl space-y-2">
                  <div>
                    <label className="block text-xs font-bold text-amber-900 mb-1">
                      Harga Beli Pasar Hari Ini per {editUnitName || 'Gram'} (Opsional · Referensi
                      Spread &amp; DCA)
                    </label>
                    <FormattedNumberInput
                      value={editMarketBuyPrice}
                      onChange={(_, numVal) => setEditMarketBuyPrice(numVal)}
                      className="w-full bg-white border border-amber-300 rounded-lg px-3 py-2 font-mono font-bold text-amber-900"
                    />
                  </div>
                  <p className="text-xs text-amber-800 leading-relaxed">
                    <strong>Aturan Emas:</strong> Avg Price dihitung dari <strong>Harga Beli</strong>,
                    sedangkan valuasi &amp; kenaikan investasi dinilai menggunakan{' '}
                    <strong>Harga Jual (Buyback)</strong>.
                  </p>
                </div>
              )}

              {(() => {
                const isGoldEdit = isGoldInvestmentAsset({
                  category: editCategory,
                  name: editName,
                  unitName: editUnitName,
                });
                const previewCapital = editUnits * editPurchaseUnitPrice;
                const previewValuation = editUnits * editCurrentUnitPrice;
                const previewGain = previewValuation - previewCapital;
                const previewGrowthPct =
                  previewCapital > 0 ? (previewGain / previewCapital) * 100 : 0;
                const spreadVal =
                  isGoldEdit && editMarketBuyPrice > 0 && editCurrentUnitPrice > 0
                    ? editMarketBuyPrice - editCurrentUnitPrice
                    : null;
                const spreadPct =
                  spreadVal !== null && editMarketBuyPrice > 0
                    ? (spreadVal / editMarketBuyPrice) * 100
                    : null;

                return (
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5 font-mono text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Total Modal Beli Basis:</span>
                      <span className="font-bold text-slate-800">
                        {formatterIDR.format(previewCapital)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">
                        {isGoldEdit
                          ? 'Valuasi Saat Ini (Harga Jual / Buyback):'
                          : 'Total Valuasi Portofolio:'}
                      </span>
                      <span className="font-extrabold text-blue-700">
                        {formatterIDR.format(previewValuation)}
                      </span>
                    </div>
                    {spreadVal !== null && spreadPct !== null && (
                      <div className="flex justify-between text-amber-700">
                        <span>Spread Beli vs Buyback:</span>
                        <span className="font-bold">
                          {formatterIDR.format(spreadVal)} ({spreadPct.toFixed(2)}%)
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between pt-1 border-t border-slate-200/80">
                      <span className="text-slate-600 font-semibold">
                        {isGoldEdit
                          ? 'Kenaikan Pasti (Buyback vs Modal):'
                          : 'Estimasi Unrealized Gain/Loss:'}
                      </span>
                      <span
                        className={`font-black ${
                          previewGain >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {previewGain >= 0 ? '+' : ''}
                        {formatterIDR.format(previewGain)} ({previewGain >= 0 ? '+' : ''}
                        {previewGrowthPct.toFixed(2)}%)
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="flex justify-end gap-2 mt-6 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setEditingAssetId(null)}
                className="px-4 py-2 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer transition"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={saveEdit}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer transition flex items-center gap-1 shadow-xs"
              >
                <Check className="h-3.5 w-3.5" /> Simpan Perubahan
              </button>
            </div>
          </div>
        </div>
      )}

      {updatePriceAssetId && (
        <div className="fixed inset-0 bg-slate-950/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg w-full max-w-md p-6 animate-in fade-in zoom-in-95 duration-200">
            {(() => {
              const inv = investments.find((i) => i.id === updatePriceAssetId);
              if (!inv) return null;
              const isGold = isGoldInvestmentAsset(inv);
              const units = inv.quantity ?? inv.units ?? 1;
              const unitName = inv.unitName || getDefaultUnitName(inv.category);
              const previewBalance = units * quickCurrentPrice;
              const initialCap = inv.initialCapital !== undefined ? inv.initialCapital : inv.balance;
              const avgBuyPrice = inv.purchaseUnitPrice || (units > 0 ? initialCap / units : 0);
              const previewGain = previewBalance - initialCap;
              const previewGainPct = initialCap > 0 ? (previewGain / initialCap) * 100 : 0;
              const spreadVal =
                isGold && quickMarketBuyPrice > 0 && quickCurrentPrice > 0
                  ? quickMarketBuyPrice - quickCurrentPrice
                  : null;
              const spreadPct =
                spreadVal !== null && quickMarketBuyPrice > 0
                  ? (spreadVal / quickMarketBuyPrice) * 100
                  : null;
              const gapToBep = Math.max(0, avgBuyPrice - quickCurrentPrice);

              return (
                <>
                  <div className="flex justify-between items-center border-b border-slate-100 pb-3 mb-4">
                    <h3 className="font-bold text-slate-800 text-sm uppercase flex items-center gap-2">
                      <RefreshCw className="h-4 w-4 text-blue-600" />
                      {isGold
                        ? 'Update Harga Emas (Buyback & Beli)'
                        : 'Update Harga Satuan Pasar Hari Ini'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setUpdatePriceAssetId(null)}
                      className="text-slate-500 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="space-y-4 text-xs">
                    <p className="text-slate-600 font-medium">
                      {isGold ? (
                        <>
                          Perbarui <strong>Harga Jual (Buyback)</strong> dan{' '}
                          <strong>Harga Beli Pasar</strong> per 1 <strong>{unitName}</strong> untuk{' '}
                          <strong>{inv.name}</strong>:
                        </>
                      ) : (
                        <>
                          Masukkan harga pasar terbaru per 1 <strong>{unitName}</strong> untuk
                          instrumen <strong>{inv.name}</strong>:
                        </>
                      )}
                    </p>

                    <div>
                      <label className="block text-xs font-bold text-blue-700 mb-1">
                        {isGold
                          ? `Harga Jual / Buyback per 1 ${unitName} Hari Ini (Rp): Basis Valuasi & Profit`
                          : `Harga Per 1 ${unitName} Hari Ini (Rp)`}
                      </label>
                      <FormattedNumberInput
                        value={quickCurrentPrice}
                        onChange={(_, numVal) => setQuickCurrentPrice(numVal)}
                        className="w-full bg-slate-50 border border-blue-200 rounded-lg px-3 py-2 font-mono font-black text-blue-700 text-base focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    {isGold && (
                      <div>
                        <label className="block text-xs font-bold text-amber-800 mb-1">
                          Harga Beli Pasar per 1 {unitName} Hari Ini (Rp): Referensi Spread &amp;
                          Beli Lagi
                        </label>
                        <FormattedNumberInput
                          value={quickMarketBuyPrice}
                          onChange={(_, numVal) => setQuickMarketBuyPrice(numVal)}
                          className="w-full bg-amber-50/50 border border-amber-200 rounded-lg px-3 py-2 font-mono font-bold text-amber-900 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                      </div>
                    )}

                    <div className="p-3 bg-blue-50/70 border border-blue-100 rounded-xl space-y-1.5 font-mono text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Jumlah Unit &amp; Avg Beli:</span>
                        <span className="font-bold text-slate-800">
                          {units} {unitName} · {formatterIDR.format(avgBuyPrice)}/{unitName}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">
                          {isGold ? 'Valuasi Baru (Harga Jual / Buyback):' : 'Valuasi Baru:'}
                        </span>
                        <span className="font-black text-slate-900">
                          {formatterIDR.format(previewBalance)}
                        </span>
                      </div>
                      {spreadVal !== null && spreadPct !== null && (
                        <div className="flex justify-between text-amber-800">
                          <span>Spread Beli vs Buyback:</span>
                          <span className="font-bold">
                            {formatterIDR.format(spreadVal)} ({spreadPct.toFixed(2)}%)
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between pt-1 border-t border-blue-200/60">
                        <span className="text-slate-500">
                          {isGold ? 'Kenaikan Pasti (Buyback - Modal):' : 'Estimasi Gain/Loss:'}
                        </span>
                        <span
                          className={`font-black ${
                            previewGain >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {previewGain >= 0 ? '+' : ''}
                          {formatterIDR.format(previewGain)} ({previewGain >= 0 ? '+' : ''}
                          {previewGainPct.toFixed(2)}%)
                        </span>
                      </div>
                      {isGold && avgBuyPrice > 0 && (
                        <div
                          className={`pt-1 text-xs font-sans font-bold ${
                            gapToBep <= 0 ? 'text-emerald-700' : 'text-amber-800'
                          }`}
                        >
                          {gapToBep <= 0
                            ? 'Harga Jual (Buyback) sudah melampaui Harga Beli Rata-Rata (posisi untung pasti).'
                            : `Butuh kenaikan Harga Buyback +${formatterIDR.format(
                                gapToBep
                              )}/${unitName} lagi untuk balik modal (BEP).`}
                        </div>
                      )}
                    </div>
                  </div>
                </>
              );
            })()}

            <div className="flex justify-end gap-2 mt-6 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setUpdatePriceAssetId(null)}
                className="px-4 py-2 rounded-lg text-xs font-bold text-slate-500 hover:bg-slate-50 cursor-pointer transition"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={saveQuickPriceUpdate}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer transition flex items-center gap-1 shadow-xs"
              >
                <Check className="h-3.5 w-3.5" /> Terapkan Harga Baru
              </button>
            </div>
          </div>
        </div>
      )}

      {topUpAssetId && (
        <div className="fixed inset-0 bg-slate-950/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg w-full max-w-md p-6 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3 mb-4">
              <h3 className="font-bold text-slate-800 text-sm uppercase flex items-center gap-2">
                <Calculator className="h-4 w-4 text-emerald-700" />
                Tambah Pembelian &amp; Kalkulasi Harga Beli Rata-Rata (DCA)
              </h3>
              <button
                type="button"
                onClick={() => setTopUpAssetId(null)}
                className="text-slate-500 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {(() => {
              const inv = investments.find((i) => i.id === topUpAssetId);
              if (!inv) return null;

              const isGoldTopUp = isGoldInvestmentAsset(inv);
              const oldUnits = inv.quantity ?? inv.units ?? 1;
              const unitName = inv.unitName || getDefaultUnitName(inv.category);
              const initialCap = inv.initialCapital !== undefined ? inv.initialCapital : inv.balance;
              const oldAvgBuyPrice =
                inv.purchaseUnitPrice || (oldUnits > 0 ? initialCap / oldUnits : 0);
              const currPrice =
                isGoldTopUp && topUpBuybackPrice > 0
                  ? topUpBuybackPrice
                  : inv.currentUnitPrice ||
                    inv.unitPrice ||
                    (oldUnits > 0 ? inv.balance / oldUnits : 0);

              const newTopUpCost = topUpUnits * topUpUnitPrice;
              const newTotalUnits = oldUnits + topUpUnits;
              const newAvgBuyPrice =
                newTotalUnits > 0
                  ? (oldUnits * oldAvgBuyPrice + newTopUpCost) / newTotalUnits
                  : 0;
              const newTotalInitialCapital = newTotalUnits * newAvgBuyPrice;
              const newTotalValuation = newTotalUnits * currPrice;
              const newUnrealizedGain = newTotalValuation - newTotalInitialCapital;

              return (
                <div className="space-y-4 text-xs">
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1 font-mono text-xs">
                    <span className="text-xs font-bold text-slate-500 uppercase block mb-1">
                      Kondisi Kepemilikan Saat Ini ({inv.name}):
                    </span>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Unit Saat Ini:</span>
                      <span className="font-bold text-slate-800">
                        {oldUnits} {unitName}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Harga Beli Rata-Rata Lama:</span>
                      <span className="font-bold text-slate-800">
                        {formatterIDR.format(oldAvgBuyPrice)} / {unitName}
                      </span>
                    </div>
                    {isGoldTopUp && (
                      <div className="flex justify-between">
                        <span className="text-amber-700">Harga Jual (Buyback) Tercatat:</span>
                        <span className="font-bold text-blue-700">
                          {formatterIDR.format(inv.currentUnitPrice || currPrice)} / {unitName}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        Jumlah {unitName} Tambahan Dibeli
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={topUpUnits}
                        onChange={(e) => setTopUpUnits(Number(e.target.value))}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono font-extrabold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        {isGoldTopUp
                          ? `Harga Beli Emas Baru / ${unitName} (Rp)`
                          : 'Harga Beli Satuan Baru (Rp)'}
                      </label>
                      <FormattedNumberInput
                        value={topUpUnitPrice}
                        onChange={(_, numVal) => setTopUpUnitPrice(numVal)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono font-extrabold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  {isGoldTopUp && (
                    <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl space-y-1.5">
                      <label className="block text-xs font-bold text-amber-900">
                        Harga Jual / Buyback Hari Ini per {unitName} (Opsional · Basis Valuasi)
                      </label>
                      <FormattedNumberInput
                        value={topUpBuybackPrice}
                        onChange={(_, numVal) => setTopUpBuybackPrice(numVal)}
                        className="w-full bg-white border border-amber-300 rounded-lg px-3 py-1.5 font-mono font-bold text-blue-700 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                      <p className="text-xs text-amber-800 leading-snug">
                        Avg Price dihitung dari <strong>Harga Beli Baru</strong>, sementara valuasi
                        tetap menggunakan <strong>Harga Jual (Buyback)</strong> agar keuntungan
                        tidak melambung semu.
                      </p>
                    </div>
                  )}

                  {hasAddTransactionHandler &&
                    (() => {
                      const selectedTopUpAcc = liquidCashAccounts.find(
                        (a) => a.id === topUpAccountId
                      );
                      const isInsufficient = Boolean(
                        selectedTopUpAcc && newTopUpCost > selectedTopUpAcc.currentBalance
                      );
                      const projectedBal = selectedTopUpAcc
                        ? applyAccountBalanceChange(
                            selectedTopUpAcc,
                            getTransactionAccountDelta({
                              type: 'investment',
                              amount: newTopUpCost,
                            })
                          ).currentBalance
                        : 0;
                      return (
                        <div className="space-y-2">
                          <div>
                            <label
                              htmlFor="nw-investmenttab-block-text-xs-font-bold-text-5"
                              className="block text-xs font-bold text-slate-600 mb-1"
                            >
                              Rekening Sumber Dana (Wajib Sinkron Saldo &amp; Kas)
                            </label>
                            <select
                              id="nw-investmenttab-block-text-xs-font-bold-text-5"
                              value={topUpAccountId}
                              onChange={(e) => setTopUpAccountId(e.target.value)}
                              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            >
                              <option value="">-- Pilih Rekening Kas / Bank --</option>
                              {liquidCashAccounts.map((acc) => (
                                <option key={acc.id} value={acc.id}>
                                  {acc.name} ({formatterIDR.format(acc.currentBalance)})
                                </option>
                              ))}
                            </select>
                          </div>
                          {selectedTopUpAcc && (
                            <div
                              className={`p-2.5 rounded-xl border text-xs font-mono tabular-nums flex justify-between ${
                                isInsufficient
                                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                                  : 'bg-slate-50 border-slate-200 text-slate-700'
                              }`}
                            >
                              <span>Saldo {selectedTopUpAcc.name}:</span>
                              <span className="font-bold">
                                {formatterIDR.format(selectedTopUpAcc.currentBalance)} &rarr;{' '}
                                {formatterIDR.format(projectedBal)}
                              </span>
                            </div>
                          )}
                          {isInsufficient && (
                            <p className="text-xs font-bold text-rose-700 flex items-center gap-1">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              Saldo rekening tidak mencukupi untuk pembelian tambahan ini.
                            </p>
                          )}
                        </div>
                      );
                    })()}

                  <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-xl space-y-1.5 font-mono text-xs">
                    <span className="text-xs font-bold text-emerald-800 uppercase block mb-1">
                      Hasil Rekalkulasi Rata-Rata Beli (Average Buy Price):
                    </span>
                    <div className="flex justify-between">
                      <span className="text-emerald-900">Total Biaya Beli Baru:</span>
                      <span className="font-bold text-emerald-950">
                        {formatterIDR.format(newTopUpCost)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-emerald-900">Total Unit Baru:</span>
                      <span className="font-bold text-emerald-950">
                        {newTotalUnits} {unitName}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-emerald-200">
                      <span className="text-emerald-900 font-extrabold">
                        Harga Beli Rata-Rata Baru:
                      </span>
                      <span className="font-black text-emerald-700 text-xs">
                        {formatterIDR.format(newAvgBuyPrice)} / {unitName}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-emerald-900">
                        {isGoldTopUp
                          ? 'Valuasi Portofolio (Harga Buyback):'
                          : 'Valuasi Total Portofolio:'}
                      </span>
                      <span className="font-bold text-emerald-950">
                        {formatterIDR.format(newTotalValuation)}
                      </span>
                    </div>
                    {isGoldTopUp && (
                      <div className="flex justify-between">
                        <span className="text-emerald-900">Kenaikan Pasti (Buyback - Modal):</span>
                        <span
                          className={`font-black ${
                            newUnrealizedGain >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {newUnrealizedGain >= 0 ? '+' : ''}
                          {formatterIDR.format(newUnrealizedGain)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            <div className="flex justify-end gap-2 mt-6 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setTopUpAssetId(null)}
                className="px-4 py-2 rounded-lg text-xs font-bold text-slate-500 hover:bg-slate-50 cursor-pointer transition"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={saveTopUp}
                disabled={Boolean(
                  hasAddTransactionHandler &&
                    (!topUpAccountId ||
                      (() => {
                        const acc = liquidCashAccounts.find((a) => a.id === topUpAccountId);
                        return (
                          !acc ||
                          acc.currentBalance < Math.round((topUpUnits || 0) * (topUpUnitPrice || 0))
                        );
                      })())
                )}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed text-white cursor-pointer transition flex items-center gap-1 shadow-xs"
              >
                <Check className="h-3.5 w-3.5" /> Simpan &amp; Catat Transaksi
              </button>
            </div>
          </div>
        </div>
      )}

      {logDividendAssetId && (
        <div className="fixed inset-0 bg-slate-950/40 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg w-full max-w-sm p-6 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3 mb-4">
              <h3 className="font-bold text-slate-800 text-sm uppercase flex items-center gap-2">
                <Gift className="h-4 w-4 text-blue-600" />
                Catat Dividen / Bunga
              </h3>
              <button
                type="button"
                onClick={() => setLogDividendAssetId(null)}
                className="text-slate-500 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {(() => {
              const inv = investments.find((i) => i.id === logDividendAssetId);
              if (!inv) return null;

              const currentDividends = inv.dividendsOrInterest || 0;
              const initialCap = inv.initialCapital !== undefined ? inv.initialCapital : inv.balance;
              const previewTotal = currentDividends + logDividendAmount;
              const previewYield = initialCap > 0 ? (previewTotal / initialCap) * 100 : 0;

              return (
                <div className="space-y-4 text-xs">
                  <p className="text-slate-600 font-medium">
                    Catat imbal hasil / dividen yang baru diterima untuk instrumen{' '}
                    <strong>{inv.name}</strong>.
                  </p>

                  <div>
                    <label
                      htmlFor="nw-investmenttab-block-text-xs-font-bold-text-6"
                      className="block text-xs font-bold text-slate-600 mb-1"
                    >
                      Jumlah Imbal Hasil (Rp)
                    </label>
                    <input
                      id="nw-investmenttab-block-text-xs-font-bold-text-6"
                      type="number"
                      value={logDividendAmount}
                      onChange={(e) => setLogDividendAmount(Number(e.target.value))}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 font-mono font-black text-blue-700 text-base focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {hasAddTransactionHandler &&
                    (() => {
                      const selectedDivAcc = liquidCashAccounts.find(
                        (a) => a.id === logDividendAccountId
                      );
                      const projectedDivBal = selectedDivAcc
                        ? applyAccountBalanceChange(
                            selectedDivAcc,
                            getTransactionAccountDelta({
                              type: 'income',
                              amount: logDividendAmount || 0,
                            })
                          ).currentBalance
                        : 0;
                      return (
                        <div className="space-y-2">
                          <div>
                            <label
                              htmlFor="nw-investmenttab-block-text-xs-font-bold-text-7"
                              className="block text-xs font-bold text-slate-600 mb-1"
                            >
                              Rekening Kas / Bank Penerima
                            </label>
                            <select
                              id="nw-investmenttab-block-text-xs-font-bold-text-7"
                              value={logDividendAccountId}
                              onChange={(e) => setLogDividendAccountId(e.target.value)}
                              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                            >
                              <option value="">-- Pilih Rekening Kas / Bank --</option>
                              {liquidCashAccounts.map((acc) => (
                                <option key={acc.id} value={acc.id}>
                                  {acc.name} ({formatterIDR.format(acc.currentBalance)})
                                </option>
                              ))}
                            </select>
                          </div>
                          {selectedDivAcc && (
                            <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono tabular-nums flex justify-between text-slate-700">
                              <span>Saldo {selectedDivAcc.name}:</span>
                              <span className="font-bold text-emerald-700">
                                {formatterIDR.format(selectedDivAcc.currentBalance)} &rarr;{' '}
                                {formatterIDR.format(projectedDivBal)}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                  <div className="p-3 bg-blue-50/70 border border-blue-100 rounded-xl space-y-1.5 font-mono text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Imbal Hasil Sebelumnya:</span>
                      <span className="font-bold text-slate-800">
                        {formatterIDR.format(currentDividends)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-blue-200/60">
                      <span className="text-blue-800 font-extrabold block">
                        Total Akumulasi Imbal Hasil Baru:
                      </span>
                      <span className="font-black text-blue-600 block text-right">
                        {formatterIDR.format(previewTotal)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">True Yield dari Modal Beli:</span>
                      <span className="font-bold text-blue-800">{previewYield.toFixed(2)}%</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="flex justify-end gap-2 mt-6 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setLogDividendAssetId(null)}
                className="px-4 py-2 rounded-lg text-xs font-bold text-slate-500 hover:bg-slate-50 cursor-pointer transition"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={saveLogDividend}
                disabled={Boolean(
                  hasAddTransactionHandler && (!logDividendAccountId || logDividendAmount <= 0)
                )}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white cursor-pointer transition flex items-center gap-1 shadow-xs"
              >
                <Check className="h-3.5 w-3.5" /> Simpan &amp; Catat Dividen
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
