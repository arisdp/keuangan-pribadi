import React from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Lightbulb,
  RefreshCw,
} from 'lucide-react';
import { WeeklyFinancialPrioritiesResult } from '../../utils/accountingEngine';
import { AnimatedKpiNumber } from '../ui/AnimatedKpiNumber';

const cardVariants = {
  hidden: { opacity: 0, y: 20 },
  show: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.42,
      ease: [0.16, 1, 0.3, 1] as const,
    },
  },
};

export interface WawasanAIProps {
  result: WeeklyFinancialPrioritiesResult;
  lastAnalyzedAt: string;
  isRefreshing: boolean;
  isFocusMode?: boolean;
  onTriggerAnalysis: () => void;
  onQuickAction: (tab: string) => void;
  formatValue: (amount: number, isSensitive?: boolean) => string;
}

export const WawasanAI: React.FC<WawasanAIProps> = ({
  result,
  lastAnalyzedAt,
  isRefreshing,
  isFocusMode = false,
  onTriggerAnalysis,
  onQuickAction,
  formatValue,
}) => {
  const weekDiffSign = result.weekDeltaAmount >= 0 ? '+' : '-';
  const weekDeltaTone =
    result.weekDeltaAmount > 0 && result.prevWeekExpense > 0
      ? 'text-rose-700'
      : result.weekDeltaAmount < 0
      ? 'text-emerald-700'
      : 'text-slate-700';

  const trendScoreTone =
    result.weeklyTrendSeverity === 'high'
      ? 'text-rose-700'
      : result.weeklyTrendSeverity === 'medium'
      ? 'text-amber-700'
      : 'text-emerald-700';

  return (
    <motion.section
      variants={cardVariants}
      aria-label="Wawasan AI Prioritas Mingguan"
      className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-slate-900 text-white shrink-0">
            <Lightbulb className="h-5 w-5" />
          </div>
          <div className="space-y-0.5">
            <h2 className="text-base font-extrabold text-slate-900 tracking-tight">
              Prioritas Minggu Ini
            </h2>
            <p className="text-xs text-slate-500 font-medium">
              3 hal keuangan yang perlu diperhatikan · {result.weekRangeLabel} · Diperbarui {lastAnalyzedAt}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-4 shrink-0">
          {/* Skor Tren Mingguan & Ringkasan Perbandingan 7 Hari */}
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div>
              <span className="text-xs font-medium text-slate-500 block">
                Skor Tren Mingguan
              </span>
              <span className={`font-bold ${trendScoreTone}`}>
                {result.weeklyTrendLabel} ·{' '}
                <span className="font-medium text-slate-600">{result.weeklyTrendScore}</span>
              </span>
            </div>
            <div className="border-l border-slate-200 pl-4">
              <span className="text-xs font-medium text-slate-500 block">
                Pengeluaran 7 Hari
              </span>
              <span className="font-mono tabular-nums font-bold text-slate-900">
                <AnimatedKpiNumber
                  value={result.thisWeekExpense}
                  format={formatValue}
                  isMasked={isFocusMode}
                  duration={0.75}
                />
              </span>
            </div>
            <div className="border-l border-slate-200 pl-4">
              <span className="text-xs font-medium text-slate-500 block">
                vs Minggu Sebelumnya
              </span>
              <span className={`font-mono tabular-nums font-bold ${weekDeltaTone}`}>
                {result.thisWeekExpense === 0 && result.prevWeekExpense === 0
                  ? 'Belum ada mutasi'
                  : `${weekDiffSign}${formatValue(Math.abs(result.weekDeltaAmount))} (${
                      result.weekDeltaAmount >= 0 ? '+' : ''
                    }${result.weekDeltaPct.toFixed(0)}%)`}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onTriggerAnalysis}
            disabled={isRefreshing}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Menganalisis...' : 'Refresh Analisis'}</span>
          </button>
        </div>
      </div>

      {/* 3 Priorities Grid (Single-Elevation Divided Container) */}
      {isRefreshing ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="p-4 sm:p-5 space-y-3">
              <div className="h-3.5 w-28 bg-slate-200 rounded" />
              <div className="h-4 w-48 bg-slate-200 rounded" />
              <div className="h-3 w-full bg-slate-100 rounded" />
              <div className="h-3 w-4/5 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50/40 grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
          {result.priorities.map((item) => {
            const urgencyStyle =
              item.severity === 'high'
                ? 'text-rose-700'
                : item.severity === 'medium'
                ? 'text-amber-700'
                : 'text-emerald-700';

            return (
              <div
                key={item.id}
                className="p-4 sm:p-5 flex flex-col justify-between gap-4 hover:bg-white transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className={`inline-flex items-center gap-1.5 font-bold ${urgencyStyle}`}>
                      {item.severity === 'high' ? (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      ) : item.severity === 'medium' ? (
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>
                        0{item.rank}. {item.urgencyLabel}
                      </span>
                    </span>
                    <span className="text-slate-500 font-medium truncate">
                      {item.categoryLabel}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-sm font-extrabold text-slate-900 leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs font-mono tabular-nums font-bold text-slate-800">
                      {item.metricSummary}
                    </p>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    {item.description}
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => onQuickAction(item.targetTab)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 hover:text-blue-700 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>{item.actionLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Consolidated Footer Shortcut (absorbs AI Intelligent Advisor CTA) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 text-xs">
        <p className="text-slate-500 font-medium">
          Butuh audit pengeluaran mendalam, rekomendasi alokasi anggaran khusus, dan strategi pelunasan utang?
        </p>
        <button
          type="button"
          onClick={() => onQuickAction('ai-analysis')}
          className="inline-flex items-center gap-1.5 font-bold text-slate-900 hover:text-blue-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>Buka Analisis AI Lengkap</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </motion.section>
  );
};
