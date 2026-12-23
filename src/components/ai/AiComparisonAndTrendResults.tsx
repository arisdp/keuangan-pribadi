import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  PiggyBank,
  Scale,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { AIMonthlyComparisonResult } from '../../types';

export interface AiThreeMonthTrendResult {
  currentMonthName: string;
  threeMonthsRangeName: string;
  totalCurrentExpense: number;
  totalThreeMonthAvg: number;
  totalDifference: number;
  percentageVsAvg: number;
  trendStatus: 'Meningkat' | 'Penghematan' | 'Stabil';
  overallTrendSummary: string;
  categoryAnalyses: Array<{
    category: string;
    currentMonthAmount: number;
    threeMonthAvgAmount: number;
    budgetLimit: number;
    budgetDiff: number;
    percentageVsAvg: number;
    status: 'Membengkak' | 'Hemat' | 'Sesuai Target';
    savingsRecommendation: string;
  }>;
  topSavingsRecommendations: Array<{
    title: string;
    category: string;
    potentialSavingsAmount: number;
    actionPlan: string;
  }>;
  generalTips: string[];
}

export interface AiAnomalyDetectionResult {
  status: string;
  analysisPeriod?: string;
  unusualTransactionsCount?: number;
  anomalies: Array<{
    category: string;
    currentMonthAmount: number;
    previousAverageAmount: number;
    increasePercentage: number;
    severity: 'high' | 'medium' | 'low';
    explanation: string;
    recommendation: string;
  }>;
  overallAssessment: string;
  aiAdvice: string;
}

export interface AiComparisonAndTrendResultsProps {
  aiSubTab: 'insights' | 'anomalies' | 'projections' | 'strategy';
  anomalyView: 'charts' | 'cleanup';
  compareResult: AIMonthlyComparisonResult | null;
  compareError: string | null;
  trendResult: AiThreeMonthTrendResult | null;
  trendError: string | null;
  anomalyResult: AiAnomalyDetectionResult | null;
  anomalyError: string | null;
  formatterIDR: Intl.NumberFormat;
}

