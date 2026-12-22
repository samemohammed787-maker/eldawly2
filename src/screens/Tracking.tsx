import { useEffect, useMemo, useState, useRef } from 'react';
import { Phone, MapPin, CheckCircle2, Check, Bike, ChevronDown } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { PageHeader, Spinner, ErrorState, RatingStars, SafeImage } from '@/components/ui';
import { TrackingMap, type RouteMetrics } from '@/components/Maps';
import { fetchVendorById } from '@/lib/api';
import {
  auth,
  fetchFirestoreCourierPublic,
  fetchFirestoreOrderById,
  rateFirestoreOrder,
  subscribeFirestoreCourierPublic,
  subscribeFirestoreOrder,
  updateFirestoreOrderStatus,
} from '@/lib/firebase';
import {
  cancelOrderOnDispatchServer,
  connectDispatchSocket,
  fetchCustomerOrderByIdFromDispatchServer,
} from '@/lib/dispatch-api';
import { supabase } from '@/lib/supabase';
import { egp, formatDate, sanitizeTelHref } from '@/lib/utils';
import { cleanAddressText, distanceKm, etaMinutesFromDistance, TANTA_CENTER, type GeoPoint } from '@/lib/geo';
import { STATUS_LABELS } from '@/lib/types';
import type { Courier, Order } from '@/lib/types';

const VISUAL_TRACKING_STEPS = [
  { key: 'confirmed', label: 'تم التأكيد' },
  { key: 'preparing', label: 'جاري التجهيز' },
  { key: 'on_the_way', label: 'في الطريق' },
  { key: 'delivered', label: 'تم التسليم' },
] as const;

function useSmoothPosition(target: GeoPoint | null) {
  const [display, setDisplay] = useState<GeoPoint | null>(target);
  const raf = useRef<number>(0);
  const from = useRef<GeoPoint | null>(null);

  useEffect(() => {
    if (!target) return;
    if (!from.current) {
      from.current = target;
      setDisplay(target);
      return;
    }
    const start = from.current;
    const t0 = performance.now();
    const DURATION = 2000;
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / DURATION);
      const ease = 1 - Math.pow(1 - t, 3);
      setDisplay({
        lat: start.lat + (target.lat - start.lat) * ease,
        lng: start.lng + (target.lng - start.lng) * ease,
      });
      if (t < 1) raf.current = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [target]);

  return display;
}

