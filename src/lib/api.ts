import { useEffect, useState } from 'react';
import {
  fetchFirestoreCatalogList,
  fetchFirestorePromoByCode,
  fetchFirestoreVendorById,
  mapFirestoreAd,
  mapFirestorePharmacy,
  mapFirestoreProduct,
  mapFirestoreRestaurant,
  mapFirestoreStore,
} from './firebase';
import {
  getLocalCatalogSyncMeta,
  supabase,
} from './supabase';
import {
  Breakers,
  CatalogIndex,
  DomainServices,
  EdgeCdnResolver,
  Observability,
  PlatformCache,
  ReadReplicaBalancer,
} from './platform';
import type { AppAd, Courier, Pharmacy, Product, Promo, Restaurant, Store, VendorType } from './types';

type CatalogTable = 'restaurants' | 'stores' | 'pharmacies' | 'products' | 'ads';

export function invalidateCatalogCache(keyPrefix?: string): void {
  CatalogIndex.invalidate();
  if (!keyPrefix) {
    DomainServices.catalog.invalidateAll();
    PlatformCache.invalidatePrefix('');
    return;
  }
  PlatformCache.invalidatePrefix(keyPrefix);
  PlatformCache.invalidatePrefix(`catalog:${keyPrefix}`);
  if (keyPrefix === 'restaurants' || keyPrefix === 'stores' || keyPrefix === 'pharmacies') {
    PlatformCache.invalidatePrefix('catalog:vendor:');
  }
}

function mergeCatalogWithLocal<T extends { id: string; updated_at?: string }>(
  table: CatalogTable,
  cloudList: T[],
  localList: T[]
): T[] {
  const { deletedIds, modifiedById } = getLocalCatalogSyncMeta(table);

  if (cloudList.length === 0) {
    return localList.filter((item) => !deletedIds.has(item.id));
  }

  const localById = new Map<string, T>();
  for (const item of localList) {
    if (!deletedIds.has(item.id)) localById.set(item.id, item);
  }

  const merged = new Map<string, T>();
  for (const cloudItem of cloudList) {
    if (deletedIds.has(cloudItem.id)) continue;
    const mod = modifiedById.get(cloudItem.id);
    const localItem = localById.get(cloudItem.id);
    const cloudMs = cloudItem.updated_at ? Date.parse(cloudItem.updated_at) : 0;
    if (mod && localItem && (Number.isNaN(cloudMs) || mod.modifiedAtMs >= cloudMs)) {
      merged.set(cloudItem.id, localItem);
    } else {
      merged.set(cloudItem.id, cloudItem);
    }
  }

  // Include locally added or recently modified items that aren't in Firestore yet
  for (const [id] of modifiedById.entries()) {
    if (deletedIds.has(id) || merged.has(id)) continue;
    const localItem = localById.get(id);
    if (localItem) merged.set(id, localItem);
  }

  return Array.from(merged.values());
}

async function readMergedCatalog<T extends { id: string; updated_at?: string }>(
  cacheKey: string,
  table: CatalogTable,
  cloudRead: () => Promise<T[]>,
  localRead: () => Promise<T[]>,
  sortFn?: (a: T, b: T) => number,
  ttlMs = 30_000
): Promise<T[]> {
  const endpoint = ReadReplicaBalancer.next();
  return PlatformCache.getOrLoad(
    cacheKey,
    async () => {
      const started = Date.now();
      try {
        const [cloud, local] = await Promise.all([
          Breakers.firestore.execute(cloudRead, () => [] as T[]),
          Breakers.supabase.execute(localRead, () => [] as T[]),
        ]);
        const merged = mergeCatalogWithLocal(table, cloud, local);
        if (sortFn) merged.sort(sortFn);
        ReadReplicaBalancer.reportSuccess(endpoint.id, Date.now() - started);
        return merged;
      } catch {
        ReadReplicaBalancer.reportFailure(endpoint.id);
        const fallback = await Breakers.supabase.execute(localRead, () => [] as T[]);
        if (sortFn) fallback.sort(sortFn);
        return fallback;
      }
    },
    { ttlMs }
  );
}

export async function fetchActiveAds(): Promise<AppAd[]> {
  return Observability.trace('catalog', 'fetchActiveAds', () =>
    readMergedCatalog<AppAd>(
      'catalog:ads',
      'ads',
      () => fetchFirestoreCatalogList('ads', mapFirestoreAd),
      async () => {
        const { data, error } = await supabase.from('ads').select('*');
        if (error) throw error;
        return (data || []) as AppAd[];
      },
      (a, b) => a.sort_order - b.sort_order,
      30_000
    )
  ).then((ads) => {
    const active = ads.filter((a) => a.is_active);
    EdgeCdnResolver.prefetch(active.map((a) => a.image_url));
    return active;
  });
}

export async function fetchRestaurants(): Promise<Restaurant[]> {
  return Observability.trace('catalog', 'fetchRestaurants', () =>
    readMergedCatalog<Restaurant>(
      'catalog:restaurants',
      'restaurants',
      () => fetchFirestoreCatalogList('restaurants', mapFirestoreRestaurant),
      async () => {
        const { data, error } = await supabase.from('restaurants').select('*');
        if (error) throw error;
        return (data || []) as Restaurant[];
      },
      (a, b) => b.rating - a.rating,
      30_000
    )
  ).then((list) => {
    EdgeCdnResolver.prefetch(list.map((r) => r.image_url));
    return list;
  });
}

