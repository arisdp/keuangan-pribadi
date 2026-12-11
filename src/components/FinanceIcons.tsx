import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Banknote,
  Coins,
  Landmark,
  Smartphone,
  Wallet,
  PiggyBank,
  ShieldCheck,
  TrendingUp,
  TrendingDown,
  Gem,
  LineChart,
  BarChart3,
  ArrowLeftRight,
  CreditCard,
  Receipt,
  FileSpreadsheet,
  Percent,
  Scale,
  Briefcase,
  Building2,
  Award,
  Gift,
  Utensils,
  Coffee,
  ShoppingCart,
  ShoppingBag,
  Shirt,
  Laptop,
  Package,
  Home,
  Zap,
  Droplets,
  Wifi,
  Phone,
  Wrench,
  KeyRound,
  Car,
  CarTaxiFront,
  Bike,
  Fuel,
  Bus,
  TrainFront,
  TramFront,
  Ship,
  Plane,
  PlaneTakeoff,
  MapPin,
  HeartPulse,
  Pill,
  Stethoscope,
  Shield,
  Dumbbell,
  Film,
  Music,
  Gamepad2,
  Tv,
  Sparkles,
  GraduationCap,
  BookOpen,
  Users,
  Baby,
  PawPrint,
  HandHeart,
  HeartHandshake,
  Store,
  Tag,
  Layers,
  Clock,
  AlertCircle,
  Search,
  RotateCcw,
  Check,
  ChevronDown,
  X,
} from 'lucide-react';
import {
  ACCOUNT_BRAND_CATALOG,
  AccountBrandSpec,
  ICON_PICKER_FILTER_TABS,
  IconPickerFilterType,
  ResolvedEntityIcon,
  SEMANTIC_ICON_CATALOG,
  SemanticIconSpec,
  SemanticLucideName,
  SemanticTone,
  getBrandPickerFilterType,
  inferInitialIconPickerFilter,
  resolveAccountVisual,
  resolveCategoryVisual,
  resolveCoaVisual,
  toBrandIconKey,
  toSemanticIconKey,
} from '../utils/iconRegistry';
import { AccountCOA } from '../coaUtils';
import { CategoryNode } from '../categoryHierarchy';

export type FinanceIconSize = 'xs' | 'sm' | 'md' | 'lg';

const CONTAINER_SIZE_CLASSES: Record<FinanceIconSize, string> = {
  xs: 'w-5 h-5 rounded-md',
  sm: 'w-7 h-7 rounded-lg',
  md: 'w-9 h-9 rounded-xl',
  lg: 'w-11 h-11 rounded-xl',
};

const INNER_ICON_SIZE_CLASSES: Record<FinanceIconSize, string> = {
  xs: 'w-3 h-3',
  sm: 'w-3.5 h-3.5',
  md: 'w-4 h-4',
  lg: 'w-5 h-5',
};

const TONE_CLASSES: Record<SemanticTone, string> = {
  emerald:
    'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/70',
  teal:
    'bg-teal-50 text-teal-700 ring-1 ring-teal-200/80 dark:bg-teal-950/60 dark:text-teal-300 dark:ring-teal-800/70',
  blue:
    'bg-blue-50 text-blue-700 ring-1 ring-blue-200/80 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-800/70',
  indigo:
    'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800/70',
  violet:
    'bg-violet-50 text-violet-700 ring-1 ring-violet-200/80 dark:bg-violet-950/60 dark:text-violet-300 dark:ring-violet-800/70',
  amber:
    'bg-amber-50 text-amber-700 ring-1 ring-amber-200/80 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800/70',
  orange:
    'bg-orange-50 text-orange-700 ring-1 ring-orange-200/80 dark:bg-orange-950/60 dark:text-orange-300 dark:ring-orange-800/70',
  rose:
    'bg-rose-50 text-rose-700 ring-1 ring-rose-200/80 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800/70',
  pink:
    'bg-pink-50 text-pink-700 ring-1 ring-pink-200/80 dark:bg-pink-950/60 dark:text-pink-300 dark:ring-pink-800/70',
  cyan:
    'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-200/80 dark:bg-cyan-950/60 dark:text-cyan-300 dark:ring-cyan-800/70',
  slate:
    'bg-slate-100 text-slate-600 ring-1 ring-slate-200/90 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
};

const MrtTrainIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {/* Tunnel arch */}
    <path d="M3 16V11a9 9 0 0 1 18 0v5" />
    {/* Modern MRT train front */}
    <rect x="7" y="7" width="10" height="10" rx="2.5" />
    <path d="M7 12h10" />
    <circle cx="9.5" cy="14.5" r="0.8" fill="currentColor" stroke="none" />
    <circle cx="14.5" cy="14.5" r="0.8" fill="currentColor" stroke="none" />
    {/* Tracks */}
    <path d="m8 17-2 4" />
    <path d="m16 17 2 4" />
    <path d="M7 19.5h10" />
  </svg>
);

const GlobePlaneIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {/* Earth globe with latitude & meridian */}
    <path d="M18.9 14A8.5 8.5 0 1 1 11 4.1" />
    <path d="M2.6 12.5h13" />
    <path d="M10.5 4.2a12.5 12.5 0 0 0-3 8.3c0 3.2 1.1 6.2 3 8.3" />
    <path d="M10.5 4.2a12.5 12.5 0 0 1 2.7 5.3" />
    {/* International airplane soaring across upper-right arc */}
    <path d="m21.5 3.5-8.2 4.1 2.5 1.3-1.2 2.5 2.4-.7 1.4 2.4 3.1-9.6Z" />
  </svg>
);

const LUCIDE_ICON_MAP: Record<SemanticLucideName, React.ComponentType<{ className?: string }>> = {
  Banknote,
  Coins,
  Landmark,
  Smartphone,
  Wallet,
  PiggyBank,
  ShieldCheck,
  TrendingUp,
  TrendingDown,
  Gem,
  LineChart,
  BarChart3,
  ArrowLeftRight,
  CreditCard,
  Receipt,
  FileSpreadsheet,
  Percent,
  Scale,
  Briefcase,
  Building2,
  Award,
  Gift,
  Utensils,
  Coffee,
  ShoppingCart,
  ShoppingBag,
  Shirt,
  Laptop,
  Package,
  Home,
  Zap,
  Droplets,
  Wifi,
  Phone,
  Wrench,
  KeyRound,
  Car,
  CarTaxiFront,
  Bike,
  Fuel,
  Bus,
  TrainFront,
  TramFront,
  MrtTrain: MrtTrainIcon,
  Ship,
  Plane,
  PlaneTakeoff,
  GlobePlane: GlobePlaneIcon,
  MapPin,
  HeartPulse,
  Pill,
  Stethoscope,
  Shield,
  Dumbbell,
  Film,
  Music,
  Gamepad2,
  Tv,
  Sparkles,
  GraduationCap,
  BookOpen,
  Users,
  Baby,
  PawPrint,
  HandHeart,
  HeartHandshake,
  Store,
  Tag,
  Layers,
  Clock,
  AlertCircle,
};

// ============================================================================
// 1. AUTHENTIC BRAND-COLORED VECTOR BADGE (BANKS, E-WALLETS, MERCHANTS)
// ============================================================================

