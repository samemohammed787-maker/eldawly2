import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Package,
  UtensilsCrossed,
  ShoppingCart,
  Pill,
  MapPin,
  Bell,
  Moon,
  Sun,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  SlidersHorizontal,
  Bike,
  ArrowLeft,
  Sparkles,
  Store,
} from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { Logo, VendorCard, SectionHeader, Spinner, ErrorState, SafeImage } from '@/components/ui';
import { bannerDeliveryImg } from '@/lib/assets';
import {
  fetchActiveAds,
  fetchPharmacies,
  fetchRestaurants,
  fetchStores,
  fetchAllProducts,
  invalidateCatalogCache,
  useAsync,
  warmSearchIndex,
} from '@/lib/api';
import { subscribeFirestoreAds, subscribeFirestoreCatalogCollection } from '@/lib/firebase';
import { supabase } from '@/lib/supabase';
import { cleanAddressText, isPointInActiveZones } from '@/lib/geo';
import { CatalogIndex, normalizeArabicText } from '@/lib/platform';
import { LOCATION_LABEL, egp } from '@/lib/utils';
import type { AppAd, Product } from '@/lib/types';

const SERVICES = [
  {
    key: 'send',
    title: 'ابعت حاجة',
    subtitle: 'من مكان لمكان',
    icon: Package,
    color: 'bg-[#D12028] text-white',
    route: { name: 'send-package' } as const,
  },
  {
    key: 'food',
    title: 'اطلب أكل',
    subtitle: 'بسعر المكان',
    icon: UtensilsCrossed,
    color: 'bg-[#D97706] text-white',
    route: { name: 'food' } as const,
  },
  {
    key: 'market',
    title: 'سوبر ماركت',
    subtitle: 'طلبات البيت',
    icon: ShoppingCart,
    color: 'bg-[#1E2430] text-white dark:bg-slate-700',
    route: { name: 'market' } as const,
  },
  {
    key: 'pharmacy',
    title: 'صيدلية 24/7',
    subtitle: 'دواء وعناية',
    icon: Pill,
    color: 'bg-[#D12028] text-white',
    route: { name: 'pharmacy' } as const,
  },
];

