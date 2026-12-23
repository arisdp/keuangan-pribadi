import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Account, EmergencyFundTransaction, InvestmentAsset, Transaction } from '../../types';
import {
  calculateCreditPaylaterBills,
  calculateTotalEmergencyFund,
  calculateTotalLiquidCash,
  isOperatingIncome,
  normalizeAbsAmount,
  normalizeLedgerDateYYYYMMDD,
  toLocalYYYYMMDD,
} from '../../utils/accountingEngine';
import { getInvestmentEffectiveMarketValue, isGoldInvestmentAsset } from '../../utils/goldPricing';
import { formatterIDR } from '../../utils/formatters';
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
  const defaultGoldPriceFromPortfolio = useMemo(() => {
    const goldAsset = (investments || []).find(
      (i) => isGoldInvestmentAsset(i) && (Number(i.currentUnitPrice) > 0 || Number(i.unitPrice) > 0)
    );
    return goldAsset ? Math.round(Number(goldAsset.currentUnitPrice || goldAsset.unitPrice)) : 1_500_000;
  }, [investments]);

  const [zakatTab, setZakatTab] = useState<'mal' | 'profesi'>('mal');
  const [profesiNisabBasis, setProfesiNisabBasis] = useState<'baznas_gold' | 'rice_522'>('baznas_gold');
  const [goldPrice, setGoldPrice] = useState<number>(defaultGoldPriceFromPortfolio);
  const goldPriceManuallyEditedRef = useRef(false);
  const [ricePrice, setRicePrice] = useState<number>(14_000);
  const [customHarta, setCustomHarta] = useState<number | null>(null);
  const [customIncome, setCustomIncome] = useState<number | null>(null);

  // Sync default gold price once investments hydrate asynchronously from PostgreSQL (unless user manually edited it)
  useEffect(() => {
    if (!goldPriceManuallyEditedRef.current && defaultGoldPriceFromPortfolio > 0) {
      setGoldPrice(defaultGoldPriceFromPortfolio);
    }
  }, [defaultGoldPriceFromPortfolio]);

  const { totalCashBank, totalInvestmentsVal, totalEmergencyVal, shortTermDueDebt, monthlyIncomeVal } = useMemo(() => {
    const cash = calculateTotalLiquidCash(accounts);
    const inv = (investments || []).reduce(
      (s, i) => s + Math.max(0, getInvestmentEffectiveMarketValue(i)),
      0
    );
    const em = calculateTotalEmergencyFund(emergencyTransactions);
    const dueDebt = calculateCreditPaylaterBills(accounts);
    const currentMonthPrefix = toLocalYYYYMMDD().slice(0, 7);
    const inc = (transactions || [])
      .filter(
        (tx) =>
          isOperatingIncome(tx) &&
          normalizeLedgerDateYYYYMMDD(tx.date).startsWith(currentMonthPrefix)
      )
      .reduce((s, tx) => s + normalizeAbsAmount(tx.amount), 0);
    return {
      totalCashBank: cash,
      totalInvestmentsVal: inv,
      totalEmergencyVal: em,
      shortTermDueDebt: dueDebt,
      monthlyIncomeVal: inc,
    };
  }, [accounts, investments, emergencyTransactions, transactions]);

  const grossHarta = totalCashBank + totalInvestmentsVal + totalEmergencyVal;
  // Fiqh / BAZNAS RI: Harta wajib zakat dikurangi utang jangka pendek jatuh tempo (tagihan CC / PayLater)
  const realHarta = Math.max(0, grossHarta - shortTermDueDebt);
  const effectiveHarta = customHarta !== null ? customHarta : realHarta;
  const nisabMal = Math.max(0, goldPrice) * 85;
  const isMalEligible = nisabMal > 0 && effectiveHarta >= nisabMal;
  const zakatMalAmount = isMalEligible ? Math.round(effectiveHarta * 0.025) : 0;

  // Standar Nisab Zakat Profesi:
  // 1) BAZNAS RI (SK Ketua BAZNAS): 85 gram emas per tahun => (85 * harga emas) / 12 per bulan
  // 2) Qiyas Pertanian (MUI): 522 kg beras (setara 653 kg gabah) per terima/bulan (TIDAK dibagi 12)
  const currentIncome = customIncome !== null ? customIncome : monthlyIncomeVal;
  const monthlyNisabProfesi =
    profesiNisabBasis === 'baznas_gold'
      ? Math.round((Math.max(0, goldPrice) * 85) / 12)
      : Math.round(Math.max(0, ricePrice) * 522);
  const isProfesiEligible = monthlyNisabProfesi > 0 && currentIncome >= monthlyNisabProfesi;
  const zakatProfesiAmount = isProfesiEligible ? Math.round(currentIncome * 0.025) : 0;

  return (
    <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-emerald-50 text-emerald-700 rounded-xl shrink-0">
            <Coins className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-black text-slate-800 text-sm uppercase tracking-wider">
              Kalkulator Zakat Mal &amp; Profesi
            </h3>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Hitung potensi zakat wajib 2,5% berdasarkan total aset likuid, investasi, dan penghasilan yang memenuhi nisab.
            </p>
          </div>
        </div>

        <div className="flex bg-slate-100 p-1 rounded-xl self-start sm:self-center shrink-0">
          <button
            type="button"
            onClick={() => setZakatTab('mal')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all duration-150 cursor-pointer ${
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
            className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all duration-150 cursor-pointer ${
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
                <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                  Informasi Harta Terhitung (Aplikasi)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 bg-white rounded-lg border border-slate-200">
                    <span className="text-slate-600 block font-semibold text-xs">Kas &amp; Tabungan</span>
                    <strong className="text-slate-800 font-mono tabular-nums mt-1 block font-bold">
                      {formatterIDR.format(totalCashBank)}
                    </strong>
                  </div>
                  <div className="p-3 bg-white rounded-lg border border-slate-200">
                    <span className="text-slate-600 block font-semibold text-xs">Portofolio Investasi</span>
                    <strong className="text-slate-800 font-mono tabular-nums mt-1 block font-bold">
                      {formatterIDR.format(totalInvestmentsVal)}
                    </strong>
                  </div>
                  <div className="p-3 bg-white rounded-lg border border-slate-200">
                    <span className="text-slate-600 block font-semibold text-xs">Dana Darurat</span>
                    <strong className="text-slate-800 font-mono tabular-nums mt-1 block font-bold">
                      {formatterIDR.format(totalEmergencyVal)}
                    </strong>
                  </div>
                </div>
                <div className="pt-1.5 space-y-1">
                  {shortTermDueDebt > 0 && (
                    <div className="flex items-center justify-between text-xs text-rose-600 font-bold">
                      <span>Dikurangi Utang Jatuh Tempo (CC/PayLater):</span>
                      <span className="font-mono font-black">-{formatterIDR.format(shortTermDueDebt)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-xs text-slate-500 font-bold uppercase tracking-wider">
                    <span>Harta Bersih Wajib Zakat (Net):</span>
                    <span className="text-slate-800 font-mono font-black">{formatterIDR.format(realHarta)}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="nw-zakatcalculatorcard-text-xs-font-black-text-slat" className="text-xs font-black text-slate-700 uppercase tracking-wider flex justify-between items-center">
                  <span>Total Harta yang Dihitung (IDR)</span>
                  <button
                    type="button"
                    onClick={() => setCustomHarta(null)}
                    disabled={customHarta === null}
                    className="text-xs text-blue-600 hover:text-blue-800 disabled:text-slate-400 font-bold uppercase tracking-wider transition cursor-pointer"
                  >
                    Gunakan Saldo Riil
                  </button>
                </label>
                <input id="nw-zakatcalculatorcard-text-xs-font-black-text-slat"
                  type="number"
                  value={effectiveHarta}
                  onChange={(e) => setCustomHarta(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-50 border border-slate-200 focus:border-emerald-500 focus:bg-white rounded-xl px-4 py-2.5 text-xs font-mono font-black text-slate-800 outline-hidden transition"
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="nw-zakatcalculatorcard-text-xs-font-black-text-slat-2" className="text-xs font-black text-slate-700 uppercase tracking-wider flex justify-between items-center">
                  <span>Harga Emas Saat Ini (IDR / Gram)</span>
                  <span className="text-xs text-slate-500 font-mono font-semibold">Batas Nisab: 85 Gram Emas</span>
                </label>
                <input id="nw-zakatcalculatorcard-text-xs-font-black-text-slat-2"
                  type="number"
                  value={goldPrice}
                  onChange={(e) => {
                    goldPriceManuallyEditedRef.current = true;
                    setGoldPrice(parseFloat(e.target.value) || 0);
                  }}
                  className="w-full bg-slate-50 border border-slate-200 focus:border-emerald-500 focus:bg-white rounded-xl px-4 py-2.5 text-xs font-mono font-black text-slate-800 outline-hidden transition"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200/80 space-y-3">
                <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                  Informasi Penghasilan (Zakat Profesi)
                </h4>
                <div className="p-3.5 bg-white rounded-lg border border-slate-200 flex items-center justify-between text-xs">
                  <div>
                    <span className="text-slate-600 block font-semibold text-xs uppercase tracking-wider">
                      Pendapatan Terdeteksi (Bulan Ini)
                    </span>
                    <strong className="text-slate-800 font-mono tabular-nums text-xs block mt-0.5 font-bold">
                      {formatterIDR.format(monthlyIncomeVal)}
                    </strong>
                  </div>
                  <div className="text-right">
                    <span className="text-xs text-slate-600 font-semibold block">NISAB BULANAN</span>
                    <strong className="text-emerald-700 font-mono tabular-nums font-bold block text-xs">
                      {formatterIDR.format(monthlyNisabProfesi)}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="nw-zakatcalculatorcard-text-xs-font-black-text-slat-3" className="text-xs font-black text-slate-700 uppercase tracking-wider flex justify-between items-center">
                  <span>Penghasilan Bulanan (IDR)</span>
                  <button
                    type="button"
                    onClick={() => setCustomIncome(null)}
                    disabled={customIncome === null}
                    className="text-xs text-blue-600 hover:text-blue-800 disabled:text-slate-400 font-bold uppercase tracking-wider transition cursor-pointer"
                  >
                    Gunakan Nominal Riil
                  </button>
                </label>
                <input id="nw-zakatcalculatorcard-text-xs-font-black-text-slat-3"
                  type="number"
                  value={currentIncome}
                  onChange={(e) => setCustomIncome(parseFloat(e.target.value) || 0)}
                  className="w-full bg-slate-50 border border-slate-200 focus:border-emerald-500 focus:bg-white rounded-xl px-4 py-2.5 text-xs font-mono font-black text-slate-800 outline-hidden transition"
                />
              </div>

              <div className="space-y-2">
                <span className="text-xs font-black text-slate-700 uppercase tracking-wider block">
                  Acuan Nisab Zakat Profesi
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setProfesiNisabBasis('baznas_gold')}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      profesiNisabBasis === 'baznas_gold'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-white'
                    }`}
                  >
                    BAZNAS RI (85g Emas / 12)
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfesiNisabBasis('rice_522')}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      profesiNisabBasis === 'rice_522'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-white'
                    }`}
                  >
                    Qiyas Beras (522 Kg / Bulan)
                  </button>
                </div>
              </div>

              {profesiNisabBasis === 'baznas_gold' ? (
                <div className="space-y-2">
                  <label htmlFor="nw-zakatcalculatorcard-text-xs-font-black-text-slat-4" className="text-xs font-black text-slate-700 uppercase tracking-wider flex justify-between items-center">
                    <span>Harga Emas Acuan BAZNAS (IDR / Gram)</span>
                    <span className="text-xs text-slate-500 font-mono font-semibold">85g Emas / 12 Bln</span>
                  </label>
                  <input id="nw-zakatcalculatorcard-text-xs-font-black-text-slat-4"
                    type="number"
                    value={goldPrice}
                    onChange={(e) => {
                    goldPriceManuallyEditedRef.current = true;
                    setGoldPrice(parseFloat(e.target.value) || 0);
                  }}
                    className="w-full bg-slate-50 border border-slate-200 focus:border-emerald-500 focus:bg-white rounded-xl px-4 py-2.5 text-xs font-mono font-black text-slate-800 outline-hidden transition"
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <label htmlFor="nw-zakatcalculatorcard-text-xs-font-black-text-slat-5" className="text-xs font-black text-slate-700 uppercase tracking-wider flex justify-between items-center">
                    <span>Harga Beras Saat Ini (IDR / Kg)</span>
                    <span className="text-xs text-slate-500 font-mono font-semibold">Batas Nisab: 522 Kg Beras / Bln</span>
                  </label>
                  <input id="nw-zakatcalculatorcard-text-xs-font-black-text-slat-5"
                    type="number"
                    value={ricePrice}
                    onChange={(e) => setRicePrice(parseFloat(e.target.value) || 0)}
                    className="w-full bg-slate-50 border border-slate-200 focus:border-emerald-500 focus:bg-white rounded-xl px-4 py-2.5 text-xs font-mono font-black text-slate-800 outline-hidden transition"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 flex flex-col justify-between">
          {zakatTab === 'mal' ? (
            <div className="p-5 rounded-xl bg-emerald-50/60 border border-emerald-200 flex-1 flex flex-col justify-between space-y-4">
              <div className="space-y-3.5">
                <div className="flex justify-between items-center">
                  <span className="text-xs bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-md font-bold uppercase tracking-wider">
                    Zakat Mal (Harta)
                  </span>
                  <span className="text-xs text-slate-600 font-semibold uppercase">Kadar: 2,5%</span>
                </div>
                <div className="space-y-1">
                  <span className="text-xs text-slate-600 font-semibold block uppercase tracking-wider">
                    Syarat Batas Nisab Mal
                  </span>
                  <span className="text-xs text-slate-900 font-mono tabular-nums font-bold block">
                    {formatterIDR.format(nisabMal)}{' '}
                    <span className="text-xs font-semibold text-slate-600 uppercase font-sans">(85g Emas)</span>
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
                  <p className={`text-xs font-semibold leading-relaxed ${isMalEligible ? 'text-emerald-800' : 'text-slate-600'}`}>
                    {isMalEligible
                      ? 'Aset telah melampaui nisab 85g emas. Jika telah mencapai haul 1 tahun, wajib Zakat Mal 2,5%.'
                      : 'Aset belum mencapai batas nisab 85g emas.'}
                  </p>
                </div>
              </div>
              <div className="pt-4 border-t border-emerald-200/60">
                <span className="text-xs text-slate-600 font-semibold uppercase tracking-wider block">
                  Potensi Zakat Mal Wajib
                </span>
                <span className="text-xl font-black text-emerald-700 font-mono tabular-nums mt-1 block">
                  {formatterIDR.format(zakatMalAmount)}
                </span>
              </div>
            </div>
          ) : (
            <div className="p-5 rounded-xl bg-emerald-50/60 border border-emerald-200 flex-1 flex flex-col justify-between space-y-4">
              <div className="space-y-3.5">
                <div className="flex justify-between items-center">
                  <span className="text-xs bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-md font-bold uppercase tracking-wider">
                    Zakat Profesi (Bulanan)
                  </span>
                  <span className="text-xs text-slate-600 font-semibold uppercase">Kadar: 2,5%</span>
                </div>
                <div className="space-y-1">
                  <span className="text-xs text-slate-600 font-semibold block uppercase tracking-wider">
                    Syarat Batas Nisab Bulanan
                  </span>
                  <span className="text-xs text-slate-900 font-mono tabular-nums font-bold block">
                    {formatterIDR.format(monthlyNisabProfesi)}{' '}
                    <span className="text-xs font-semibold text-slate-600 uppercase font-sans">
                      {profesiNisabBasis === 'baznas_gold' ? '(85g Emas / 12 Bln)' : '(522 Kg Beras / Bln)'}
                    </span>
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
                  <p className={`text-xs font-semibold leading-relaxed ${isProfesiEligible ? 'text-emerald-800' : 'text-slate-600'}`}>
                    {isProfesiEligible
                      ? 'Penghasilan bulanan telah melebihi nisab bulanan (2,5% Zakat Profesi).'
                      : profesiNisabBasis === 'baznas_gold'
                        ? 'Penghasilan bulanan masih di bawah nisab BAZNAS (85g emas / 12).'
                        : 'Penghasilan bulanan masih di bawah nisab 522 kg beras.'}
                  </p>
                </div>
              </div>
              <div className="pt-4 border-t border-emerald-200/60">
                <span className="text-xs text-slate-600 font-semibold uppercase tracking-wider block">
                  Potensi Zakat Profesi Wajib
                </span>
                <span className="text-xl font-black text-emerald-700 font-mono tabular-nums mt-1 block">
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
