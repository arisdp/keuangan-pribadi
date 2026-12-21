import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AnimatePresence,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import {
  ArrowUpRight,
  ChevronDown,
  Database,
  FileBarChart2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useEscapeClose } from '../../hooks/useEscapeClose';

export type GlowAccent = 'blue' | 'amber';

interface SpringGlowCardProps {
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  accent?: GlowAccent;
  proximityRadius?: number;
}

interface AmbientParticleSpec {
  id: string;
  left: string;
  top: string;
  size: number;
  dx: number;
  dy: number;
  duration: number;
  delay: number;
  blur: number;
  bright?: boolean;
}

const AMBIENT_PARTICLES: AmbientParticleSpec[] = [
  { id: 'p1', left: '10%', top: '22%', size: 6, dx: 14, dy: -16, duration: 3.4, delay: 0.02, blur: 1, bright: true },
  { id: 'p2', left: '24%', top: '72%', size: 8, dx: -12, dy: -18, duration: 4.1, delay: 0.14, blur: 2 },
  { id: 'p3', left: '38%', top: '18%', size: 5, dx: 10, dy: 14, duration: 3.1, delay: 0.08, blur: 1 },
  { id: 'p4', left: '52%', top: '66%', size: 7, dx: -16, dy: -12, duration: 3.8, delay: 0.2, blur: 1.5, bright: true },
  { id: 'p5', left: '66%', top: '28%', size: 9, dx: 12, dy: -15, duration: 4.4, delay: 0.06, blur: 2 },
  { id: 'p6', left: '78%', top: '76%', size: 6, dx: -10, dy: -16, duration: 3.5, delay: 0.18, blur: 1, bright: true },
  { id: 'p7', left: '88%', top: '24%', size: 5, dx: -14, dy: 12, duration: 3.2, delay: 0.11, blur: 1 },
  { id: 'p8', left: '16%', top: '48%', size: 4, dx: 16, dy: -10, duration: 2.9, delay: 0.24, blur: 0.5 },
  { id: 'p9', left: '46%', top: '42%', size: 10, dx: 10, dy: -14, duration: 4.6, delay: 0.16, blur: 2.5 },
  { id: 'p10', left: '84%', top: '52%', size: 7, dx: -12, dy: -12, duration: 3.7, delay: 0.09, blur: 1.5, bright: true },
];

const ACCENT_TOKENS: Record<
  GlowAccent,
  {
    surfaceGlow: string;
    borderGlow: string;
    shadowGlowRgb: string;
    ringGlowRgb: string;
    borderRgb: string;
    sheenClass: string;
    particleSoft: string;
    particleBright: string;
    particleShadow: string;
    orbPrimary: string;
    orbSecondary: string;
    drawerIconClass: string;
    drawerActiveBtnClass: string;
    drawerBadgeClass: string;
    modalBtnClass: string;
    modalIconWrapClass: string;
    modalCloseRingClass: string;
  }
> = {
  blue: {
    surfaceGlow: 'rgba(59, 130, 246, 0.17)',
    borderGlow: 'rgba(96, 165, 250, 0.78)',
    shadowGlowRgb: '59, 130, 246',
    ringGlowRgb: '96, 165, 250',
    borderRgb: '96, 165, 250',
    sheenClass: 'via-blue-400/65',
    particleSoft: 'rgba(96, 165, 250, 0.65)',
    particleBright: 'rgba(186, 230, 253, 0.92)',
    particleShadow: '0 0 12px 2px rgba(59, 130, 246, 0.55)',
    orbPrimary: 'rgba(59, 130, 246, 0.22)',
    orbSecondary: 'rgba(56, 189, 248, 0.15)',
    drawerIconClass: 'text-blue-400',
    drawerActiveBtnClass: 'border-blue-500/45 bg-blue-500/12 text-white',
    drawerBadgeClass: 'bg-blue-500/15 text-blue-300 border-blue-400/25',
    modalBtnClass:
      'bg-blue-500/12 border-blue-400/35 text-blue-100 hover:bg-blue-500/22 hover:border-blue-400/60 hover:text-white focus-visible:ring-blue-400',
    modalIconWrapClass: 'bg-blue-500/18 border-blue-400/35 text-blue-300',
    modalCloseRingClass: 'focus-visible:ring-blue-400',
  },
  amber: {
    surfaceGlow: 'rgba(245, 158, 11, 0.16)',
    borderGlow: 'rgba(251, 191, 36, 0.74)',
    shadowGlowRgb: '245, 158, 11',
    ringGlowRgb: '251, 191, 36',
    borderRgb: '251, 191, 36',
    sheenClass: 'via-amber-400/65',
    particleSoft: 'rgba(251, 191, 36, 0.62)',
    particleBright: 'rgba(254, 243, 199, 0.9)',
    particleShadow: '0 0 12px 2px rgba(245, 158, 11, 0.52)',
    orbPrimary: 'rgba(245, 158, 11, 0.2)',
    orbSecondary: 'rgba(251, 191, 36, 0.13)',
    drawerIconClass: 'text-amber-400',
    drawerActiveBtnClass: 'border-amber-400/45 bg-amber-500/12 text-white',
    drawerBadgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/25',
    modalBtnClass:
      'bg-amber-500/12 border-amber-400/35 text-amber-100 hover:bg-amber-500/22 hover:border-amber-400/60 hover:text-white focus-visible:ring-amber-400',
    modalIconWrapClass: 'bg-amber-500/18 border-amber-400/35 text-amber-300',
    modalCloseRingClass: 'focus-visible:ring-amber-400',
  },
};

