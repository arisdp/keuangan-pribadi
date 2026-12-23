import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  TrendingUp,
  Snowflake,
  ArrowRight,
  ShieldCheck,
  Flag,
} from 'lucide-react';
import { formatterIDR } from '../../utils/formatters';
import {
  CalendarMilestoneSummary,
  CalendarPaymentEvent,
  DebtAccelerationSimulation,
  DebtPayoffStrategy,
  buildDebtPayoffCalendar,
  formatFullMonthYear,
  getDaysInMonth,
  toDateKey,
  toMonthKey,
} from '../../utils/debtAcceleration';

interface DebtPayoffCalendarProps {
  simulation: DebtAccelerationSimulation;
  strategy: DebtPayoffStrategy;
  onChangeStrategy: (next: DebtPayoffStrategy) => void;
  onNavigateToPayDebt?: (debtId?: string) => void;
}

const WEEKDAY_HEADERS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

const FULL_ID_WEEKDAYS = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

function parseMonthKey(monthKey: string): { year: number; month: number } {
  const [yStr, mStr] = monthKey.split('-');
  const year = parseInt(yStr, 10) || new Date().getFullYear();
  const month = Math.max(0, Math.min(11, (parseInt(mStr, 10) || 1) - 1));
  return { year, month };
}

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const { year, month } = parseMonthKey(monthKey);
  const shifted = new Date(year, month + deltaMonths, 1);
  return toMonthKey(shifted.getFullYear(), shifted.getMonth());
}

function formatFullIndonesianDate(dateKey: string): string {
  const [yStr, mStr, dStr] = dateKey.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10) - 1;
  const day = parseInt(dStr, 10);
  const dt = new Date(year, month, day);
  if (Number.isNaN(dt.getTime())) return dateKey;
  return `${FULL_ID_WEEKDAYS[dt.getDay()]}, ${day} ${formatFullMonthYear(year, month)}`;
}

function formatCompactRp(val: number): string {
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(1)}M`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}jt`;
  if (val >= 1_000) return `${Math.round(val / 1_000)}rb`;
  return String(Math.round(val));
}

