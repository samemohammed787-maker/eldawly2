import { useEffect, useMemo, useState } from 'react';
import { Store as StoreIcon, UtensilsCrossed, Pill } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { PageHeader, VendorCard, SearchBar, EmptyState, Spinner, ErrorState } from '@/components/ui';
import { fetchRestaurants, fetchStores, fetchPharmacies, invalidateCatalogCache, useAsync } from '@/lib/api';
import { subscribeFirestoreCatalogCollection } from '@/lib/firebase';
import { supabase } from '@/lib/supabase';
import type { Pharmacy, Restaurant, Store } from '@/lib/types';

type Vendor = Restaurant | Store | Pharmacy;

const KINDS = {
  food: { title: 'اطلب أكل', icon: UtensilsCrossed, fetcher: fetchRestaurants, empty: 'مفيش مطاعم متاحة حالياً', table: 'restaurants' as const },
  market: { title: 'اطلب من ماركت', icon: StoreIcon, fetcher: fetchStores, empty: 'مفيش ماركت متاح حالياً', table: 'stores' as const },
  pharmacy: { title: 'اطلب من صيدلية', icon: Pill, fetcher: fetchPharmacies, empty: 'مفيش صيدليات متاحة حالياً', table: 'pharmacies' as const },
} as const;

function subtitle(v: Vendor): string {
  if ('category' in v) return v.category || 'مطعم';
  if ('store_type' in v) return v.store_type || 'سوبر ماركت';
  return 'صيدلية';
}

export function VendorsScreen({ kind }: { kind: 'food' | 'market' | 'pharmacy' }) {
  const { navigate } = useApp();
  const cfg = KINDS[kind];
  const result = useAsync<Vendor[]>(cfg.fetcher, [kind]);
  const [q, setQ] = useState('');
  const [openOnly, setOpenOnly] = useState(false);

  useEffect(() => {
    const channel = supabase
      .channel(`vendors-${cfg.table}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: cfg.table }, () => {
        invalidateCatalogCache(cfg.table);
        result.reload();
      })
      .subscribe();
    const unsubFb = subscribeFirestoreCatalogCollection(cfg.table, () => {
      invalidateCatalogCache(cfg.table);
      result.reload();
    });
    return () => {
      supabase.removeChannel(channel);
      unsubFb();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.table]);

  const list = useMemo(() => {
    let data = result.data || [];
    if (openOnly) data = data.filter((v) => v.is_open);
    const query = q.trim();
    if (query) data = data.filter((v) => v.name.includes(query));
    return data;
  }, [result.data, q, openOnly]);

  return (
    <div className="min-h-screen pb-28">
      <PageHeader title={cfg.title} />
      <div className="mx-auto max-w-6xl space-y-4 px-4 py-4">
        <SearchBar query={q} setQuery={setQ} placeholder="دور بالاسم..." />
        <button
          type="button"
          onClick={() => setOpenOnly((v) => !v)}
          className={`badge min-h-[38px] !px-4 !py-2 transition ${
            openOnly
              ? 'bg-dawly-500 text-white'
              : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-300'
          }`}
        >
          <cfg.icon size={13} />
          المفتوح بس
        </button>

        {result.loading ? (
          <Spinner />
        ) : result.error ? (
          <ErrorState message={result.error} onRetry={result.reload} />
        ) : list.length === 0 ? (
          <EmptyState
            icon={<cfg.icon size={30} />}
            title={cfg.empty}
            subtitle="جرب تغير البحث أو شوف الخدمات التانية"
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((v) => (
              <VendorCard
                key={v.id}
                id={v.id}
                name={v.name}
                image={v.image_url}
                rating={v.rating}
                deliveryMin={v.delivery_min}
                deliveryMax={v.delivery_max}
                subtitle={subtitle(v)}
                isOpen={v.is_open}
                onClick={() =>
                  navigate({
                    name: 'vendor',
                    vendorType: kind === 'food' ? 'restaurant' : kind === 'pharmacy' ? 'pharmacy' : 'store',
                    vendorId: v.id,
                  })
                }
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
