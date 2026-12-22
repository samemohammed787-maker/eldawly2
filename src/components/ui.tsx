import { useEffect, useState } from 'react';
import { Heart, Star, Search, ChevronRight, Store } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { logoCrestImg } from '@/lib/assets';
import { egp, isSafeMediaUrl } from '@/lib/utils';

export function SafeImage({
  src,
  alt,
  className = '',
}: {
  src?: string | null;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || !isSafeMediaUrl(src) || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-dawly-50 to-slate-100 text-dawly-400 dark:from-dawly-950 dark:to-[#0D1626] dark:text-dawly-600 ${className}`}
        aria-label={alt}
      >
        <Store size={24} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function Logo({
  size = 'md',
  inverted = false,
}: {
  size?: 'sm' | 'md' | 'lg';
  inverted?: boolean;
}) {
  const [imgSrc, setImgSrc] = useState('/logo.jpeg');
  const sizes = {
    sm: 'text-lg',
    md: 'text-2xl',
    lg: 'text-3xl',
  };
  const imgSize = {
    sm: 'h-9 w-9',
    md: 'h-11 w-11',
    lg: 'h-16 w-16',
  };
  return (
    <div className="inline-flex items-center gap-2.5 shrink-0 whitespace-nowrap" dir="rtl">
      <div
        className={`${imgSize[size]} shrink-0 overflow-hidden rounded-2xl border-2 ${
          inverted ? 'border-flame-400/80 bg-dawly-500' : 'border-dawly-500/20 bg-dawly-500'
        } shadow-soft`}
      >
        <img
          src={imgSrc}
          alt="شعار الدولي"
          onError={() => {
            if (imgSrc !== logoCrestImg) setImgSrc(logoCrestImg);
          }}
          className="h-full w-full object-cover"
        />
      </div>
      <div className="leading-none text-right">
        <div
          className={`${sizes[size]} font-black ${
            inverted ? 'text-white' : 'text-dawly-600 dark:text-dawly-400'
          }`}
        >
          الدولي
        </div>
        <div
          className={`text-[10px] font-extrabold tracking-widest ${
            inverted ? 'text-flame-300' : 'text-flame-500 dark:text-flame-400'
          }`}
        >
          EL DAWLY
        </div>
      </div>
    </div>
  );
}

export function VendorCard({
  id,
  name,
  image,
  rating,
  deliveryMin,
  deliveryMax,
  subtitle,
  isOpen = true,
  onClick,
}: {
  id: string;
  name: string;
  image: string;
  rating: number;
  deliveryMin: number;
  deliveryMax: number;
  subtitle?: string;
  isOpen?: boolean;
  onClick: () => void;
}) {
  const { isFavorite, toggleFavorite, showToast } = useApp();
  const fav = isFavorite(id);
  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onClick();
      }}
      className="card group flex cursor-pointer flex-col overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300/90 hover:shadow-lift active:scale-[0.99] dark:hover:border-white/20 animate-fade-up"
    >
      <div className="relative h-44 overflow-hidden bg-slate-100 dark:bg-slate-800/80">
        <SafeImage
          src={image}
          alt={name}
          className={`h-full w-full object-cover transition-transform duration-500 group-hover:scale-105 ${!isOpen ? 'opacity-70 grayscale' : ''}`}
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/55 via-black/15 to-transparent" />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleFavorite(id);
            showToast(fav ? 'تم الحذف من المفضلة' : 'تمت الإضافة للمفضلة', 'info');
          }}
          className="absolute left-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 shadow-soft backdrop-blur-md transition-transform active:scale-90 dark:bg-[#0D1320]/90"
          aria-label="المفضلة"
        >
          <Heart
            size={17}
            className={fav ? 'fill-dawly-500 text-dawly-500' : 'text-slate-600 dark:text-slate-300'}
          />
        </button>
        {!isOpen && (
          <div className="absolute inset-x-0 bottom-0 bg-slate-950/80 py-1.5 text-center text-[11px] font-extrabold text-white backdrop-blur-xs">
            مغلق حالياً
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col justify-between p-4">
        <div className="flex items-start justify-between gap-2.5">
          <div className="truncate text-[15px] font-black text-slate-900 dark:text-white">{name}</div>
          <div className="flex shrink-0 items-center gap-1 text-xs font-black text-slate-800 dark:text-slate-100 tabular-nums">
            <Star size={13} className="fill-amber-400 text-amber-400" />
            {rating.toFixed(1)}
          </div>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
          {subtitle && <span className="text-slate-600 dark:text-slate-300">{subtitle}</span>}
          {subtitle && <span aria-hidden>·</span>}
          <span className="tabular-nums">{deliveryMin}-{deliveryMax} دقيقة</span>
          <span aria-hidden>·</span>
          <span className="font-bold text-dawly-600 dark:text-dawly-400">بسعر المكان</span>
        </div>
      </div>
    </div>
  );
}

export function SectionHeader({
  title,
  onSeeAll,
}: {
  title: string;
  onSeeAll?: () => void;
}) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="section-title">{title}</h2>
      {onSeeAll && (
        <button
          type="button"
          onClick={onSeeAll}
          className="flex min-h-[40px] items-center gap-0.5 px-1 text-xs font-extrabold text-dawly-600 transition hover:text-dawly-700 dark:text-dawly-300 whitespace-nowrap shrink-0"
        >
          عرض الكل
          <ChevronRight size={14} className="rotate-180" />
        </button>
      )}
    </div>
  );
}

