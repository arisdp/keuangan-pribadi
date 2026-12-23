import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, RefreshCw } from 'lucide-react';
import { AnomalyDistributionSlice } from '../../utils/anomalyDetection';
import { formatterIDR } from '../../utils/formatters';
import { apiFetch } from '../../apiClient';
import { readAiClientCache, writeAiClientCache } from '../../utils/aiClientCache';

export interface AnomalyCategoryActionInsight {
  mainCategory: string;
  priorityLevel: 'high' | 'medium';
  monthlySavingsTarget: number;
  rootCauseHint: string;
  actionSteps: string[];
}

export interface AnomalyAutoInsightsResponse {
  executiveSummary: string;
  insights: AnomalyCategoryActionInsight[];
  generatedAt: string;
}

interface AnomalyAutoInsightsPanelProps {
  monthCount: 1 | 6 | 12;
  periodRangeLabel: string;
  metricMode: 'frequency' | 'excess';
  topSlices: AnomalyDistributionSlice[];
  selectedMainCategory: string | null;
  onSelectMainCategory?: (mainCategory: string) => void;
}

const sessionInsightsCache = new Map<string, AnomalyAutoInsightsResponse>();

function setSessionCache(key: string, value: AnomalyAutoInsightsResponse) {
  if (sessionInsightsCache.size >= 24) {
    const oldestKey = sessionInsightsCache.keys().next().value;
    if (oldestKey) sessionInsightsCache.delete(oldestKey);
  }
  sessionInsightsCache.set(key, value);
}

