import React, { useEffect, useRef } from 'react';
import { animate, useReducedMotion } from 'motion/react';

export interface AnimatedKpiNumberProps {
  /** Target numeric value to count up or transition smoothly towards. */
  value: number;
  /** Formatter function (e.g. IDR currency, percentage, or decimal months). */
  format: (val: number) => string;
  /** Duration in seconds for initial count-up animation. Defaults to 0.75s. */
  duration?: number;
  /** Optional entrance delay in seconds to synchronize with staggered KPI card reveal. */
  delay?: number;
  /** Decimal precision during interpolation (0 for integers/IDR, 1 for percentages). */
  precision?: number;
  /** When true (e.g. Focus Mode), displays the masked formatted string immediately without counting. */
  isMasked?: boolean;
  className?: string;
}

/**
 * Smooth, zero-jank KPI counter powered by Framer Motion (`motion/react`).
 * - Counts up cleanly from 0 on initial mount and smoothly interpolates between updates.
 * - Updates DOM textContent directly during animation frames to avoid React re-render overhead.
 * - Respects `prefers-reduced-motion` and privacy Focus Mode masking automatically.
 */
export const AnimatedKpiNumber: React.FC<AnimatedKpiNumberProps> = ({
  value,
  format,
  duration = 0.75,
  delay = 0,
  precision = 0,
  isMasked = false,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const safeTarget = Number.isFinite(value) ? value : 0;

  const spanRef = useRef<HTMLSpanElement | null>(null);
  const formatRef = useRef(format);
  formatRef.current = format;

  const prevValueRef = useRef<number>(prefersReducedMotion || isMasked ? safeTarget : 0);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    const el = spanRef.current;
    if (!el) return;

    if (isMasked || prefersReducedMotion) {
      prevValueRef.current = safeTarget;
      el.textContent = formatRef.current(safeTarget);
      hasMountedRef.current = true;
      return;
    }

    const fromValue = hasMountedRef.current ? prevValueRef.current : 0;
    const effectiveDelay = hasMountedRef.current ? 0 : Math.max(0, delay);
    const effectiveDuration = hasMountedRef.current
      ? Math.min(duration, 0.5)
      : duration;

    hasMountedRef.current = true;

    if (fromValue === safeTarget) {
      el.textContent = formatRef.current(safeTarget);
      return;
    }

    const factor = precision > 0 ? Math.pow(10, precision) : 1;
    const roundVal = (n: number) =>
      precision > 0 ? Math.round(n * factor) / factor : Math.round(n);

    // Ensure initial frame shows starting value cleanly before any stagger delay
    el.textContent = formatRef.current(fromValue);

    const controls = animate(fromValue, safeTarget, {
      duration: effectiveDuration,
      delay: effectiveDelay,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (latest) => {
        const rounded = roundVal(latest);
        prevValueRef.current = rounded;
        if (spanRef.current) {
          spanRef.current.textContent = formatRef.current(rounded);
        }
      },
      onComplete: () => {
        prevValueRef.current = safeTarget;
        if (spanRef.current) {
          spanRef.current.textContent = formatRef.current(safeTarget);
        }
      },
    });

    return () => {
      controls.stop();
    };
  }, [safeTarget, duration, delay, precision, isMasked, prefersReducedMotion]);

  // Keep formatted output synchronized when formatter changes without changing numeric value
  useEffect(() => {
    if (spanRef.current) {
      spanRef.current.textContent = formatRef.current(
        isMasked || prefersReducedMotion ? safeTarget : prevValueRef.current
      );
    }
  }, [format, isMasked, prefersReducedMotion, safeTarget]);

  const initialDisplay =
    isMasked || prefersReducedMotion
      ? format(safeTarget)
      : format(hasMountedRef.current ? prevValueRef.current : 0);

  return (
    <span ref={spanRef} className={`tabular-nums ${className}`.trim()}>
      {initialDisplay}
    </span>
  );
};
