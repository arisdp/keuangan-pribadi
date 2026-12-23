import React, { useState, useMemo } from 'react';
import { Transaction } from '../../types';
import { isOperatingIncome, normalizeAbsAmount, parseLocalDate } from '../../utils/accountingEngine';
import { formatterIDR } from '../../utils/formatters';
import { DEFAULT_TAX_CONFIG, MasterTaxConfig } from '../../utils/masterReferenceCatalog';
import { CalculatorIcon, FileText, Info } from 'lucide-react';

interface TaxCalculatorCardProps {
  transactions: Transaction[];
  taxConfig?: MasterTaxConfig;
  className?: string;
}

export type TaxProfileType = 'karyawan' | 'umkm' | 'freelance';

export interface PTKPOption {
  code: string;
  label: string;
  value: number;
}

export const PTKP_LIST: PTKPOption[] = DEFAULT_TAX_CONFIG.ptkpList;

export const TaxCalculatorCard: React.FC<TaxCalculatorCardProps> = ({
  transactions,
  taxConfig = DEFAULT_TAX_CONFIG,
  className = '',
}) => {
  const effectiveTaxConfig = taxConfig || DEFAULT_TAX_CONFIG;
  const effectivePtkpList = useMemo(
    () =>
      effectiveTaxConfig.ptkpList && effectiveTaxConfig.ptkpList.length > 0
        ? effectiveTaxConfig.ptkpList
        : DEFAULT_TAX_CONFIG.ptkpList,
    [effectiveTaxConfig.ptkpList]
  );
  const effectiveBrackets = useMemo(
    () =>
      effectiveTaxConfig.progressiveBrackets && effectiveTaxConfig.progressiveBrackets.length > 0
        ? effectiveTaxConfig.progressiveBrackets
        : DEFAULT_TAX_CONFIG.progressiveBrackets,
    [effectiveTaxConfig.progressiveBrackets]
  );

  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [taxProfile, setTaxProfile] = useState<TaxProfileType>('karyawan');
  const [ptkpCode, setPtkpCode] = useState<string>(effectivePtkpList[0]?.code || 'TK/0');
  const [manualGrossIncomeOverride, setManualGrossIncomeOverride] = useState<string>('');
  const [additionalDeductions] = useState<string>('0');

  // Available income years from transactions
  const availableYears = useMemo(() => {
    const years = new Set<number>([currentYear]);
    transactions.forEach((tx) => {
      if (tx.date) {
        const y = parseLocalDate(tx.date)?.getFullYear();
        if (y !== undefined && !isNaN(y)) years.add(y);
      }
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [transactions, currentYear]);

  // Detect Final-Tax / Tax-Exempt Indonesian personal investment income so it is NOT double-taxed under PPh 21 progressive brackets
  const isFinalOrExemptInvestmentIncome = (t: Transaction): boolean => {
    if (t.investmentTaxTreatment === 'progressive') return false;
    if (t.investmentTaxTreatment === 'final' || t.investmentTaxTreatment === 'exempt') return true;
    if (t.linkedInvestmentId && t.type === 'income') return true;
    if (t.coaCreditCode === '4300' || t.coaCreditCode === '4320') return true;
    const cat = (t.category || '').toLowerCase();
    return (
      cat.includes('dividen') ||
      cat.includes('hasil investasi') ||
      cat.includes('kupon') ||
      cat.includes('bunga deposito') ||
      cat.includes('bunga bank') ||
      cat.includes('bunga tabungan') ||
      cat.includes('penjualan investasi') ||
      cat.includes('reksadana') ||
      cat.includes('obligasi') ||
      cat.includes('sbn')
    );
  };

  // Total recorded operating income for the selected year (excluding Final/Exempt Investment Yields from progressive PPh 21)
  const { recordedAnnualIncome, excludedInvestmentIncome, excludedInvestmentCount } = useMemo(() => {
    let progressiveTotal = 0;
    let finalInvTotal = 0;
    let finalInvCount = 0;
    transactions.forEach((t) => {
      if (!t.date) return;
      const y = parseLocalDate(t.date)?.getFullYear();
      if (y !== selectedYear) return;
      const amt = normalizeAbsAmount(t.amount);
      // Realized investment disposal gains (stock, gold, or mutual fund sales)
      if (
        (t.linkedInvestmentAction === 'sell' || (t.category || '').toLowerCase().includes('penjualan investasi')) &&
        t.investmentCostBasis !== undefined
      ) {
        const grossProceeds = amt + normalizeAbsAmount(t.investmentFeeOrTax);
        const realizedGain = Math.max(0, grossProceeds - normalizeAbsAmount(t.investmentCostBasis));
        if (realizedGain > 0) {
          if (t.investmentTaxTreatment === 'progressive') {
            progressiveTotal += realizedGain;
          } else {
            finalInvTotal += realizedGain;
            finalInvCount += 1;
          }
        }
        return;
      }
      if (!isOperatingIncome(t)) return;
      if (isFinalOrExemptInvestmentIncome(t)) {
        finalInvTotal += amt;
        finalInvCount += 1;
      } else {
        progressiveTotal += amt;
      }
    });
    return {
      recordedAnnualIncome: progressiveTotal,
      excludedInvestmentIncome: finalInvTotal,
      excludedInvestmentCount: finalInvCount,
    };
  }, [transactions, selectedYear]);

  // Actual Gross Annual Income used in calculation
  const grossAnnualIncome = useMemo(() => {
    if (manualGrossIncomeOverride !== '' && !isNaN(parseFloat(manualGrossIncomeOverride))) {
      return Math.max(0, parseFloat(manualGrossIncomeOverride));
    }
    return recordedAnnualIncome;
  }, [recordedAnnualIncome, manualGrossIncomeOverride]);

  const ptkpValue = useMemo(() => {
    const found = effectivePtkpList.find((p) => p.code === ptkpCode);
    return found ? found.value : effectivePtkpList[0]?.value ?? 54000000;
  }, [ptkpCode, effectivePtkpList]);

  const extraDeductionValue = useMemo(() => {
    const val = parseFloat(additionalDeductions);
    return isNaN(val) ? 0 : Math.max(0, val);
  }, [additionalDeductions]);

  // Tax Calculations driven dynamically by Master Tax Config (PostgreSQL)
  const taxCalculation = useMemo(() => {
    let jabatanDeduction = 0;
    let netAnnualIncome = 0;
    let pkp = 0;
    let totalTaxAnnual = 0;
    const layerBreakdown: { label: string; rate: string; taxableAmount: number; taxAmount: number }[] = [];

    const applyProgressiveBrackets = (taxablePkp: number) => {
      let remainingPKP = Math.max(0, taxablePkp);
      let prevMax = 0;
      for (const bracket of effectiveBrackets) {
        if (remainingPKP <= 0) break;
        const layerCap =
          bracket.upTo === null || bracket.upTo === undefined
            ? Infinity
            : Math.max(0, bracket.upTo - prevMax);
        const amountInLayer = layerCap === Infinity ? remainingPKP : Math.min(remainingPKP, layerCap);
        const tax = amountInLayer * (bracket.ratePct / 100);
        layerBreakdown.push({
          label: bracket.label,
          rate: `${bracket.ratePct}%`,
          taxableAmount: amountInLayer,
          taxAmount: tax,
        });
        totalTaxAnnual += tax;
        remainingPKP -= amountInLayer;
        if (bracket.upTo !== null && bracket.upTo !== undefined) {
          prevMax = bracket.upTo;
        }
      }
    };

    if (taxProfile === 'karyawan') {
      const jabatanRate = Math.max(0, effectiveTaxConfig.jabatanRatePct) / 100;
      const jabatanMax = Math.max(0, effectiveTaxConfig.jabatanMaxAnnual);
      jabatanDeduction = Math.min(grossAnnualIncome * jabatanRate, jabatanMax);
      netAnnualIncome = Math.max(0, grossAnnualIncome - jabatanDeduction - extraDeductionValue);
      // Pasal 17 ayat (4) UU PPh: PKP dibulatkan ke bawah dalam ribuan rupiah penuh
      pkp = Math.floor(Math.max(0, netAnnualIncome - ptkpValue) / 1000) * 1000;
      applyProgressiveBrackets(pkp);
    } else if (taxProfile === 'umkm') {
      const taxExemptThreshold = Math.max(0, effectiveTaxConfig.umkmNonTaxableThreshold);
      const umkmRatePct = Math.max(0, effectiveTaxConfig.umkmFinalRatePct);
      const taxableTurnover = Math.max(0, grossAnnualIncome - taxExemptThreshold);
      totalTaxAnnual = taxableTurnover * (umkmRatePct / 100);

      jabatanDeduction = 0;
      netAnnualIncome = grossAnnualIncome;
      pkp = taxableTurnover;

      layerBreakdown.push({
        label: `Omzet s.d. ${formatterIDR.format(taxExemptThreshold)}`,
        rate: '0% (Bebas Pajak)',
        taxableAmount: Math.min(grossAnnualIncome, taxExemptThreshold),
        taxAmount: 0,
      });

      if (taxableTurnover > 0) {
        layerBreakdown.push({
          label: `Omzet > ${formatterIDR.format(taxExemptThreshold)}`,
          rate: `${umkmRatePct}% PPh Final`,
          taxableAmount: taxableTurnover,
          taxAmount: totalTaxAnnual,
        });
      }
    } else if (taxProfile === 'freelance') {
      const normaRate = Math.min(1, Math.max(0, effectiveTaxConfig.freelanceNormPct / 100));
      netAnnualIncome = Math.max(0, grossAnnualIncome * normaRate - extraDeductionValue);
      // Pasal 17 ayat (4) UU PPh: PKP dibulatkan ke bawah dalam ribuan rupiah penuh
      pkp = Math.floor(Math.max(0, netAnnualIncome - ptkpValue) / 1000) * 1000;
      jabatanDeduction = grossAnnualIncome * (1 - normaRate);
      applyProgressiveBrackets(pkp);
    }

    const effectiveTaxRate = grossAnnualIncome > 0 ? (totalTaxAnnual / grossAnnualIncome) * 100 : 0;
    const monthlyTaxEstimate = totalTaxAnnual / 12;
    const exceeds48BillionCeiling =
      (taxProfile === 'umkm' || taxProfile === 'freelance') && grossAnnualIncome > 4_800_000_000;

    return {
      jabatanDeduction,
      netAnnualIncome,
      pkp,
      totalTaxAnnual,
      monthlyTaxEstimate,
      effectiveTaxRate,
      layerBreakdown,
      exceeds48BillionCeiling,
    };
  }, [grossAnnualIncome, taxProfile, ptkpValue, extraDeductionValue, effectiveTaxConfig, effectiveBrackets]);

  return (
    <div className={`bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-6 ${className}`}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl border border-blue-100">
            <CalculatorIcon className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-extrabold text-slate-800 text-sm sm:text-base uppercase tracking-wide">
                Kalkulator Estimasi Pajak Tahunan (PPh 21 / PPh OP)
              </h3>
              <span className="px-2 py-0.5 bg-blue-100 text-blue-800 rounded-md font-bold text-xs uppercase">
                {effectiveTaxConfig.taxYearLabel}
              </span>
            </div>
            <p className="text-xs text-slate-600 font-medium">
              Simulasi otomatis besaran PPh Pasal 21 & PPh Final berdasarkan histori pemasukan pencatatan Anda.
            </p>
          </div>
        </div>

        {/* Year Selector */}
        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="nw-taxcalculatorcard-text-xs-font-bold-text-slate" className="text-xs font-bold text-slate-500 uppercase">Tahun Pajak:</label>
          <select id="nw-taxcalculatorcard-text-xs-font-bold-text-slate"
            value={selectedYear}
            onChange={(e) => setSelectedYear(parseInt(e.target.value))}
            className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                Tahun {yr}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Input Configuration Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* 1. Profile Wajib Pajak */}
        <div className="space-y-1.5">
          <label htmlFor="nw-taxcalculatorcard-block-text-xs-font-extrabold" className="block text-xs font-extrabold text-slate-600 uppercase tracking-wider">
            1. Profil Wajib Pajak
          </label>
          <select id="nw-taxcalculatorcard-block-text-xs-font-extrabold"
            value={taxProfile}
            onChange={(e) => setTaxProfile(e.target.value as TaxProfileType)}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="karyawan">Karyawan / Pegawai Swasta (PPh 21 Tarif Progresif)</option>
            <option value="umkm">UMKM / Usaha Sendiri (PPh Final PP 55 {effectiveTaxConfig.umkmFinalRatePct}%)</option>
            <option value="freelance">Pekerja Bebas / Freelance (NPPN Norma {effectiveTaxConfig.freelanceNormPct}%)</option>
          </select>
          <p className="text-xs text-slate-500">
            {taxProfile === 'karyawan' &&
              `Biaya jabatan ${effectiveTaxConfig.jabatanRatePct}% (maks ${formatterIDR.format(effectiveTaxConfig.jabatanMaxAnnual)}/th) & PTKP dari Master Referensi.`}
            {taxProfile === 'umkm' &&
              `Omzet s.d. ${formatterIDR.format(effectiveTaxConfig.umkmNonTaxableThreshold)} BEBAS pajak, sisanya ${effectiveTaxConfig.umkmFinalRatePct}% PPh Final.`}
            {taxProfile === 'freelance' &&
              `Norma penghitungan ${effectiveTaxConfig.freelanceNormPct}% bruto sebelum dikurangi PTKP.`}
          </p>
        </div>

        {/* 2. Total Pendapatan Bruto Tahunan */}
        <div className="space-y-1.5">
          <div className="flex justify-between items-center">
            <label className="block text-xs font-extrabold text-slate-600 uppercase tracking-wider">
              2. Total Pendapatan Bruto ({selectedYear})
            </label>
            {manualGrossIncomeOverride !== '' && (
              <button
                type="button"
                onClick={() => setManualGrossIncomeOverride('')}
                className="text-xs font-bold text-blue-600 hover:underline"
              >
                Reset ke Otomatis
              </button>
            )}
          </div>
          <div className="relative">
            <span className="absolute left-3 top-2 text-xs font-bold text-slate-600">Rp</span>
            <input
              type="number"
              value={manualGrossIncomeOverride !== '' ? manualGrossIncomeOverride : recordedAnnualIncome}
              onChange={(e) => setManualGrossIncomeOverride(e.target.value)}
              placeholder="0"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
            />
          </div>
          <p className="text-xs text-emerald-700 font-medium">
            Terdeteksi otomatis dari gaji/usaha (objek PPh 21/UMKM): <span className="font-bold">{formatterIDR.format(recordedAnnualIncome)}</span>
          </p>
        </div>

        {/* 3. Status PTKP */}
        <div className="space-y-1.5">
          <label htmlFor="nw-taxcalculatorcard-block-text-xs-font-extrabold-2" className="block text-xs font-extrabold text-slate-600 uppercase tracking-wider">
            3. Status PTKP (Batas Bebas Pajak)
          </label>
          <select id="nw-taxcalculatorcard-block-text-xs-font-extrabold-2"
            value={ptkpCode}
            disabled={taxProfile === 'umkm'}
            onChange={(e) => setPtkpCode(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
          >
            {effectivePtkpList.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.label}
              </option>
            ))}
          </select>
          <p className="text-xs text-slate-500">
            {taxProfile === 'umkm'
              ? `Status PTKP digantikan ambang omzet ${formatterIDR.format(effectiveTaxConfig.umkmNonTaxableThreshold)} PP 55/2022.`
              : `Nilai PTKP: ${formatterIDR.format(ptkpValue)} / tahun`}
          </p>
        </div>
      </div>

      {/* Primary Result Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Card 1: Estimasi Pajak Tahunan */}
        <div className="p-4 bg-slate-900 text-white rounded-xl space-y-1">
          <span className="text-xs uppercase tracking-wider font-bold text-slate-300">
            Estimasi Pajak Tahunan (Terutang)
          </span>
          <p className="text-xl font-black font-mono tabular-nums text-emerald-400">
            {formatterIDR.format(taxCalculation.totalTaxAnnual)}
          </p>
          <p className="text-xs text-slate-300 font-medium">
            Tarif Efektif: <span className="font-bold text-white">{taxCalculation.effectiveTaxRate.toFixed(2)}%</span>
          </p>
        </div>

        {/* Card 2: Potongan Bulanan */}
        <div className="p-4 bg-blue-50 border border-blue-100 rounded-xl space-y-1">
          <span className="text-xs uppercase tracking-wider font-bold text-blue-700">
            Estimasi Setoran / Potongan Bulanan
          </span>
          <p className="text-xl font-black font-mono tabular-nums text-blue-900">
            {formatterIDR.format(taxCalculation.monthlyTaxEstimate)}
          </p>
          <p className="text-xs text-blue-700 font-medium">
            Rata-rata kewajiban per bulan
          </p>
        </div>

        {/* Card 3: Penghasilan Kena Pajak (PKP) */}
        <div className="p-4 bg-amber-50/70 border border-amber-100 rounded-xl space-y-1">
          <span className="text-xs uppercase tracking-wider font-bold text-amber-800">
            Penghasilan Kena Pajak (PKP)
          </span>
          <p className="text-xl font-black font-mono tabular-nums text-amber-900">
            {formatterIDR.format(taxCalculation.pkp)}
          </p>
          <p className="text-xs text-amber-700 font-medium">
            Dasar pengenaan tarif progresif
          </p>
        </div>

        {/* Card 4: Pengurangan / PTKP */}
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
          <span className="text-xs uppercase tracking-wider font-bold text-slate-600">
            {taxProfile === 'umkm' ? 'Ambang Bebas Pajak' : 'Total Pengurangan (PTKP + Jabatan)'}
          </span>
          <p className="text-xl font-black font-mono tabular-nums text-slate-800">
            {taxProfile === 'umkm'
              ? formatterIDR.format(effectiveTaxConfig.umkmNonTaxableThreshold)
              : formatterIDR.format(ptkpValue + taxCalculation.jabatanDeduction + extraDeductionValue)}
          </p>
          <p className="text-xs text-slate-600 font-medium">
            Penghasilan bebas potongan pajak
          </p>
        </div>
      </div>

      {/* Pemisahan Penghasilan Investasi PPh Final / Non-Objek PPh 21 (Khusus WP OP Indonesia) */}
      <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-blue-900">
            <Info className="h-4 w-4 text-blue-700 shrink-0" />
            <span>Penghasilan Investasi &amp; PPh Final {selectedYear} (Dipisahkan dari PPh 21 Progresif)</span>
          </div>
          <span className="font-mono tabular-nums font-bold text-blue-800 bg-white px-2.5 py-0.5 rounded-lg border border-blue-200">
            {formatterIDR.format(excludedInvestmentIncome)} ({excludedInvestmentCount} transaksi)
          </span>
        </div>
        <p className="text-xs text-blue-900 leading-relaxed">
          Agar estimasi PPh 21 tidak terhitung ganda, hasil investasi telah dikeluarkan dari basis tarif progresif di atas. Acuan tarif WP Orang Pribadi Indonesia: <strong>Jual Saham BEI</strong> 0,1% PPh Final bruto (dipotong sekuritas), <strong>Kupon SBN/Obligasi</strong> 10% PPh Final, <strong>Bunga Deposito/Tabungan</strong> 20% PPh Final, <strong>Reksadana</strong> bukan objek PPh, dan <strong>Dividen Saham DN</strong> 0% bebas pajak jika diinvestasikan kembali di Indonesia ≥ 3 tahun (UU HPP / PMK-18/2021).
        </p>
      </div>

      {taxCalculation.exceeds48BillionCeiling && (
        <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-950 flex items-start gap-2.5">
          <Info className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Peringatan Batas Omzet Rp 4,8 Miliar/Tahun:</strong> Skema{' '}
            {taxProfile === 'umkm' ? 'PPh Final UMKM (PP 55)' : 'Norma Penghitungan (NPPN)'} hanya berlaku untuk peredaran bruto sampai dengan Rp 4,8 Miliar per tahun pajak. Di atas batas tersebut, Wajib Pajak Orang Pribadi wajib menyelenggarakan pembukuan penuh dan menghitung PPh dengan tarif progresif Pasal 17.
          </p>
        </div>
      )}

      {/* Detailed Layer Breakdown Table */}
      <div className="space-y-3 bg-slate-50/70 p-4 rounded-xl border border-slate-200">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-slate-600" />
            <h4 className="text-xs font-extrabold uppercase text-slate-800 tracking-wider">
              Rincian Perhitungan Lapisan Tarif (UU HPP / PP 55)
            </h4>
          </div>
          <span className="text-xs font-bold text-slate-500">
            Metode:{' '}
            {taxProfile === 'karyawan'
              ? 'PPh 21 Progresif'
              : taxProfile === 'umkm'
              ? `PPh Final ${effectiveTaxConfig.umkmFinalRatePct}%`
              : `NPPN Norma ${effectiveTaxConfig.freelanceNormPct}%`}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600 uppercase text-xs font-bold">
                <th className="py-2 px-3">Lapisan Penghasilan</th>
                <th className="py-2 px-3 text-center">Tarif Pajak</th>
                <th className="py-2 px-3 text-right">Nominal Kena Pajak</th>
                <th className="py-2 px-3 text-right">Estimasi Pajak Terutang</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 font-medium">
              {taxCalculation.layerBreakdown.map((layer, idx) => (
                <tr key={idx} className="hover:bg-slate-100/60 transition">
                  <td className="py-2.5 px-3 font-bold text-slate-800">{layer.label}</td>
                  <td className="py-2.5 px-3 text-center font-bold text-blue-700">{layer.rate}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                    {formatterIDR.format(layer.taxableAmount)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                    {formatterIDR.format(layer.taxAmount)}
                  </td>
                </tr>
              ))}
              <tr className="bg-white font-bold text-slate-900 border-t-2 border-slate-300">
                <td className="py-2.5 px-3 uppercase text-xs" colSpan={2}>
                  Total Kewajiban Pajak Tahunan
                </td>
                <td className="py-2.5 px-3 text-right font-mono text-slate-500">
                  {formatterIDR.format(taxProfile === 'umkm' ? grossAnnualIncome : taxCalculation.pkp)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-black text-emerald-700 text-sm">
                  {formatterIDR.format(taxCalculation.totalTaxAnnual)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Tax planning tips */}
        <div className="mt-3 p-3 bg-blue-50/80 border border-blue-200 rounded-xl text-xs text-blue-900 space-y-1">
          <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-blue-800 text-xs">
            <Info className="h-3.5 w-3.5 text-blue-600 shrink-0" />
            Catatan Penting Pelaporan SPT Tahunan:
          </div>
          <p className="leading-relaxed text-blue-900/90 font-medium">
            Batas akhir pelaporan SPT Tahunan PPh Orang Pribadi adalah <span className="font-extrabold">31 Maret</span> setiap tahunnya. Pastikan menyimpan bukti potong (Form 1721-A1 untuk karyawan atau rekapitulasi penghasilan bruto untuk pekerja bebas/usaha perorangan) untuk melengkapi pelaporan secara online melalui situs DJP Online.
          </p>
        </div>
      </div>
    </div>
  );
};