export const AnomalyAutoInsightsPanel: React.FC<AnomalyAutoInsightsPanelProps> = ({
  monthCount,
  periodRangeLabel,
  metricMode,
  topSlices,
  selectedMainCategory,
  onSelectMainCategory,
}) => {
  const topThree = useMemo(() => topSlices.slice(0, 3), [topSlices]);

  const requestSignature = useMemo(() => {
    if (topThree.length === 0) return '';
    const sliceSig = topThree
      .map(
        (s) =>
          `${s.mainCategory}:${s.spikeCount}:${s.totalExcessAmount}:${s.maxSpikePct}:${s.subCategories
            .slice(0, 3)
            .map((sub) => sub.category)
            .join('+')}`
      )
      .join('|');
    return `${monthCount}::${metricMode}::${periodRangeLabel}::${sliceSig}`;
  }, [monthCount, metricMode, periodRangeLabel, topThree]);

  const [data, setData] = useState<AnomalyAutoInsightsResponse | null>(() =>
    requestSignature ? sessionInsightsCache.get(requestSignature) || null : null
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState<number>(0);

  const sliceByMainCategory = useMemo(() => {
    const map = new Map<string, AnomalyDistributionSlice>();
    topThree.forEach((s) => map.set(s.mainCategory.toLowerCase(), s));
    return map;
  }, [topThree]);

  const fetchAutoInsights = useCallback(
    async (signal: AbortSignal, bypassCache: boolean) => {
      if (!requestSignature || topThree.length === 0) {
        setData(null);
        setError(null);
        setLoading(false);
        return;
      }

      if (!bypassCache) {
        const cached = sessionInsightsCache.get(requestSignature);
        if (cached) {
          setData(cached);
          setError(null);
          setLoading(false);
          return;
        }
      }

      setLoading(true);
      setError(null);

      try {
        const res = await apiFetch('/api/anomaly-auto-insights', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            periodLabel: periodRangeLabel,
            metricMode,
            monthCount,
            topCategories: topThree.map((s) => ({
              mainCategory: s.mainCategory,
              spikeCount: s.spikeCount,
              totalExcessAmount: s.totalExcessAmount,
              maxSpikePct: s.maxSpikePct,
              sharePct:
                metricMode === 'frequency' ? s.frequencySharePct : s.excessSharePct,
              subCategories: s.subCategories.slice(0, 5),
              sampleTransactions: s.sampleTransactions.slice(0, 5),
            })),
          }),
        });

        const payload = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            payload?.error || 'Gagal memuat Insight Otomatis AI dari server.'
          );
        }

        const result: AnomalyAutoInsightsResponse = {
          executiveSummary: String(payload?.executiveSummary || '').trim(),
          insights: Array.isArray(payload?.insights) ? payload.insights : [],
          generatedAt: String(payload?.generatedAt || '').trim(),
        };

        if (!signal.aborted) {
          setSessionCache(requestSignature, result);
          writeAiClientCache('anomaly-auto-insights', requestSignature, result);
          setData(result);
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (!signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : 'Tidak dapat terhubung ke layanan AI untuk Insight Otomatis.'
          );
        }
      } finally {
        if (!signal.aborted) {
          setLoading(false);
        }
      }
    },
    [metricMode, monthCount, periodRangeLabel, requestSignature, topThree]
  );

  useEffect(() => {
    if (!requestSignature || topThree.length === 0) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }

    const isExplicitRun = refreshNonce > 0;
    if (!isExplicitRun) {
      const memCached = sessionInsightsCache.get(requestSignature);
      if (memCached) {
        setData(memCached);
        setError(null);
        setLoading(false);
        return;
      }
      const persisted = readAiClientCache<AnomalyAutoInsightsResponse>(
        'anomaly-auto-insights',
        requestSignature
      );
      if (persisted) {
        sessionInsightsCache.set(requestSignature, persisted);
        setData(persisted);
        setError(null);
        setLoading(false);
        return;
      }
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    fetchAutoInsights(controller.signal, true);

    return () => {
      controller.abort();
    };
  }, [fetchAutoInsights, refreshNonce, requestSignature, topThree.length]);

  const handleManualRefresh = () => {
    if (requestSignature) {
      sessionInsightsCache.delete(requestSignature);
    }
    setRefreshNonce((prev) => prev + 1);
  };

  if (topThree.length === 0) {
    return null;
  }

  const totalMonthlySavingsTarget =
    data?.insights.reduce(
      (sum, item) => sum + (Number(item.monthlySavingsTarget) || 0),
      0
    ) || 0;

  return (
    <div
      id="anomaly-auto-insights-panel"
      className="border-t border-slate-200 pt-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="h-4 w-4 text-blue-600 shrink-0" />
            <h4 className="text-sm font-extrabold text-slate-900">
              Insight Otomatis
            </h4>
            <span className="text-xs font-medium text-slate-500">
              · Top {topThree.length} Kategori Utama · {periodRangeLabel}
              {data?.generatedAt ? ` · Diperbarui ${data.generatedAt}` : ''}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Saran tindakan otomatis bertenaga AI untuk menekan pengeluaran pada kategori utama yang paling sering melonjak.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {totalMonthlySavingsTarget > 0 && !loading && (
            <div className="text-right">
              <span className="text-xs text-slate-500 block">
                Potensi Hemat Total
              </span>
              <span className="text-xs font-mono tabular-nums font-extrabold text-emerald-700">
                {formatterIDR.format(totalMonthlySavingsTarget)}/bln
              </span>
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleManualRefresh}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-60 transition cursor-pointer disabled:cursor-wait whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Menganalisis...' : data ? 'Perbarui' : 'Analisis dengan AI'}</span>
          </button>
        </div>
      </div>

      {/* Loading Skeleton State */}
      {loading && (
        <div className="space-y-3" aria-busy="true" aria-label="Memuat Insight Otomatis AI">
          <div className="h-4 w-3/4 rounded bg-slate-100 animate-pulse" />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {topThree.map((slice) => (
              <div
                key={slice.mainCategory}
                className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="h-4 w-32 rounded bg-slate-200 animate-pulse" />
                  <div className="h-4 w-20 rounded bg-slate-200 animate-pulse" />
                </div>
                <div className="h-3.5 w-full rounded bg-slate-100 animate-pulse" />
                <div className="space-y-2 pt-1">
                  <div className="h-3 w-11/12 rounded bg-slate-100 animate-pulse" />
                  <div className="h-3 w-4/5 rounded bg-slate-100 animate-pulse" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-rose-200 bg-rose-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-start gap-2.5 text-rose-800">
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={handleManualRefresh}
            className="px-3 py-1.5 rounded-lg font-bold bg-white border border-rose-300 text-rose-700 hover:bg-rose-50 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Idle On-Demand State */}
      {!loading && !error && !data && (
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
          <span>
            Saran penekanan lonjakan pengeluaran bertenaga AI dijalankan sesuai permintaan agar tidak menghabiskan kuota otomatis.
          </span>
          <button
            type="button"
            onClick={handleManualRefresh}
            className="px-3.5 py-2 rounded-lg font-bold bg-blue-600 hover:bg-blue-700 text-white transition cursor-pointer whitespace-nowrap shrink-0"
          >
            Analisis dengan AI
          </button>
        </div>
      )}

      {/* Populated Insights State */}
      {!loading && !error && data && (
        <div className="space-y-3.5">
          {data.executiveSummary && (
            <p className="text-xs text-slate-700 leading-relaxed">
              {data.executiveSummary}
            </p>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {data.insights.map((insight, index) => {
              const matchedSlice =
                sliceByMainCategory.get(insight.mainCategory.toLowerCase()) ||
                topThree[index];
              const swatchColor = matchedSlice?.color || '#4f46e5';
              const isFocused =
                selectedMainCategory !== null &&
                selectedMainCategory.toLowerCase() ===
                  insight.mainCategory.toLowerCase();

              return (
                <div
                  key={insight.mainCategory}
                  role={onSelectMainCategory ? 'button' : undefined}
                  tabIndex={onSelectMainCategory ? 0 : undefined}
                  onClick={() => {
                    if (onSelectMainCategory && matchedSlice) {
                      onSelectMainCategory(matchedSlice.mainCategory);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (
                      onSelectMainCategory &&
                      matchedSlice &&
                      (e.key === 'Enter' || e.key === ' ')
                    ) {
                      e.preventDefault();
                      onSelectMainCategory(matchedSlice.mainCategory);
                    }
                  }}
                  className={`p-4 rounded-xl border transition-colors flex flex-col justify-between gap-3 ${
                    onSelectMainCategory ? 'cursor-pointer' : ''
                  } ${
                    isFocused
                      ? 'border-slate-400 bg-slate-50'
                      : 'border-slate-200 bg-slate-50/40 hover:bg-slate-50'
                  }`}
                >
                  <div className="space-y-2.5">
                    {/* Card Header: Swatch + Category Name + Unboxed Metadata */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: swatchColor }}
                        />
                        <h5 className="text-xs font-extrabold text-slate-900 truncate">
                          {insight.mainCategory}
                        </h5>
                      </div>

                      <span
                        className={`text-xs font-bold shrink-0 ${
                          insight.priorityLevel === 'high'
                            ? 'text-rose-600'
                            : 'text-amber-700'
                        }`}
                      >
                        {insight.priorityLevel === 'high'
                          ? 'Prioritas Tinggi'
                          : 'Perlu Perhatian'}
                      </span>
                    </div>

                    {/* Quantitative Context & Target Hemat Row */}
                    <div className="flex items-center justify-between gap-2 py-2 border-y border-slate-200/70 text-xs">
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {matchedSlice ? `${matchedSlice.spikeCount}x lonjakan` : ''}
                        {matchedSlice ? ` · +${matchedSlice.maxSpikePct}% puncak` : ''}
                      </span>

                      <div className="text-right shrink-0">
                        <span className="text-xs text-slate-500 mr-1.5">
                          Target hemat
                        </span>
                        <span className="font-mono tabular-nums font-extrabold text-emerald-700">
                          {formatterIDR.format(insight.monthlySavingsTarget)}/bln
                        </span>
                      </div>
                    </div>

                    {/* Root Cause Hint */}
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {insight.rootCauseHint}
                    </p>

                    {/* Action Steps */}
                    <ol className="space-y-1.5 text-xs text-slate-700">
                      {insight.actionSteps.map((step, stepIdx) => (
                        <li key={stepIdx} className="flex items-start gap-2 leading-relaxed">
                          <span className="font-mono tabular-nums font-bold text-slate-500 shrink-0">
                            {stepIdx + 1}.
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
