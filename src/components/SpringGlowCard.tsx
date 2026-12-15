import React, { useEffect, useRef } from 'react';
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from 'motion/react';

type GlowAccent = 'blue' | 'amber';

interface SpringGlowCardProps {
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  accent?: GlowAccent;
  proximityRadius?: number;
}

const ACCENT_TOKENS: Record<
  GlowAccent,
  {
    surfaceGlow: string;
    borderGlow: string;
    hoverBorder: string;
    hoverShadow: string;
    restShadow: string;
    sheenClass: string;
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
        // Full glow inside card, smooth proximity ramp as cursor approaches
        rawProximity.set(dist === 0 ? 1 : Math.min(0.85, normalized * 0.85));
      } else {
        rawProximity.set(0);
      }
    };

    const handlePointerLeave = () => {
      rawProximity.set(0);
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
      {/* Clipped proximity & cursor-tracking glow layers */}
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
