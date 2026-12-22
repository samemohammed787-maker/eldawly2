import { Heart } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { PageHeader, EmptyState, SafeImage } from '@/components/ui';
import { fetchAllProducts, fetchRestaurants, fetchStores, fetchPharmacies, useAsync } from '@/lib/api';
import { egp } from '@/lib/utils';
import type { Pharmacy, Restaurant, Store } from '@/lib/types';

type Vendor = Restaurant | Store | Pharmacy;

export function FavoritesScreen() {
  const { favorites, navigate, addToCart, showToast } = useApp();
  const restaurants = useAsync<Vendor[]>(fetchRestaurants, []);
  const stores = useAsync<Vendor[]>(fetchStores, []);
  const pharmacies = useAsync<Vendor[]>(fetchPharmacies, []);
  const products = useAsync(fetchAllProducts, []);

  const allVendors = [...(restaurants.data || []), ...(stores.data || []), ...(pharmacies.data || [])];
  const favVendors = allVendors.filter((v) => favorites.includes(v.id));
  const favProducts = (products.data || []).filter((p) => favorites.includes(p.id));

  if (favVendors.length === 0 && favProducts.length === 0) {
    return (
      <div className="min-h-screen pb-28">
        <PageHeader title="المفضلة" />
        <EmptyState icon={<Heart size={30} />} title="مفيش حاجة في المفضلة" subtitle="دوس على القلب في أي مطعم أو منتج عشان تحفظه هنا" />
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-28">
      <PageHeader title="المفضلة" />
      <div className="mx-auto max-w-2xl space-y-5 px-4 py-4">
        {favVendors.length > 0 && (
          <div>
            <div className="mb-2 text-xs font-bold text-gray-400">مطاعم ومتاجر</div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {favVendors.map((v) => (
                <button
                  type="button"
                  key={v.id}
                  onClick={() =>
                    navigate({
                      name: 'vendor',
                      vendorType: 'category' in v ? 'restaurant' : 'store_type' in v ? 'store' : 'pharmacy',
                      vendorId: v.id,
                    })
                  }
                  className="card flex w-full items-center gap-3 p-3 text-right transition active:scale-[0.98]"
                >
                  <SafeImage src={v.image_url} alt={v.name} className="h-14 w-14 shrink-0 rounded-2xl object-cover" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-extrabold">{v.name}</div>
                    <div className="text-xs text-gray-400">التقييم {v.rating}</div>
                  </div>
                  <Heart size={16} className="shrink-0 fill-flame-500 text-flame-500" />
                </button>
              ))}
            </div>
          </div>
        )}
        {favProducts.length > 0 && (
          <div>
            <div className="mb-2 text-xs font-bold text-gray-400">منتجات</div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {favProducts.map((p) => {
                const vendor = allVendors.find((v) => v.id === p.vendor_id);
                return (
                  <div key={p.id} className="card flex items-center gap-3 p-3">
                    <SafeImage src={p.image_url || ''} alt={p.name} className="h-14 w-14 shrink-0 rounded-2xl object-cover" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-extrabold">{p.name}</div>
                      {vendor && <div className="truncate text-[11px] text-gray-400">{vendor.name}</div>}
                      <div className="text-xs font-bold text-flame-500">{egp(p.price)}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const res = addToCart(
                          { product_id: p.id, name: p.name, price: p.price, image_url: p.image_url || '', quantity: 1 },
                          { type: p.vendor_type, id: p.vendor_id, name: vendor?.name || 'المتجر' }
                        );
                        if (res.ok) showToast('اتضاف للسلة');
                      }}
                      className="btn-primary min-h-[44px] !rounded-xl !px-4 !py-2 !text-xs"
                    >
                      أضف
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
