import { useEffect, useMemo, useState } from 'react';
import { Heart, Search, Info, ChevronRight, MessageSquare, X, Star, MapPin, Sparkles } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import {
  PageHeader,
  ProductCard,
  EmptyState,
  Spinner,
  ErrorState,
  SafeImage,
} from '@/components/ui';
import { fetchProducts, fetchVendorById, invalidateCatalogCache, useAsync } from '@/lib/api';
import { subscribeFirestoreProductsForVendor, subscribeFirestoreVendorDoc } from '@/lib/firebase';
import { supabase } from '@/lib/supabase';
import { normalizeArabicText } from '@/lib/platform';
import { egp } from '@/lib/utils';
import type { Product } from '@/lib/types';

const VENDOR_FALLBACK: Record<string, string> = {
  restaurant: 'مطعم',
  store: 'ماركت',
  pharmacy: 'صيدلية',
};

export function VendorScreen({
  vendorType,
  vendorId,
  highlightProductId,
  highlightItem,
}: {
  vendorType: 'restaurant' | 'store' | 'pharmacy';
  vendorId: string;
  highlightProductId?: string;
  highlightItem?: string;
}) {
  const {
    navigate,
    addToCart,
    showToast,
    isFavorite,
    toggleFavorite,
    cartCount,
    cartTotal,
    pendingNote,
    setPendingNote,
  } = useApp();

  const vendorRes = useAsync(() => fetchVendorById(vendorType, vendorId), [vendorType, vendorId]);
  const products = useAsync<Product[]>(() => fetchProducts(vendorType, vendorId), [vendorType, vendorId]);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState(pendingNote);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  useEffect(() => {
    const vendorTable = vendorType === 'restaurant' ? 'restaurants' : vendorType === 'store' ? 'stores' : 'pharmacies';
    const channel = supabase
      .channel(`vendor-live-${vendorType}-${vendorId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
        invalidateCatalogCache('products');
        products.reload();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: vendorTable }, () => {
        invalidateCatalogCache(vendorTable);
        vendorRes.reload();
      })
      .subscribe();
    const unsubProds = subscribeFirestoreProductsForVendor(vendorId, () => {
      invalidateCatalogCache('products');
      products.reload();
    });
    const unsubVendor = subscribeFirestoreVendorDoc(vendorType, vendorId, () => {
      invalidateCatalogCache(vendorTable);
      vendorRes.reload();
    });
    return () => {
      supabase.removeChannel(channel);
      unsubProds();
      unsubVendor();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vendorType, vendorId]);

  useEffect(() => {
    const list = products.data || [];
    if ((!highlightProductId && !highlightItem) || list.length === 0) return;

    const normTarget = highlightItem ? normalizeArabicText(highlightItem) : '';
    const match =
      (highlightProductId && list.find((p) => p.id === highlightProductId)) ||
      (normTarget &&
        list.find((p) => {
          const n = normalizeArabicText(p.name);
          return n === normTarget || n.includes(normTarget);
        })) ||
      null;

    if (!match) return;
    setCategory('all');
    setQ('');
    setHighlightedId(match.id);

    const timer = window.setTimeout(() => {
      const el = document.querySelector(`[data-product-id="${match.id}"]`);
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 140);

    return () => window.clearTimeout(timer);
  }, [highlightProductId, highlightItem, products.data]);

  const vendor = vendorRes.data;
  const vendorName = vendor?.name || VENDOR_FALLBACK[vendorType];
  const vendorSub = vendor
    ? 'category' in vendor
      ? vendor.category
      : 'store_type' in vendor
        ? vendor.store_type
        : 'صيدلية'
    : '';

  const categories = useMemo(() => {
    const set = new Set<string>();
    (products.data || []).forEach((p) => set.add(p.category || 'عام'));
    return Array.from(set);
  }, [products.data]);

  const filtered = useMemo(() => {
    let list = products.data || [];
    if (category !== 'all') list = list.filter((p) => (p.category || 'عام') === category);
    const query = q.trim();
    if (query) list = list.filter((p) => p.name.includes(query) || p.description.includes(query));
    return list;
  }, [products.data, q, category]);

  const fav = isFavorite(vendorId);

  const handleAdd = (p: Product) => {
    const res = addToCart(
      { product_id: p.id, name: p.name, price: p.price, image_url: p.image_url || '', quantity: 1 },
      { type: vendorType, id: vendorId, name: vendorName }
    );
    if (res.ok) showToast('اتضاف للسلة');
  };

  return (
    <div className="min-h-screen pb-32">
      <PageHeader
        title={vendorName}
        right={
          <button
            type="button"
            onClick={() => {
              toggleFavorite(vendorId);
              showToast(fav ? 'تم الحذف من المفضلة' : 'تمت الإضافة للمفضلة', 'info');
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 transition active:scale-90 dark:bg-gray-800"
            aria-label="المفضلة"
          >
            <Heart size={18} className={fav ? 'fill-flame-500 text-flame-500' : 'text-gray-500'} />
          </button>
        }
      />

      <div className="mx-auto max-w-5xl space-y-4 px-4 py-4">
        {vendor && (
          <div className="card overflow-hidden">
            <div className="relative h-44 w-full sm:h-52">
              <SafeImage src={vendor.image_url} alt={vendor.name} className="h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
              <div className="absolute bottom-4 right-4 left-4 text-white sm:right-6 sm:left-6">
                <div className="flex items-center justify-between gap-2">
                  <h1 className="text-xl font-black sm:text-2xl">{vendor.name}</h1>
                  <span className="flex items-center gap-1 text-xs font-black tabular-nums">
                    <Star size={14} className="fill-amber-400 text-amber-400" />
                    {vendor.rating.toFixed(1)}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs font-medium text-white/90">
                  {vendorSub && <span>{vendorSub}</span>}
                  <span>·</span>
                  <span className="tabular-nums">{vendor.delivery_min}-{vendor.delivery_max} دقيقة</span>
                  {vendor.address && (
                    <>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin size={11} />
                        {vendor.address}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="relative">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="دور في المنيو..."
            className="input-field pr-11"
          />
          <Search size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-gray-400" />
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`badge min-h-[38px] shrink-0 !px-4 !py-2 transition ${
              category === 'all' ? 'bg-dawly-500 text-white' : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-300'
            }`}
          >
            الكل
          </button>
          {categories.map((c) => (
            <button
              type="button"
              key={c}
              onClick={() => setCategory(c)}
              className={`badge min-h-[38px] shrink-0 !px-4 !py-2 transition ${
                category === c ? 'bg-dawly-500 text-white' : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-300'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        {!vendorRes.loading && !vendor ? (
          <EmptyState
            icon={<Info size={30} />}
            title="المكان غير متاح حالياً"
            subtitle="ربما تم حذفه أو إيقافه مؤقتاً — يمكنك تصفح أماكن أخرى"
          />
        ) : products.loading ? (
          <Spinner />
        ) : products.error ? (
          <ErrorState message={products.error} onRetry={products.reload} />
        ) : filtered.length === 0 ? (
          <EmptyState icon={<Info size={30} />} title="مفيش منتجات هنا" subtitle="جرّب تصنيف تاني أو ابحث باسم تاني" />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {filtered.map((p) => {
              const isHighlighted = highlightedId === p.id;
              return (
                <div
                  key={p.id}
                  data-product-id={p.id}
                  className={
                    isHighlighted
                      ? 'relative rounded-3xl ring-2 ring-[#E1262D] ring-offset-2 ring-offset-[#F7F3EC] transition dark:ring-offset-[#090D16]'
                      : undefined
                  }
                >
                  {isHighlighted && (
                    <div className="mb-1.5 inline-flex items-center gap-1 rounded-full bg-[#E1262D] px-2.5 py-0.5 text-[10px] font-black text-white shadow-xs">
                      <Sparkles size={11} />
                      الصنف المطلوب من البحث
                    </div>
                  )}
                  <ProductCard
                    name={p.name}
                    description={p.description || ''}
                    price={p.price}
                    image={p.image_url || ''}
                    available={p.is_available}
                    onAdd={() => handleAdd(p)}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {noteOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm" onClick={() => setNoteOpen(false)}>
          <div
            className="w-full max-w-xl rounded-t-[32px] bg-white p-5 pb-10 dark:bg-[#090F1C]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="font-extrabold">ملحوظة للمندوب والمطعم</div>
              <button
                type="button"
                onClick={() => setNoteOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-gray-400 hover:bg-gray-100 dark:hover:bg-white/10"
                aria-label="اقفل"
              >
                <X size={18} />
              </button>
            </div>
            <textarea
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              rows={3}
              placeholder="مثال: بدون مخلل، اتصل قبل الوصول..."
              className="input-field resize-none"
            />
            <button
              type="button"
              onClick={() => {
                setPendingNote(noteDraft.trim());
                setNoteOpen(false);
                showToast('تم حفظ الملحوظة للطلب');
              }}
              className="btn-primary mt-3 w-full"
            >
              حفظ الملحوظة
            </button>
          </div>
        </div>
      )}

      <div className="fixed inset-x-0 bottom-5 z-40 mx-auto flex max-w-xl items-center gap-2 px-4">
        <button
          type="button"
          onClick={() => {
            setNoteDraft(pendingNote);
            setNoteOpen(true);
          }}
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl shadow-lift transition active:scale-90 ${
            pendingNote
              ? 'bg-dawly-500 text-white'
              : 'bg-white text-dawly-500 dark:bg-[#111A2E]'
          }`}
          aria-label="ملحوظة"
        >
          <MessageSquare size={18} />
        </button>
        <button
          type="button"
          onClick={() => navigate({ name: 'cart' })}
          className="btn-accent flex-1 !py-3.5 shadow-lift"
        >
          <ChevronRight size={18} className="rotate-180" />
          <span>
            {cartCount > 0 ? `اعرض السلة (${cartCount}) · ${egp(cartTotal)}` : 'اعرض السلة'}
          </span>
        </button>
      </div>
    </div>
  );
}