export function SearchBar({ query, setQuery, placeholder }: { query: string; setQuery: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative">
      <Search size={18} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        className="input-field pr-11 shadow-soft"
      />
    </div>
  );
}

export function ProductCard({
  name,
  description,
  price,
  image,
  available,
  onAdd,
}: {
  name: string;
  description: string;
  price: number;
  image: string;
  available: boolean;
  onAdd: () => void;
}) {
  return (
    <div className="card flex gap-3.5 p-3.5 transition-all duration-150 hover:border-slate-300/90 dark:hover:border-white/15 animate-fade-up">
      <SafeImage
        src={image}
        alt={name}
        className={`h-24 w-24 shrink-0 rounded-2xl border border-slate-100 object-cover dark:border-white/10 ${!available ? 'opacity-40 grayscale' : ''}`}
      />
      <div className="flex min-w-0 flex-1 flex-col justify-between">
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="text-sm font-black text-slate-900 dark:text-white">{name}</div>
            {!available && (
              <span className="shrink-0 text-[11px] font-bold text-red-500">غير متاح</span>
            )}
          </div>
          {description && (
            <div className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {description}
            </div>
          )}
        </div>
        <div className="mt-2.5 flex items-center justify-between">
          <span className="text-[15px] font-black text-dawly-600 dark:text-dawly-400 tabular-nums">{egp(price)}</span>
          <button
            type="button"
            disabled={!available}
            onClick={onAdd}
            className="btn-primary !min-h-[38px] !rounded-xl !px-4 !py-1.5 !text-xs"
          >
            أضف +
          </button>
        </div>
      </div>
    </div>
  );
}

export function QuantityStepper({
  quantity,
  onChange,
}: {
  quantity: number;
  onChange: (delta: number) => void;
}) {
  return (
    <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 px-1.5 py-0.5 dark:border-slate-700">
      <button
        type="button"
        onClick={() => onChange(-1)}
        className="flex h-9 w-9 items-center justify-center rounded-xl text-lg font-black text-dawly-500 transition active:scale-90 hover:bg-slate-100 dark:hover:bg-white/10"
        aria-label="نقص"
      >
        −
      </button>
      <span className="min-w-5 text-center text-sm font-extrabold tabular-nums">{quantity}</span>
      <button
        type="button"
        onClick={() => onChange(1)}
        className="flex h-9 w-9 items-center justify-center rounded-xl text-lg font-black text-dawly-500 transition active:scale-90 hover:bg-slate-100 dark:hover:bg-white/10"
        aria-label="زود"
      >
        +
      </button>
    </div>
  );
}

export function EmptyState({ icon, title, subtitle }: { icon: React.ReactNode; title: string; subtitle?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-dawly-50 text-dawly-500 dark:bg-dawly-900/40">
        {icon}
      </div>
      <div className="font-bold text-slate-700 dark:text-slate-200">{title}</div>
      {subtitle && <div className="max-w-64 text-xs text-slate-400">{subtitle}</div>}
    </div>
  );
}

export function Spinner({ label = 'جاري التحميل...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-14">
      <div className="h-9 w-9 animate-spin rounded-full border-4 border-dawly-100 border-t-dawly-500" />
      <div className="text-xs text-slate-400">{label}</div>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
      <div className="text-sm font-bold text-slate-600 dark:text-slate-300">{message}</div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn-outline !py-2 !text-xs">
          حاول تاني
        </button>
      )}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  showBack = true,
  right,
  onBack,
}: {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  right?: React.ReactNode;
  onBack?: () => void;
}) {
  const { goBack } = useApp();
  return (
    <div className="sticky top-0 z-30 flex min-h-[54px] items-center gap-3 border-b border-slate-200/70 bg-white/92 px-4 py-2.5 backdrop-blur-xl md:static md:mx-auto md:max-w-6xl md:border-b-0 md:bg-transparent md:px-4 md:pt-5 md:pb-1 dark:border-slate-800/80 dark:bg-[#080C14]/92 md:dark:bg-transparent">
      {showBack && (
        <button
          type="button"
          onClick={onBack || goBack}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-700 transition active:scale-90 dark:border-slate-700 dark:bg-[#101725] dark:text-slate-200"
          aria-label="رجوع"
        >
          <ChevronRight size={20} />
        </button>
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-base font-black text-slate-900 md:text-xl dark:text-white">{title}</div>
        {subtitle && <div className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">{subtitle}</div>}
      </div>
      {right}
    </div>
  );
}

export function RatingStars({
  value,
  onChange,
}: {
  value: number;
  onChange?: (v: number) => void;
}) {
  return (
    <div className="flex items-center gap-1" dir="ltr">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          type="button"
          key={n}
          onClick={() => onChange?.(n)}
          className={`flex h-11 w-11 items-center justify-center ${onChange ? 'transition-transform active:scale-125' : 'cursor-default'}`}
          aria-label={`${n} نجوم`}
        >
          <Star
            size={26}
            className={
              n <= value ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-600'
            }
          />
        </button>
      ))}
    </div>
  );
}
