import { useEffect, useState } from 'react';
import { ClipboardList, ChevronRight, Bike, RotateCcw } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { PageHeader, EmptyState, Spinner, ErrorState } from '@/components/ui';
import { connectDispatchSocket, fetchCustomerOrdersFromDispatchServer } from '@/lib/dispatch-api';
import { auth, fetchUserOrders } from '@/lib/firebase';
import { supabase } from '@/lib/supabase';
import { egp, formatDate } from '@/lib/utils';
import { STATUS_LABELS } from '@/lib/types';
import type { Order } from '@/lib/types';

export function OrdersScreen() {
  const { user, navigate, addToCart, showToast } = useApp();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'active' | 'done'>('active');

  useEffect(() => {
    if (!user?.uid) {
      setOrders([]);
      setLoading(false);
      return;
    }
    const uid = user.uid;
    let alive = true;
    setOrders([]);
    setLoading(true);
    setError(null);

    Promise.all([
      fetchCustomerOrdersFromDispatchServer(),
      auth.currentUser
        ? fetchUserOrders(uid).catch(() => [] as Order[])
        : Promise.resolve([] as Order[]),
      supabase
        .from('orders')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: false })
        .limit(50)
        .then(
          ({ data }) => (data as Order[]) || [],
          () => [] as Order[]
        ),
    ])
      .then(([srvOrders, fbOrders, localOrders]) => {
        if (!alive) return;
        const byId = new Map<string, Order>();
        for (const o of localOrders) if (o.user_id === uid) byId.set(o.id, o);
        for (const o of fbOrders) if (o.user_id === uid) byId.set(o.id, o);
        for (const o of srvOrders) if (o.user_id === uid) byId.set(o.id, o);
        const merged = Array.from(byId.values()).sort((a, b) =>
          b.created_at > a.created_at ? 1 : -1
        );
        setOrders(merged);
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : 'تعذر تحميل الطلبات');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    const unsubWs = connectDispatchSocket({
      scope: 'customer',
      onEvent: (evt) => {
        if (!alive) return;
        if (evt.type === 'customer:sync') {
          setOrders((prev) => {
            const byId = new Map(prev.map((o) => [o.id, o]));
            for (const o of evt.orders) {
              if (o.user_id === uid) byId.set(o.id, o);
            }
            return Array.from(byId.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
          });
        } else if (evt.type === 'order:created' || evt.type === 'order:updated') {
          if (evt.order.user_id === uid) {
            setOrders((prev) => {
              const byId = new Map(prev.map((o) => [o.id, o]));
              byId.set(evt.order.id, evt.order);
              return Array.from(byId.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
            });
          }
        } else if (evt.type === 'order:deleted') {
          if (evt.userId === uid) {
            setOrders((prev) => prev.filter((o) => o.id !== evt.orderId));
          }
        }
      },
    });

    return () => {
      alive = false;
      unsubWs();
    };
  }, [user?.uid]);

  const reorder = (o: Order) => {
    if (!o.vendor_id || !o.items || o.items.length === 0) return;
    const resolvedVendorType =
      o.vendor_type ||
      (o.order_type === 'food'
        ? 'restaurant'
        : o.order_type === 'market'
          ? 'store'
          : 'pharmacy');
    let added = false;
    for (const item of o.items) {
      const productId = item.product_id || `${o.vendor_id}_${item.name}`;
      const res = addToCart(
        {
          product_id: productId,
          name: item.name,
          price: item.price,
          image_url: item.image_url || '',
          quantity: item.quantity,
        },
        {
          type: resolvedVendorType,
          id: o.vendor_id,
          name: o.vendor_name || 'المتجر',
        }
      );
      if (!res.ok) return;
      added = true;
    }
    if (added) {
      showToast('اتضافت الأصناف للسلة');
      navigate({ name: 'cart' });
    }
  };

  const filtered = orders.filter((o) =>
    filter === 'active'
      ? !['delivered', 'rejected', 'cancelled'].includes(o.status)
      : ['delivered', 'rejected', 'cancelled'].includes(o.status)
  );

  if (!user) {
    return (
      <div className="min-h-screen pb-28">
        <PageHeader title="طلباتي" />
        <EmptyState
          icon={<ClipboardList size={30} />}
          title="سجّل دخول عشان تشوف طلباتك"
          subtitle="تسجيل الدخول بيحفظ كل طلباتك وعناوينك تلقائياً"
        />
        <div className="mx-auto max-w-md px-4">
          <button type="button" onClick={() => navigate({ name: 'login' })} className="btn-primary w-full">
            تسجيل الدخول
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-28">
      <PageHeader title="طلباتي" />
      <div className="mx-auto max-w-2xl px-4 py-4">
        <div className="mb-4 grid grid-cols-2 gap-2 rounded-2xl bg-gray-100 p-1 dark:bg-gray-800">
          {(
            [
              { k: 'active', label: 'الحالية' },
              { k: 'done', label: 'السابقة' },
            ] as const
          ).map((f) => (
            <button
              type="button"
              key={f.k}
              onClick={() => setFilter(f.k)}
              className={`min-h-[40px] rounded-xl py-2 text-sm font-bold transition ${
                filter === f.k ? 'bg-white text-dawly-600 shadow-soft dark:bg-[#0d1626] dark:text-dawly-300' : 'text-gray-400'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {loading ? (
          <Spinner />
        ) : error ? (
          <ErrorState message={error} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Bike size={30} />}
            title={filter === 'active' ? 'مفيش طلبات حالية' : 'مفيش طلبات سابقة'}
            subtitle="اطلب أول مرة وشوف الفرق"
          />
        ) : (
          <div className="space-y-3">
            {filtered.map((o) => {
              const canReorder =
                ['delivered', 'rejected', 'cancelled'].includes(o.status) &&
                !!o.vendor_id &&
                ['food', 'market', 'pharmacy'].includes(o.order_type) &&
                (o.items?.length || 0) > 0;
              return (
                <div
                  key={o.id}
                  onClick={() => navigate({ name: 'tracking', orderId: o.id })}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') navigate({ name: 'tracking', orderId: o.id });
                  }}
                  className="card w-full cursor-pointer p-4 text-right transition active:scale-[0.99]"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-extrabold">
                      <span>
                        {o.vendor_name ||
                          (o.order_type === 'package'
                            ? 'ابعت حاجة'
                            : o.order_type === 'custom'
                              ? 'اطلب من أي مكان'
                              : 'طلب')}
                      </span>
                      {o.order_type === 'custom' && (
                        <span className="text-[11px] font-bold text-[#E1262D]">· من أي مكان</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 text-xs font-bold text-dawly-500">
                      التفاصيل
                      <ChevronRight size={13} className="rotate-180" />
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between">
                    <span
                      className={`badge ${
                        o.status === 'delivered'
                          ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30'
                          : ['rejected', 'cancelled'].includes(o.status)
                            ? 'bg-red-50 text-red-500 dark:bg-red-900/30'
                            : 'bg-dawly-50 text-dawly-600 dark:bg-dawly-900/50 dark:text-dawly-300'
                      }`}
                    >
                      {STATUS_LABELS[o.status]}
                    </span>
                    <span className="text-[11px] text-gray-400">{formatDate(o.created_at)}</span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-gray-500">
                    <div>
                      <span>#{o.order_number} — {o.items?.length || 0} صنف</span>
                      <div className="mt-0.5 text-[11px] font-bold text-[#E1262D] tabular-nums">
                        سعر التوصيل: {egp(o.delivery_fee)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {canReorder && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            reorder(o);
                          }}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-dawly-50 px-3 py-1.5 text-[11px] font-extrabold text-dawly-600 transition hover:bg-dawly-100 dark:bg-dawly-900/40 dark:text-dawly-300"
                        >
                          <RotateCcw size={12} />
                          اطلب تاني
                        </button>
                      )}
                      <span className="font-black text-gray-800 dark:text-gray-100 tabular-nums">{egp(o.total)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