const renderBrandSvg = (brand: AccountBrandSpec, size: FinanceIconSize) => {
  const iconCls = INNER_ICON_SIZE_CLASSES[size];

  if (brand.style === 'generic_bank') {
    return <Landmark className={iconCls} />;
  }
  if (brand.style === 'generic_ewallet') {
    return <Smartphone className={iconCls} />;
  }
  if (brand.style === 'generic_card') {
    return <CreditCard className={iconCls} />;
  }
  if (brand.style === 'generic_paylater') {
    return <Clock className={iconCls} />;
  }
  if (brand.style === 'generic_loan') {
    return <Receipt className={iconCls} />;
  }
  if (brand.style === 'cash') {
    return (
      <svg viewBox="0 0 40 40" className="w-full h-full" aria-hidden="true">
        <rect width="40" height="40" rx="10" fill={brand.bg} />
        <rect
          x="7"
          y="12"
          width="26"
          height="16"
          rx="3"
          fill="none"
          stroke={brand.textColor}
          strokeWidth="2.2"
          opacity="0.92"
        />
        <circle cx="20" cy="20" r="3.6" fill={brand.accent || '#A7F3D0'} />
        <circle cx="11.5" cy="20" r="1.4" fill={brand.textColor} opacity="0.8" />
        <circle cx="28.5" cy="20" r="1.4" fill={brand.textColor} opacity="0.8" />
      </svg>
    );
  }
  if (brand.style === 'dual_circle') {
    return (
      <svg viewBox="0 0 40 40" className="w-full h-full" aria-hidden="true">
        <rect width="40" height="40" rx="10" fill={brand.bg} />
        <circle cx="15.5" cy="20" r="8.5" fill="#EB001B" />
        <circle cx="24.5" cy="20" r="8.5" fill="#F79E1B" fillOpacity="0.92" />
      </svg>
    );
  }

  const textLen = brand.monogram.length;
  const fontSize = textLen <= 1 ? 18 : textLen === 2 ? 15 : textLen === 3 ? 12.2 : 10.2;

  return (
    <svg viewBox="0 0 40 40" className="w-full h-full" aria-hidden="true">
      <rect width="40" height="40" rx="10" fill={brand.bg} />

      {/* Brand-inspired authentic visual motifs */}
      {brand.style === 'ribbon' && brand.accent && (
        <>
          <path d="M0 9 C12 4, 24 14, 40 7 L40 12 C24 19, 12 9, 0 14 Z" fill={brand.accent} opacity="0.95" />
          <rect x="0" y="34.5" width="40" height="5.5" fill={brand.accent} opacity="0.22" />
        </>
      )}

      {brand.style === 'corner' && brand.accent && (
        <>
          <polygon points="26,0 40,0 40,14" fill={brand.accent} opacity="0.95" />
          <circle cx="6" cy="34" r="5" fill={brand.accent} opacity="0.22" />
        </>
      )}

      {brand.style === 'wave' && brand.accent && (
        <path
          d="M0 29 Q10 23 20 28 T40 26 L40 40 L0 40 Z"
          fill={brand.accent}
          opacity="0.38"
        />
      )}

      {brand.style === 'visa_bar' && brand.accent && (
        <>
          <rect x="0" y="0" width="40" height="6" fill="#2563EB" opacity="0.55" />
          <rect x="0" y="34" width="40" height="6" fill={brand.accent} />
        </>
      )}

      {brand.style === 'bag' && brand.accent && (
        <path
          d="M14 11 C14 6.5, 26 6.5, 26 11"
          fill="none"
          stroke={brand.accent}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      )}

      {brand.style === 'star' && brand.accent && (
        <circle cx="31.5" cy="9.5" r="3.4" fill={brand.accent} />
      )}

      <text
        x="20"
        y={brand.style === 'bag' ? '25.5' : brand.style === 'ribbon' ? '25' : '24'}
        textAnchor="middle"
        fill={brand.textColor}
        fontFamily="Inter, ui-sans-serif, system-ui, sans-serif"
        fontWeight="800"
        fontStyle={brand.style === 'visa_bar' ? 'italic' : 'normal'}
        fontSize={fontSize}
        letterSpacing={textLen >= 4 ? '-0.4' : '0.2'}
      >
        {brand.monogram}
      </text>
    </svg>
  );
};

export const BrandSpecBadge: React.FC<{
  brand: AccountBrandSpec;
  size?: FinanceIconSize;
  className?: string;
}> = ({ brand, size = 'md', className = '' }) => {
  const isGenericIcon =
    brand.style === 'generic_bank' ||
    brand.style === 'generic_ewallet' ||
    brand.style === 'generic_card' ||
    brand.style === 'generic_paylater' ||
    brand.style === 'generic_loan';

  return (
    <span
      title={brand.label}
      className={`inline-flex items-center justify-center shrink-0 overflow-hidden shadow-xs select-none ${CONTAINER_SIZE_CLASSES[size]} ${
        isGenericIcon ? 'text-white' : ''
      } ${className}`}
      style={isGenericIcon ? { backgroundColor: brand.bg } : undefined}
    >
      {renderBrandSvg(brand, size)}
    </span>
  );
};

export interface AccountBrandBadgeProps {
  account?: { name?: string; type?: string; iconKey?: string };
  name?: string;
  type?: string;
  iconKey?: string;
  size?: FinanceIconSize;
  className?: string;
}

export const AccountBrandBadge: React.FC<AccountBrandBadgeProps> = ({
  account,
  name,
  type,
  iconKey,
  size = 'md',
  className = '',
}) => {
  const resolved = resolveAccountVisual({
    name: account?.name ?? name,
    type: account?.type ?? type,
    iconKey: account?.iconKey ?? iconKey,
  });

  if (resolved.kind === 'semantic') {
    return <SemanticIconBadge spec={resolved.semantic} size={size} className={className} />;
  }

  return <BrandSpecBadge brand={resolved.brand} size={size} className={className} />;
};

// ============================================================================
// 2. SEMANTIC & BRAND-AWARE ICON BADGES FOR CATEGORIES & COA
// ============================================================================