export const DebtPayoffCalendar: React.FC<DebtPayoffCalendarProps> = ({
  simulation,
  strategy,
  onChangeStrategy,
  onNavigateToPayDebt,
}) => {
  const today = useMemo(() => {
    const now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth(),
      day: now.getDate(),
      monthKey: toMonthKey(now.getFullYear(), now.getMonth()),
      dateKey: toDateKey(now.getFullYear(), now.getMonth(), now.getDate()),
    };
  }, []);

  const projection = useMemo(
    () => buildDebtPayoffCalendar(simulation),
    [simulation]
  );

  const [viewedMonthKey, setViewedMonthKey] = useState<string>(today.monthKey);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(today.dateKey);

  // Pick a meaningful default date whenever the viewed month or projection changes
  useEffect(() => {
    const monthEvents = projection.eventsByMonth[viewedMonthKey] || [];
    const currentSelectedInViewedMonth = selectedDateKey.startsWith(viewedMonthKey);

    if (
      currentSelectedInViewedMonth &&
      (projection.eventsByDate[selectedDateKey]?.length || selectedDateKey === today.dateKey)
    ) {
      return;
    }

    const firstMilestone = monthEvents.find((ev) => ev.isPayoffMilestone);
    if (firstMilestone) {
      setSelectedDateKey(firstMilestone.dateKey);
      return;
    }

    if (monthEvents.length > 0) {
      const earliestEvent = [...monthEvents].sort((a, b) => a.day - b.day)[0];
      setSelectedDateKey(earliestEvent.dateKey);
      return;
    }

    if (viewedMonthKey === today.monthKey) {
      setSelectedDateKey(today.dateKey);
      return;
    }

    setSelectedDateKey(`${viewedMonthKey}-01`);
  }, [viewedMonthKey, projection, selectedDateKey, today.dateKey, today.monthKey]);

  const { year: viewYear, month: viewMonth } = useMemo(
    () => parseMonthKey(viewedMonthKey),
    [viewedMonthKey]
  );

  const monthEvents = useMemo(
    () => projection.eventsByMonth[viewedMonthKey] || [],
    [projection.eventsByMonth, viewedMonthKey]
  );
  const monthTotalPayment = useMemo(
    () => monthEvents.reduce((sum, ev) => sum + ev.totalPayment, 0),
    [monthEvents]
  );
  const monthExtraPayment = useMemo(
    () => monthEvents.reduce((sum, ev) => sum + ev.extraPaymentApplied, 0),
    [monthEvents]
  );
  const monthMilestonesCount = useMemo(
    () => monthEvents.filter((ev) => ev.isPayoffMilestone).length,
    [monthEvents]
  );

  // Group unique payment days in viewed month for quick shortcuts in the inspector
  const paymentDaysInMonth = useMemo(() => {
    const map = new Map<
      string,
      {
        dateKey: string;
        day: number;
        total: number;
        hasMilestone: boolean;
        hasPriority: boolean;
        count: number;
      }
    >();
    monthEvents.forEach((ev) => {
      const existing = map.get(ev.dateKey);
      if (existing) {
        existing.total += ev.totalPayment;
        existing.hasMilestone = existing.hasMilestone || ev.isPayoffMilestone;
        existing.hasPriority = existing.hasPriority || ev.isPriorityTarget;
        existing.count += 1;
      } else {
        map.set(ev.dateKey, {
          dateKey: ev.dateKey,
          day: ev.day,
          total: ev.totalPayment,
          hasMilestone: ev.isPayoffMilestone,
          hasPriority: ev.isPriorityTarget,
          count: 1,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.day - b.day);
  }, [monthEvents]);

  // Build Monday-first calendar cells for viewedMonthKey
  const calendarCells = useMemo(() => {
    const totalDays = getDaysInMonth(viewYear, viewMonth);
    const firstWeekdaySun0 = new Date(viewYear, viewMonth, 1).getDay();
    const leadingBlanks = (firstWeekdaySun0 + 6) % 7; // Convert Sun=0..Sat=6 -> Mon=0..Sun=6
    const cells: Array<{
      key: string;
      day: number | null;
      dateKey: string | null;
      events: CalendarPaymentEvent[];
    }> = [];

    for (let i = 0; i < leadingBlanks; i += 1) {
      cells.push({ key: `blank-start-${i}`, day: null, dateKey: null, events: [] });
    }

    for (let day = 1; day <= totalDays; day += 1) {
      const dateKey = toDateKey(viewYear, viewMonth, day);
      cells.push({
        key: dateKey,
        day,
        dateKey,
        events: projection.eventsByDate[dateKey] || [],
      });
    }

    const remainder = cells.length % 7;
    if (remainder !== 0) {
      for (let i = 0; i < 7 - remainder; i += 1) {
        cells.push({ key: `blank-end-${i}`, day: null, dateKey: null, events: [] });
      }
    }

    return cells;
  }, [viewYear, viewMonth, projection.eventsByDate]);

  const selectedDayEvents = projection.eventsByDate[selectedDateKey] || [];
  const selectedDayTotal = selectedDayEvents.reduce((sum, ev) => sum + ev.totalPayment, 0);

  const handleJumpToMilestone = (milestone: CalendarMilestoneSummary) => {
    setViewedMonthKey(milestone.monthKey);
    setSelectedDateKey(milestone.dateKey);
  };

  const handleJumpToday = () => {
    setViewedMonthKey(today.monthKey);
    const todayEvents = projection.eventsByDate[today.dateKey];
    if (todayEvents && todayEvents.length > 0) {
      setSelectedDateKey(today.dateKey);
    } else {
      const firstInCurrent = (projection.eventsByMonth[today.monthKey] || [])
        .slice()
        .sort((a, b) => a.day - b.day)[0];
      setSelectedDateKey(firstInCurrent ? firstInCurrent.dateKey : today.dateKey);
    }
  };

  if (!simulation.hasActiveDebts) {
    return (
      <section
        aria-label="Debt Payoff Calendar"
        className="bg-white rounded-xl border border-slate-200 p-6"
      >
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-700 shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Kalender Pelunasan Utang · Tidak Ada Jadwal Cicilan Aktif
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Semua kewajiban Anda sudah lunas atau belum ada utang aktif yang tercatat. Tambahkan pinjaman atau tagihan kartu kredit untuk memproyeksikan kalender pembayaran dan milestone bebas utang secara otomatis.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const strategyLabel = strategy === 'avalanche' ? 'Avalanche' : 'Snowball';
  const finalMilestone = projection.milestones[projection.milestones.length - 1] || null;

  return (
    <section
      aria-label="Debt Payoff Calendar Jadwal Pembayaran dan Milestone Lunas"
      className="bg-white rounded-xl border border-slate-200 p-6 space-y-6"
    >
      {/* Header Row: Title, Live Sync Metadata & Month Navigation */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-slate-800 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Kalender Pelunasan Utang · Jadwal Pembayaran &amp; Target Lunas
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span>
              Strategi aktif:{' '}
              <strong className="font-semibold text-slate-800">{strategyLabel}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Ekstra {formatterIDR.format(simulation.extraMonthlyPayment)}/bln
            </span>
            {finalMilestone && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Target bebas utang:{' '}
                  <strong className="font-mono tabular-nums font-semibold text-emerald-700">
                    {finalMilestone.dateLabel}
                  </strong>
                </span>
              </>
            )}
          </div>
        </div>

        {/* Strategy Quick Switch + Month Navigation Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Strategi kalender pelunasan"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
          >
            <button
              type="button"
              role="tab"
              aria-selected={strategy === 'avalanche'}
              onClick={() => onChangeStrategy('avalanche')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                strategy === 'avalanche'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Avalanche
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={strategy === 'snowball'}
              onClick={() => onChangeStrategy('snowball')}
              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                strategy === 'snowball'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Snowball
            </button>
          </div>

          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white overflow-hidden">
            <button
              type="button"
              aria-label="Bulan sebelumnya"
              onClick={() => setViewedMonthKey((prev) => shiftMonthKey(prev, -1))}
              className="px-2.5 py-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleJumpToday}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 border-x border-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900"
            >
              Hari Ini
            </button>
            <button
              type="button"
              aria-label="Bulan berikutnya"
              onClick={() => setViewedMonthKey((prev) => shiftMonthKey(prev, 1))}
              className="px-2.5 py-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Upcoming Payoff Milestones Quick-Jump Strip */}
      {projection.milestones.length > 0 && (
        <div className="border-y border-slate-200 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700 inline-flex items-center gap-1.5">
              <Flag className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
              <span>Urutan Target Lunas (Klik untuk lompat ke tanggal pelunasan)</span>
            </span>
            <span className="font-mono tabular-nums text-xs text-slate-500">
              {projection.milestones.length} target lunas
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {projection.milestones.map((m, idx) => {
              const isSelectedMilestone = selectedDateKey === m.dateKey && viewedMonthKey === m.monthKey;
              return (
                <button
                  key={m.debtId}
                  type="button"
                  onClick={() => handleJumpToMilestone(m)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                    isSelectedMilestone
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-emerald-50 hover:border-emerald-300'
                  }`}
                >
                  <CheckCircle2
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isSelectedMilestone ? 'text-emerald-200' : 'text-emerald-700'
                    }`}
                  />
                  <span className="font-mono tabular-nums opacity-75">#{idx + 1}</span>
                  <span className="font-semibold max-w-[160px] truncate">{m.debtName}</span>
                  <span aria-hidden="true" className="opacity-50">·</span>
                  <span className="font-mono tabular-nums font-semibold">{m.dateLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Split: 7-Column Interactive Calendar Grid + Selected Day Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Calendar Grid Column */}
        <div className="xl:col-span-8 space-y-3">
          {/* Month Title & Unboxed Monthly Totals */}
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              {formatFullMonthYear(viewYear, viewMonth)}
            </h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 font-mono tabular-nums">
              <span>
                Total bulan ini:{' '}
                <strong className="text-slate-900">{formatterIDR.format(monthTotalPayment)}</strong>
              </span>
              {monthExtraPayment > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-blue-700 font-semibold">
                    Ekstra +{formatCompactRp(monthExtraPayment)}
                  </span>
                </>
              )}
              {monthMilestonesCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-emerald-700 font-semibold">
                    {monthMilestonesCount} utang lunas
                  </span>
                </>
              )}
            </div>
          </div>

          {/* 7-Column Calendar Table */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            {/* Weekday Header */}
            <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200 text-center">
              {WEEKDAY_HEADERS.map((dayName) => (
                <div
                  key={dayName}
                  className="py-2 text-xs font-semibold text-slate-500 border-r last:border-r-0 border-slate-200/70"
                >
                  {dayName}
                </div>
              ))}
            </div>

            {/* Days Grid */}
            <div className="grid grid-cols-7 bg-slate-200/70 gap-px">
              {calendarCells.map((cell) => {
                if (cell.day === null || cell.dateKey === null) {
                  return (
                    <div
                      key={cell.key}
                      aria-hidden="true"
                      className="min-h-[74px] sm:min-h-[84px] bg-slate-50/70"
                    />
                  );
                }

                const isToday = cell.dateKey === today.dateKey;
                const isSelected = cell.dateKey === selectedDateKey;
                const hasEvents = cell.events.length > 0;
                const hasMilestone = cell.events.some((ev) => ev.isPayoffMilestone);
                const hasPriority = cell.events.some((ev) => ev.isPriorityTarget);
                const dayTotal = cell.events.reduce((sum, ev) => sum + ev.totalPayment, 0);

                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => setSelectedDateKey(cell.dateKey!)}
                    aria-label={`${formatFullIndonesianDate(cell.dateKey)}${
                      hasEvents
                        ? `, ${cell.events.length} jadwal pembayaran total ${formatterIDR.format(dayTotal)}${
                            hasMilestone ? ', terdapat milestone pelunasan' : ''
                          }`
                        : ', tidak ada jadwal pembayaran'
                    }`}
                    aria-pressed={isSelected}
                    className={`min-h-[74px] sm:min-h-[84px] p-1.5 sm:p-2 text-left flex flex-col justify-between transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900 ${
                      isSelected
                        ? 'bg-slate-100 ring-2 ring-inset ring-slate-900'
                        : hasMilestone
                        ? 'bg-emerald-50/60 hover:bg-emerald-50'
                        : hasPriority
                        ? 'bg-blue-50/40 hover:bg-blue-50/70'
                        : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span
                        className={`text-xs font-mono tabular-nums font-bold leading-none ${
                          isToday
                            ? 'text-blue-700 underline underline-offset-2'
                            : hasEvents
                            ? 'text-slate-900'
                            : 'text-slate-500'
                        }`}
                      >
                        {cell.day}
                      </span>

                      {hasMilestone ? (
                        <CheckCircle2
                          aria-hidden="true"
                          className="h-3.5 w-3.5 text-emerald-700 shrink-0"
                        />
                      ) : hasPriority ? (
                        strategy === 'avalanche' ? (
                          <TrendingUp aria-hidden="true" className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                        ) : (
                          <Snowflake
                            aria-hidden="true"
                            className="h-3.5 w-3.5 text-blue-600 shrink-0"
                          />
                        )
                      ) : null}
                    </div>

                    {hasEvents && (
                      <div className="space-y-0.5 w-full mt-1">
                        <div className="text-xs font-mono tabular-nums font-bold text-slate-900 truncate">
                          {formatCompactRp(dayTotal)}
                        </div>
                        <div
                          className={`text-xs font-semibold truncate ${
                            hasMilestone
                              ? 'text-emerald-700'
                              : hasPriority
                              ? 'text-blue-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {hasMilestone
                            ? 'Lunas!'
                            : hasPriority
                            ? 'Prioritas'
                            : `${cell.events.length} cicilan`}
                        </div>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compact Semantic Legend (Paired Icons + Text, No Hue-Only Signaling) */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
              <span>Target Lunas (Saldo Rp 0)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              {strategy === 'avalanche' ? (
                <TrendingUp className="h-3.5 w-3.5 text-rose-600 shrink-0" />
              ) : (
                <Snowflake className="h-3.5 w-3.5 text-blue-600 shrink-0" />
              )}
              <span>Alokasi Ekstra Prioritas ({strategyLabel})</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-200 border border-slate-300 inline-block" />
              <span>Cicilan Minimum Terjadwal</span>
            </span>
          </div>
        </div>

        {/* Selected Day & Payment Inspector Column */}
        <div className="xl:col-span-4 xl:border-l xl:border-slate-200 xl:pl-6 pt-5 xl:pt-0 border-t xl:border-t-0 border-slate-200 space-y-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-slate-500">Detail Tanggal Terpilih</div>
            <h3 className="text-sm font-bold text-slate-900">
              {formatFullIndonesianDate(selectedDateKey)}
            </h3>
            {selectedDayEvents.length > 0 && (
              <div className="text-xs text-slate-600 font-mono tabular-nums">
                Total pembayaran:{' '}
                <strong className="text-slate-900">{formatterIDR.format(selectedDayTotal)}</strong>{' '}
                · {selectedDayEvents.length} kewajiban
              </div>
            )}
          </div>

          {selectedDayEvents.length > 0 ? (
            <div className="divide-y divide-slate-200 border-t border-slate-200">
              {selectedDayEvents.map((ev) => (
                <div key={`${ev.dateKey}-${ev.debtId}`} className="py-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        {ev.debtName}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5">
                        {ev.isPayoffMilestone ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            <span>Target Lunas</span>
                          </span>
                        ) : ev.isPriorityTarget ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                            {strategy === 'avalanche' ? (
                              <TrendingUp className="h-3 w-3 text-rose-600 shrink-0" />
                            ) : (
                              <Snowflake className="h-3 w-3 text-blue-600 shrink-0" />
                            )}
                            <span>Target Prioritas {strategyLabel}</span>
                          </span>
                        ) : (
                          <span>Cicilan Minimum</span>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {ev.interestRate.toFixed(1)}% APR
                        </span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-xs font-mono tabular-nums font-bold text-slate-900">
                        {formatterIDR.format(ev.totalPayment)}
                      </div>
                      <div className="text-xs text-slate-500">Bln ke-{ev.monthIndex}</div>
                    </div>
                  </div>

                  {/* Compact Tabular Payment Allocation Breakdown */}
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Minimum</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        {formatterIDR.format(ev.minPaymentApplied)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Ekstra/Rollover</span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          ev.extraPaymentApplied > 0 ? 'text-blue-700' : 'text-slate-500'
                        }`}
                      >
                        {ev.extraPaymentApplied > 0
                          ? `+${formatterIDR.format(ev.extraPaymentApplied)}`
                          : 'Rp 0'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Porsi Bunga</span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {formatterIDR.format(ev.interestPortion)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500">Sisa Saldo</span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          ev.remainingBalanceAfter === 0 ? 'text-emerald-700' : 'text-slate-800'
                        }`}
                      >
                        {ev.remainingBalanceAfter === 0
                          ? 'Rp 0 (Lunas)'
                          : formatterIDR.format(ev.remainingBalanceAfter)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-xs text-slate-500">
                      {ev.isDefaultDueDay
                        ? 'Tanggal default (tgl 25 · belum diatur)'
                        : `Jatuh tempo rutin tgl ${ev.dueDay}`}
                    </span>

                    {onNavigateToPayDebt && (
                      <button
                        type="button"
                        onClick={() => onNavigateToPayDebt(ev.debtId)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800 hover:text-emerald-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 rounded"
                      >
                        <span>Catat Bayar</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="border-t border-slate-200 pt-4 space-y-3">
              <p className="text-xs text-slate-500 leading-relaxed">
                Tidak ada jadwal pembayaran utang pada tanggal ini.
                {paymentDaysInMonth.length > 0
                  ? ' Pilih salah satu tanggal jatuh tempo di bulan ini untuk melihat rincian alokasi cicilan:'
                  : ' Semua kewajiban di proyeksi ini sudah lunas atau belum dimulai pada bulan yang ditampilkan.'}
              </p>

              {paymentDaysInMonth.length > 0 && (
                <div className="divide-y divide-slate-100 border-t border-slate-100">
                  {paymentDaysInMonth.map((dayInfo) => (
                    <button
                      key={dayInfo.dateKey}
                      type="button"
                      onClick={() => setSelectedDateKey(dayInfo.dateKey)}
                      className="w-full py-2 flex items-center justify-between gap-2 text-xs text-left hover:bg-slate-50 px-1.5 rounded transition-colors cursor-pointer"
                    >
                      <span className="font-medium text-slate-700">
                        Tgl {dayInfo.day} · {dayInfo.count} tagihan
                        {dayInfo.hasMilestone ? ' (Lunas)' : dayInfo.hasPriority ? ' (Prioritas)' : ''}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatterIDR.format(dayInfo.total)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
