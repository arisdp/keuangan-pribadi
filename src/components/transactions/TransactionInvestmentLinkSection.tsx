import React from 'react';
import { AlertTriangle, Coins, Info, ShieldCheck } from 'lucide-react';
import type { InvestmentAsset, Transaction } from '../../types';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';

interface InvestmentUnitOption {
  value: string;
  label: string;
}

interface TransactionInvestmentLinkSectionProps {
  type: Transaction['type'];
  category: string;
  investments: InvestmentAsset[];
  investmentCategoryOptions: string[];
  investmentUnitOptions: InvestmentUnitOption[];
  newInvestmentName: string;
  setNewInvestmentName: (val: string) => void;
  newInvestmentCategory: string;
  setNewInvestmentCategory: (val: string) => void;
  linkedInvestmentId: string;
  setLinkedInvestmentId: (val: string) => void;
  invSellFeeOrTax: string;
  setInvSellFeeOrTax: (val: string) => void;
  invUnitName: string;
  invQuantity: string;
  invUnitPrice: string;
  invBuybackUnitPrice: string;
  setInvBuybackUnitPrice: (val: string) => void;
  handleUnitPriceOrQtyChange: (price: string, qty: string, unit: string) => void;
  isGoldBuyContext: boolean;
  isGoldSellContext: boolean;
  selectedSellAsset: InvestmentAsset | undefined;
  stockValidationError: string;
  formatterIDR: Intl.NumberFormat;
}

