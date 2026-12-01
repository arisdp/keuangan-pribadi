import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, Tooltip, Treemap } from 'recharts';
import { ArrowLeft, ChevronRight, LayoutGrid } from 'lucide-react';
import { CategoryNode } from '../categoryHierarchy';
import { Transaction } from '../types';
import {
  buildExpenseHierarchyTreemapData,
  ExpenseTreemapGroupNode,
} from '../utils/aiInsightsAndGoals';
import { formatterIDR } from '../utils/formatters';

interface ExpenseHierarchyTreemapCardProps {
  transactions: Transaction[];
  masterCategories?: CategoryNode[];
}

interface FlatTreemapCell {
  name: string;
  size: number;
  amount: number;
  txCount: number;
  sharePct: number;
  parentGroup?: string;
  color: string;
  isGroupLevel: boolean;
}

interface CustomCellContentProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name?: string;
  amount?: number;
  sharePct?: number;
  color?: string;
  isGroupLevel?: boolean;
  onSelectGroup?: (groupName: string) => void;
}

const TreemapCellContent: React.FC<CustomCellContentProps> = ({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  name,
  amount = 0,
  sharePct = 0,
  color = '#2563eb',
  isGroupLevel = true,
  onSelectGroup,
}) => {
  if (width <= 4 || height <= 4 || !name) return null;

  const canShowTitle = width >= 74 && height >= 38;
  const canShowMetrics = width >= 96 && height >= 58;
  const truncatedName =
    width < 110 && name.length > 13 ? `${name.slice(0, 11)}…` : name;

  return (
    <g
      onClick={() => {
        if (isGroupLevel && onSelectGroup && name) {
          onSelectGroup(name);
        }
      }}
      style={{ cursor: isGroupLevel ? 'pointer' : 'default' }}
    >
      <rect
        x={x + 1.5}
        y={y + 1.5}
        width={Math.max(0, width - 3)}
        height={Math.max(0, height - 3)}
        rx={8}
        ry={8}
        fill={color}
        fillOpacity={0.92}
        stroke="#ffffff"
        strokeWidth={1.5}
      />
      {canShowTitle && (
        <text
          x={x + 10}
          y={y + 21}
          fill="#ffffff"
          fontSize={12}
          fontWeight={700}
          style={{ pointerEvents: 'none' }}
        >
          {truncatedName}
        </text>
      )}
      {canShowMetrics && (
        <>
          <text
            x={x + 10}
            y={y + 39}
            fill="#f8fafc"
            fontSize={11}
            fontWeight={600}
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            style={{ pointerEvents: 'none' }}
          >
            {formatterIDR.format(amount)}
          </text>
          <text
            x={x + 10}
            y={y + 54}
            fill="#e2e8f0"
            fontSize={10}
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            style={{ pointerEvents: 'none' }}
          >
            {sharePct}%
          </text>
        </>
      )}
    </g>
  );
};

interface TreemapTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: FlatTreemapCell }>;
}

const TreemapCustomTooltip: React.FC<TreemapTooltipProps> = ({ active, payload }) => {
  const item = active && payload && payload[0]?.payload;
  if (!item || !item.name) return null;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 shadow-lg text-xs space-y-1">
      {item.parentGroup && (
        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          {item.parentGroup}
        </div>
      )}
      <div className="font-bold text-slate-900 dark:text-slate-100">
        {item.name}
      </div>
      <div className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
        {formatterIDR.format(item.amount)}
      </div>
      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
        <span>{item.sharePct}% porsi</span>
        <span aria-hidden="true">·</span>
        <span>{item.txCount} transaksi</span>
      </div>
      {item.isGroupLevel && (
        <div className="text-[11px] text-blue-600 dark:text-blue-400 pt-0.5">
          Klik blok untuk lihat sub-kategori
        </div>
      )}
    </div>
  );
};