export function HomeScreen() {
  const {
    navigate,
    user,
    addresses,
    selectedAddressId,
    unreadCount,
    dark,
    toggleDark,
    route,
    deliveryZones,
  } = useApp();
  const [searchOpen, setSearchOpen] = useState(route.name === 'search');
  const restaurants = useAsync(fetchRestaurants, []);
  const stores = useAsync(fetchStores, []);
  const pharmacies = useAsync(fetchPharmacies, []);
  const products = useAsync(fetchAllProducts, []);
  const ads = useAsync(fetchActiveAds, []);

  useEffect(() => {
    const dirtyTables = new Set<'ads' | 'restaurants' | 'stores' | 'pharmacies' | 'products'>();
    let flushTimer: number | null = null;

    const flush = () => {
      flushTimer = null;
      if (dirtyTables.size === 0) return;
      const batch = Array.from(dirtyTables);
      dirtyTables.clear();
      let needSearchWarm = false;
      for (const table of batch) {
        invalidateCatalogCache(table);
        if (table === 'ads') ads.reload();
        if (table === 'restaurants') {
          restaurants.reload();
          needSearchWarm = true;
        }
        if (table === 'stores') {
          stores.reload();
          needSearchWarm = true;
        }
        if (table === 'pharmacies') {
          pharmacies.reload();
          needSearchWarm = true;
        }
        if (table === 'products') {
          products.reload();
          needSearchWarm = true;
        }
      }
      if (needSearchWarm) void warmSearchIndex();
    };

    const scheduleCatalogRefresh = (table: 'ads' | 'restaurants' | 'stores' | 'pharmacies' | 'products') => {
      dirtyTables.add(table);
      if (flushTimer !== null) return;
      flushTimer = window.setTimeout(flush, 450);
    };

    const channel = supabase
      .channel('home-live-feed')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ads' }, () => scheduleCatalogRefresh('ads'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'restaurants' }, () => scheduleCatalogRefresh('restaurants'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, () => scheduleCatalogRefresh('stores'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pharmacies' }, () => scheduleCatalogRefresh('pharmacies'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => scheduleCatalogRefresh('products'))
      .subscribe();
    const unsubAds = subscribeFirestoreAds(() => scheduleCatalogRefresh('ads'));
    const unsubRestaurants = subscribeFirestoreCatalogCollection('restaurants', () => scheduleCatalogRefresh('restaurants'));
    const unsubStores = subscribeFirestoreCatalogCollection('stores', () => scheduleCatalogRefresh('stores'));
    const unsubPharmacies = subscribeFirestoreCatalogCollection('pharmacies', () => scheduleCatalogRefresh('pharmacies'));
    const unsubProducts = subscribeFirestoreCatalogCollection('products', () => scheduleCatalogRefresh('products'));
    return () => {
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      supabase.removeChannel(channel);
      unsubAds();
      unsubRestaurants();
      unsubStores();
      unsubPharmacies();
      unsubProducts();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void warmSearchIndex();
  }, []);

  const primaryAddress =
    addresses.find((a) => a.id === selectedAddressId) || addresses[0];

  const addressLabelText = primaryAddress
    ? `${primaryAddress.label}: ${cleanAddressText(primaryAddress.details) || primaryAddress.details}`
    : `${LOCATION_LABEL} — حدد عنوان التوصيل`;

  const primaryOutOfZone = useMemo(() => {
    if (!primaryAddress) return false;
    if (!primaryAddress.lat || !primaryAddress.lng) return true;
    return !isPointInActiveZones({ lat: primaryAddress.lat, lng: primaryAddress.lng }, deliveryZones).inZone;
  }, [primaryAddress, deliveryZones]);

  return (
    <div className="min-h-screen pb-28">
      {/* Mobile Sleek Brand Header */}
      <div className="relative overflow-hidden rounded-b-[28px] bg-gradient-to-l from-[#991B1B] via-[#DC1E26] to-[#E11D48] px-4 pb-4 pt-3.5 text-white shadow-lift md:hidden">
        <div className="pointer-events-none absolute -left-16 -top-16 h-40 w-40 rounded-full bg-flame-400/20 blur-2xl" />
        <div className="relative flex items-center justify-between">
          <Logo inverted size="sm" />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleDark}
              className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-md transition active:scale-90"
              aria-label="الوضع الليلي"
            >
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button
              type="button"
              onClick={() => navigate({ name: 'notifications' })}
              className="relative flex h-10 w-10 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-md transition active:scale-90"
              aria-label="الإشعارات"
            >
              <Bell size={17} />
              {unreadCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-flame-400 px-1 text-[10px] font-black text-slate-950 tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={() => navigate({ name: 'addresses' })}
          className="relative mt-3 flex min-h-[40px] w-full items-center gap-2 rounded-2xl border border-white/15 bg-white/12 px-3 py-2 text-right text-xs font-bold backdrop-blur-md transition hover:bg-white/20 active:scale-[0.99]"
        >
          <MapPin size={15} className="shrink-0 text-flame-300" />
          <span className="flex-1 truncate">
            {user ? `${user.name.split(' ')[0]} · ` : ''}
            {addressLabelText}
          </span>
          <ChevronDown size={14} className="shrink-0 rotate-[-90deg] opacity-85" />
        </button>
      </div>

      <div className="mx-auto max-w-6xl space-y-5 px-4 pt-4 sm:space-y-6 md:pt-6">
        {primaryOutOfZone && primaryAddress && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-extrabold text-red-700 shadow-soft dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            <div className="flex items-center gap-2">
              <AlertCircle size={17} className="shrink-0 text-red-600 dark:text-red-400" />
              <span>
                عذراً، مش بنوصل لعنوانك الحالي ({primaryAddress.label}) — غيّر العنوان لمنطقة داخل نطاق التوصيل.
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate({ name: 'addresses' })}
              className="rounded-xl bg-red-600 px-3.5 py-1.5 text-[11px] font-black text-white transition hover:bg-red-700"
            >
              تغيير العنوان
            </button>
          </div>
        )}

        {/* Editorial Hero */}
        <section className="relative overflow-hidden rounded-3xl border border-slate-200/60 bg-[#12151F] text-white shadow-lift dark:border-white/10">
          <img
            src={bannerDeliveryImg}
            alt="توصيل الدولي السريع في طنطا"
            className="absolute inset-0 h-full w-full object-cover opacity-50 md:opacity-60"
          />
          <div className="absolute inset-0 bg-gradient-to-l from-[#120608]/95 via-[#180C11]/82 to-[#101622]/45" />

          <div className="relative z-10 flex flex-col justify-between gap-5 p-5 sm:p-8 md:flex-row md:items-end">
            <div className="max-w-xl">
              <div className="inline-flex items-center gap-2 text-xs font-extrabold text-flame-300">
                <Bike size={15} />
                <span>توصيل بنفس سعر المكان</span>
                <span aria-hidden className="text-white/40">·</span>
                <span className="text-white/90">{LOCATION_LABEL}</span>
              </div>
              <h1 className="mt-2.5 text-2xl font-black leading-[1.2] tracking-tight sm:text-4xl">
                كل اللي نفسك فيه بيوصلك{' '}
                <span className="text-flame-400">لحد باب بيتك</span>
              </h1>
              <p className="mt-2 max-w-lg text-xs font-medium leading-6 text-slate-200 sm:text-sm">
                مطاعم، سوبر ماركت، صيدليات 24 ساعة، ومشاويرك الخاصة داخل طنطا مع تتبع مباشر على الخريطة.
              </p>

              {/* Search Trigger */}
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="mt-4 flex min-h-[48px] w-full max-w-md items-center gap-3 rounded-2xl bg-white px-4 py-2.5 text-right text-xs font-bold text-slate-500 shadow-lift transition hover:bg-slate-50 active:scale-[0.99] sm:mt-5 sm:min-h-[52px] sm:text-sm"
              >
                <Search size={18} className="shrink-0 text-dawly-600" />
                <span className="flex-1 truncate">ابحث عن مطعم، سوبر ماركت، أو دواء...</span>
                <span className="rounded-xl bg-dawly-600 px-3 py-1.5 text-[11px] font-black text-white">
                  بحث
                </span>
              </button>
            </div>

            <div className="hidden shrink-0 flex-col items-end gap-2.5 md:flex">
              <button
                type="button"
                onClick={() => navigate({ name: 'addresses' })}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-bold text-white backdrop-blur-md transition hover:bg-white/20"
              >
                <MapPin size={14} className="text-flame-300" />
                <span className="max-w-[240px] truncate">{addressLabelText}</span>
              </button>
              <button
                type="button"
                onClick={() => navigate({ name: 'food' })}
                className="btn-gold !rounded-2xl !px-5 !py-2.5 !text-xs"
              >
                تصفح المطاعم الآن
                <ArrowLeft size={14} />
              </button>
            </div>
          </div>
        </section>

        {/* Services Quick Strip */}
        <section aria-label="الخدمات" className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-3.5">
          {SERVICES.map((s) => (
            <button
              type="button"
              key={s.key}
              onClick={() => navigate(s.route)}
              className="group flex min-h-[118px] flex-col items-center justify-center gap-2.5 rounded-[24px] border border-slate-200/75 bg-white p-4 shadow-[0_6px_22px_rgba(15,23,42,0.05)] transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-lift active:scale-95 dark:border-slate-800 dark:bg-[#0D121F] dark:hover:border-slate-700"
            >
              <div
                className={`flex h-[52px] w-[52px] items-center justify-center rounded-[18px] ${s.color} shadow-soft transition-transform duration-200 group-hover:scale-105`}
              >
                <s.icon size={23} />
              </div>
              <div className="text-center leading-tight">
                <div className="text-[13px] font-black text-slate-900 sm:text-sm dark:text-slate-100">
                  {s.title}
                </div>
                <div className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {s.subtitle}
                </div>
              </div>
            </button>
          ))}
        </section>

        {/* Order Anywhere Feature Banner */}
        <button
          type="button"
          onClick={() => navigate({ name: 'order-anywhere' })}
          className="group flex w-full items-center justify-between gap-4 rounded-[28px] border-2 border-[#111111] bg-white p-4 text-right shadow-[0_10px_28px_rgba(17,17,17,0.06)] transition hover:-translate-y-0.5 hover:shadow-lift active:scale-[0.99] sm:px-6 sm:py-5 dark:border-slate-700 dark:bg-[#101725]"
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-2xl bg-[#111111] text-white shadow-soft transition-transform group-hover:scale-105 dark:bg-[#E1262D]">
              <Store size={22} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-black text-[#111111] sm:text-base dark:text-white">
                اطلب من أي مكان — نجيبلك أي حاجة
              </div>
              <div className="mt-0.5 line-clamp-1 text-xs font-semibold text-[#6F6A61] dark:text-slate-400">
                اكتب اسم المكان وعنوانه وعنوان استلامك والمندوب هيجيبهولك فوراً
              </div>
            </div>
          </div>
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E1262D] text-white shadow-soft transition-transform group-hover:-translate-x-0.5">
            <ArrowLeft size={17} />
          </span>
        </button>

        {/* Rotating Sponsored Ads Carousel */}
        {(ads.data || []).length > 0 && (
          <AdsCarousel
            ads={ads.data || []}
            onOpenAd={(ad) =>
              navigate({
                name: 'vendor',
                vendorType: ad.vendor_type,
                vendorId: ad.vendor_id,
              })
            }
          />
        )}

        {/* Best restaurants */}
        <section>
          <SectionHeader
            title="أفضل المطاعم في طنطا"
            onSeeAll={() => navigate({ name: 'food' })}
          />
          {restaurants.loading ? (
            <Spinner />
          ) : restaurants.error ? (
            <ErrorState message={restaurants.error} onRetry={restaurants.reload} />
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {(restaurants.data || []).slice(0, 6).map((r) => (
                <VendorCard
                  key={r.id}
                  id={r.id}
                  name={r.name}
                  image={r.image_url}
                  rating={r.rating}
                  deliveryMin={r.delivery_min}
                  deliveryMax={r.delivery_max}
                  subtitle={r.category}
                  isOpen={r.is_open}
                  onClick={() =>
                    navigate({
                      name: 'vendor',
                      vendorType: 'restaurant',
                      vendorId: r.id,
                    })
                  }
                />
              ))}
            </div>
          )}
        </section>

        {/* Nearby stores */}
        <section>
          <SectionHeader title="ماركت قريب منك" onSeeAll={() => navigate({ name: 'market' })} />
          {stores.loading ? (
            <Spinner />
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {(stores.data || []).slice(0, 6).map((s) => (
                <VendorCard
                  key={s.id}
                  id={s.id}
                  name={s.name}
                  image={s.image_url}
                  rating={s.rating}
                  deliveryMin={s.delivery_min}
                  deliveryMax={s.delivery_max}
                  subtitle={s.store_type}
                  isOpen={s.is_open}
                  onClick={() => navigate({ name: 'vendor', vendorType: 'store', vendorId: s.id })}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {searchOpen && (
        <GlobalSearch
          products={products.data || []}
          restaurants={restaurants.data || []}
          stores={stores.data || []}
          pharmacies={pharmacies.data || []}
          onClose={() => setSearchOpen(false)}
        />
      )}
    </div>
  );
}

function GlobalSearch({
  products,
  restaurants,
  stores,
  pharmacies,
  onClose,
}: {
  products: Product[];
  restaurants: { id: string; name: string; category: string }[];
  stores: { id: string; name: string; store_type: string }[];
  pharmacies: { id: string; name: string }[];
  onClose: () => void;
}) {
  const { navigate } = useApp();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'food' | 'market' | 'pharmacy'>('all');

  const vendorNameById = useMemo(() => {
    const dict: Record<string, string> = {};
    restaurants.forEach((r) => {
      dict[r.id] = r.name;
    });
    stores.forEach((s) => {
      dict[s.id] = s.name;
    });
    pharmacies.forEach((p) => {
      dict[p.id] = p.name;
    });
    return dict;
  }, [restaurants, stores, pharmacies]);

  useEffect(() => {
    if (restaurants.length + stores.length + pharmacies.length + products.length > 0) {
      CatalogIndex.rebuild({
        restaurants: restaurants as never[],
        stores: stores as never[],
        pharmacies: pharmacies as never[],
        products,
      });
    }
  }, [restaurants, stores, pharmacies, products]);

  const query = normalizeArabicText(q);

  const matchedProducts = useMemo(() => {
    if (!query) return [];
    const tokens = query.split(' ').filter(Boolean);
    const matchesFilter = (vType: string) =>
      filter === 'all'
        ? true
        : filter === 'food'
          ? vType === 'restaurant'
          : filter === 'market'
            ? vType === 'store'
            : vType === 'pharmacy';

    const indexed = CatalogIndex.isWarm() ? CatalogIndex.search(q).products : [];
    const source =
      indexed.length > 0
        ? indexed
        : products.filter((p) => {
            const hay = normalizeArabicText(`${p.name} ${p.description || ''} ${p.category || ''} ${vendorNameById[p.vendor_id] || ''}`);
            return tokens.every((t) => hay.includes(t));
          });

    return source.filter((p) => matchesFilter(p.vendor_type));
  }, [products, query, q, filter, vendorNameById]);

  const matchedVendors = useMemo(() => {
    if (!query) return [];
    const tokens = query.split(' ').filter(Boolean);
    const matchName = (txt: string) => {
      const norm = normalizeArabicText(txt);
      return tokens.every((t) => norm.includes(t));
    };
    const r =
      filter === 'all' || filter === 'food'
        ? restaurants
            .filter((item) => matchName(`${item.name} ${item.category}`))
            .map((v) => ({ id: v.id, name: v.name, type: 'restaurant' as const, sub: v.category }))
        : [];
    const s =
      filter === 'all' || filter === 'market'
        ? stores
            .filter((item) => matchName(`${item.name} ${item.store_type}`))
            .map((v) => ({ id: v.id, name: v.name, type: 'store' as const, sub: v.store_type }))
        : [];
    const p =
      filter === 'all' || filter === 'pharmacy'
        ? pharmacies
            .filter((item) => matchName(`${item.name} صيدلية`))
            .map((v) => ({ id: v.id, name: v.name, type: 'pharmacy' as const, sub: 'صيدلية' }))
        : [];
    return [...r, ...s, ...p];
  }, [restaurants, stores, pharmacies, query, filter]);

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm" onClick={onClose}>
      <div
        className="mx-auto mt-0 flex max-h-[85vh] min-h-[55%] w-full max-w-2xl flex-col rounded-b-[32px] bg-white p-4 shadow-lift animate-fade-up dark:bg-[#090D16]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={18} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="دور على أكل، منتج، صيدلية..."
              className="input-field pr-11"
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800"
            aria-label="اقفل"
          >
            <X size={18} />
          </button>
        </div>

        <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
          {[
            { k: 'all', label: 'الكل' },
            { k: 'food', label: 'أكل' },
            { k: 'market', label: 'ماركت' },
            { k: 'pharmacy', label: 'صيدلية' },
          ].map((f) => (
            <button
              type="button"
              key={f.k}
              onClick={() => setFilter(f.k as typeof filter)}
              className={`badge min-h-[38px] shrink-0 !px-4 !py-2 transition ${
                filter === f.k
                  ? 'bg-dawly-600 text-white'
                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <SlidersHorizontal size={11} className="ml-1" />
              {f.label}
            </button>
          ))}
        </div>

        <div className="mt-4 flex-1 space-y-4 overflow-y-auto pb-6">
          {matchedVendors.length > 0 && (
            <div>
              <div className="mb-2 text-xs font-bold text-slate-400">مطاعم وأماكن</div>
              {matchedVendors.map((v) => (
                <button
                  type="button"
                  key={`${v.type}-${v.id}`}
                  onClick={() => {
                    onClose();
                    navigate({ name: 'vendor', vendorType: v.type, vendorId: v.id });
                  }}
                  className="mb-2 flex min-h-[48px] w-full items-center justify-between rounded-2xl bg-slate-50 px-4 py-3 text-sm font-bold transition hover:bg-slate-100 active:scale-[0.98] dark:bg-slate-800/60 dark:hover:bg-slate-800"
                >
                  <span>{v.name}</span>
                  <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                    {v.sub}
                    <ChevronLeft size={14} className="text-dawly-600" />
                  </span>
                </button>
              ))}
            </div>
          )}
          {matchedProducts.length > 0 && (
            <div>
              <div className="mb-2 text-xs font-bold text-slate-400">أصناف ومنتجات (اضغط للفتح داخل المنيو)</div>
              {matchedProducts.slice(0, 20).map((p) => {
                const vName = ('vendor_name' in p && p.vendor_name) ? p.vendor_name : (vendorNameById[p.vendor_id] || 'المكان');
                return (
                  <button
                    type="button"
                    key={p.id}
                    onClick={() => {
                      onClose();
                      navigate({
                        name: 'vendor',
                        vendorType: p.vendor_type,
                        vendorId: p.vendor_id,
                        highlightProductId: p.id,
                        highlightItem: p.name,
                      });
                    }}
                    className="mb-2 flex w-full items-center gap-3 rounded-2xl bg-slate-50 p-2.5 text-right transition hover:bg-slate-100 active:scale-[0.99] dark:bg-slate-800/60 dark:hover:bg-slate-800"
                  >
                    <SafeImage src={p.image_url} alt={p.name} className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-slate-900 dark:text-white">{p.name}</div>
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="font-bold text-flame-500 tabular-nums">{egp(p.price)}</span>
                        <span className="text-slate-400">· {vName}</span>
                      </div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-dawly-600 shadow-xs dark:bg-slate-900 dark:text-dawly-300">
                      المنيو
                      <ChevronLeft size={13} />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {query && matchedProducts.length === 0 && matchedVendors.length === 0 && (
            <div className="space-y-3 py-8 text-center">
              <div className="text-sm font-bold text-slate-400">مفيش نتائج لـ "{q}"</div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate({ name: 'order-anywhere' });
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-[#111111] px-5 py-2.5 text-xs font-black text-white shadow-soft transition hover:bg-black dark:bg-[#E1262D]"
              >
                <Sparkles size={15} />
                مش لاقيه؟ اطلبه من أي مكان في طنطا
              </button>
            </div>
          )}
          {!query && (
            <div className="py-10 text-center text-sm text-slate-400">
              اكتب اسم أي مطعم أو صنف: كشري، بيتزا، لبن، بنادول...
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AdsCarousel({
  ads,
  onOpenAd,
}: {
  ads: AppAd[];
  onOpenAd: (ad: AppAd) => void;
}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const safeIndex = ads.length > 0 ? index % ads.length : 0;
  const current = ads[safeIndex];

  useEffect(() => {
    if (ads.length <= 1 || paused) return;
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % ads.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [ads.length, paused]);

  if (!current) return null;

  return (
    <section
      className="relative overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-soft dark:border-slate-800 dark:bg-[#0D121F]"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpenAd(current)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') onOpenAd(current);
        }}
        className="group relative block h-52 w-full cursor-pointer overflow-hidden sm:h-64"
      >
        <SafeImage
          src={current.image_url}
          alt={current.title || current.vendor_name}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4 text-white sm:p-6">
          <div className="min-w-0 flex-1 text-right">
            <div className="truncate text-base font-black sm:text-xl">
              {current.title || current.vendor_name}
            </div>
            {current.subtitle ? (
              <div className="mt-1 line-clamp-1 text-xs font-medium text-slate-200 sm:text-sm">
                {current.subtitle}
              </div>
            ) : (
              <div className="mt-1 text-xs font-medium text-slate-200 sm:text-sm">
                {current.vendor_name}
              </div>
            )}
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-2xl bg-flame-400 px-4 py-2.5 text-xs font-black text-slate-950 shadow-soft transition group-hover:bg-flame-300">
            اطلب الآن
          </span>
        </div>
      </div>

      {ads.length > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((safeIndex - 1 + ads.length) % ads.length);
            }}
            className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur transition hover:bg-black/65"
            aria-label="الإعلان السابق"
          >
            <ChevronRight size={18} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((safeIndex + 1) % ads.length);
            }}
            className="absolute left-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur transition hover:bg-black/65"
            aria-label="الإعلان التالي"
          >
            <ChevronLeft size={18} />
          </button>
        </>
      )}
      {ads.length > 1 && (
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 dark:border-slate-800">
          <span className="truncate text-xs font-bold text-slate-500 dark:text-slate-400">
            {current.vendor_name}
          </span>
          <div className="flex items-center gap-1.5">
            {ads.map((ad, i) => (
              <button
                type="button"
                key={ad.id}
                onClick={() => setIndex(i)}
                className={`h-2 rounded-full transition-all ${
                  i === safeIndex
                    ? 'w-6 bg-dawly-600 dark:bg-dawly-400'
                    : 'w-2 bg-slate-300 dark:bg-slate-700'
                }`}
                aria-label={`إعلان ${i + 1}`}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