export const TransactionInvestmentLinkSection: React.FC<TransactionInvestmentLinkSectionProps> = ({
  type,
  category,
  investments,
  investmentCategoryOptions,
  investmentUnitOptions,
  newInvestmentName,
  setNewInvestmentName,
  newInvestmentCategory,
  setNewInvestmentCategory,
  linkedInvestmentId,
  setLinkedInvestmentId,
  invSellFeeOrTax,
  setInvSellFeeOrTax,
  invUnitName,
  invQuantity,
  invUnitPrice,
  invBuybackUnitPrice,
  setInvBuybackUnitPrice,
  handleUnitPriceOrQtyChange,
  isGoldBuyContext,
  isGoldSellContext,
  selectedSellAsset,
  stockValidationError,
  formatterIDR,
}) => {
  return (
    <>
      {/* 3. Beli / Tambah Investasi Baru */}
      {(type === 'investment' || category === 'Beli Investasi Baru') && (
        <div className="bg-emerald-50/40 p-4 rounded-xl border border-emerald-100 space-y-3 animate-slide-in">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-emerald-800">
            <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
            Koneksi Pembelian Investasi
          </div>
          <div className="space-y-2.5 text-xs">
            <div>
              <label htmlFor="nw-transactioninvestmentlinksec-block-text-xs-font-bold-text" className="block text-xs font-bold text-slate-600 mb-1">
                Nama Aset / Saham / Reksadana
              </label>
              <input id="nw-transactioninvestmentlinksec-block-text-xs-font-bold-text"
                type="text"
                placeholder="e.g. Saham BBRI, Emas Antam, dsb."
                value={newInvestmentName}
                onChange={(e) => setNewInvestmentName(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
                required
              />
            </div>
            <div>
              <label htmlFor="nw-transactioninvestmentlinksec-block-text-xs-font-bold-text-2" className="block text-xs font-bold text-slate-600 mb-1">Kategori Aset</label>
              <select id="nw-transactioninvestmentlinksec-block-text-xs-font-bold-text-2"
                value={newInvestmentCategory}
                onChange={(e) => setNewInvestmentCategory(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-medium"
              >
                {Array.from(
                  new Set([...investmentCategoryOptions, newInvestmentCategory].filter(Boolean))
                ).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}

      {/* 4. Likuidasi / Penjualan Investasi */}
      {type === 'income' && category === 'Penjualan Investasi' && (
        <div className="bg-amber-50/50 p-4 rounded-xl border border-amber-100 space-y-3 animate-slide-in">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-amber-800">
            <ShieldCheck className="h-4 w-4 text-amber-700 shrink-0" />
            Koneksi Likuidasi Investasi
          </div>
          <div>
            <span className="block text-xs font-bold text-slate-600 mb-1">
              Pilih Aset Investasi yang Dijual
            </span>
            {investments.length === 0 ? (
              <div className="text-xs text-rose-700 bg-rose-50 px-3 py-2 rounded-lg border border-rose-100 font-medium">
                Belum ada portofolio investasi yang aktif. Tambahkan investasi melalui menu
                &quot;Investasi &amp; Portofolio&quot; atau &quot;Beli Investasi Baru&quot;.
              </div>
            ) : (
              <select
                value={linkedInvestmentId}
                onChange={(e) => setLinkedInvestmentId(e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
                required
              >
                <option value="">-- Pilih Instrumen Investasi --</option>
                {investments.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.name} ({formatterIDR.format(inv.balance)})
                  </option>
                ))}
              </select>
            )}
          </div>
          <div>
            <label htmlFor="nw-transactioninvestmentlinksec-block-text-xs-font-bold-text-3" className="block text-xs font-bold text-slate-600 mb-1">
              Biaya Broker &amp; PPh Final Penjualan (Opsional, Rp)
            </label>
            <FormattedNumberInput id="nw-transactioninvestmentlinksec-block-text-xs-font-bold-text-3"
              placeholder="Contoh: 35.000 (0,25% fee + 0,1% PPh Final saham)"
              value={invSellFeeOrTax}
              onChange={(val) => setInvSellFeeOrTax(val)}
              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-700 font-semibold"
            />
            <p className="text-xs text-amber-800 mt-1">
              Masukkan <strong>dana bersih yang masuk ke rekening</strong> pada kolom Nominal di
              atas; biaya broker atau pajak ini otomatis dicatat terpisah sebagai biaya transaksi agar perhitungan untung/rugi dan
              sisa unit tetap akurat.
            </p>
          </div>
        </div>
      )}

      {/* 5. Perhitungan Satuan Investasi (Kuantitas x Harga Satuan) */}
      {(type === 'investment' ||
        category === 'Beli Investasi Baru' ||
        category === 'Penjualan Investasi' ||
        linkedInvestmentId !== '') && (
        <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 space-y-3 animate-slide-in">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-blue-800">
              <Coins className="h-4 w-4 text-blue-600 shrink-0" />
              Perhitungan Satuan Investasi
            </div>
            <span className="text-xs bg-blue-100 text-blue-700 font-semibold px-2 py-0.5 rounded-full">
              Otomatis Hitung Nominal
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            {/* Satuan */}
            <div>
              <label htmlFor="nw-transactioninvestmentlinksec-block-text-xs-font-bold-text-4" className="block text-xs font-bold text-slate-600 mb-1">Jenis Satuan</label>
              <select id="nw-transactioninvestmentlinksec-block-text-xs-font-bold-text-4"
                value={invUnitName}
                onChange={(e) =>
                  handleUnitPriceOrQtyChange(invUnitPrice, invQuantity, e.target.value)
                }
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
              >
                {investmentUnitOptions.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
                {!investmentUnitOptions.some((u) => u.value === invUnitName) && invUnitName && (
                  <option value={invUnitName}>{invUnitName}</option>
                )}
              </select>
            </div>

            {/* Kuantitas */}
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Jumlah ({invUnitName})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                placeholder={invUnitName === 'Lot' ? 'Min 1' : 'e.g. 10'}
                value={invQuantity}
                onChange={(e) =>
                  handleUnitPriceOrQtyChange(invUnitPrice, e.target.value, invUnitName)
                }
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
              />
            </div>

            {/* Harga Satuan dengan Tooltip Rumus */}
            <div>
              <div className="flex items-center gap-1.5 mb-1">
                <label className="block text-xs font-bold text-slate-600">
                  {isGoldBuyContext
                    ? `Harga Beli / ${invUnitName || 'Gram'} (Rp)`
                    : isGoldSellContext
                    ? `Harga Jual (Buyback) / ${invUnitName || 'Gram'} (Rp)`
                    : `Harga per ${invUnitName === 'Lot' ? 'Lembar' : invUnitName} (Rp)`}
                </label>
                <div className="relative group inline-block">
                  <Info className="h-3.5 w-3.5 text-blue-600 hover:text-blue-700 cursor-help" />
                  <div className="absolute right-0 sm:left-1/2 sm:-translate-x-1/2 bottom-full mb-1.5 hidden group-hover:block w-64 p-2.5 bg-slate-900 text-white text-xs rounded-xl shadow-lg z-50 pointer-events-none border border-slate-700">
                    <div className="font-extrabold text-blue-300 border-b border-slate-700 pb-1 mb-1">
                      Rumus Otomatis Total Nominal
                    </div>
                    <p className="text-slate-200 font-medium leading-relaxed">
                      <strong className="text-white">Total Nominal</strong> = Harga Satuan × Jumlah
                      Unit {invUnitName === 'Lot' ? '× 100 (1 Lot = 100 Lembar)' : ''}
                    </p>
                    <div className="mt-1.5 bg-slate-800 p-1.5 rounded text-xs font-mono text-blue-200">
                      {invUnitName === 'Lot'
                        ? 'Contoh: 2 Lot x Rp 5.000 x 100 = Rp 1.000.000'
                        : `Contoh: 10 ${invUnitName} x Rp 50.000 = Rp 500.000`}
                    </div>
                  </div>
                </div>
              </div>
              <FormattedNumberInput
                placeholder={
                  isGoldBuyContext
                    ? 'Harga Beli per Gram'
                    : isGoldSellContext
                    ? 'Harga Jual / Buyback per Gram'
                    : 'Harga Satuan'
                }
                value={invUnitPrice}
                onChange={(val) => handleUnitPriceOrQtyChange(val, invQuantity, invUnitName)}
                className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
              />
            </div>
          </div>

          {/* Khusus Emas (Dual Harga): Input Harga Jual / Buyback Hari Ini saat Pembelian */}
          {isGoldBuyContext && (
            <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="block text-xs font-bold text-amber-900">
                  Harga Jual / Buyback Emas Hari Ini per {invUnitName || 'Gram'} (Opsional · Basis
                  Penilaian Kenaikan)
                </label>
                {parseFloat(invUnitPrice) > 0 &&
                  parseFloat(invBuybackUnitPrice) > 0 &&
                  (() => {
                    const buyPx = parseFloat(invUnitPrice);
                    const sellPx = parseFloat(invBuybackUnitPrice);
                    const spread = buyPx - sellPx;
                    const spreadPct = buyPx > 0 ? (spread / buyPx) * 100 : 0;
                    return (
                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                        Spread: {formatterIDR.format(spread)} ({spreadPct.toFixed(1)}%)
                      </span>
                    );
                  })()}
              </div>
              <FormattedNumberInput
                placeholder="Contoh: 1.450.000 (Harga Buyback Antam / Pegadaian hari ini)"
                value={invBuybackUnitPrice}
                onChange={(val) => setInvBuybackUnitPrice(val)}
                className="w-full bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-800 font-bold"
              />
              <p className="text-xs text-amber-800 leading-relaxed">
                <strong>Dual-Harga Emas:</strong> Kolom <strong>Harga Beli</strong> di atas
                digunakan menghitung <em>Harga Beli Rata-Rata (Avg Price)</em> dan kas keluar,
                sedangkan <strong>Harga Jual (Buyback)</strong> digunakan menilai valuasi &amp;
                kenaikan pasti emas Anda.
              </p>
            </div>
          )}

          {isGoldSellContext && selectedSellAsset && (
            <div className="p-2.5 bg-amber-50/80 border border-amber-200 rounded-lg text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Referensi Emas:</strong> Avg Beli{' '}
                <strong className="font-mono">
                  {formatterIDR.format(selectedSellAsset.purchaseUnitPrice || 0)}
                </strong>{' '}
                · Buyback Tercatat{' '}
                <strong className="font-mono text-blue-700">
                  {formatterIDR.format(
                    selectedSellAsset.currentUnitPrice || selectedSellAsset.unitPrice || 0
                  )}
                </strong>
              </span>
            </div>
          )}

          {/* Validation Alert for Stock Lot Rule */}
          {stockValidationError && (
            <div className="bg-rose-50 border border-rose-200 p-2.5 rounded-lg text-rose-800 text-xs font-bold flex items-center gap-2 animate-shake">
              <AlertTriangle className="h-4 w-4 text-rose-700 shrink-0" />
              <span>{stockValidationError}</span>
            </div>
          )}

          {/* Saham Minimum Lot Realtime Warning */}
          {(category === 'Saham' ||
            category === 'Investasi Saham' ||
            newInvestmentCategory === 'Saham') &&
            parseFloat(invQuantity) > 0 &&
            ((invUnitName === 'Lot' && parseFloat(invQuantity) < 1) ||
              (invUnitName === 'Lembar' && parseFloat(invQuantity) < 100)) && (
              <div className="bg-amber-50 border border-amber-200 p-2.5 rounded-lg text-amber-800 text-xs font-medium flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <strong className="font-extrabold block">Aturan Minimal Transaksi Saham:</strong>
                  Pembelian saham wajib minimal{' '}
                  <span className="font-bold underline">1 Lot (100 lembar)</span>. Kuantitas yang
                  Anda masukkan ({invQuantity} {invUnitName}) kurang dari batas minimum.
                </div>
              </div>
            )}

          {invUnitName === 'Lot' && (
            <p className="text-xs text-blue-800 bg-blue-50 p-2 rounded-lg font-medium border border-blue-100">
              <span className="font-bold">Info Saham:</span> 1 Lot = 100 lembar saham. Minimal
              transaksi adalah 1 Lot. Harga satuan diisi harga per lembar.
            </p>
          )}

          {parseFloat(invQuantity) > 0 && parseFloat(invUnitPrice) > 0 && (
            <div className="bg-white p-2.5 rounded-lg border border-blue-100 text-xs space-y-1">
              <div className="flex justify-between items-center text-slate-600 font-medium">
                <span>Rincian Pembelian:</span>
                <span className="font-bold text-blue-700">
                  {invUnitName === 'Lot'
                    ? `${invQuantity} Lot (${parseFloat(invQuantity) * 100} Lembar)`
                    : `${invQuantity} ${invUnitName}`}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-600 font-medium">
                <span>Harga per {invUnitName === 'Lot' ? 'Lembar' : invUnitName}:</span>
                <span className="font-bold text-slate-800">
                  {formatterIDR.format(parseFloat(invUnitPrice))}
                </span>
              </div>
              <div className="flex justify-between items-center pt-1 border-t border-slate-100 text-slate-900 font-black">
                <span>Total Hasil Perhitungan:</span>
                <span className="text-sm text-blue-700">
                  {formatterIDR.format(
                    (invUnitName === 'Lot'
                      ? parseFloat(invQuantity) * 100
                      : parseFloat(invQuantity)) * parseFloat(invUnitPrice)
                  )}
                </span>
              </div>
              <div className="mt-1 pt-1.5 border-t border-dashed border-blue-100 text-xs text-blue-800 leading-relaxed font-medium">
                <span className="font-bold">Sistem Investasi DCA:</span> Pembelian baru ini akan
                memperbarui <span className="font-bold">Harga Pasar Terkini</span> dan secara
                otomatis menghitung ulang <span className="font-bold">Harga Rata-Rata Beli (DCA)</span>{' '}
                portofolio Anda.
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
};