export const ExpenseHierarchyTreemapCard: React.FC<ExpenseHierarchyTreemapCardProps> = ({
  transactions,
  masterCategories = [],
}) => {
  const [periodMonths, setPeriodMonths] = useState<1 | 3 | 6>(1);
  const [selectedGroupName, setSelectedGroupName] = useState<string | null>(null);

  const treemapData = useMemo(
    () =>
      buildExpenseHierarchyTreemapData({
        transactions,
        masterCategories,
        periodMonths,
      }),
    [transactions, masterCategories, periodMonths]
  );

  const activeGroup: ExpenseTreemapGroupNode | null = useMemo(() => {
    if (!selectedGroupName) return null;
    return treemapData.groups.find((g) => g.name === selectedGroupName) || null;
  }, [treemapData.groups, selectedGroupName]);

  const chartItems: FlatTreemapCell[] = useMemo(() => {
    if (activeGroup) {
      return activeGroup.children.map((sub) => ({
        name: sub.name,
        size: Math.max(1, sub.amount),
        amount: sub.amount,
        txCount: sub.txCount,
        sharePct: sub.shareOfParentPct,
        parentGroup: activeGroup.name,
        color: sub.color,
        isGroupLevel: false,
      }));
    }

    return treemapData.groups.map((grp) => ({
      name: grp.name,
      size: Math.max(1, grp.totalAmount),
      amount: grp.totalAmount,
      txCount: grp.txCount,
      sharePct: grp.sharePct,
      color: grp.color,
      isGroupLevel: true,
    }));
  }, [activeGroup, treemapData.groups]);

  const handlePeriodChange = (months: 1 | 3 | 6) => {
    setPeriodMonths(months);
    setSelectedGroupName(null);
  };

  return (
    <section
      aria-label="Treemap Hirarki Pengeluaran"
      className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-5"
    >
      {/* Header & Period Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <LayoutGrid className="h-5 w-5 text-blue-600 dark:text-blue-400 shrink-0" />
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Treemap Hirarki Pengeluaran
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span>Periode: {treemapData.periodLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Total: {formatterIDR.format(activeGroup ? activeGroup.totalAmount : treemapData.totalExpense)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {activeGroup ? activeGroup.txCount : treemapData.totalTxCount} transaksi
            </span>
          </div>
        </div>

        {/* Segmented Period Filter */}
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 self-start lg:self-auto shrink-0">
          {([
            { value: 1, label: 'Bulan Ini' },
            { value: 3, label: '3 Bulan' },
            { value: 6, label: '6 Bulan' },
          ] as const).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => handlePeriodChange(opt.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                periodMonths === opt.value
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Breadcrumb Navigation when drilled down */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
          <button
            type="button"
            onClick={() => setSelectedGroupName(null)}
            className={`font-semibold transition cursor-pointer ${
              activeGroup
                ? 'text-blue-600 dark:text-blue-400 hover:underline'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            Semua Kategori Utama
          </button>
          {activeGroup && (
            <>
              <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {activeGroup.name} ({activeGroup.children.length} sub-kategori)
              </span>
            </>
          )}
        </div>

        {activeGroup ? (
          <button
            type="button"
            onClick={() => setSelectedGroupName(null)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Kategori Utama
          </button>
        ) : (
          treemapData.groups.length > 0 && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Klik salah satu blok atau daftar kategori untuk melihat sub-kategori
            </span>
          )
        )}
      </div>

      {/* Content: Empty vs Treemap + Side Breakdown */}
      {chartItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-8 text-center space-y-1.5">
          <LayoutGrid className="h-7 w-7 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada pengeluaran operasional pada periode ini
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Pilih rentang bulan lebih panjang atau catat transaksi pengeluaran baru untuk melihat peta proporsi kategori.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
          {/* Treemap Chart */}
          <div className="lg:col-span-2 h-[340px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-2">
            <ResponsiveContainer width="100%" height="100%">
              <Treemap
                data={chartItems as any}
                dataKey="size"
                nameKey="name"
                isAnimationActive={false}
                content={
                  <TreemapCellContent
                    onSelectGroup={(groupName) => setSelectedGroupName(groupName)}
                  />
                }
              >
                <Tooltip content={<TreemapCustomTooltip />} />
              </Treemap>
            </ResponsiveContainer>
          </div>

          {/* Ranked Hierarchy Breakdown List */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/30 p-4 flex flex-col justify-between max-h-[340px] overflow-y-auto space-y-3">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 border-b border-slate-200/80 dark:border-slate-700/60 pb-2">
              {activeGroup
                ? `Rincian Sub-Kategori · ${activeGroup.name}`
                : 'Distribusi Kategori Utama'}
            </div>

            <div className="space-y-2.5 flex-1">
              {chartItems.map((item) => (
                <button
                  key={item.name}
                  type="button"
                  disabled={!item.isGroupLevel}
                  onClick={() => {
                    if (item.isGroupLevel) {
                      setSelectedGroupName(item.name);
                    }
                  }}
                  className={`w-full text-left space-y-1 rounded-lg p-2 transition ${
                    item.isGroupLevel
                      ? 'hover:bg-white dark:hover:bg-slate-800 cursor-pointer'
                      : 'cursor-default'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {item.name}
                      </span>
                    </div>
                    <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 shrink-0">
                      {item.sharePct}%
                    </span>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, Math.max(2, item.sharePct))}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    <span>{formatterIDR.format(item.amount)}</span>
                    <span>{item.txCount} tx</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
