import React, { useMemo, useState } from 'react';
import { Account, EmergencyFundTransaction, InvestmentAsset, Transaction } from '../types';
import {
  calculateTotalEmergencyFund,
  calculateTotalLiquidCash,
  isOperatingIncome,
  normalizeAbsAmount,
  toLocalYYYYMMDD,
} from '../utils/accountingEngine';
import { formatterIDR } from '../utils/formatters';
import { Coins, HelpCircle, ShieldCheck } from 'lucide-react';

interface ZakatCalculatorCardProps {
  accounts: Account[];
  investments: InvestmentAsset[];
  emergencyTransactions: EmergencyFundTransaction[];
  transactions: Transaction[];
}

export const ZakatCalculatorCard: React.FC<ZakatCalculatorCardProps> = ({
  accounts,
  investments,
  emergencyTransactions,
  transactions,
}) => {
  const [zakatTab, setZakatTab] = useState<'mal' | 'profesi'>('mal');
  const [goldPrice, setGoldPrice] = useState<number>(1_500_000);
  const [ricePrice, setRicePrice] = useState<number>(14_000);
  const [customHarta, setCustomHarta] = useState<number | null>(null);
  const [customIncome, setCustomIncome] = useState<number | null>(null);

  const { totalCashBank, totalInvestmentsVal, totalEmergencyVal, monthlyIncomeVal } = useMemo(() => {
    const cash = calculateTotalLiquidCash(accounts);
    const inv = (investments || []).reduce((s, i) => s + Math.max(0, Number(i.balance) || 0), 0);
    const em = calculateTotalEmergencyFund(emergencyTransactions);
    const currentMonthPrefix = toLocalYYYYMMDD().slice(0, 7);
    const inc = (transactions || [])
      .filter((tx) => isOperatingIncome(tx) && String(tx.date || '').startsWith(currentMonthPrefix))
      .reduce((s, tx) => s + normalizeAbsAmount(tx.amount), 0);
    return {
      totalCashBank: cash,
      totalInvestmentsVal: inv,
      totalEmergencyVal: em,
      monthlyIncomeVal: inc,
    };
  }, [accounts, investments, emergencyTransactions, transactions]);

  const realHarta = totalCashBank + totalInvestmentsVal + totalEmergencyVal;
  const effectiveHarta = customHarta !== null ? customHarta : realHarta;
  const nisabMal = Math.max(0, goldPrice) * 85;
  const isMalEligible = nisabMal > 0 && effectiveHarta >= nisabMal;
  const zakatMalAmount = isMalEligible ? Math.round(effectiveHarta * 0.025) : 0;

  const currentIncome = customIncome !== null ? customIncome : monthlyIncomeVal;
  const annualNisabProfesi = Math.max(0, ricePrice) * 653;
  const monthlyNisabProfesi = Math.round(annualNisabProfesi / 12);
  const isProfesiEligible = monthlyNisabProfesi > 0 && currentIncome >= monthlyNisabProfesi;
  const zakatProfesiAmount = isProfesiEligible ? Math.round(currentIncome * 0.025) : 0;

  return (
    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl shrink-0">
            <Coins className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-black text-slate-800 text-sm uppercase tracking-wider">
              Kalkulator Zakat Mal &amp; Profesi
            </h3>
            <p className="text-[11px] text-slate-500 font-medium mt-0.5">
              Hitung potensi zakat wajib 2,5% berdasarkan total aset likuid, investasi, dan penghasilan yang memenuhi nisab.
            </p>
          </div>
        </div>

        <div className="flex bg-slate-100 p-1 rounded-xl self-start sm:self-center shrink-0">
          <button
            type="button"
            onClick={() => setZakatTab('mal')}
            className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all duration-150 cursor-pointer ${
              zakatTab === 'mal'
                ? 'bg-white text-emerald-700 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Zakat Mal (Harta)
          </button>
          <button
            type="button"
            onClick={() => setZakatTab('profesi')}
            className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all duration-150 cursor-pointer ${
              zakatTab === 'profesi'
                ? 'bg-white text-emerald-700 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Zakat Profesi
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-4">
          {zakatTab === 'mal' ? (
            <div className="space-y-4">
              <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200/80 space-y-3">
                <h4 className="text-[10px] font-black text-slate-600 uppercase tracking-widest">
                  Informasi Harta Terhitung (Aplikasi)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 bg-white rounded-lg border border-slate-200">
                    <span className="text-slate-400 block font-bold text-[10px]">Kas &amp; Tabungan</span>
                    <strong className="text-slate-700 font-mono mt-1 block font-black">
                      {formatterIDR.format(totalCashBank)}
                    </strong>
                  </div>
                  <div className="p-3 bg-white rounded-lg border border-slate-200">
                    <span className="text-slate-400 block font-bold text-[10px]">Portofolio Investasi</span>
                    <strong className="text-slate-700 font-mono mt-1 block font-black">
                      {formatterIDR.format(totalInvestmentsVal)}
                    </strong>
                  </div>
                  <div className="p-3 bg-white rounded-lg border border-slate-200">
                    <span className="text-slate-400 block font-bold text-[10px]">Dana Darurat</span>
                    <strong className="text-slate-700 font-mono mt-1 block font-black">
                      {formatterIDR.format(totalEmergencyVal)}
                    </strong>
                  </div>
                </div>
                <div className="pt-1.5 flex items-center justify-between text-[11px] text-slate-500 font-bold uppercase tracking-wider">
                  <span>Total Harta Riil Saat Ini:</span>
                  <span className="text-slate-800 font-mono font-black">{formatterIDR.format(realHarta)}</span>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider flex justify-between items-center">
                  <span>Total Harta yang Dihitung (IDR)</span>
                  <button
                    type="button"
                    onClick={() => setCustomHarta(null)}
                    disabled={customHarta === null}
                    className="text-[10px] text-blue-600 hover:text-blue-800 disabled:text-slate-300 font-black uppercase tracking-wider transition cursor-pointer"
                  >
                    Gunakan Saldo Riil
                  </button>
                </label>
                <input
                  type="number"
                  value={effectiveHarta}
                  onChange={(e) => setCustomHarta(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-50 border border-slate-200 focus:border-emerald-500 focus:bg-white rounded-xl px-4 py-2.5 text-xs font-mono font-black text-slate-800 outline-hidden transition"
                />
              </div>

              <div className="space-y-2">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider flex justify-between items-center">
                  <span>Harga Emas Saat Ini (IDR / Gram)</span>
                  <span className="text-[10px] text-slate-400 font-mono font-bold">Batas Nisab: 85 Gram Emas</span>
                </label>
                <input
                  type="number"
                  value={goldPrice}
                  onChange={(e) => setGoldPrice(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-50 border border-slate-200 focus:border-emerald-500 focus:bg-white rounded-xl px-4 py-2.5 text-xs font-mono font-black text-slate-800 outline-hidden transition"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200/80 space-y-3">
                <h4 className="text-[10px] font-black text-slate-600 uppercase tracking-widest">
                  Informasi Penghasilan (Zakat Profesi)
                </h4>
                <div className="p-3.5 bg-white rounded-lg border border-slate-200 flex items-center justify-between text-xs">
                  <div>
                    <span className="text-slate-400 block font-bold text-[10px] uppercase tracking-wider">
                      Pendapatan Terdeteksi (Bulan Ini)
                    </span>
                    <strong className="text-slate-700 font-mono text-xs block mt-0.5 font-black">
                      {formatterIDR.format(monthlyIncomeVal)}
                    </strong>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-400 font-bold block">NISAB BULANAN</span>
                    <strong className="text-emerald-600 font-mono font-black block text-xs">
                      {formatterIDR.format(monthlyNisabProfesi)}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider flex justify-between items-center">
                  <span>Penghasilan Bulanan (IDR)</span>
                  <button
                    type="button"
                    onClick={() => setCustomIncome(null)}
                    disabled={customIncome === null}
                    className="text-[10px] text-blue-600 hover:text-blue-800 disabled:text-slate-300 font-black uppercase tracking-wider transition cursor-pointer"
                  >
                    Gunakan Nominal Riil
                  </button>
                </label>
                <input
                  type="number"
                  value={currentIncome}
                  onChange={(e) => setCustomIncome(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-50 border border-slate-200 focus:border-emerald-500 focus:bg-white rounded-xl px-4 py-2.5 text-xs font-mono font-black text-slate-800 outline-hidden transition"
                />
              </div>

              <div className="space-y-2">
                <label className="text-[11px] font-black text-slate-700 uppercase tracking-wider flex justify-between items-center">
                  <span>Harga Beras Saat Ini (IDR / Kg)</span>
                  <span className="text-[10px] text-slate-400 font-mono font-bold">Batas Nisab: 653 Kg / Tahun</span>
                </label>
                <input
                  type="number"
                  value={ricePrice}
                  onChange={(e) => setRicePrice(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-50 border border-slate-200 focus:border-emerald-500 focus:bg-white rounded-xl px-4 py-2.5 text-xs font-mono font-black text-slate-800 outline-hidden transition"
                />
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 flex flex-col justify-between">
          {zakatTab === 'mal' ? (
            <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-50/70 to-teal-50/40 border border-emerald-200 flex-1 flex flex-col justify-between space-y-4">
              <div className="space-y-3.5">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full font-black uppercase tracking-wider">
                    Zakat Mal (Harta)
                  </span>
                  <span className="text-[10px] text-slate-500 font-bold uppercase">Kadar: 2,5%</span>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-500 font-bold block uppercase tracking-wider">
                    Syarat Batas Nisab Mal
                  </span>
                  <span className="text-xs text-slate-800 font-mono font-black block">
                    {formatterIDR.format(nisabMal)}{' '}
                    <span className="text-[10px] font-bold text-slate-400 uppercase font-sans">(85g Emas)</span>
                  </span>
                </div>
                <div className="pt-2 border-t border-emerald-200/60 flex items-start gap-2.5">
                  <div
                    className={`p-1 rounded-lg ${
                      isMalEligible ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {isMalEligible ? <ShieldCheck className="h-4 w-4" /> : <HelpCircle className="h-4 w-4" />}
                  </div>
                  <p className={`text-[11px] font-bold leading-relaxed ${isMalEligible ? 'text-emerald-800' : 'text-slate-600'}`}>
                    {isMalEligible
                      ? 'Aset telah melampaui nisab 85g emas. Jika telah mencapai haul 1 tahun, wajib Zakat Mal 2,5%.'
                      : 'Aset belum mencapai batas nisab 85g emas.'}
                  </p>
                </div>
              </div>
              <div className="pt-4 border-t border-emerald-200/60">
                <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">
                  Potensi Zakat Mal Wajib
                </span>
                <span className="text-xl font-black text-emerald-700 font-mono mt-1 block">
                  {formatterIDR.format(zakatMalAmount)}
                </span>
              </div>
            </div>
          ) : (
            <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-50/70 to-teal-50/40 border border-emerald-200 flex-1 flex flex-col justify-between space-y-4">
              <div className="space-y-3.5">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full font-black uppercase tracking-wider">
                    Zakat Profesi (Bulanan)
                  </span>
                  <span className="text-[10px] text-slate-500 font-bold uppercase">Kadar: 2,5%</span>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-500 font-bold block uppercase tracking-wider">
                    Syarat Batas Nisab Bulanan
                  </span>
                  <span className="text-xs text-slate-800 font-mono font-black block">
                    {formatterIDR.format(monthlyNisabProfesi)}{' '}
                    <span className="text-[10px] font-bold text-slate-400 uppercase font-sans">(54,4 Kg Beras)</span>
                  </span>
                </div>
                <div className="pt-2 border-t border-emerald-200/60 flex items-start gap-2.5">
                  <div
                    className={`p-1 rounded-lg ${
                      isProfesiEligible ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {isProfesiEligible ? <ShieldCheck className="h-4 w-4" /> : <HelpCircle className="h-4 w-4" />}
                  </div>
                  <p className={`text-[11px] font-bold leading-relaxed ${isProfesiEligible ? 'text-emerald-800' : 'text-slate-600'}`}>
                    {isProfesiEligible
                      ? 'Penghasilan bulanan telah melebihi nisab bulanan (2,5% Zakat Profesi).'
                      : 'Penghasilan bulanan masih di bawah nisab beras.'}
                  </p>
                </div>
              </div>
              <div className="pt-4 border-t border-emerald-200/60">
                <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block">
                  Potensi Zakat Profesi Wajib
                </span>
                <span className="text-xl font-black text-emerald-700 font-mono mt-1 block">
                  {formatterIDR.format(zakatProfesiAmount)}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