export interface SemanticIconBadgeProps {
  spec: SemanticIconSpec;
  size?: FinanceIconSize;
  className?: string;
}

export const SemanticIconBadge: React.FC<SemanticIconBadgeProps> = ({
  spec,
  size = 'sm',
  className = '',
}) => {
  const IconComp = LUCIDE_ICON_MAP[spec.lucideName] || Tag;
  return (
    <span
      title={spec.label}
      className={`inline-flex items-center justify-center shrink-0 select-none ${CONTAINER_SIZE_CLASSES[size]} ${TONE_CLASSES[spec.tone]} ${className}`}
    >
      <IconComp className={INNER_ICON_SIZE_CLASSES[size]} />
    </span>
  );
};

export const ResolvedVisualBadge: React.FC<{
  visual: ResolvedEntityIcon;
  size?: FinanceIconSize;
  className?: string;
}> = ({ visual, size = 'sm', className = '' }) => {
  if (visual.kind === 'brand') {
    return <BrandSpecBadge brand={visual.brand} size={size} className={className} />;
  }
  return <SemanticIconBadge spec={visual.semantic} size={size} className={className} />;
};

export interface CategoryIconBadgeProps {
  categoryName?: string;
  transactionType?: string;
  coaCode?: string;
  iconKey?: string;
  categories?: CategoryNode[];
  coaList?: AccountCOA[];
  size?: FinanceIconSize;
  className?: string;
}

export const CategoryIconBadge: React.FC<CategoryIconBadgeProps> = ({
  categoryName,
  transactionType,
  coaCode,
  iconKey,
  categories,
  coaList,
  size = 'sm',
  className = '',
}) => {
  const visual = resolveCategoryVisual({
    name: categoryName,
    transactionType,
    coaCode,
    iconKey,
    categories,
    coaList,
  });
  return <ResolvedVisualBadge visual={visual} size={size} className={className} />;
};

export interface CoaIconBadgeProps {
  coa?: Partial<AccountCOA>;
  code?: string;
  name?: string;
  category?: AccountCOA['category'] | string;
  iconKey?: string;
  coaList?: AccountCOA[];
  size?: FinanceIconSize;
  className?: string;
}

export const CoaIconBadge: React.FC<CoaIconBadgeProps> = ({
  coa,
  code,
  name,
  category,
  iconKey,
  coaList,
  size = 'sm',
  className = '',
}) => {
  const visual = resolveCoaVisual({
    code: coa?.code ?? code,
    name: coa?.name ?? name,
    category: coa?.category ?? category,
    iconKey: coa?.iconKey ?? iconKey,
    coaList,
  });
  return <ResolvedVisualBadge visual={visual} size={size} className={className} />;
};

// ============================================================================
// 3. UNIFIED ICON PICKER POPOVER WITH TYPE FILTERS
//    (Bank, E-Wallet, Kartu Kredit, Merchant & Utilitas, Kategori Umum)
// ============================================================================

export interface IconPickerButtonProps {
  mode: 'account' | 'semantic';
  value?: string;
  onChange: (nextKey: string | undefined) => void;
  /** Preview context used when value is undefined (auto mode) & for smart initial filter */
  autoContext?: {
    name?: string;
    type?: string;
    code?: string;
    category?: string;
    transactionType?: string;
    coaCode?: string;
  };
  buttonLabel?: string;
  compact?: boolean;
  align?: 'left' | 'right';
}

interface UnifiedPickerOption {
  id: string;
  selectKey: string;
  filterType: Exclude<IconPickerFilterType, 'all'>;
  label: string;
  shortLabel: string;
  searchText: string;
  kind: 'brand' | 'semantic';
  brand?: AccountBrandSpec;
  semantic?: SemanticIconSpec;
}

