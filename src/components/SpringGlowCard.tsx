import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from 'motion/react';
import { ChevronDown, Database, ShieldCheck } from 'lucide-react';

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
    hoverBorder: string;
    hoverShadow: string;
    restShadow: string;
    sheenClass: string;
    particleSoft: string;
    particleBright: string;
    particleShadow: string;
    orbPrimary: string;
    orbSecondary: string;
    drawerIconClass: string;
    drawerActiveBtnClass: string;
    drawerBadgeClass: string;
  }
> = {
  blue: {
    surfaceGlow: 'rgba(59, 130, 246, 0.16)',
    borderGlow: 'rgba(96, 165, 250, 0.72)',
    hoverBorder: 'rgba(96, 165, 250, 0.5)',
    hoverShadow:
      '0 28px 60px -16px rgba(2, 6, 23, 0.85), 0 14px 32px -12px rgba(59, 130, 246, 0.3), 0 0 0 1px rgba(96, 165, 250, 0.22)',
    restShadow:
      '0 18px 40px -16px rgba(2, 6, 23, 0.65), 0 4px 14px -4px rgba(15, 23, 42, 0.42)',
    sheenClass: 'via-blue-400/60',
    particleSoft: 'rgba(96, 165, 250, 0.65)',
    particleBright: 'rgba(186, 230, 253, 0.9)',
    particleShadow: '0 0 12px 2px rgba(59, 130, 246, 0.55)',
    orbPrimary: 'rgba(59, 130, 246, 0.2)',
    orbSecondary: 'rgba(56, 189, 248, 0.14)',
    drawerIconClass: 'text-blue-400',
    drawerActiveBtnClass: 'border-blue-500/45 bg-blue-500/12 text-white',
    drawerBadgeClass: 'bg-blue-500/15 text-blue-300 border-blue-400/25',
  },
  amber: {
    surfaceGlow: 'rgba(245, 158, 11, 0.15)',
    borderGlow: 'rgba(251, 191, 36, 0.68)',
    hoverBorder: 'rgba(251, 191, 36, 0.45)',
    hoverShadow:
      '0 28px 60px -16px rgba(2, 6, 23, 0.84), 0 14px 32px -12px rgba(245, 158, 11, 0.24), 0 0 0 1px rgba(251, 191, 36, 0.2)',
    restShadow:
      '0 16px 36px -14px rgba(2, 6, 23, 0.58), 0 4px 12px -4px rgba(15, 23, 42, 0.36)',
    sheenClass: 'via-amber-400/60',
    particleSoft: 'rgba(251, 191, 36, 0.62)',
    particleBright: 'rgba(254, 243, 199, 0.88)',
    particleShadow: '0 0 12px 2px rgba(245, 158, 11, 0.52)',
    orbPrimary: 'rgba(245, 158, 11, 0.18)',
    orbSecondary: 'rgba(251, 191, 36, 0.12)',
    drawerIconClass: 'text-amber-400',
    drawerActiveBtnClass: 'border-amber-400/45 bg-amber-500/12 text-white',
    drawerBadgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/25',
  },
};

export const SpringGlowCard: React.FC<SpringGlowCardProps> = ({
  children,
  className = '',
  contentClassName = '',
  accent = 'blue',
  proximityRadius = 160,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const tokens = ACCENT_TOKENS[accent];

  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const rawProximity = useMotionValue(0);

  const springX = useSpring(rawX, { stiffness: 280, damping: 24, mass: 0.45 });
  const springY = useSpring(rawY, { stiffness: 280, damping: 24, mass: 0.45 });
  const glowOpacity = useSpring(rawProximity, { stiffness: 220, damping: 26, mass: 0.5 });

  useEffect(() => {
    if (prefersReducedMotion) {
      rawProximity.set(0);
      return;
    }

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
        const normalized = 1 - dist / proximityRadius;
        rawProximity.set(dist === 0 ? 1 : Math.min(0.85, normalized * 0.85));
      } else {
        rawProximity.set(0);
      }
    };

    const handlePointerLeave = () => {
      rawProximity.set(0);
      setIsHovered(false);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('mouseleave', handlePointerLeave);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('mouseleave', handlePointerLeave);
    };
  }, [prefersReducedMotion, proximityRadius, rawProximity, rawX, rawY]);

  const surfaceGlowBg = useMotionTemplate`radial-gradient(420px circle at ${springX}px ${springY}px, ${tokens.surfaceGlow}, transparent 72%)`;
  const borderGlowBg = useMotionTemplate`radial-gradient(280px circle at ${springX}px ${springY}px, ${tokens.borderGlow}, transparent 68%)`;

  return (
    <motion.div
      ref={cardRef}
      onMouseEnter={() => {
        if (!prefersReducedMotion) setIsHovered(true);
      }}
      onMouseLeave={() => setIsHovered(false)}
      initial={
        prefersReducedMotion
          ? false
          : {
              opacity: 0,
              y: 12,
              scale: 0.992,
              boxShadow: tokens.restShadow,
            }
      }
      animate={{
        opacity: 1,
        y: 0,
        scale: 1,
        borderColor: 'rgb(30, 41, 59)',
        boxShadow: tokens.restShadow,
      }}
      whileHover={
        prefersReducedMotion
          ? undefined
          : {
              y: -6,
              scale: 1.012,
              borderColor: tokens.hoverBorder,
              boxShadow: tokens.hoverShadow,
            }
      }
      whileTap={
        prefersReducedMotion
          ? undefined
          : {
              y: -2,
              scale: 0.997,
            }
      }
      transition={
        prefersReducedMotion
          ? { duration: 0 }
          : {
              y: { type: 'spring', stiffness: 420, damping: 17, mass: 0.72 },
              scale: { type: 'spring', stiffness: 440, damping: 18, mass: 0.7 },
              boxShadow: { duration: 0.28, ease: [0.22, 1, 0.36, 1] },
              borderColor: { duration: 0.24, ease: [0.22, 1, 0.36, 1] },
              opacity: { duration: 0.24, ease: 'easeOut' },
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

          {/* Subtle top-edge sheen highlight on hover */}
          <div
            className={`absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent ${tokens.sheenClass} to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300`}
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
              className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-mono tabular-nums ${tokens.drawerBadgeClass}`}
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
                    <div className="text-[11px] font-medium text-slate-400 truncate">
                      {item.label}
                    </div>
                    <div className="text-xs font-bold font-mono tabular-nums text-white truncate">
                      {item.value}
                    </div>
                    {item.hint && (
                      <div className="text-[10px] text-slate-400 leading-snug truncate">
                        {item.hint}
                      </div>
                    )}
                  </motion.div>
                ))}
              </div>

              {footerNote && (
                <div className="pt-2.5 border-t border-slate-800/80 flex items-center gap-2 text-[11px] text-slate-400">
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
