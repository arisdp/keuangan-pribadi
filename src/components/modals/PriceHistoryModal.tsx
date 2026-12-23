import React, { useState } from 'react';
import { useEscapeClose } from '../../hooks/useEscapeClose';
import { InvestmentAsset, InvestmentPriceHistory } from '../../types';
import { parseLocalDate, toLocalYYYYMMDD } from '../../utils/accountingEngine';
import { isGoldInvestmentAsset } from '../../utils/goldPricing';
import { X, Calendar, Plus, History, ArrowUpRight, ArrowDownRight, LineChart as LineChartIcon } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';

interface PriceHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  investments: InvestmentAsset[];
  onUpdateInvestment?: (id: string, updatedFields: Partial<InvestmentAsset>) => void;
}

export const PriceHistoryModal: React.FC<PriceHistoryModalProps> = ({
  isOpen,
  onClose,
  investments,
  onUpdateInvestment,
}) => {
  const [selectedAssetId, setSelectedAssetId] = useState<string>('all');
  const [showAddForm, setShowAddForm] = useState(false);

  // Form State
  const [addAssetId, setAddAssetId] = useState<string>(investments[0]?.id || '');
  const [addDate, setAddDate] = useState<string>(toLocalYYYYMMDD());
  const [addUnitPrice, setAddUnitPrice] = useState<number>(0);
  const [addBuyUnitPrice, setAddBuyUnitPrice] = useState<number>(0);
  const [addNote, setAddNote] = useState<string>('Pembaruan Harga Pasar');

  const formatterIDR = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  });

  useEscapeClose(isOpen, onClose);

  if (!isOpen) return null;

  // Flatten all price history from all investments
  const allLogs: InvestmentPriceHistory[] = [];
  investments.forEach((inv) => {
    if (inv.priceHistory && inv.priceHistory.length > 0) {
      allLogs.push(...inv.priceHistory);
    } else {
      // Synthesize initial entry if no history
      const qty = inv.quantity ?? inv.units ?? 0;
      const currPrice =
        (inv.currentUnitPrice && inv.currentUnitPrice > 0 ? inv.currentUnitPrice : undefined) ??
        (inv.unitPrice && inv.unitPrice > 0 ? inv.unitPrice : undefined) ??
        (qty > 0 ? inv.balance / qty : 0);
      allLogs.push({
        id: `ph-default-${inv.id}`,
        assetId: inv.id,
        assetName: inv.name,
        date: inv.dateAdded || toLocalYYYYMMDD(),
        unitPrice: currPrice,
        note: 'Harga Pembelian Awal',
      });
    }
  });

  // Filter logs
  const filteredLogs = allLogs
    .filter((log) => selectedAssetId === 'all' || log.assetId === selectedAssetId)
    .sort((a, b) => (parseLocalDate(b.date)?.getTime() ?? 0) - (parseLocalDate(a.date)?.getTime() ?? 0));

  // Chart data sorted chronologically
  const chartLogs = [...filteredLogs].sort(
    (a, b) => (parseLocalDate(a.date)?.getTime() ?? 0) - (parseLocalDate(b.date)?.getTime() ?? 0)
  );

  const chartData = chartLogs.map((log) => ({
    date: log.date,
    price: log.unitPrice,
    buyPrice: log.buyUnitPrice || undefined,
    assetName: log.assetName,
  }));
  const hasBuyPriceSeries = chartData.some((d) => d.buyPrice && d.buyPrice > 0);
  const selectedAddAsset = investments.find((i) => i.id === addAssetId);
  const isAddAssetGold = isGoldInvestmentAsset(selectedAddAsset);

  const handleAddPriceLog = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addAssetId || addUnitPrice <= 0) return;

    const targetInv = investments.find((i) => i.id === addAssetId);
    if (!targetInv || !onUpdateInvestment) return;

    const isGold = isGoldInvestmentAsset(targetInv);
    const qty = targetInv.quantity ?? targetInv.units ?? 0;
    const oldPrice =
      (targetInv.currentUnitPrice && targetInv.currentUnitPrice > 0 ? targetInv.currentUnitPrice : undefined) ??
      (targetInv.unitPrice && targetInv.unitPrice > 0 ? targetInv.unitPrice : undefined) ??
      (qty > 0 ? targetInv.balance / qty : 0);
    const changePct = oldPrice > 0 ? ((addUnitPrice - oldPrice) / oldPrice) * 100 : 0;

    const newLog: InvestmentPriceHistory = {
      id: `ph-${Date.now()}`,
      assetId: targetInv.id,
      assetName: targetInv.name,
      date: addDate,
      unitPrice: addUnitPrice,
      ...(isGold && addBuyUnitPrice > 0 ? { buyUnitPrice: addBuyUnitPrice } : {}),
      previousUnitPrice: oldPrice,
      changePercentage: Number(changePct.toFixed(2)),
      note: addNote || (isGold ? 'Update Harga Emas (Buyback & Beli)' : 'Pembaruan Harga Satuan'),
    };

    const existingHistory = targetInv.priceHistory || [];
    const updatedHistory = [...existingHistory, newLog].sort((a, b) => a.date.localeCompare(b.date));

    // Only update live currentUnitPrice / marketBuyPrice / balance if the new log is on or after the latest recorded date
    const latestEntry = updatedHistory[updatedHistory.length - 1];
    const isLatestLog = !latestEntry || addDate >= latestEntry.date;

    if (isLatestLog) {
      const newBalance = qty > 0 ? qty * addUnitPrice : 0;
      onUpdateInvestment(targetInv.id, {
        unitPrice: addUnitPrice,
        currentUnitPrice: addUnitPrice,
        ...(isGold && addBuyUnitPrice > 0 ? { marketBuyPrice: addBuyUnitPrice } : {}),
        balance: newBalance,
        priceHistory: updatedHistory,
      });
    } else {
      // Backdated historical entry: persist in priceHistory without overwriting today's live valuation
      onUpdateInvestment(targetInv.id, {
        priceHistory: updatedHistory,
      });
    }

    setShowAddForm(false);
    setAddBuyUnitPrice(0);
    setAddNote('Pembaruan Harga Pasar');
  };

  return (
    <div className="fixed inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-50 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full shadow-lg overflow-hidden my-8">
        {/* Header */}
        <div className="p-5 sm:p-6 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-600/30 border border-blue-500/40 rounded-xl text-blue-300">
              <History className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold tracking-tight text-white flex items-center gap-2">
                Riwayat & Tren Perubahan Harga Unit
              </h3>
              <p className="text-xs text-slate-300">
                Lacak pergerakan histori harga per unit aset investasi Anda dari waktu ke waktu
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
          {/* Controls bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-600 whitespace-nowrap">
                Filter Aset:
              </span>
              <select
                value={selectedAssetId}
                onChange={(e) => setSelectedAssetId(e.target.value)}
                className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="all">Semua Aset Portofolio ({investments.length})</option>
                {investments.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.name} ({inv.category})
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={() => {
                setShowAddForm(!showAddForm);
                if (selectedAssetId !== 'all') setAddAssetId(selectedAssetId);
                else setAddAssetId(investments[0]?.id || '');
              }}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              {showAddForm ? 'Tutup Form' : 'Catat Perubahan Harga Baru'}
            </button>
          </div>

          {/* Add form */}
          {showAddForm && (
            <form
              onSubmit={handleAddPriceLog}
              className="p-4 bg-blue-50/60 border border-blue-200 rounded-xl space-y-4 animate-in fade-in duration-200"
            >
              <h4 className="text-xs font-bold text-blue-900 uppercase tracking-wider flex items-center gap-2">
                <Plus className="h-4 w-4 text-blue-600" />
                Input Perubahan Harga Unit Terbaru
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="nw-pricehistorymodal-text-xs-font-semibold-text-s" className="text-xs font-semibold text-slate-700 block mb-1">
                    Pilih Aset
                  </label>
                  <select id="nw-pricehistorymodal-text-xs-font-semibold-text-s"
                    value={addAssetId}
                    onChange={(e) => setAddAssetId(e.target.value)}
                    required
                    className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-semibold"
                  >
                    {investments.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="nw-pricehistorymodal-text-xs-font-semibold-text-s-2" className="text-xs font-semibold text-slate-700 block mb-1">
                    Tanggal Perubahan
                  </label>
                  <input id="nw-pricehistorymodal-text-xs-font-semibold-text-s-2"
                    type="date"
                    value={addDate}
                    onChange={(e) => setAddDate(e.target.value)}
                    required
                    className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-semibold"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    {isAddAssetGold ? 'Harga Jual / Buyback Baru (Rp)' : 'Harga Unit Baru (Rp)'}
                  </label>
                  <input
                    type="number"
                    value={addUnitPrice || ''}
                    onChange={(e) => setAddUnitPrice(Number(e.target.value))}
                    placeholder={isAddAssetGold ? 'Contoh: 1450000' : 'Contoh: 9500'}
                    required
                    className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                  />
                </div>

                {isAddAssetGold && (
                  <div>
                    <label htmlFor="nw-pricehistorymodal-text-xs-font-semibold-text-a" className="text-xs font-semibold text-amber-800 block mb-1">
                      Harga Beli Pasar Emas (Rp · Opsional)
                    </label>
                    <input id="nw-pricehistorymodal-text-xs-font-semibold-text-a"
                      type="number"
                      value={addBuyUnitPrice || ''}
                      onChange={(e) => setAddBuyUnitPrice(Number(e.target.value))}
                      placeholder="Contoh: 1580000"
                      className="w-full bg-amber-50/60 border border-amber-300 rounded-lg p-2 text-xs font-bold font-mono tabular-nums"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="nw-pricehistorymodal-text-xs-font-semibold-text-s-3" className="text-xs font-semibold text-slate-700 block mb-1">
                    Catatan / Event
                  </label>
                  <input id="nw-pricehistorymodal-text-xs-font-semibold-text-s-3"
                    type="text"
                    value={addNote}
                    onChange={(e) => setAddNote(e.target.value)}
                    placeholder="Contoh: Laporan Keuangan Q2"
                    className="w-full bg-white border border-slate-200 rounded-lg p-2 text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-200/50 rounded-lg cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-lg transition cursor-pointer"
                >
                  Simpan Catatan Harga
                </button>
              </div>
            </form>
          )}

          {/* Recharts price trend chart */}
          {chartData.length > 1 && (
            <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-2">
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                <LineChartIcon className="h-4 w-4 text-blue-600" />
                Grafik Pergerakan Harga Unit (Histori)
              </h4>

              <div className="h-48 w-full pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} domain={['auto', 'auto']} />
                    <Tooltip
                      formatter={(val, name) => [
                        formatterIDR.format(Number(val ?? 0)),
                        name === 'buyPrice' ? 'Harga Beli Pasar' : 'Harga Jual / Unit',
                      ]}
                    />
                    <Line
                      type="monotone"
                      dataKey="price"
                      name="Harga Jual / Unit"
                      stroke="#2563eb"
                      strokeWidth={3}
                      dot={{ r: 4, fill: '#2563eb' }}
                      activeDot={{ r: 6 }}
                    />
                    {hasBuyPriceSeries && (
                      <Line
                        type="monotone"
                        dataKey="buyPrice"
                        name="Harga Beli Pasar"
                        stroke="#d97706"
                        strokeWidth={2}
                        strokeDasharray="4 4"
                        dot={{ r: 3, fill: '#d97706' }}
                        connectNulls
                      />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Table */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
              <History className="h-4 w-4 text-blue-600" />
              Tabel Catatan Histori Harga Unit ({filteredLogs.length})
            </h4>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-xs font-bold uppercase tracking-wider text-slate-600">
                    <th className="p-3">Tanggal</th>
                    <th className="p-3">Nama Aset</th>
                    <th className="p-3 text-right">Harga Unit Lalu</th>
                    <th className="p-3 text-right">Harga Unit Baru</th>
                    <th className="p-3 text-center">Perubahan (%)</th>
                    <th className="p-3">Catatan / Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs font-mono tabular-nums">
                  {filteredLogs.map((log) => {
                    const prevPrice = log.previousUnitPrice || log.unitPrice;
                    const change = log.changePercentage !== undefined
                      ? log.changePercentage
                      : prevPrice > 0
                      ? ((log.unitPrice - prevPrice) / prevPrice) * 100
                      : 0;

                    return (
                      <tr
                        key={log.id}
                        className="hover:bg-slate-50 transition-colors"
                      >
                        <td className="p-3 font-sans font-semibold text-slate-700 flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-slate-500" />
                          {log.date}
                        </td>
                        <td className="p-3 font-sans font-bold text-slate-900">
                          {log.assetName}
                        </td>
                        <td className="p-3 text-right text-slate-600">
                          {formatterIDR.format(prevPrice)}
                        </td>
                        <td className="p-3 text-right font-bold text-blue-700">
                          {formatterIDR.format(log.unitPrice)}
                          {log.buyUnitPrice && log.buyUnitPrice > 0 && (
                            <span className="block text-xs font-semibold text-amber-700">
                              Beli: {formatterIDR.format(log.buyUnitPrice)}
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-center">
                          <span
                            className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-xs font-bold ${
                              change > 0
                                ? 'bg-emerald-50 text-emerald-700'
                                : change < 0
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {change > 0 && <ArrowUpRight className="h-3 w-3" />}
                            {change < 0 && <ArrowDownRight className="h-3 w-3" />}
                            {change > 0 ? '+' : ''}
                            {change.toFixed(2)}%
                          </span>
                        </td>
                        <td className="p-3 font-sans text-slate-600 italic text-xs">
                          {log.note || '-'}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredLogs.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-500 font-sans text-xs">
                        Belum ada riwayat perubahan harga untuk aset ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-200">
            <button
              onClick={onClose}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-lg transition cursor-pointer"
            >
              Tutup Modal
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