export const AiComparisonAndTrendResults: React.FC<AiComparisonAndTrendResultsProps> = ({
  aiSubTab,
  anomalyView,
  compareResult,
  compareError,
  trendResult,
  trendError,
  anomalyResult,
  anomalyError,
  formatterIDR,
}) => {
  return (
    <>
      {aiSubTab === 'insights' && (
        <>
          {compareResult && (
            <div className="bg-white p-6 rounded-xl border border-blue-200 shadow-xs space-y-6 animate-fadeIn">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-blue-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-blue-50 text-blue-700 rounded-xl">
                    <Calendar className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-slate-800 text-base flex items-center gap-2 flex-wrap">
                      <span>
                        Komparasi Pengeluaran Bulanan: {compareResult.currentMonthName || 'Bulan Ini'}{' '}
                        vs {compareResult.previousMonthName || 'Bulan Lalu'}
                      </span>
                      {'isFallback' in compareResult &&
                      (compareResult as { isFallback?: boolean }).isFallback ? (
                        <span className="px-2.5 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold rounded-md">
                          Mode Estimasi Lokal (Non-AI)
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 bg-blue-50 text-blue-700 text-xs font-bold rounded-md">
                          Gemini AI Model
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-slate-500 font-medium">
                      Analisis perbandingan otomatis dari total transaksi pengeluaran bulan ini
                      dibanding bulan sebelumnya.
                    </p>
                  </div>
                </div>

                <div
                  className={`px-3 py-1.5 rounded-xl border text-xs font-black flex items-center gap-1.5 self-start sm:self-center ${
                    compareResult.trendStatus === 'Penghematan'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : compareResult.trendStatus === 'Meningkat'
                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                      : 'bg-blue-50 text-blue-800 border-blue-200'
                  }`}
                >
                  {compareResult.trendStatus === 'Penghematan' ? (
                    <ArrowDownRight className="h-4 w-4 text-emerald-700" />
                  ) : compareResult.trendStatus === 'Meningkat' ? (
                    <ArrowUpRight className="h-4 w-4 text-rose-600" />
                  ) : (
                    <Scale className="h-4 w-4 text-blue-600" />
                  )}
                  <span>Tren: {compareResult.trendStatus.toUpperCase()}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-xs font-semibold text-slate-600 block">
                    Total {compareResult.previousMonthName || 'Bulan Lalu'}
                  </span>
                  <span className="text-lg font-black text-slate-700 font-mono block">
                    {formatterIDR.format(compareResult.totalPreviousMonthExpense || 0)}
                  </span>
                </div>

                <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-200 space-y-1">
                  <span className="text-xs font-semibold text-blue-700 block">
                    Total {compareResult.currentMonthName || 'Bulan Ini'}
                  </span>
                  <span className="text-lg font-black text-blue-900 font-mono block">
                    {formatterIDR.format(compareResult.totalCurrentMonthExpense || 0)}
                  </span>
                </div>

                <div
                  className={`p-4 rounded-xl border space-y-1 ${
                    (compareResult.differenceAmount || 0) > 0
                      ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                      : (compareResult.differenceAmount || 0) < 0
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                      : 'bg-slate-50 border-slate-200 text-slate-800'
                  }`}
                >
                  <span className="text-xs font-semibold block opacity-80">
                    Selisih &amp; Perubahan (%)
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-black font-mono">
                      {formatterIDR.format(Math.abs(compareResult.differenceAmount || 0))}
                    </span>
                    <span
                      className={`text-xs font-black px-2 py-0.5 rounded-full ${
                        (compareResult.differenceAmount || 0) > 0
                          ? 'bg-rose-200/80 text-rose-900'
                          : (compareResult.differenceAmount || 0) < 0
                          ? 'bg-emerald-200/80 text-emerald-900'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {(compareResult.differenceAmount || 0) > 0 ? '+' : ''}
                      {compareResult.percentageChange?.toFixed(1) || 0}%
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700 font-medium leading-relaxed">
                <strong className="text-slate-900 block mb-1">
                  Evaluasi Komparasi Gemini AI:
                </strong>
                {compareResult.overallSummary}
              </div>

              {(compareResult.topIncreaseCategory || compareResult.topSavingsCategory) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {compareResult.topIncreaseCategory && (
                    <div className="p-4 rounded-xl bg-rose-50/50 border border-rose-200 space-y-2">
                      <div className="flex items-center gap-2 text-rose-800 font-black text-xs">
                        <TrendingUp className="h-4 w-4 text-rose-600" />
                        <span>Kenaikan Pengeluaran Terbesar</span>
                      </div>
                      <div className="flex justify-between items-baseline pt-1">
                        <strong className="text-slate-800 text-sm">
                          {compareResult.topIncreaseCategory.category}
                        </strong>
                        <span className="text-rose-700 font-mono font-bold text-xs">
                          +{formatterIDR.format(compareResult.topIncreaseCategory.increaseAmount)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed font-medium bg-white/80 p-2.5 rounded-lg border border-rose-100">
                        {compareResult.topIncreaseCategory.reason}
                      </p>
                    </div>
                  )}

                  {compareResult.topSavingsCategory && (
                    <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-2">
                      <div className="flex items-center gap-2 text-emerald-800 font-black text-xs">
                        <TrendingDown className="h-4 w-4 text-emerald-700" />
                        <span>Penghematan Terbesar</span>
                      </div>
                      <div className="flex justify-between items-baseline pt-1">
                        <strong className="text-slate-800 text-sm">
                          {compareResult.topSavingsCategory.category}
                        </strong>
                        <span className="text-emerald-700 font-mono font-bold text-xs">
                          -{formatterIDR.format(compareResult.topSavingsCategory.savingsAmount)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed font-medium bg-white/80 p-2.5 rounded-lg border border-emerald-100">
                        {compareResult.topSavingsCategory.reason}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {compareResult.categoryComparisons &&
                compareResult.categoryComparisons.length > 0 && (
                  <div className="space-y-3">
                    <h4 className="font-extrabold text-slate-800 text-xs">
                      Rincian Perbandingan Pengeluaran per Kategori:
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {compareResult.categoryComparisons.map((cat, idx) => {
                        const isUp = cat.trend === 'Naik' || cat.differenceAmount > 0;
                        const isDown = cat.trend === 'Turun' || cat.differenceAmount < 0;

                        return (
                          <div
                            key={idx}
                            className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 hover:bg-slate-100/50 transition"
                          >
                            <div className="flex justify-between items-center">
                              <strong className="text-slate-800 text-sm">{cat.category}</strong>
                              <span
                                className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                                  isUp
                                    ? 'bg-rose-100 text-rose-700'
                                    : isDown
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {isUp
                                  ? `+${cat.percentageChange?.toFixed(1) || 0}% (Naik)`
                                  : isDown
                                  ? `${cat.percentageChange?.toFixed(1) || 0}% (Hemat)`
                                  : 'Sama'}
                              </span>
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-xs font-bold pt-1 border-t border-slate-200">
                              <div>
                                <span className="text-xs text-slate-500 block">Bulan Lalu</span>
                                <span className="text-slate-600 font-mono">
                                  {formatterIDR.format(cat.previousMonthAmount)}
                                </span>
                              </div>
                              <div>
                                <span className="text-xs text-slate-500 block">Bulan Ini</span>
                                <span className="text-blue-900 font-mono">
                                  {formatterIDR.format(cat.currentMonthAmount)}
                                </span>
                              </div>
                              <div>
                                <span className="text-xs text-slate-500 block">Selisih</span>
                                <span
                                  className={`font-mono ${
                                    isUp
                                      ? 'text-rose-700'
                                      : isDown
                                      ? 'text-emerald-700'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  {isUp ? '+' : ''}
                                  {formatterIDR.format(cat.differenceAmount)}
                                </span>
                              </div>
                            </div>

                            {cat.insight && (
                              <p className="text-xs text-slate-600 leading-relaxed font-medium bg-white/80 p-2.5 rounded-lg border border-slate-200">
                                <strong>Insight Gemini AI:</strong> {cat.insight}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

              {compareResult.actionableRecommendations &&
                compareResult.actionableRecommendations.length > 0 && (
                  <div className="p-4 bg-blue-50 border border-blue-200 text-slate-900 rounded-xl text-xs leading-relaxed space-y-2">
                    <strong className="block font-bold text-blue-900 text-xs">
                      Rekomendasi Taktis AI untuk Bulan Depan:
                    </strong>
                    <ul className="list-disc list-inside space-y-1 font-medium">
                      {compareResult.actionableRecommendations.map((rec, idx) => (
                        <li key={idx}>{rec}</li>
                      ))}
                    </ul>
                  </div>
                )}
            </div>
          )}

          {compareError && (
            <div className="p-4 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl flex items-center gap-3 text-sm animate-fadeIn">
              <AlertTriangle className="h-5 w-5 text-rose-500 shrink-0" />
              <div>
                <p className="font-bold">Gagal Melakukan Komparasi Bulanan AI</p>
                <p className="text-xs text-rose-700">{compareError}</p>
              </div>
            </div>
          )}

          {trendResult && (
            <div className="bg-white p-6 rounded-xl border border-emerald-200 shadow-xs space-y-6 animate-fadeIn">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-emerald-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-emerald-100 text-emerald-700 rounded-xl">
                    <TrendingUp className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-slate-800 text-base flex items-center gap-2">
                      <span>
                        Analisis Tren 3 Bulan ({trendResult.currentMonthName || 'Bulan Ini'} vs
                        Rata-Rata {trendResult.threeMonthsRangeName || '3 Bulan Terakhir'})
                      </span>
                      <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 text-xs font-bold rounded-md">
                        Gemini AI Model
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500 font-medium">
                      Membandingkan total pengeluaran bulan ini terhadap rata-rata 3 bulan terakhir
                      &amp; mengevaluasi selisih anggaran per kategori.
                    </p>
                  </div>
                </div>

                <div
                  className={`px-3 py-1.5 rounded-xl border text-xs font-black flex items-center gap-1.5 self-start sm:self-center ${
                    trendResult.trendStatus === 'Penghematan'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : trendResult.trendStatus === 'Meningkat'
                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                      : 'bg-blue-50 text-blue-800 border-blue-200'
                  }`}
                >
                  {trendResult.trendStatus === 'Penghematan' ? (
                    <ArrowDownRight className="h-4 w-4 text-emerald-700" />
                  ) : trendResult.trendStatus === 'Meningkat' ? (
                    <ArrowUpRight className="h-4 w-4 text-rose-600" />
                  ) : (
                    <Scale className="h-4 w-4 text-blue-600" />
                  )}
                  <span>Tren: {trendResult.trendStatus.toUpperCase()}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-xs font-semibold text-slate-600 block">
                    Total Bulan Ini ({trendResult.currentMonthName})
                  </span>
                  <span className="text-base font-black text-slate-800 font-mono block">
                    {formatterIDR.format(trendResult.totalCurrentExpense || 0)}
                  </span>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-xs font-semibold text-slate-600 block">
                    Rata-Rata 3 Bulan Terakhir
                  </span>
                  <span className="text-base font-black text-slate-700 font-mono block">
                    {formatterIDR.format(trendResult.totalThreeMonthAvg || 0)}
                  </span>
                </div>

                <div
                  className={`p-4 rounded-xl border space-y-1 ${
                    trendResult.totalDifference > 0
                      ? 'bg-rose-50/70 border-rose-200'
                      : 'bg-emerald-50/70 border-emerald-200'
                  }`}
                >
                  <span className="text-xs font-semibold text-slate-600 block">
                    Selisih vs Rata-Rata
                  </span>
                  <span
                    className={`text-base font-black font-mono block ${
                      trendResult.totalDifference > 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {trendResult.totalDifference > 0 ? '+' : ''}
                    {formatterIDR.format(trendResult.totalDifference || 0)}
                  </span>
                </div>

                <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-1">
                  <span className="text-xs font-semibold text-emerald-700 block">
                    Perubahan % vs Rata-Rata
                  </span>
                  <span className="text-base font-black text-emerald-900 font-mono block">
                    {trendResult.percentageVsAvg > 0
                      ? `+${trendResult.percentageVsAvg.toFixed(1)}%`
                      : `${trendResult.percentageVsAvg?.toFixed(1) || 0}%`}
                  </span>
                </div>
              </div>

              {trendResult.overallTrendSummary && (
                <div className="p-4 bg-emerald-50/50 rounded-xl border border-emerald-100 text-xs text-slate-700 space-y-1">
                  <p className="font-extrabold text-emerald-900 flex items-center gap-1.5 text-xs">
                    <Activity className="h-4 w-4 text-emerald-700" /> Ringkasan Analisis Tren:
                  </p>
                  <p className="leading-relaxed font-medium text-slate-700">
                    {trendResult.overallTrendSummary}
                  </p>
                </div>
              )}

              {trendResult.topSavingsRecommendations &&
                trendResult.topSavingsRecommendations.length > 0 && (
                  <div className="space-y-3 pt-2">
                    <h4 className="font-black text-slate-800 text-xs flex items-center gap-2">
                      <PiggyBank className="h-4 w-4 text-emerald-700" />
                      Rekomendasi Utama Penghematan Anggaran
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {trendResult.topSavingsRecommendations.map((rec, idx) => (
                        <div
                          key={idx}
                          className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-bold text-xs text-slate-800">{rec.title}</span>
                            <span className="text-xs bg-emerald-700 text-white font-bold px-2 py-0.5 rounded-md shrink-0">
                              Potensi Hemat: {formatterIDR.format(rec.potentialSavingsAmount)}
                            </span>
                          </div>
                          <span className="text-xs font-bold text-emerald-700 bg-white border border-emerald-200 px-2 py-0.5 rounded inline-block">
                            Kategori: {rec.category}
                          </span>
                          <p className="text-xs text-slate-600 leading-relaxed font-medium">
                            {rec.actionPlan}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              {trendResult.categoryAnalyses && trendResult.categoryAnalyses.length > 0 && (
                <div className="space-y-3 pt-2">
                  <h4 className="font-black text-slate-800 text-xs flex items-center gap-2">
                    <Wallet className="h-4 w-4 text-emerald-700" />
                    Rincian Kategori vs Rata-Rata 3 Bulan &amp; Batas Anggaran
                  </h4>
                  <div className="overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                        <tr>
                          <th className="py-2.5 px-3">Kategori</th>
                          <th className="py-2.5 px-3 font-mono">Bulan Ini</th>
                          <th className="py-2.5 px-3 font-mono">Rata2 3 Bulan</th>
                          <th className="py-2.5 px-3 font-mono">Batas Anggaran</th>
                          <th className="py-2.5 px-3 font-mono">Selisih Anggaran</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3">Saran Penghematan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                        {trendResult.categoryAnalyses.map((cat, idx) => (
                          <tr key={idx} className="hover:bg-slate-50/80 transition">
                            <td className="py-2.5 px-3 font-bold text-slate-800">{cat.category}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-800">
                              {formatterIDR.format(cat.currentMonthAmount)}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-500">
                              {formatterIDR.format(cat.threeMonthAvgAmount)}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-500">
                              {cat.budgetLimit > 0 ? formatterIDR.format(cat.budgetLimit) : '-'}
                            </td>
                            <td
                              className={`py-2.5 px-3 font-mono font-bold ${
                                cat.budgetDiff < 0 ? 'text-rose-700' : 'text-emerald-700'
                              }`}
                            >
                              {cat.budgetLimit > 0
                                ? cat.budgetDiff < 0
                                  ? `Membengkak ${formatterIDR.format(Math.abs(cat.budgetDiff))}`
                                  : `Sisa ${formatterIDR.format(cat.budgetDiff)}`
                                : '-'}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`px-2 py-0.5 rounded text-xs font-bold ${
                                  cat.status === 'Membengkak'
                                    ? 'bg-rose-100 text-rose-700'
                                    : cat.status === 'Hemat'
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-blue-100 text-blue-700'
                                }`}
                              >
                                {cat.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 text-xs leading-snug">
                              {cat.savingsRecommendation}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {trendResult.generalTips && trendResult.generalTips.length > 0 && (
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-2">
                  <span className="font-bold text-slate-700 block text-xs">
                    Tips Taktis Penghematan Lainnya:
                  </span>
                  <ul className="list-disc list-inside space-y-1 text-slate-600 font-medium">
                    {trendResult.generalTips.map((tip, idx) => (
                      <li key={idx}>{tip}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {trendError && (
            <div className="p-4 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl flex items-center gap-3 text-sm animate-fadeIn">
              <AlertTriangle className="h-5 w-5 text-rose-500 shrink-0" />
              <div>
                <p className="font-bold">Gagal Menganalisis Tren Pengeluaran 3 Bulan</p>
                <p className="text-xs text-rose-700">{trendError}</p>
              </div>
            </div>
          )}
        </>
      )}

      {aiSubTab === 'anomalies' && anomalyView === 'charts' && (
        <>
          {anomalyResult && (
            <div className="bg-white p-6 rounded-xl border border-rose-200 shadow-xs space-y-5 animate-fadeIn">
              <div className="flex items-center justify-between border-b border-rose-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-rose-100 text-rose-600 rounded-xl">
                    <AlertTriangle className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-slate-800 text-base flex items-center gap-2">
                      <span>Hasil Deteksi Anomali &amp; Transaksi Tidak Wajar</span>
                      <span className="px-2.5 py-0.5 bg-rose-100 text-rose-800 text-xs font-bold rounded-md">
                        Gemini AI Model
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500 font-medium">
                      {anomalyResult.analysisPeriod ||
                        'Perbandingan Pengeluaran Bulan Ini vs Rata-Rata 3 Bulan Sebelumnya'}
                    </p>
                  </div>
                </div>
                {anomalyResult.unusualTransactionsCount !== undefined && (
                  <span className="px-3 py-1 bg-amber-100 text-amber-900 font-extrabold text-xs rounded-xl border border-amber-200">
                    {anomalyResult.unusualTransactionsCount} Anomali Ditemukan
                  </span>
                )}
              </div>

              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs text-slate-700 font-medium leading-relaxed">
                <strong className="text-slate-900 block mb-1">Ringkasan Evaluasi AI:</strong>
                {anomalyResult.overallAssessment}
              </div>

              {anomalyResult.anomalies && anomalyResult.anomalies.length > 0 ? (
                <div className="space-y-4">
                  <h4 className="font-extrabold text-slate-800 text-xs">
                    Daftar Lonjakan &amp; Anomali Kategori Pengeluaran:
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {anomalyResult.anomalies.map((anom, idx) => (
                      <div
                        key={idx}
                        className={`p-4 rounded-xl border space-y-3 ${
                          anom.severity === 'high'
                            ? 'bg-rose-50/70 border-rose-200'
                            : anom.severity === 'medium'
                            ? 'bg-amber-50/70 border-amber-200'
                            : 'bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-black text-slate-800 text-sm">{anom.category}</span>
                          <span
                            className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                              anom.severity === 'high'
                                ? 'bg-rose-600 text-white'
                                : anom.severity === 'medium'
                                ? 'bg-amber-700 text-white'
                                : 'bg-blue-600 text-white'
                            }`}
                          >
                            +{anom.increasePercentage}% SPIKE ({anom.severity.toUpperCase()})
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs font-bold pt-1 border-t border-slate-200/60">
                          <div>
                            <span className="text-xs text-slate-500 block">Bulan Ini</span>
                            <span className="text-rose-600 font-mono">
                              {formatterIDR.format(anom.currentMonthAmount)}
                            </span>
                          </div>
                          <div>
                            <span className="text-xs text-slate-500 block">Rata-Rata 3 Bln</span>
                            <span className="text-slate-600 font-mono">
                              {formatterIDR.format(anom.previousAverageAmount)}
                            </span>
                          </div>
                        </div>

                        <p className="text-xs text-slate-600 leading-relaxed font-medium bg-white/80 p-2.5 rounded-lg border border-slate-150">
                          <strong>Penjelasan Anomali:</strong> {anom.explanation}
                        </p>

                        <p className="text-xs text-emerald-800 leading-relaxed font-semibold bg-emerald-50/80 p-2.5 rounded-lg border border-emerald-150">
                          <strong>Saran AI:</strong> {anom.recommendation}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs font-semibold flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
                  <span>
                    Tidak terdeteksi anomali pengeluaran ekstrem. Pengeluaran Anda terpantau wajar
                    dan stabil!
                  </span>
                </div>
              )}

              {anomalyResult.aiAdvice && (
                <div className="p-4 bg-blue-50 border border-blue-200 text-blue-900 rounded-xl text-xs leading-relaxed space-y-1">
                  <strong className="block font-bold">Rekomendasi Utama Asisten Gemini AI:</strong>
                  <p className="font-medium">{anomalyResult.aiAdvice}</p>
                </div>
              )}
            </div>
          )}

          {anomalyError && (
            <div className="p-4 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl flex items-center gap-3 text-sm animate-fadeIn">
              <AlertTriangle className="h-5 w-5 text-rose-500 shrink-0" />
              <div>
                <p className="font-bold">Gagal Melakukan Deteksi Anomali AI</p>
                <p className="text-xs text-rose-700">{anomalyError}</p>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
};
