import { useEffect, useMemo, useState } from 'react';
import { Trash2, ChevronRight, Package, Plus, AlertCircle } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { PageHeader, EmptyState, QuantityStepper, SafeImage } from '@/components/ui';
import { fetchVendorById } from '@/lib/api';
import { computeDistanceDeliveryFee, isPointInActiveZones, TANTA_CENTER, type GeoPoint } from '@/lib/geo';
import type { VendorType } from '@/lib/types';
import { egp } from '@/lib/utils';

export function CartScreen() {
  const {
    cart,
    cartVendor,
    cartTotal,
    cartCount,
    updateQuantity,
    clearCart,
    navigate,
    showToast,
    addresses,
    selectedAddressId,
    deliveryZones,
    deliveryPricing,
  } = useApp();
  const [clearAsk, setClearAsk] = useState(false);
  const [vendorPos, setVendorPos] = useState<GeoPoint>(TANTA_CENTER);

  const activeAddress = useMemo(
    () => addresses.find((a) => a.id === selectedAddressId) || addresses[0] || null,
    [addresses, selectedAddressId]
  );

  useEffect(() => {
    if (!cartVendor?.id || !['restaurant', 'store', 'pharmacy'].includes(cartVendor.type)) return;
    let alive = true;
    fetchVendorById(cartVendor.type as VendorType, cartVendor.id).then((v) => {
      if (alive && v?.lat && v?.lng) {
        setVendorPos({ lat: v.lat, lng: v.lng });
      }
    });
    return () => {
      alive = false;
    };
  }, [cartVendor]);

  const addressOutOfZone = useMemo(() => {
    if (!activeAddress) return false;
    if (!activeAddress.lat || !activeAddress.lng) return true;
    return !isPointInActiveZones({ lat: activeAddress.lat, lng: activeAddress.lng }, deliveryZones).inZone;
  }, [activeAddress, deliveryZones]);

  const deliveryEstimate = useMemo(() => {
    if (!activeAddress?.lat || !activeAddress?.lng) return null;
    return computeDistanceDeliveryFee(vendorPos, { lat: activeAddress.lat, lng: activeAddress.lng }, deliveryPricing);
  }, [vendorPos, activeAddress, deliveryPricing]);

  if (cart.length === 0) {
    return (
      <div className="min-h-screen pb-28">
        <PageHeader title="السلة" showBack={false} />
        <EmptyState
          icon={<Package size={30} />}
          title="سلتك فاضية"
          subtitle="اطلب من مطاعم وماركت طنطا واملأ سلتك بالحاجات اللي تحبها"
        />
        <div className="mx-auto max-w-md px-4">
          <button type="button" onClick={() => navigate({ name: 'home' })} className="btn-primary w-full">
            ابدأ التسوق
            <Plus size={16} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-44">
      <PageHeader
        title="السلة"
        showBack={false}
        right={
          <button
            type="button"
            onClick={() => setClearAsk(true)}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 text-red-500 transition active:scale-90 dark:bg-gray-800"
            aria-label="تفضية السلة"
          >
            <Trash2 size={17} />
          </button>
        }
      />

      <div className="mx-auto max-w-2xl px-4 py-4">
        {addressOutOfZone && activeAddress && (
          <div
            role="alert"
            className="mb-3 flex items-start justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-extrabold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            <div className="flex items-start gap-2">
              <AlertCircle size={16} className="mt-0.5 shrink-0 text-red-600" />
              <span>
                عنوانك الحالي ({activeAddress.label}) خارج نطاق التوصيل ومش بنوصل لعنده — تقدر تغيّر العنوان عند الدفع.
              </span>
            </div>
          </div>
        )}

        {cartVendor?.name && (
          <div className="card mb-3 flex items-center gap-3 p-3.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-dawly-50 text-dawly-500 dark:bg-dawly-900/40">
              <Package size={18} />
            </div>
            <div className="flex-1 text-sm font-extrabold">{cartVendor.name}</div>
            <span className="text-xs font-extrabold text-dawly-600 dark:text-dawly-300 tabular-nums">
              {cartCount} صنف
            </span>
          </div>
        )}

        <div className="space-y-3">
          {cart.map((item) => (
            <div key={item.product_id} className="card flex items-center gap-3 p-3">
              <SafeImage src={item.image_url} alt={item.name} className="h-16 w-16 shrink-0 rounded-2xl object-cover" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-extrabold">{item.name}</div>
                <div className="mt-0.5 text-sm font-black text-flame-500 tabular-nums">{egp(item.price)}</div>
                <div className="mt-1.5">
                  <QuantityStepper
                    quantity={item.quantity}
                    onChange={(d) => updateQuantity(item.product_id, d)}
                  />
                </div>
              </div>
              <div className="text-sm font-black tabular-nums">{egp(item.price * item.quantity)}</div>
            </div>
          ))}
        </div>

        <div className="card mt-4 space-y-2 p-4 text-sm">
          <div className="flex justify-between text-gray-500">
            <span>المجموع الفرعي</span>
            <span className="font-bold text-gray-700 dark:text-gray-200 tabular-nums">{egp(cartTotal)}</span>
          </div>
          <div className="flex justify-between text-gray-500">
            <span>
              سعر التوصيل
              {deliveryEstimate ? ` (${deliveryEstimate.distanceKm} كم)` : ''}
            </span>
            <span className="font-bold text-dawly-600 dark:text-dawly-300 tabular-nums">
              {cartVendor?.type === 'package'
                ? 'مجاني'
                : deliveryEstimate
                  ? egp(deliveryEstimate.fee)
                  : `يُحسب بالمسافة (${deliveryPricing.basePrice} ج بداية + ${deliveryPricing.pricePerKm} ج/كم)`}
            </span>
          </div>
          <div className="border-t border-dashed border-gray-200 pt-2 dark:border-gray-700">
            <div className="flex justify-between font-black">
              <span>{deliveryEstimate ? 'الإجمالي التقديري' : 'مجموع الأصناف'}</span>
              <span className="text-dawly-600 dark:text-dawly-300 tabular-nums">
                {egp(cartTotal + (deliveryEstimate && cartVendor?.type !== 'package' ? deliveryEstimate.fee : 0))}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-20 z-30 mx-auto max-w-xl px-4 pb-[env(safe-area-inset-bottom)] md:bottom-6">
        <button type="button" onClick={() => navigate({ name: 'checkout' })} className="btn-accent w-full !py-4 shadow-lift">
          <span>اختيار العنوان وتأكيد الطلب</span>
          <ChevronRight size={18} className="rotate-180" />
        </button>
      </div>

      {clearAsk && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-6 backdrop-blur-sm" onClick={() => setClearAsk(false)}>
          <div className="card w-full max-w-xs p-5 text-center animate-fade-up" onClick={(e) => e.stopPropagation()}>
            <div className="font-extrabold">تفضية السلة؟</div>
            <div className="mt-1 text-xs text-gray-400">هتشيل كل المنتجات من السلة</div>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setClearAsk(false)} className="btn-outline flex-1 !py-2.5 !text-xs">
                لا
              </button>
              <button
                type="button"
                onClick={() => {
                  clearCart();
                  setClearAsk(false);
                  showToast('اتفضت السلة', 'info');
                }}
                className="min-h-[44px] flex-1 rounded-2xl bg-red-500 px-4 py-2.5 text-xs font-bold text-white transition active:scale-95"
              >
                نعم، فضّيها
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