export async function fetchStores(): Promise<Store[]> {
  return Observability.trace('catalog', 'fetchStores', () =>
    readMergedCatalog<Store>(
      'catalog:stores',
      'stores',
      () => fetchFirestoreCatalogList('stores', mapFirestoreStore),
      async () => {
        const { data, error } = await supabase.from('stores').select('*');
        if (error) throw error;
        return (data || []) as Store[];
      },
      (a, b) => b.rating - a.rating,
      30_000
    )
  ).then((list) => {
    EdgeCdnResolver.prefetch(list.map((s) => s.image_url));
    return list;
  });
}

export async function fetchPharmacies(): Promise<Pharmacy[]> {
  return Observability.trace('catalog', 'fetchPharmacies', () =>
    readMergedCatalog<Pharmacy>(
      'catalog:pharmacies',
      'pharmacies',
      () => fetchFirestoreCatalogList('pharmacies', mapFirestorePharmacy),
      async () => {
        const { data, error } = await supabase.from('pharmacies').select('*');
        if (error) throw error;
        return (data || []) as Pharmacy[];
      },
      (a, b) => b.rating - a.rating,
      30_000
    )
  );
}

export async function fetchVendorById(
  vendorType: VendorType,
  vendorId: string
): Promise<(Restaurant | Store | Pharmacy) | null> {
  const table: CatalogTable =
    vendorType === 'restaurant' ? 'restaurants' : vendorType === 'store' ? 'stores' : 'pharmacies';
  const { deletedIds, modifiedById } = getLocalCatalogSyncMeta(table);
  if (deletedIds.has(vendorId)) return null;

  return PlatformCache.getOrLoad(
    `catalog:vendor:${vendorType}:${vendorId}`,
    async () => {
      const listKey = `catalog:${table}`;
      const listHit = PlatformCache.get<(Restaurant | Store | Pharmacy)[]>(listKey);
      if (listHit && Array.isArray(listHit.value)) {
        const match = listHit.value.find((v) => v.id === vendorId);
        if (match) return match;
      }

      const [direct, localRes] = await Promise.all([
        Breakers.firestore.execute(
          () => fetchFirestoreVendorById(vendorType, vendorId),
          () => null
        ),
        Breakers.supabase.execute(
          async () => supabase.from(table).select('*').eq('id', vendorId).maybeSingle(),
          () => ({ data: null, error: null } as never)
        ),
      ]);
      const local = (localRes?.data as Restaurant | Store | Pharmacy | null) || null;
      const mod = modifiedById.get(vendorId);
      if (mod && local) {
        const directMs = direct?.updated_at ? Date.parse(direct.updated_at) : 0;
        if (!direct || Number.isNaN(directMs) || mod.modifiedAtMs >= directMs) {
          return local;
        }
      }
      return direct || local || null;
    },
    { ttlMs: 30_000 }
  );
}

export async function fetchAllProducts(): Promise<Product[]> {
  return Observability.trace('catalog', 'fetchAllProducts', () =>
    readMergedCatalog<Product>(
      'catalog:products:all',
      'products',
      () => fetchFirestoreCatalogList('products', mapFirestoreProduct),
      async () => {
        const { data, error } = await supabase.from('products').select('*');
        if (error) throw error;
        return (data || []) as Product[];
      },
      undefined,
      30_000
    )
  );
}

export async function fetchProducts(vendorType: string, vendorId: string): Promise<Product[]> {
  const all = await fetchAllProducts();
  return all
    .filter((p) => p.vendor_type === vendorType && p.vendor_id === vendorId)
    .sort((a, b) => (a.category || '').localeCompare(b.category || ''));
}

let warmSearchInFlight: Promise<void> | null = null;

export async function warmSearchIndex(): Promise<void> {
  if (CatalogIndex.isWarm()) return;
  if (warmSearchInFlight) return warmSearchInFlight;
  warmSearchInFlight = (async () => {
    try {
      const [restaurants, stores, pharmacies, products] = await Promise.all([
        fetchRestaurants(),
        fetchStores(),
        fetchPharmacies(),
        fetchAllProducts(),
      ]);
      CatalogIndex.rebuild({
        restaurants,
        stores,
        pharmacies,
        products,
      });
    } finally {
      warmSearchInFlight = null;
    }
  })();
  return warmSearchInFlight;
}

export async function fetchCouriers(): Promise<Courier[]> {
  const { data, error } = await Breakers.supabase.execute(async () =>
    supabase.from('couriers_public').select('*')
  );
  if (error) throw error;
  return (data || []) as Courier[];
}

export async function fetchPromo(code: string): Promise<Promo | null> {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return null;
  const direct = await Breakers.firestore.execute(
    () => fetchFirestorePromoByCode(normalized),
    () => null
  );
  if (direct) return direct;

  const { data } = await Breakers.supabase.execute(async () =>
    supabase
      .from('promos')
      .select('*')
      .eq('code', normalized)
      .eq('is_active', true)
      .maybeSingle()
  );
  return (data as Promo) || null;
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): {
  data: T | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
} {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fn()
      .then((d) => {
        if (alive) setData(d);
      })
      .catch((e) => {
        if (alive) setError(e?.message || 'حدث خطأ');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  return { data, loading, error, reload: () => setTick((t) => t + 1) };
}