export const IconPickerButton: React.FC<IconPickerButtonProps> = ({
  mode,
  value,
  onChange,
  autoContext,
  buttonLabel,
  compact = false,
  align = 'left',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<IconPickerFilterType>(() =>
    inferInitialIconPickerFilter({
      mode,
      name: autoContext?.name,
      type: autoContext?.type,
      code: autoContext?.code || autoContext?.coaCode,
      category: autoContext?.category,
      transactionType: autoContext?.transactionType,
      value,
    })
  );
  const rootRef = useRef<HTMLDivElement>(null);

  const handleToggleOpen = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        setQuery('');
        setActiveFilter(
          inferInitialIconPickerFilter({
            mode,
            name: autoContext?.name,
            type: autoContext?.type,
            code: autoContext?.code || autoContext?.coaCode,
            category: autoContext?.category,
            transactionType: autoContext?.transactionType,
            value,
          })
        );
      }
      return next;
    });
  };

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const autoVisual: ResolvedEntityIcon = useMemo(() => {
    if (mode === 'account') {
      return resolveAccountVisual({
        name: autoContext?.name,
        type: autoContext?.type,
      });
    }
    if (autoContext?.code && !autoContext?.transactionType) {
      return resolveCoaVisual({
        code: autoContext.code,
        name: autoContext.name,
        category: autoContext.category,
      });
    }
    return resolveCategoryVisual({
      name: autoContext?.name,
      transactionType: autoContext?.transactionType,
      coaCode: autoContext?.coaCode || autoContext?.code,
    });
  }, [
    mode,
    autoContext?.name,
    autoContext?.type,
    autoContext?.code,
    autoContext?.category,
    autoContext?.transactionType,
    autoContext?.coaCode,
  ]);

  const activeVisual: ResolvedEntityIcon = useMemo(() => {
    if (!value) return autoVisual;
    if (mode === 'account') {
      return resolveAccountVisual({
        name: autoContext?.name,
        type: autoContext?.type,
        iconKey: value,
      });
    }
    if (autoContext?.code && !autoContext?.transactionType) {
      return resolveCoaVisual({
        code: autoContext.code,
        name: autoContext.name,
        category: autoContext.category,
        iconKey: value,
      });
    }
    return resolveCategoryVisual({
      name: autoContext?.name,
      transactionType: autoContext?.transactionType,
      coaCode: autoContext?.coaCode || autoContext?.code,
      iconKey: value,
    });
  }, [mode, value, autoVisual, autoContext]);

  const allOptions: UnifiedPickerOption[] = useMemo(() => {
    const brandItems: UnifiedPickerOption[] = ACCOUNT_BRAND_CATALOG.map((brand) => ({
      id: `brand-${brand.key}`,
      selectKey: mode === 'account' ? brand.key : toBrandIconKey(brand.key),
      filterType: getBrandPickerFilterType(brand.group),
      label: brand.label,
      shortLabel: brand.shortLabel,
      searchText: `${brand.label} ${brand.shortLabel} ${brand.monogram} ${brand.keywords.join(' ')}`.toLowerCase(),
      kind: 'brand',
      brand,
    }));

    const semanticItems: UnifiedPickerOption[] = SEMANTIC_ICON_CATALOG.map((spec) => ({
      id: `semantic-${spec.key}`,
      selectKey: mode === 'account' ? toSemanticIconKey(spec.key) : spec.key,
      filterType: spec.group === 'transport_travel' ? 'transport' : 'general',
      label: spec.label,
      shortLabel: spec.label,
      searchText: `${spec.label} ${spec.key} ${spec.keywords.join(' ')}`.toLowerCase(),
      kind: 'semantic',
      semantic: spec,
    }));

    // Place semantic vehicle icons (Pesawat, Kapal, Kereta, Bus, LRT, MRT) ahead of operator badges in the Transportasi tab
    const transportSemantic = semanticItems.filter((item) => item.filterType === 'transport');
    const otherSemantic = semanticItems.filter((item) => item.filterType !== 'transport');
    const nonTransportBrands = brandItems.filter((item) => item.filterType !== 'transport');
    const transportBrands = brandItems.filter((item) => item.filterType === 'transport');

    return [...nonTransportBrands, ...transportSemantic, ...transportBrands, ...otherSemantic];
  }, [mode]);

  const queryMatchedOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter((opt) => opt.searchText.includes(q));
  }, [allOptions, query]);

  const countsByFilter = useMemo(() => {
    const counts: Record<IconPickerFilterType, number> = {
      all: queryMatchedOptions.length,
      bank: 0,
      ewallet: 0,
      credit_card: 0,
      merchant_utility: 0,
      transport: 0,
      general: 0,
    };
    for (const opt of queryMatchedOptions) {
      counts[opt.filterType] += 1;
    }
    return counts;
  }, [queryMatchedOptions]);

  const visibleOptions = useMemo(() => {
    if (activeFilter === 'all') return queryMatchedOptions;
    return queryMatchedOptions.filter((opt) => opt.filterType === activeFilter);
  }, [queryMatchedOptions, activeFilter]);

  const isOptionSelected = (opt: UnifiedPickerOption): boolean => {
    if (!value) return false;
    if (value === opt.selectKey) return true;
    if (opt.kind === 'brand' && opt.brand) {
      return value === opt.brand.key || value === toBrandIconKey(opt.brand.key);
    }
    if (opt.kind === 'semantic' && opt.semantic) {
      return value === opt.semantic.key || value === toSemanticIconKey(opt.semantic.key);
    }
    return false;
  };

  const handleSelect = (nextKey: string | undefined) => {
    onChange(nextKey);
    setOpen(false);
  };

  const activeLabel =
    activeVisual.kind === 'brand'
      ? activeVisual.brand.shortLabel
      : activeVisual.semantic.label;

  const autoLabel =
    autoVisual.kind === 'brand' ? autoVisual.brand.label : autoVisual.semantic.label;

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        onClick={handleToggleOpen}
        title={value ? 'Ubah ikon manual' : 'Ikon otomatis — klik untuk memilih manual'}
        className={`inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors text-left cursor-pointer ${
          compact ? 'px-2 py-1.5' : 'px-2.5 py-2'
        }`}
      >
        <ResolvedVisualBadge visual={activeVisual} size="sm" />
        {!compact && (
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap flex items-center gap-1">
              <span>
                {buttonLabel ||
                  (value
                    ? 'Ikon Manual'
                    : autoVisual.source === 'auto-brand'
                    ? 'Brand Otomatis'
                    : 'Otomatis')}
              </span>
            </div>
            <div className="text-[10px] text-slate-400 dark:text-slate-400 truncate max-w-[125px]">
              {activeLabel || 'Auto'}
            </div>
          </div>
        )}
        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div
          className={`absolute z-50 mt-2 w-[330px] sm:w-[380px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3 space-y-2.5 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
              {mode === 'account' ? 'Pilih Ikon Akun & Brand' : 'Pilih Ikon Kategori, COA & Brand'}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Tutup pemilih ikon"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Search box */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari BCA, GoPay, pesawat, internasional, kapal, kereta, bus, LRT, MRT..."
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Hapus pencarian"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Auto recommended option */}
          <button
            type="button"
            onClick={() => handleSelect(undefined)}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-xs transition-colors cursor-pointer ${
              !value
                ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <ResolvedVisualBadge visual={autoVisual} size="sm" />
              <span className="truncate font-semibold">
                {autoVisual.source === 'auto-brand' ? 'Brand Otomatis: ' : 'Otomatis: '}
                <span className="font-normal">{autoLabel}</span>
              </span>
            </span>
            {!value ? (
              <Check className="w-3.5 h-3.5 shrink-0 text-blue-600" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            )}
          </button>

          {/* Unified Type Filter Chips: Semua, Bank, E-Wallet, Kartu Kredit, Merchant & Utilitas, Kategori Umum */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            {ICON_PICKER_FILTER_TABS.map((tab) => {
              const count = countsByFilter[tab.id];
              const isActive = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFilter(tab.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`text-[10px] font-mono tabular-nums ${
                      isActive
                        ? 'text-slate-300 dark:text-slate-600'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Icon grid */}
          <div className="max-h-60 overflow-y-auto grid grid-cols-3 gap-1.5 pr-0.5">
            {visibleOptions.map((opt) => {
              const selected = isOptionSelected(opt);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelect(opt.selectKey)}
                  title={opt.label}
                  className={`flex flex-col items-center gap-1 p-2 rounded-xl border text-center transition-colors cursor-pointer ${
                    selected
                      ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
                      : 'border-slate-100 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  {opt.kind === 'brand' && opt.brand ? (
                    <BrandSpecBadge brand={opt.brand} size="sm" />
                  ) : opt.semantic ? (
                    <SemanticIconBadge spec={opt.semantic} size="sm" />
                  ) : null}
                  <span className="text-[10px] font-medium text-slate-700 dark:text-slate-300 truncate w-full">
                    {opt.shortLabel}
                  </span>
                </button>
              );
            })}

            {visibleOptions.length === 0 && (
              <div className="col-span-3 py-6 text-center space-y-2">
                <p className="text-xs text-slate-400">
                  Tidak ada ikon cocok di tab ini.
                </p>
                {activeFilter !== 'all' && countsByFilter.all > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveFilter('all')}
                    className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 text-[11px] font-bold hover:bg-blue-100 transition cursor-pointer"
                  >
                    Tampilkan {countsByFilter.all} hasil di Semua
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