export const SpringGlowCard: React.FC<SpringGlowCardProps> = ({
  children,
  className = '',
  contentClassName = '',
  accent = 'blue',
  proximityRadius = 220,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const isPressedRef = useRef(false);
  const [isHovered, setIsHovered] = useState(false);
  const tokens = ACCENT_TOKENS[accent];

  // Pointer, proximity & directional shadow shift motion values (zero React re-renders per frame)
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const rawProximity = useMotionValue(0);
  const rawLiftY = useMotionValue(0);
  const rawScale = useMotionValue(1);
  const rawRotateX = useMotionValue(0);
  const rawRotateY = useMotionValue(0);
  const rawElevation = useMotionValue(0);
  const rawShadowX = useMotionValue(0);
  const rawShadowYShift = useMotionValue(0);

  // Calibrated responsive spring physics for snappy scale, lift, tilt & directional shadow shift
  const springX = useSpring(rawX, { stiffness: 300, damping: 24, mass: 0.42 });
  const springY = useSpring(rawY, { stiffness: 300, damping: 24, mass: 0.42 });
  const glowOpacity = useSpring(rawProximity, { stiffness: 250, damping: 24, mass: 0.45 });
  const liftY = useSpring(rawLiftY, { stiffness: 390, damping: 19, mass: 0.6 });
  const liftScale = useSpring(rawScale, { stiffness: 440, damping: 21, mass: 0.56 });
  const rotateX = useSpring(rawRotateX, { stiffness: 270, damping: 21, mass: 0.5 });
  const rotateY = useSpring(rawRotateY, { stiffness: 270, damping: 21, mass: 0.5 });
  const elevation = useSpring(rawElevation, { stiffness: 300, damping: 23, mass: 0.5 });
  const shadowOffsetX = useSpring(rawShadowX, { stiffness: 290, damping: 20, mass: 0.46 });
  const shadowYShift = useSpring(rawShadowYShift, { stiffness: 290, damping: 20, mass: 0.46 });

  // Directional floating shadow + accent bloom driven by elevation & inverse cursor vector
  const finalShadowY = useTransform(
    [elevation, shadowYShift],
    ([e, shift]: number[]) => 16 + e * 20 + shift
  );
  const shadowBlur = useTransform(elevation, [0, 1], [34, 72]);
  const shadowDarkAlpha = useTransform(elevation, [0, 1], [0.56, 0.9]);
  const glowShadowX = useTransform(shadowOffsetX, (x) => x * 0.65);
  const finalGlowY = useTransform(
    [elevation, shadowYShift],
    ([e, shift]: number[]) => 6 + e * 12 + shift * 0.55
  );
  const glowShadowBlur = useTransform(elevation, [0, 1], [14, 42]);
  const glowShadowAlpha = useTransform(elevation, [0, 1], [0.02, 0.36]);
  const ringAlpha = useTransform(elevation, [0, 1], [0, 0.28]);
  const borderAccentAlpha = useTransform(elevation, [0, 1], [0, 0.56]);

  const dynamicBoxShadow = useMotionTemplate`${shadowOffsetX}px ${finalShadowY}px ${shadowBlur}px -14px rgba(2, 6, 23, ${shadowDarkAlpha}), ${glowShadowX}px ${finalGlowY}px ${glowShadowBlur}px -10px rgba(${tokens.shadowGlowRgb}, ${glowShadowAlpha}), 0 0 0 1px rgba(${tokens.ringGlowRgb}, ${ringAlpha})`;
  const dynamicBorderColor = useMotionTemplate`color-mix(in srgb, rgba(${tokens.borderRgb}, ${borderAccentAlpha}) 100%, rgb(30, 41, 59))`;

  useEffect(() => {
    if (prefersReducedMotion) {
      rawProximity.set(0);
      rawLiftY.set(0);
      rawScale.set(1);
      rawRotateX.set(0);
      rawRotateY.set(0);
      rawElevation.set(0);
      rawShadowX.set(0);
      rawShadowYShift.set(0);
      return;
    }

    const resetMotion = () => {
      isPressedRef.current = false;
      rawProximity.set(0);
      rawLiftY.set(0);
      rawScale.set(1);
      rawRotateX.set(0);
      rawRotateY.set(0);
      rawElevation.set(0);
      rawShadowX.set(0);
      rawShadowYShift.set(0);
      setIsHovered(false);
    };

    const handlePointerMove = (e: PointerEvent) => {
      const el = cardRef.current;
      if (!el) return;

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;

      const dx = Math.max(0, rect.left - e.clientX, e.clientX - rect.right);
      const dy = Math.max(0, rect.top - e.clientY, e.clientY - rect.bottom);
      const dist = Math.hypot(dx, dy);

      if (dist <= proximityRadius) {
        rawX.set(localX);
        rawY.set(localY);

        const isInside = dist === 0;
        const linearProx = 1 - dist / proximityRadius;
        // Smooth ease-out curve so lift and shadow shift begin gently at perimeter and intensify closer to card
        const easedProx = 1 - Math.pow(1 - linearProx, 2);

        // Normalized pointer offset from card center clamped to [-1, 1]
        const normX = Math.max(-1, Math.min(1, (localX - rect.width / 2) / (rect.width / 2)));
        const normY = Math.max(-1, Math.min(1, (localY - rect.height / 2) / (rect.height / 2)));

        if (isInside) {
          rawProximity.set(1);
          if (isPressedRef.current) {
            rawLiftY.set(-2);
            rawScale.set(0.994);
            rawElevation.set(0.55);
            rawShadowX.set(-normX * 6);
            rawShadowYShift.set(-normY * 3);
          } else {
            rawLiftY.set(-10);
            rawScale.set(1.018);
            rawElevation.set(1);
            // Cast directional shadow opposite to light/cursor position
            rawShadowX.set(-normX * 16);
            rawShadowYShift.set(-normY * 8);
          }
          // Subtle 3D magnetic tilt toward pointer
          rawRotateX.set(-normY * 1.75);
          rawRotateY.set(normX * 1.75);
        } else {
          // Pre-hover approach phase: card dynamically lifts, scales & shifts shadow away from approaching cursor
          rawProximity.set(Math.min(0.84, easedProx * 0.84));
          rawLiftY.set(-easedProx * 5);
          rawScale.set(1 + easedProx * 0.008);
          rawElevation.set(easedProx * 0.6);
          rawShadowX.set(-normX * easedProx * 8);
          rawShadowYShift.set(-normY * easedProx * 4);
          rawRotateX.set(-normY * easedProx * 1.15);
          rawRotateY.set(normX * easedProx * 1.15);
        }
      } else {
        rawProximity.set(0);
        rawLiftY.set(0);
        rawScale.set(1);
        rawRotateX.set(0);
        rawRotateY.set(0);
        rawElevation.set(0);
        rawShadowX.set(0);
        rawShadowYShift.set(0);
      }
    };

    const handlePointerUpGlobal = () => {
      if (isPressedRef.current) {
        isPressedRef.current = false;
        if (isHovered) {
          rawLiftY.set(-10);
          rawScale.set(1.018);
          rawElevation.set(1);
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerUpGlobal, { passive: true });
    document.addEventListener('mouseleave', resetMotion);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUpGlobal);
      document.removeEventListener('mouseleave', resetMotion);
    };
  }, [
    isHovered,
    prefersReducedMotion,
    proximityRadius,
    rawElevation,
    rawLiftY,
    rawProximity,
    rawRotateX,
    rawRotateY,
    rawScale,
    rawShadowX,
    rawShadowYShift,
    rawX,
    rawY,
  ]);

  const surfaceGlowBg = useMotionTemplate`radial-gradient(440px circle at ${springX}px ${springY}px, ${tokens.surfaceGlow}, transparent 72%)`;
  const borderGlowBg = useMotionTemplate`radial-gradient(300px circle at ${springX}px ${springY}px, ${tokens.borderGlow}, transparent 68%)`;

  return (
    <motion.div
      ref={cardRef}
      onMouseEnter={() => {
        if (!prefersReducedMotion) setIsHovered(true);
      }}
      onMouseLeave={() => setIsHovered(false)}
      onPointerDown={() => {
        if (!prefersReducedMotion) {
          isPressedRef.current = true;
          rawLiftY.set(-2);
          rawScale.set(0.994);
          rawElevation.set(0.55);
        }
      }}
      onPointerUp={() => {
        if (!prefersReducedMotion && isPressedRef.current) {
          isPressedRef.current = false;
          rawLiftY.set(-10);
          rawScale.set(1.018);
          rawElevation.set(1);
        }
      }}
      initial={prefersReducedMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={prefersReducedMotion ? { duration: 0 } : { opacity: { duration: 0.24, ease: 'easeOut' } }}
      style={
        prefersReducedMotion
          ? undefined
          : {
              y: liftY,
              scale: liftScale,
              rotateX,
              rotateY,
              transformPerspective: 1100,
              boxShadow: dynamicBoxShadow,
              borderColor: dynamicBorderColor,
            }
      }
      className={`group relative border rounded-xl p-6 bg-slate-900 border-slate-800 will-change-transform ${className}`}
    >
      {/* Clipped proximity, cursor-tracking spotlight & hover ambient glow particles */}
      {!prefersReducedMotion && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] overflow-hidden"
        >
          {/* Ambient interior cursor spotlight */}
          <motion.div
            className="absolute inset-0"
            style={{
              opacity: glowOpacity,
              background: surfaceGlowBg,
            }}
          />

          {/* Dynamic hover-activated ambient glow particles & soft drifting light orbs */}
          <AnimatePresence>
            {isHovered && (
              <motion.div
                key="ambient-particles-layer"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.32, ease: 'easeOut' }}
                className="absolute inset-0"
              >
                {/* Soft atmospheric drifting bokeh orb #1 */}
                <motion.span
                  className="absolute rounded-full"
                  style={{
                    left: '14%',
                    top: '18%',
                    width: 140,
                    height: 140,
                    background: `radial-gradient(circle, ${tokens.orbPrimary} 0%, transparent 70%)`,
                    filter: 'blur(18px)',
                  }}
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{
                    opacity: [0.4, 0.85, 0.45],
                    scale: [0.92, 1.15, 0.96],
                    x: [0, 26, -12, 0],
                    y: [0, -14, 10, 0],
                  }}
                  exit={{ opacity: 0, scale: 0.65 }}
                  transition={{
                    duration: 5.2,
                    repeat: Infinity,
                    ease: 'easeInOut',
                  }}
                />

                {/* Soft atmospheric drifting bokeh orb #2 */}
                <motion.span
                  className="absolute rounded-full"
                  style={{
                    right: '10%',
                    bottom: '12%',
                    width: 165,
                    height: 165,
                    background: `radial-gradient(circle, ${tokens.orbSecondary} 0%, transparent 72%)`,
                    filter: 'blur(20px)',
                  }}
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{
                    opacity: [0.35, 0.78, 0.4],
                    scale: [0.95, 1.18, 0.92],
                    x: [0, -24, 14, 0],
                    y: [0, 14, -12, 0],
                  }}
                  exit={{ opacity: 0, scale: 0.65 }}
                  transition={{
                    duration: 6.0,
                    repeat: Infinity,
                    ease: 'easeInOut',
                    delay: 0.15,
                  }}
                />

                {/* Floating luminous micro-particles */}
                {AMBIENT_PARTICLES.map((p) => (
                  <motion.span
                    key={p.id}
                    className="absolute rounded-full"
                    style={{
                      left: p.left,
                      top: p.top,
                      width: p.size,
                      height: p.size,
                      backgroundColor: p.bright ? tokens.particleBright : tokens.particleSoft,
                      boxShadow: tokens.particleShadow,
                      filter: `blur(${p.blur}px)`,
                    }}
                    initial={{ opacity: 0, scale: 0.3 }}
                    animate={{
                      opacity: [0.18, p.bright ? 0.88 : 0.62, 0.22],
                      scale: [0.82, 1.28, 0.88],
                      x: [0, p.dx, -p.dx * 0.45, 0],
                      y: [0, p.dy, p.dy * 0.35, 0],
                    }}
                    exit={{
                      opacity: 0,
                      scale: 0.25,
                      transition: { duration: 0.22 },
                    }}
                    transition={{
                      duration: p.duration,
                      delay: p.delay,
                      repeat: Infinity,
                      ease: 'easeInOut',
                    }}
                  />
                ))}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Crisp 1px perimeter border glow responding to cursor proximity */}
          <motion.div
            className="absolute inset-0 rounded-[inherit] p-px"
            style={{
              opacity: glowOpacity,
              background: borderGlowBg,
              WebkitMask:
                'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              WebkitMaskComposite: 'xor',
              maskComposite: 'exclude',
            }}
          />

          {/* Subtle top-edge sheen highlight driven by proximity elevation */}
          <motion.div
            style={{ opacity: elevation }}
            className={`absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent ${tokens.sheenClass} to-transparent`}
          />
        </div>
      )}

      <div className={`relative z-10 ${contentClassName}`}>{children}</div>
    </motion.div>
  );
};