export function TrackingScreen({ orderId }: { orderId: string }) {
  const { user, notifications, pushNotification, showToast, navigate, dark } = useApp();
  const [order, setOrder] = useState<Order | null>(null);
  const [courier, setCourier] = useState<Courier | null>(null);
  const [vendorPos, setVendorPos] = useState<GeoPoint | null>(null);
  const [routeMetrics, setRouteMetrics] = useState<RouteMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rated, setRated] = useState(false);
  const [courierArrived, setCourierArrived] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [cancelModal, setCancelModal] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const activeCourierIdRef = useRef<string | null>(null);
  activeCourierIdRef.current = order?.courier_id || null;

  useEffect(() => {
    let alive = true;
    setOrder(null);
    setCourier(null);
    setVendorPos(null);
    setRouteMetrics(null);
    setRated(false);
    setCourierArrived(false);
    setError(null);

    if (!user?.uid) {
      setLoading(false);
      setError('سجّل دخول عشان تتابع طلبك');
      return () => {
        alive = false;
      };
    }

    const currentUid = user.uid;
    setLoading(true);

    const load = async () => {
      try {
        const [srvRes, fbOrd, supaRes] = await Promise.all([
          fetchCustomerOrderByIdFromDispatchServer(orderId),
          auth.currentUser ? fetchFirestoreOrderById(orderId).catch(() => null) : Promise.resolve(null),
          supabase
            .from('orders')
            .select('*')
            .eq('id', orderId)
            .maybeSingle()
            .then(
              ({ data }) => (data as Order) || null,
              () => null
            ),
        ]);
        if (!alive) return;
        const serverOrd = srvRes?.order && srvRes.order.user_id === currentUid ? srvRes.order : null;
        const candidate = serverOrd || fbOrd || supaRes;
        const ord =
          candidate && candidate.user_id === currentUid
            ? candidate
            : null;
        setOrder(ord);
        if (!ord) {
          setError(candidate ? 'هذا الطلب غير تابع لهذا الحساب' : 'الطلب مش موجود');
          setLoading(false);
          return;
        }
        if (ord.rating && ord.rating > 0) {
          setRated(true);
        }

        if (ord.vendor_type && ord.vendor_id) {
          fetchVendorById(ord.vendor_type, ord.vendor_id).then((v) => {
            if (alive && v?.lat && v?.lng) {
              setVendorPos({ lat: v.lat, lng: v.lng });
            }
          });
        }
        const activeCourierId =
          serverOrd?.courier_id ||
          (supaRes?.user_id === currentUid ? supaRes.courier_id : null) ||
          ord.courier_id;
        if (srvRes?.courier) {
          if (alive) setCourier(srvRes.courier);
        } else if (activeCourierId) {
          const [fbCourier, supaCourier] = await Promise.all([
            fetchFirestoreCourierPublic(activeCourierId),
            supabase
              .from('couriers_public')
              .select('*')
              .eq('id', activeCourierId)
              .maybeSingle()
              .then(({ data }) => (data as Courier) || null),
          ]);
          if (alive) setCourier(fbCourier || supaCourier || null);
        }
        if (ord.status === 'courier_arrived') {
          if (alive) setCourierArrived(true);
        } else {
          const { data: notif } = await supabase
            .from('notifications')
            .select('id')
            .eq('user_id', currentUid)
            .eq('title', 'المندوب وصل عندك')
            .gt('created_at', ord.created_at)
            .limit(1);
          if (alive) setCourierArrived((notif || []).length > 0);
        }
        setError(null);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'حصل خطأ');
      } finally {
        if (alive) setLoading(false);
      }
    };
    void load();

    const unsubDispatchWs = connectDispatchSocket({
      scope: 'customer',
      onEvent: (evt) => {
        if (!alive) return;
        if (evt.type === 'customer:sync') {
          const found = evt.orders.find((o) => o.id === orderId && o.user_id === currentUid);
          if (found) {
            setOrder((prev) => (prev ? { ...prev, ...found } : found));
            if (found.status === 'courier_arrived') setCourierArrived(true);
          }
        } else if (evt.type === 'order:created' || evt.type === 'order:updated') {
          if (evt.order.id === orderId && evt.order.user_id === currentUid) {
            setOrder((prev) => (prev ? { ...prev, ...evt.order } : evt.order));
            if (evt.order.status === 'courier_arrived') setCourierArrived(true);
          }
        } else if (evt.type === 'courier:updated') {
          if (activeCourierIdRef.current && activeCourierIdRef.current === evt.courier.id) {
            setCourier((prev) => (prev ? { ...prev, ...evt.courier } : evt.courier));
          }
        }
      },
      onReconnectSync: () => {
        void load();
      },
    });

    const unsubFirestoreOrder =
      auth.currentUser
        ? subscribeFirestoreOrder(orderId, (fbOrd) => {
          if (!alive || !fbOrd || fbOrd.user_id !== currentUid) return;
          setOrder((prev) => (prev ? { ...prev, ...fbOrd } : fbOrd));
          if (fbOrd.rating && fbOrd.rating > 0) setRated(true);
          if (fbOrd.status === 'courier_arrived') setCourierArrived(true);
        })
      : () => {};

    const channel = supabase
      .channel(`order-${orderId}-${currentUid}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${orderId}` },
        (payload) => {
          const nextOrder = payload.new as Order | null;
          if (!alive || !nextOrder || nextOrder.user_id !== currentUid) return;
          setOrder(nextOrder);
        }
      )
      .subscribe();
    return () => {
      alive = false;
      unsubDispatchWs();
      unsubFirestoreOrder();
      supabase.removeChannel(channel);
    };
  }, [orderId, user?.uid]);

  useEffect(() => {
    const cid = order?.courier_id;
    if (!cid) return;
    let alive = true;
    const unsubCourier = subscribeFirestoreCourierPublic(cid, (c) => {
      if (alive && c) setCourier((prev) => (prev ? { ...prev, ...c, phone: prev.phone || c.phone } : c));
    });
    const fetchCourier = async () => {
      const [fbCourier, supaRes] = await Promise.all([
        fetchFirestoreCourierPublic(cid),
        supabase.from('couriers_public').select('*').eq('id', cid).maybeSingle(),
      ]);
      const merged = fbCourier || (supaRes.data as Courier | null);
      if (alive && merged) {
        setCourier((prev) =>
          prev ? { ...prev, ...merged, phone: prev.phone || merged.phone } : merged
        );
      }
    };
    void fetchCourier();
    const timer = window.setInterval(fetchCourier, 8_000);
    return () => {
      alive = false;
      unsubCourier();
      window.clearInterval(timer);
    };
  }, [order?.courier_id]);

  useEffect(() => {
    if (!order) return;
    if (notifications.some((n) => n.title === 'المندوب وصل عندك' && n.created_at > order.created_at)) {
      setCourierArrived(true);
    }
  }, [notifications, order]);

  const customerPos: GeoPoint = useMemo(
    () =>
      order?.address_lat && order?.address_lng
        ? { lat: order.address_lat, lng: order.address_lng }
        : TANTA_CENTER,
    [order?.address_lat, order?.address_lng]
  );

  const courierTarget = useMemo(
    () => (courier && courier.lat && courier.lng ? { lat: courier.lat, lng: courier.lng } : null),
    [courier]
  );

  const courierPos = useSmoothPosition(courierTarget);

  const fallbackDistanceKm = useMemo(() => {
    if (courierTarget && distanceKm(courierTarget, TANTA_CENTER) <= 25) {
      return distanceKm(courierTarget, customerPos);
    }
    if (vendorPos) {
      return distanceKm(vendorPos, customerPos);
    }
    return null;
  }, [courierTarget, vendorPos, customerPos]);

  const visualStepIndex = useMemo(() => {
    if (!order) return 0;
    if (order.status === 'delivered') return 3;
    if (['picked_up', 'on_the_way_to_customer', 'courier_arrived', 'on_the_way_to_vendor'].includes(order.status)) return 2;
    if (['accepted', 'accepted_for_delivery', 'preparing'].includes(order.status)) return 1;
    return 0;
  }, [order]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F3EC] pb-[calc(6.5rem+env(safe-area-inset-bottom))] dark:bg-[#0B101B]">
        <PageHeader title="تتبع الطلب" />
        <Spinner />
      </div>
    );
  }
  if (error || !order) {
    return (
      <div className="min-h-screen bg-[#F7F3EC] pb-[calc(6.5rem+env(safe-area-inset-bottom))] dark:bg-[#0B101B]">
        <PageHeader title="تتبع الطلب" />
        <ErrorState message={error || 'الطلب مش موجود'} />
      </div>
    );
  }

  const done = order.status === 'delivered';
  const failed = order.status === 'rejected' || order.status === 'cancelled';
  const arrived = order.status === 'courier_arrived' || courierArrived;
  const resolvedVendorPos =
    vendorPos || (order.pickup_lat && order.pickup_lng ? { lat: order.pickup_lat, lng: order.pickup_lng } : null);

  const displayEta =
    routeMetrics?.durationMinutes ||
    (fallbackDistanceKm !== null ? etaMinutesFromDistance(fallbackDistanceKm) : order.eta_minutes || 15);

  const statusTone: 'amber' | 'green' | 'red' = done ? 'green' : failed ? 'red' : 'amber';
  const statusPillLabel = done
    ? 'تم تسليم الطلب'
    : failed
      ? STATUS_LABELS[order.status]
      : ['on_the_way_to_customer', 'picked_up', 'on_the_way_to_vendor'].includes(order.status)
        ? 'المندوب في الطريق'
        : STATUS_LABELS[order.status];

  const cleanOrderAddress = cleanAddressText(order.address_text) || order.address_text || 'طنطا';

  const handleCancelOrder = async () => {
    if (!user?.uid) return;
    setConfirming(true);
    try {
      await Promise.all([
        cancelOrderOnDispatchServer(order.id),
        auth.currentUser ? updateFirestoreOrderStatus(order.id, 'cancelled').catch(() => {}) : Promise.resolve(),
        supabase.from('orders').update({ status: 'cancelled' }).eq('id', order.id).eq('user_id', user.uid),
      ]);
      await pushNotification('تم إلغاء الطلب', `طلب #${order.order_number} اتلغى`);
      setOrder((o) => (o ? { ...o, status: 'cancelled' } : o));
      setCancelModal(false);
      showToast('تم إلغاء الطلب');
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F3EC] pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-12 dark:bg-[#0B101B]">
      <div className="mx-auto max-w-6xl md:px-5 md:pt-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-7 lg:px-6 lg:py-6">
        {/* Dark Live Map / Left Panel on Desktop */}
        <div className="lg:sticky lg:top-20 lg:col-span-6">
          <TrackingMap
            variant="sheet-header"
            onBack={() => navigate({ name: 'orders' })}
            statusLabel={statusPillLabel}
            statusTone={statusTone}
            customerPos={customerPos}
            courierPos={courierPos}
            vendorPos={resolvedVendorPos}
            courierName={courier?.name}
            vendorName={order.vendor_name}
            onRouteMetrics={setRouteMetrics}
            dark={dark}
            heightClass="h-[38svh] min-h-[250px] max-h-[380px] sm:h-[360px] sm:max-h-none md:h-[420px] lg:h-[540px]"
          />
        </div>

        {/* Warm Cream Sheet / Right Panel on Desktop */}
        <div className="relative z-10 -mt-6 rounded-t-[32px] bg-[#F7F3EC] px-4 sm:px-5 pb-8 pt-6 md:mx-2 lg:col-span-6 lg:mx-0 lg:mt-0 lg:rounded-[32px] lg:border lg:border-black/5 lg:p-6 lg:shadow-soft dark:bg-[#101725] dark:lg:border-white/10">
          {/* Hero ETA & Order Number */}
          <div className="flex items-end justify-between gap-3">
            <div className="flex items-baseline gap-2">
              {done ? (
                <span className="text-3xl font-black text-emerald-600 dark:text-emerald-400">
                  تم التسليم
                </span>
              ) : failed ? (
                <span className="text-3xl font-black text-[#E1262D]">{STATUS_LABELS[order.status]}</span>
              ) : (
                <>
                  <span className="text-5xl font-black leading-none text-[#E1262D] tabular-nums">
                    {displayEta}
                  </span>
                  <span className="text-base font-black text-[#111111] dark:text-white">دقيقة</span>
                </>
              )}
            </div>
            <div className="text-left">
              <div className="text-xs font-extrabold text-[#6F6A61] tabular-nums dark:text-slate-400">
                طلب رقم {order.order_number}
              </div>
              <div className="text-[11px] text-slate-400">{formatDate(order.created_at)}</div>
            </div>
          </div>

          {/* 4-Step Horizontal Red Stepper */}
          {!failed ? (
            <div className="mt-6">
              <div className="relative flex items-start justify-between">
                {/* Connecting horizontal line behind nodes */}
                <div className="absolute inset-x-6 top-3 h-[2.5px] bg-[#DED7CA] dark:bg-slate-700" />
                <div
                  className="absolute right-6 top-3 h-[2.5px] bg-[#E1262D] transition-all duration-300"
                  style={{
                    width: `${(visualStepIndex / (VISUAL_TRACKING_STEPS.length - 1)) * 84}%`,
                  }}
                />
                {VISUAL_TRACKING_STEPS.map((step, i) => {
                  const isCompleted = done || i < visualStepIndex;
                  const isCurrent = !done && i === visualStepIndex;
                  return (
                    <div key={step.key} className="relative z-10 flex w-1/4 flex-col items-center text-center">
                      <div
                        className={`flex h-6 w-6 items-center justify-center rounded-full transition-all ${
                          isCompleted
                            ? 'bg-[#E1262D] text-white'
                            : isCurrent
                              ? 'border-[3.5px] border-[#E1262D] bg-white shadow-sm'
                              : 'bg-[#DED7CA] dark:bg-slate-700'
                        }`}
                      >
                        {isCompleted && <Check size={13} strokeWidth={3} />}
                        {isCurrent && <span className="h-2 w-2 rounded-full bg-[#E1262D]" />}
                      </div>
                      <span
                        className={`mt-2 text-[11px] leading-tight ${
                          isCurrent || isCompleted
                            ? 'font-black text-[#111111] dark:text-white'
                            : 'font-bold text-[#8E887E] dark:text-slate-500'
                        }`}
                      >
                        {step.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-xs font-extrabold text-[#E1262D] dark:bg-red-950/30">
              {order.status === 'rejected' ? 'الطلب اترفض — تقدر تطلب من مكان تاني' : 'تم إلغاء هذا الطلب'}
            </div>
          )}

          {/* Courier Card */}
          {!failed && (
            <div className="mt-6 flex items-center gap-3 rounded-[24px] border border-black/8 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-[#161E2E]">
              {courier ? (
                <>
                  <SafeImage
                    src={courier.photo_url}
                    alt={courier.name}
                    className="h-12 w-12 shrink-0 rounded-full bg-[#EBE5DA] object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-black text-[#111111] dark:text-white">
                      {courier.name}
                    </div>
                    <div className="text-xs font-semibold text-[#6F6A61] dark:text-slate-400">
                      مندوب الدولي · {courier.vehicle || 'موتوسيكل'}
                    </div>
                  </div>
                  {courier.phone ? (
                    <a
                      href={sanitizeTelHref(courier.phone)}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#111111] text-white shadow-soft transition active:scale-95 dark:bg-[#E1262D]"
                      aria-label="اتصل بالمندوب"
                    >
                      <Phone size={18} />
                    </a>
                  ) : (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#EBE5DA] text-slate-500 dark:bg-slate-800">
                      <Phone size={17} />
                    </span>
                  )}
                </>
              ) : (
                <>
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#EBE5DA] text-[#111111] dark:bg-slate-800 dark:text-white">
                    <Bike size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-black text-[#111111] dark:text-white">
                      جاري تعيين أقرب مندوب
                    </div>
                    <div className="text-xs font-semibold text-[#6F6A61] dark:text-slate-400">
                      هيظهر اسم المندوب ورقمه فور القبول
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Courier Arrived Notice (Delivery Confirmation is Courier-Only) */}
          {!done && !failed && arrived && (
            <div className="mt-3 flex items-center gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-xs font-extrabold text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
              <CheckCircle2 size={17} className="shrink-0" />
              <span>المندوب وصل عندك — المندوب هيأكد تسليم الطلب عند الاستلام</span>
            </div>
          )}

          {/* Clean Address & Invoice Summary Footer Strip */}
          <div className="mt-5 flex items-center justify-between gap-3 border-t border-black/8 pt-4 dark:border-slate-800">
            <div className="flex min-w-0 items-center gap-1.5 text-xs font-extrabold text-[#111111] dark:text-slate-100">
              <MapPin size={15} className="shrink-0 text-[#E1262D]" />
              <span className="truncate">{cleanOrderAddress}</span>
            </div>
            <div className="shrink-0 text-left">
              <div className="text-base font-black text-[#111111] tabular-nums dark:text-white">
                {egp(order.total)}
              </div>
              <div className="text-[11px] font-extrabold text-[#E1262D] tabular-nums">
                سعر التوصيل: {egp(order.delivery_fee)}
                {order.subtotal > 0 ? ` · أصناف ${egp(order.subtotal)}` : ''}
              </div>
            </div>
          </div>

          {/* Expandable Order Items Details */}
          <div className="mt-4 rounded-3xl border border-black/8 bg-white dark:border-slate-800 dark:bg-[#161E2E]">
            <button
              type="button"
              onClick={() => setDetailsOpen((v) => !v)}
              className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-xs font-black text-[#111111] dark:text-white"
            >
              <span>تفاصيل الطلب ({order.vendor_name || 'الدولي'})</span>
              <ChevronDown
                size={16}
                className={`transition-transform ${detailsOpen ? 'rotate-180' : ''}`}
              />
            </button>
            {detailsOpen && (
              <div className="border-t border-slate-100 px-4 pb-4 pt-3 text-xs dark:border-slate-800">
                <div className="space-y-1.5">
                  {(order.items || []).map((it, i) => (
                    <div key={i} className="flex justify-between gap-2">
                      <span className="text-slate-600 dark:text-slate-300">
                        {it.name} {it.quantity > 1 ? `× ${it.quantity}` : ''}
                      </span>
                      <span className="shrink-0 font-bold tabular-nums">
                        {it.price > 0 ? egp(it.price * it.quantity) : 'بالفاتورة'}
                      </span>
                    </div>
                  ))}
                  {order.notes && (
                    <div className="mt-2 rounded-xl bg-[#F7F3EC] px-3 py-2 text-[11px] font-bold text-[#5C574F] dark:bg-slate-800/70 dark:text-slate-300">
                      {order.notes}
                    </div>
                  )}
                </div>
                <div className="mt-3 space-y-1 border-t border-dashed border-slate-200 pt-2 dark:border-slate-700">
                  <div className="flex justify-between text-slate-500">
                    <span>التوصيل</span>
                    <span className="font-bold tabular-nums">{egp(order.delivery_fee)}</span>
                  </div>
                  {order.discount > 0 && (
                    <div className="flex justify-between font-bold text-emerald-600">
                      <span>الخصم</span>
                      <span className="tabular-nums">-{egp(order.discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-black text-[#111111] dark:text-white">
                    <span>الإجمالي ({order.payment_method})</span>
                    <span className="text-[#E1262D] tabular-nums">{egp(order.total)}</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Rating */}
          {done && !rated && (
            <div className="mt-4 rounded-3xl border border-black/8 bg-white p-4 text-center dark:border-slate-800 dark:bg-[#161E2E]">
              <div className="text-sm font-black text-[#111111] dark:text-white">قيّم تجربتك</div>
              <div className="mt-3 flex justify-center">
                <RatingStars
                  value={0}
                  onChange={async (stars) => {
                    setRated(true);
                    if (user?.uid && auth.currentUser) {
                      await rateFirestoreOrder(order.id, stars).catch(() => {});
                    }
                    await supabase.from('ratings').insert({ order_id: order.id, stars });
                    showToast('شكراً على تقييمك!');
                  }}
                />
              </div>
            </div>
          )}
          {done && rated && (
            <div className="mt-4 rounded-3xl bg-emerald-50 p-4 text-center text-xs font-extrabold text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
              شكراً على تقييمك — نشوفك تاني قريب!
            </div>
          )}

          {/* Cancel (only while pending) */}
          {order.status === 'pending' && (
            <button
              type="button"
              onClick={() => setCancelModal(true)}
              disabled={confirming}
              className="mt-4 min-h-[48px] w-full rounded-full bg-red-50 py-3 text-xs font-black text-[#E1262D] transition active:scale-[0.98] dark:bg-red-900/30"
            >
              إلغاء الطلب
            </button>
          )}
        </div>
      </div>

      {cancelModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-5 backdrop-blur-sm"
          onClick={() => setCancelModal(false)}
        >
          <div
            className="w-full max-w-xs rounded-3xl bg-white p-5 text-center shadow-lift animate-fade-up dark:bg-[#161E2E]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-base font-black text-[#111111] dark:text-white">متأكد إنك عايز تلغي الطلب؟</div>
            <p className="mt-1.5 text-xs text-slate-500">تقدر تطلب تاني في أي وقت</p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setCancelModal(false)}
                className="min-h-[44px] flex-1 rounded-full border border-slate-200 text-xs font-bold dark:border-slate-700"
              >
                رجوع
              </button>
              <button
                type="button"
                onClick={handleCancelOrder}
                disabled={confirming}
                className="min-h-[44px] flex-1 rounded-full bg-[#E1262D] px-4 py-2.5 text-xs font-black text-white"
              >
                {confirming ? 'جاري الإلغاء...' : 'نعم، ألغِ الطلب'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
