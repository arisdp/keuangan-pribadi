import React from 'react';
import { formatterIDR } from '../../utils/formatters';
import { DebtPaidProgressSummary } from '../../utils/debtProgressAndMilestones';

interface DebtPaidRadialGaugeProps {
  debtName: string;
  progress: DebtPaidProgressSummary;
  size?: number;
}

export const DebtPaidRadialGauge: React.FC<DebtPaidRadialGaugeProps> = ({
  debtName,
  progress,
  size = 56,
}) => {
  const strokeWidth = 5;
  const center = size / 2;
  const radius = center - strokeWidth / 2 - 1;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.max(0, Math.min(100, progress.percentagePaid));
  const dashOffset = circumference * (1 - clampedPct / 100);

  const ringColor =
    clampedPct >= 75
      ? '#059669' // emerald-600
      : clampedPct >= 40
      ? '#0d9488' // teal-600
      : clampedPct > 0
      ? '#2563eb' // blue-600
      : '#cbd5e1'; // slate-300

  const textColorClass =
    clampedPct >= 75
      ? 'text-emerald-700'
      : clampedPct >= 40
      ? 'text-emerald-700'
      : clampedPct > 0
      ? 'text-blue-700'
      : 'text-slate-500';

  const displayPct =
    clampedPct === 100
      ? '100%'
      : clampedPct === 0
      ? '0%'
      : clampedPct < 1
      ? '<1%'
      : `${Math.round(clampedPct)}%`;

  const tooltipText =
    progress.originalAmount > 0
      ? `${debtName}: ${clampedPct.toFixed(1)}% terlunasi (${formatterIDR.format(progress.paidAmount)} dari ${formatterIDR.format(progress.originalAmount)})`
      : `${debtName}: ${clampedPct.toFixed(1)}% terlunasi`;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      title={tooltipText}
      role="img"
      aria-label={`Progres pelunasan ${debtName}: ${clampedPct.toFixed(1)} persen terlunasi`}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
      >
        {/* Background Track */}
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={strokeWidth}
        />
        {/* Active Progress Arc */}
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke={ringColor}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          className="transition-all duration-500 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span
          className={`text-xs font-extrabold font-mono tabular-nums ${textColorClass}`}
        >
          {displayPct}
        </span>
      </div>
    </div>
  );
};