export interface BackupDetailMetric {
  label: string;
  value: string;
  hint?: string;
}

interface BackupDetailsDrawerProps {
  accent?: GlowAccent;
  title?: string;
  summaryBadge?: string;
  metrics: BackupDetailMetric[];
  footerNote?: string;
  className?: string;
}

export const BackupDetailsDrawer: React.FC<BackupDetailsDrawerProps> = ({
  accent = 'blue',
  title = 'Rincian Data Cadangan',
  summaryBadge,
  metrics,
  footerNote,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const tokens = ACCENT_TOKENS[accent];

  return (
    <div className={className}>
      <motion.button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((prev) => !prev)}
        whileHover={prefersReducedMotion ? undefined : { y: -1 }}
        whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
        transition={{ type: 'spring', stiffness: 460, damping: 24, mass: 0.7 }}
        className={`w-full min-h-[42px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
          expanded
            ? tokens.drawerActiveBtnClass
            : 'bg-slate-950/55 border-slate-800/90 text-slate-200 hover:bg-slate-800/70 hover:border-slate-700 hover:text-white'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Database className={`h-3.5 w-3.5 shrink-0 ${tokens.drawerIconClass}`} />
          <span className="truncate">
            {expanded ? `Sembunyikan ${title}` : `Lihat ${title}`}
          </span>
        </span>

        <span className="flex items-center gap-2 shrink-0">
          {summaryBadge && (
            <span
              className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-mono tabular-nums ${tokens.drawerBadgeClass}`}
            >
              {summaryBadge}
            </span>
          )}
          <motion.span
            className="inline-flex items-center justify-center"
            animate={{
              rotate: expanded ? 180 : 0,
              scale: expanded ? 1.08 : 1,
            }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { type: 'spring', stiffness: 420, damping: 18, mass: 0.65 }
            }
          >
            <ChevronDown className="h-4 w-4 text-slate-400" />
          </motion.span>
        </span>
      </motion.button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            id={panelId}
            key="backup-details-panel"
            initial={
              prefersReducedMotion
                ? { height: 'auto', opacity: 1, marginTop: 10 }
                : { height: 0, opacity: 0, marginTop: 0 }
            }
            animate={{
              height: 'auto',
              opacity: 1,
              marginTop: 10,
              transition: prefersReducedMotion
                ? { duration: 0 }
                : {
                    height: { type: 'spring', stiffness: 300, damping: 23, mass: 0.85 },
                    marginTop: { type: 'spring', stiffness: 300, damping: 23, mass: 0.85 },
                    opacity: { duration: 0.22, ease: 'easeOut' },
                  },
            }}
            exit={
              prefersReducedMotion
                ? { height: 0, opacity: 0, marginTop: 0, transition: { duration: 0 } }
                : {
                    height: 0,
                    opacity: 0,
                    marginTop: 0,
                    transition: {
                      height: { type: 'spring', stiffness: 380, damping: 30, mass: 0.78 },
                      marginTop: { type: 'spring', stiffness: 380, damping: 30, mass: 0.78 },
                      opacity: { duration: 0.16, ease: 'easeIn' },
                    },
                  }
            }
            className="overflow-hidden"
          >
            <motion.div
              initial={prefersReducedMotion ? false : { y: -8, scale: 0.98, opacity: 0 }}
              animate={{ y: 0, scale: 1, opacity: 1 }}
              exit={prefersReducedMotion ? undefined : { y: -6, scale: 0.985, opacity: 0 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { type: 'spring', stiffness: 340, damping: 22, mass: 0.8 }
              }
              className="origin-top rounded-xl bg-slate-950/75 border border-slate-800/90 p-4 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {metrics.map((item, idx) => (
                  <motion.div
                    key={item.label}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : {
                            delay: idx * 0.035,
                            type: 'spring',
                            stiffness: 380,
                            damping: 24,
                          }
                    }
                    className="rounded-lg bg-slate-900/85 border border-slate-800/80 px-3 py-2.5 space-y-0.5"
                  >
                    <div className="text-xs font-medium text-slate-400 truncate">
                      {item.label}
                    </div>
                    <div className="text-xs font-bold font-mono tabular-nums text-white truncate">
                      {item.value}
                    </div>
                    {item.hint && (
                      <div className="text-xs text-slate-400 leading-snug truncate">
                        {item.hint}
                      </div>
                    )}
                  </motion.div>
                ))}
              </div>

              {footerNote && (
                <div className="pt-2.5 border-t border-slate-800/80 flex items-center gap-2 text-xs text-slate-400">
                  <ShieldCheck className={`h-3.5 w-3.5 shrink-0 ${tokens.drawerIconClass}`} />
                  <span className="leading-snug">{footerNote}</span>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export type SparklineTone = 'blue' | 'emerald' | 'amber' | 'rose';

export interface SparklineMiniStatItem {
  label: string;
  value: string;
  deltaLabel?: string;
  tone?: SparklineTone;
  series: number[];
}

const SPARKLINE_TONE_STYLES: Record<
  SparklineTone,
  { stroke: string; fillTop: string; dot: string; deltaClass: string }
> = {
  blue: {
    stroke: '#60a5fa',
    fillTop: 'rgba(96, 165, 250, 0.28)',
    dot: '#93c5fd',
    deltaClass: 'text-blue-300',
  },
  emerald: {
    stroke: '#34d399',
    fillTop: 'rgba(52, 211, 153, 0.28)',
    dot: '#6ee7b7',
    deltaClass: 'text-emerald-300',
  },
  amber: {
    stroke: '#fbbf24',
    fillTop: 'rgba(251, 191, 36, 0.28)',
    dot: '#fcd34d',
    deltaClass: 'text-amber-300',
  },
  rose: {
    stroke: '#fb7185',
    fillTop: 'rgba(251, 113, 133, 0.26)',
    dot: '#fda4af',
    deltaClass: 'text-rose-300',
  },
};

function buildSparklineGeometry(series: number[], width = 84, height = 28, pad = 3) {
  const safeSeries =
    Array.isArray(series) && series.length >= 2
      ? series.map((v) => (Number.isFinite(v) ? v : 0))
      : [0, 0];
  const min = Math.min(...safeSeries);
  const max = Math.max(...safeSeries);
  const span = max - min;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;

  const points = safeSeries.map((val, idx) => {
    const x = pad + (innerW * idx) / (safeSeries.length - 1);
    const ratio = span === 0 ? 0.5 : (val - min) / span;
    const y = pad + innerH * (1 - ratio);
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
  });

  // Smooth monotone-like quadratic curve through midpoints
  let linePath = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const midX = Number(((prev.x + curr.x) / 2).toFixed(2));
    const midY = Number(((prev.y + curr.y) / 2).toFixed(2));
    if (i === 1) {
      linePath += ` L ${midX} ${midY}`;
    } else {
      linePath += ` Q ${prev.x} ${prev.y}, ${midX} ${midY}`;
    }
    if (i === points.length - 1) {
      linePath += ` Q ${curr.x} ${curr.y}, ${curr.x} ${curr.y}`;
    }
  }

  const last = points[points.length - 1];
  const first = points[0];
  const areaPath = `${linePath} L ${last.x} ${height} L ${first.x} ${height} Z`;

  return { linePath, areaPath, lastPoint: last };
}

interface MiniSparklineStatsRowProps {
  items: SparklineMiniStatItem[];
  className?: string;
}

export const MiniSparklineStatsRow: React.FC<MiniSparklineStatsRowProps> = ({
  items,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const baseGradId = useId().replace(/:/g, '');

  return (
    <div className={`grid grid-cols-1 sm:grid-cols-3 gap-2.5 ${className}`}>
      {items.map((item, idx) => {
        const tone = item.tone ?? 'blue';
        const toneStyle = SPARKLINE_TONE_STYLES[tone];
        const gradId = `${baseGradId}-spark-${idx}`;
        const { linePath, areaPath, lastPoint } = buildSparklineGeometry(item.series);

        return (
          <div
            key={item.label}
            className="rounded-xl bg-slate-950/60 border border-slate-800/85 px-3.5 py-2.5 flex items-center justify-between gap-3 min-w-0"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs font-medium text-slate-400 truncate">
                  {item.label}
                </span>
                {item.deltaLabel && (
                  <span
                    className={`text-xs font-mono tabular-nums font-semibold shrink-0 ${toneStyle.deltaClass}`}
                  >
                    {item.deltaLabel}
                  </span>
                )}
              </div>
              <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-white truncate">
                {item.value}
              </div>
            </div>

            <svg
              width="84"
              height="28"
              viewBox="0 0 84 28"
              fill="none"
              aria-hidden="true"
              className="shrink-0 overflow-visible"
            >
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={toneStyle.fillTop} />
                  <stop offset="100%" stopColor="rgba(15, 23, 42, 0)" />
                </linearGradient>
              </defs>
              <path d={areaPath} fill={`url(#${gradId})`} />
              <motion.path
                d={linePath}
                stroke={toneStyle.stroke}
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={prefersReducedMotion ? false : { pathLength: 0, opacity: 0.4 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : {
                        pathLength: { duration: 0.65, delay: idx * 0.08, ease: [0.22, 1, 0.36, 1] },
                        opacity: { duration: 0.3, delay: idx * 0.08 },
                      }
                }
              />
              <motion.circle
                cx={lastPoint.x}
                cy={lastPoint.y}
                r="2.4"
                fill={toneStyle.dot}
                initial={prefersReducedMotion ? false : { scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { delay: 0.45 + idx * 0.08, type: 'spring', stiffness: 420, damping: 20 }
                }
              />
            </svg>
          </div>
        );
      })}
    </div>
  );
};

export interface FinancialSummaryHighlight {
  label: string;
  value: string;
  note?: string;
  tone?: SparklineTone;
}

export interface FinancialSummaryBreakdownRow {
  label: string;
  value: string;
  meta?: string;
}

export interface FinancialSummaryModalButtonProps {
  accent?: GlowAccent;
  buttonLabel?: string;
  buttonBadge?: string;
  modalTitle: string;
  modalSubtitle?: string;
  highlights: FinancialSummaryHighlight[];
  breakdownTitle?: string;
  breakdownRows?: FinancialSummaryBreakdownRow[];
  footerNote?: string;
  className?: string;
}

const HIGHLIGHT_TONE_CLASSES: Record<
  SparklineTone,
  { valueClass: string; borderClass: string }
> = {
  blue: {
    valueClass: 'text-blue-300',
    borderClass: 'border-blue-500/25',
  },
  emerald: {
    valueClass: 'text-emerald-300',
    borderClass: 'border-emerald-500/25',
  },
  amber: {
    valueClass: 'text-amber-300',
    borderClass: 'border-amber-500/25',
  },
  rose: {
    valueClass: 'text-rose-300',
    borderClass: 'border-rose-500/25',
  },
};

export const FinancialSummaryModalButton: React.FC<FinancialSummaryModalButtonProps> = ({
  accent = 'blue',
  buttonLabel = 'Ringkasan Data Finansial',
  buttonBadge,
  modalTitle,
  modalSubtitle,
  highlights,
  breakdownTitle = 'Rincian Komponen Utama',
  breakdownRows = [],
  footerNote,
  className = '',
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [isOpen, setIsOpen] = useState(false);
  const titleId = useId();
  const tokens = ACCENT_TOKENS[accent];

  useEscapeClose(isOpen, () => setIsOpen(false));

  const modalNode =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {isOpen && (
              <div className="fixed inset-0 z-[10050] flex items-center justify-center p-4">
                <motion.div
                  key="fin-summary-backdrop"
                  aria-hidden="true"
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0 }}
                  transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.18 }}
                  onClick={() => setIsOpen(false)}
                  className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs"
                />

                <motion.div
                  key="fin-summary-dialog"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={titleId}
                  initial={
                    prefersReducedMotion
                      ? { opacity: 1, scale: 1, y: 0 }
                      : { opacity: 0, scale: 0.94, y: 14 }
                  }
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, scale: 0.96, y: 8, transition: { duration: 0.15 } }
                  }
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { type: 'spring', stiffness: 420, damping: 28, mass: 0.72 }
                  }
                  className="relative z-10 w-full max-w-2xl max-h-[86vh] flex flex-col rounded-2xl bg-slate-900 border border-slate-700/90 text-white shadow-2xl overflow-hidden"
                >
                  {/* Header */}
                  <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-slate-800 shrink-0">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`p-2.5 rounded-xl border shrink-0 ${tokens.modalIconWrapClass}`}
                      >
                        <FileBarChart2 className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <h3
                          id={titleId}
                          className="text-base font-bold tracking-tight text-white"
                        >
                          {modalTitle}
                        </h3>
                        {modalSubtitle && (
                          <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                            {modalSubtitle}
                          </p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsOpen(false)}
                      aria-label="Tutup ringkasan data finansial"
                      className={`inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-lg border border-slate-700/80 bg-slate-800/70 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 ${tokens.modalCloseRingClass}`}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Scrollable Body */}
                  <div className="p-6 overflow-y-auto space-y-5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {highlights.map((item, idx) => {
                        const toneStyle = item.tone ? HIGHLIGHT_TONE_CLASSES[item.tone] : null;
                        return (
                          <motion.div
                            key={item.label}
                            initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={
                              prefersReducedMotion
                                ? { duration: 0 }
                                : {
                                    delay: idx * 0.04,
                                    type: 'spring',
                                    stiffness: 400,
                                    damping: 26,
                                  }
                            }
                            className={`rounded-xl bg-slate-950/75 border p-4 space-y-1 ${
                              toneStyle ? toneStyle.borderClass : 'border-slate-800'
                            }`}
                          >
                            <div className="text-xs font-medium text-slate-400">
                              {item.label}
                            </div>
                            <div
                              className={`text-base sm:text-lg font-bold font-mono tabular-nums ${
                                toneStyle ? toneStyle.valueClass : 'text-white'
                              }`}
                            >
                              {item.value}
                            </div>
                            {item.note && (
                              <div className="text-xs text-slate-300 leading-snug">
                                {item.note}
                              </div>
                            )}
                          </motion.div>
                        );
                      })}
                    </div>

                    {breakdownRows.length > 0 && (
                      <div className="rounded-xl bg-slate-950/65 border border-slate-800 overflow-hidden">
                        <div className="px-4 py-2.5 border-b border-slate-800/90 text-xs font-semibold text-slate-300">
                          {breakdownTitle}
                        </div>
                        <div className="divide-y divide-slate-800/80">
                          {breakdownRows.map((row) => (
                            <div
                              key={`${row.label}-${row.meta ?? ''}`}
                              className="px-4 py-3 flex items-center justify-between gap-4"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-slate-100 truncate">
                                  {row.label}
                                </div>
                                {row.meta && (
                                  <div className="text-xs text-slate-400 truncate mt-0.5">
                                    {row.meta}
                                  </div>
                                )}
                              </div>
                              <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-white shrink-0">
                                {row.value}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Footer */}
                  <div className="px-6 py-4 border-t border-slate-800 bg-slate-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                    {footerNote ? (
                      <div className="flex items-center gap-2 text-xs text-slate-400 min-w-0">
                        <ShieldCheck className={`h-4 w-4 shrink-0 ${tokens.drawerIconClass}`} />
                        <span className="leading-snug">{footerNote}</span>
                      </div>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={() => setIsOpen(false)}
                      className={`inline-flex items-center justify-center min-h-[40px] px-4 py-2 rounded-xl bg-white text-slate-900 hover:bg-slate-100 text-xs font-bold transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 ${tokens.modalCloseRingClass}`}
                    >
                      Tutup Ringkasan
                    </button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <>
      <motion.button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => setIsOpen(true)}
        whileHover={prefersReducedMotion ? undefined : { y: -1, scale: 1.008 }}
        whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
        transition={{ type: 'spring', stiffness: 460, damping: 24, mass: 0.65 }}
        className={`w-full min-h-[42px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 ${tokens.modalBtnClass} ${className}`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <FileBarChart2 className={`h-3.5 w-3.5 shrink-0 ${tokens.drawerIconClass}`} />
          <span className="truncate">{buttonLabel}</span>
        </span>

        <span className="flex items-center gap-2 shrink-0">
          {buttonBadge && (
            <span
              className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-mono tabular-nums ${tokens.drawerBadgeClass}`}
            >
              {buttonBadge}
            </span>
          )}
          <ArrowUpRight className="h-4 w-4 shrink-0" />
        </span>
      </motion.button>
      {modalNode}
    </>
  );
};


