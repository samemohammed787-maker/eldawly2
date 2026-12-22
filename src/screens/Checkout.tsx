import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  BellOff,
  CheckCircle2,
  Clock,
  CreditCard,
  DoorClosed,
  MapPin,
  PhoneCall,
  Plus,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { PageHeader, EmptyState } from '@/components/ui';
import { AddressMapPicker } from '@/components/Maps';
import { fetchPromo, fetchVendorById } from '@/lib/api';
import { egp, isValidEgyptianPhone } from '@/lib/utils';
import {
  cleanAddressText,
  computeDistanceDeliveryFee,
  isPointInActiveZones,
  OUT_OF_ZONE_MESSAGE,
  TANTA_CENTER,
  type GeoPoint,
} from '@/lib/geo';
import { auth, createFirestoreOrder, makeSafeId } from '@/lib/firebase';
import { publishOrderToDispatchServer } from '@/lib/dispatch-api';
import { supabase } from '@/lib/supabase';
import { DomainServices, Idempotency, RateLimiter } from '@/lib/platform';
import type { OrderType, VendorType } from '@/lib/types';

type InstructionKey = 'call' | 'no_bell' | 'reception';
type AddressLabelKey = 'بيت' | 'شغل' | 'تاني';

const ADDRESS_LABELS: AddressLabelKey[] = ['بيت', 'شغل', 'تاني'];

const INSTRUCTION_OPTIONS: { id: InstructionKey; label: string; icon: typeof PhoneCall }[] = [
  { id: 'call', label: 'اتصل عند الوصول', icon: PhoneCall },
  { id: 'no_bell', label: 'لا ترن الجرس', icon: BellOff },
  { id: 'reception', label: 'عند الباب', icon: DoorClosed },
];

export function CheckoutScreen() {
  const {
    cart,
    cartVendor,
    cartTotal,
    clearCart,
    navigate,
    user,
    addresses,
    selectedAddressId,
    setSelectedAddressId,
    addAddress,
    showToast,
    pushNotification,
    pendingNote,
    dark,
    deliveryZones,
    deliveryPricing,
  } = useApp();

  const activeAddress = useMemo(
    () => addresses.find((a) => a.id === selectedAddressId) || addresses[0] || null,
    [addresses, selectedAddressId]
  );

  const [addrLabel, setAddrLabel] = useState<AddressLabelKey>('بيت');
  const [addrDetails, setAddrDetails] = useState<string>('');
  const [manualAddressTouched, setManualAddressTouched] = useState(false);
  const [pinCoords, setPinCoords] = useState<GeoPoint>(TANTA_CENTER);
  const [vendorPos, setVendorPos] = useState<GeoPoint>(TANTA_CENTER);
  const [savedModalOpen, setSavedModalOpen] = useState(false);

  const [instruction, setInstruction] = useState<InstructionKey>('call');
  const [usePointsCredit, setUsePointsCredit] = useState(false);
  const [voucherOpen, setVoucherOpen] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState<{ code: string; discount_percent: number } | null>(null);
  const [notes, setNotes] = useState(pendingNote);
  const [payMethod, setPayMethod] = useState<'كاش عند الاستلام' | 'الدفع الإلكتروني (Paymob)'>('كاش عند الاستلام');
  const [placing, setPlacing] = useState(false);

  useEffect(() => {
    if (!activeAddress) {
      setAddrDetails('');
      setManualAddressTouched(false);
      setPinCoords(TANTA_CENTER);
      return;
    }
    if (ADDRESS_LABELS.includes(activeAddress.label as AddressLabelKey)) {
      setAddrLabel(activeAddress.label as AddressLabelKey);
    }
    const cleaned = cleanAddressText(activeAddress.details) || activeAddress.details;
    setAddrDetails(cleaned);
    setManualAddressTouched(false);
    if (activeAddress.lat && activeAddress.lng) {
      setPinCoords({ lat: activeAddress.lat, lng: activeAddress.lng });
    }
  }, [activeAddress?.id, user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setPromo(null);
    setPromoInput('');
    setUsePointsCredit(false);
    setNotes(pendingNote || '');
    setPayMethod('كاش عند الاستلام');
  }, [user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const key = `dawly_instr_${user?.uid || 'anon'}_${activeAddress?.id || 'default'}`;
    try {
      const saved = localStorage.getItem(key) as InstructionKey | null;
      if (saved && ['call', 'no_bell', 'reception'].includes(saved)) {
        setInstruction(saved);
      } else {
        setInstruction('call');
      }
    } catch {
      // ignore storage failure
    }
  }, [activeAddress?.id, user?.uid]);

  useEffect(() => {
    if (pendingNote && !notes) setNotes(pendingNote);
  }, [pendingNote, notes]);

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

  const pinZoneCheck = useMemo(
    () => isPointInActiveZones(pinCoords, deliveryZones),
    [pinCoords, deliveryZones]
  );

  const isOutOfZone = !pinZoneCheck.inZone;

  const estimate = useMemo(
    () => computeDistanceDeliveryFee(vendorPos, pinCoords, deliveryPricing),
    [vendorPos, pinCoords, deliveryPricing]
  );

  const deliveryFee = estimate.fee;
  const promoDiscount = useMemo(
    () => (promo ? Math.round((cartTotal * promo.discount_percent) / 100) : 0),
    [promo, cartTotal]
  );

  const availableCreditEgp = useMemo(() => Number(((user?.points || 0) * 0.25).toFixed(2)), [user?.points]);
  const creditDiscount = useMemo(() => {
    if (!usePointsCredit || availableCreditEgp <= 0) return 0;
    const maxApplicable = Math.max(0, cartTotal + deliveryFee - promoDiscount);
    return Math.min(availableCreditEgp, maxApplicable);
  }, [usePointsCredit, availableCreditEgp, cartTotal, deliveryFee, promoDiscount]);

  const totalDiscount = Number((promoDiscount + creditDiscount).toFixed(2));
  const total = Math.max(0, Number((cartTotal + deliveryFee - totalDiscount).toFixed(2)));

  if (cart.length === 0) {
    return (
      <div className="min-h-screen bg-[#F7F3EC] pb-28 dark:bg-[#0B101B]">
        <PageHeader title="إتمام الطلب" />
        <EmptyState
          icon={<CreditCard size={30} />}
          title="مفيش حاجة في السلة"
          subtitle="ارجع الأول واختر حاجات تحبها"
        />
      </div>
    );
  }

  const handleSelectLabelTab = (lbl: AddressLabelKey) => {
    setAddrLabel(lbl);
    const matchingSaved = addresses.find((a) => a.label === lbl);
    if (matchingSaved) {
      setSelectedAddressId(matchingSaved.id);
      setAddrDetails(cleanAddressText(matchingSaved.details) || matchingSaved.details);
      setManualAddressTouched(false);
      if (matchingSaved.lat && matchingSaved.lng) {
        setPinCoords({ lat: matchingSaved.lat, lng: matchingSaved.lng });
      }
    }
  };

  const applyPromoCode = async (codeToTry?: string) => {
    const target = (codeToTry ?? promoInput).trim();
    if (!target) return;
    const p = await fetchPromo(target);
    if (p) {
      setPromo(p);
      setVoucherOpen(false);
      showToast(`تم تطبيق خصم ${p.discount_percent}% (${p.code})`);
    } else {
      showToast('الكود ده مش صالح', 'error');
    }
  };

  const handlePickInstruction = (id: InstructionKey) => {
    setInstruction(id);
    const key = `dawly_instr_${user?.uid || 'anon'}_${activeAddress?.id || 'default'}`;
    try {
      localStorage.setItem(key, id);
    } catch {
      // ignore
    }
  };

  const placeOrder = async () => {
    if (!user?.uid) {
      showToast('سجّل دخول الأول عشان تأكد طلبك', 'error');
      navigate({ name: 'login' });
      return;
    }
    if (!user.profileCompleted || !isValidEgyptianPhone(user.phone)) {
      showToast('كمّل رقم موبايلك الأول عشان المندوب يعرف يوصلك', 'info');
      navigate({ name: 'complete-profile' });
      return;
    }
    if (payMethod !== 'كاش عند الاستلام') {
      showToast('الدفع الإلكتروني عبر Paymob قيد التفعيل حالياً — اختر كاش عند الاستلام', 'info');
      setPayMethod('كاش عند الاستلام');
      return;
    }
    if (!pinZoneCheck.inZone) {
      showToast(OUT_OF_ZONE_MESSAGE, 'error');
      return;
    }

    const rl = RateLimiter.consume(`order_submit:${user.uid}`, { capacity: 3, refillPerSec: 0.25 });
    if (!rl.allowed) {
      showToast('انتظر لحظة قبل إرسال طلب جديد', 'info');
      return;
    }

    const sanitizedText = cleanAddressText(addrDetails) || addrDetails.trim();
    if (sanitizedText.length < 4) {
      showToast('اكتب اسم الشارع، رقم العمارة، الدور والشقة الأول', 'error');
      return;
    }

    const userUid = user.uid;
    setPlacing(true);
    try {
      const shardId = DomainServices.orders.shardFor(userUid, pinCoords.lat);
      const cartSig = cart.map((c) => `${c.product_id}:${c.quantity}`).join(',');
      const idempKey = `ord:${userUid}:${cartVendor?.id || 'v'}:${cartSig}:${total}:${pinCoords.lat.toFixed(4)}`;

      const orderId = await Idempotency.runOnce(idempKey, async () => {
        const matchingExisting =
          activeAddress &&
          cleanAddressText(activeAddress.details) === sanitizedText &&
          activeAddress.lat !== null &&
          activeAddress.lng !== null &&
          Math.abs((activeAddress.lat ?? 0) - pinCoords.lat) < 0.0002 &&
          Math.abs((activeAddress.lng ?? 0) - pinCoords.lng) < 0.0002
            ? activeAddress
            : null;

        const [savedAddr, seqRes] = await Promise.all([
          matchingExisting
            ? Promise.resolve(matchingExisting)
            : addAddress({
                label: addrLabel,
                details: sanitizedText,
                lat: pinCoords.lat,
                lng: pinCoords.lng,
                isDefault: addresses.length === 0,
              }),
          supabase.rpc('next_order_number'),
        ]);
        if (!matchingExisting && savedAddr?.id) {
          setSelectedAddressId(savedAddr.id);
        }

        const instrText = INSTRUCTION_OPTIONS.find((x) => x.id === instruction)?.label || '';
        const combinedNotes = [instrText, notes.trim()].filter(Boolean).join(' · ').slice(0, 400);

        const seq = seqRes?.data;
        const orderNumber = typeof seq === 'number' ? seq : Math.floor(1000 + (Date.now() % 89000));
        const orderType: OrderType =
          cartVendor?.type === 'restaurant' ? 'food' : cartVendor?.type === 'store' ? 'market' : 'pharmacy';
        const newOrderId = makeSafeId('ord');
        const fullAddressLine = `${addrLabel} · ${sanitizedText}`;

        if (auth.currentUser) {
          await createFirestoreOrder(userUid, {
            id: newOrderId,
            orderNumber,
            userPhone: user.phone,
            userName: user.name,
            orderType,
            vendorType: (cartVendor?.type as VendorType) || null,
            vendorId: cartVendor?.id || null,
            vendorName: cartVendor?.name || 'الدولي',
            items: cart.map((i) => ({ name: i.name, price: i.price, quantity: i.quantity })),
            subtotal: cartTotal,
            deliveryFee,
            discount: totalDiscount,
            total,
            promoCode: promo?.code || null,
            paymentMethod: payMethod,
            addressText: fullAddressLine,
            addressLat: pinCoords.lat,
            addressLng: pinCoords.lng,
            pickupLat: vendorPos.lat,
            pickupLng: vendorPos.lng,
            isUrgent: false,
            notes: combinedNotes || null,
            etaMinutes: estimate.etaMax,
          });
        }

        const serverPublish = publishOrderToDispatchServer({
          id: newOrderId,
          order_number: orderNumber,
          user_phone: user.phone,
          user_name: user.name,
          order_type: orderType,
          vendor_type: cartVendor?.type || null,
          vendor_id: cartVendor?.id || null,
          vendor_name: cartVendor?.name || 'الدولي',
          items: cart.map((i) => ({
            product_id: i.product_id,
            name: i.name,
            price: i.price,
            quantity: i.quantity,
            image_url: i.image_url,
          })),
          subtotal: cartTotal,
          delivery_fee: deliveryFee,
          discount: totalDiscount,
          total,
          promo_code: promo?.code || null,
          payment_method: payMethod,
          address_text: fullAddressLine,
          address_lat: pinCoords.lat,
          address_lng: pinCoords.lng,
          pickup_lat: vendorPos.lat,
          pickup_lng: vendorPos.lng,
          is_urgent: false,
          notes: combinedNotes || null,
          eta_minutes: estimate.etaMax,
          package_details: { shard_id: shardId },
        });

        const supaInsert = supabase
          .from('orders')
          .insert({
            id: newOrderId,
            order_number: orderNumber,
            user_id: userUid,
            user_phone: user.phone,
            user_name: user.name,
            order_type: orderType,
            vendor_type: cartVendor?.type || null,
            vendor_id: cartVendor?.id || null,
            vendor_name: cartVendor?.name || '',
            items: cart.map((i) => ({ name: i.name, price: i.price, quantity: i.quantity })),
            subtotal: cartTotal,
            delivery_fee: deliveryFee,
            discount: totalDiscount,
            total,
            promo_code: promo?.code || null,
            payment_method: payMethod,
            address_text: fullAddressLine,
            address_lat: pinCoords.lat,
            address_lng: pinCoords.lng,
            pickup_lat: vendorPos.lat,
            pickup_lng: vendorPos.lng,
            is_urgent: false,
            notes: combinedNotes || null,
            eta_minutes: estimate.etaMax,
            package_details: { shard_id: shardId },
          });

        await Promise.all([
          serverPublish,
          !auth.currentUser ? supaInsert : Promise.resolve(supaInsert).catch(() => {}),
        ]);

        void pushNotification('تم استلام طلبك', `طلب #${orderNumber} قيد المراجعة — ${payMethod}`);
        return newOrderId;
      });

      clearCart();
      navigate({ name: 'tracking', orderId });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'حصل خطأ، حاول تاني', 'error');
    } finally {
      setPlacing(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F3EC] pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-12 dark:bg-[#0B101B]">
      <div className="mx-auto max-w-6xl md:px-5 md:pt-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-7 lg:px-6 lg:py-6">
        {/* Map Header / Left Panel on Desktop */}
        <div className="lg:sticky lg:top-20 lg:col-span-6">
          <AddressMapPicker
            variant="sheet-header"
            onBack={() => navigate({ name: 'cart' })}
            hideDetectedBanner
            value={pinCoords}
            onChange={(pt) => {
              setPinCoords(pt);
            }}
            onAddressLabel={(txt) => {
              const cleaned = cleanAddressText(txt);
              if (cleaned && (!manualAddressTouched || !addrDetails.trim())) {
                setAddrDetails(cleaned);
              }
            }}
            zones={deliveryZones}
            dark={dark}
            heightClass="h-[35svh] min-h-[240px] max-h-[340px] sm:h-[330px] sm:max-h-none md:h-[400px] lg:h-[540px]"
          />
        </div>

        {/* Warm Cream Sheet / Right Panel on Desktop */}
        <div className="relative z-10 -mt-6 rounded-t-[32px] bg-[#F7F3EC] px-4 pb-8 pt-5 md:mx-2 lg:col-span-6 lg:mx-0 lg:mt-0 lg:rounded-[32px] lg:border lg:border-black/5 lg:p-6 lg:shadow-soft dark:bg-[#101725] dark:lg:border-white/10">
          {/* Header Row */}
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-2xl font-black tracking-tight text-[#111111] dark:text-white">
              هنوصّل فين؟
            </h1>
            {addresses.length > 0 && (
              <button
                type="button"
                onClick={() => setSavedModalOpen(true)}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full bg-[#EBE5DA] px-3.5 py-1.5 text-xs font-extrabold text-[#111111] transition hover:bg-[#e1d9ca] dark:bg-slate-800 dark:text-slate-100"
              >
                <MapPin size={13} className="text-[#E1262D]" />
                عناويني المحفوظة
              </button>
            )}
          </div>

          {/* 3-Tab Address Type Segmented Control */}
          <div className="mt-4 grid grid-cols-3 gap-1.5 rounded-2xl bg-[#EBE5DA] p-1.5 dark:bg-slate-800/80">
            {ADDRESS_LABELS.map((lbl) => {
              const active = addrLabel === lbl;
              return (
                <button
                  type="button"
                  key={lbl}
                  onClick={() => handleSelectLabelTab(lbl)}
                  className={`min-h-[42px] rounded-xl text-sm font-black transition ${
                    active
                      ? 'bg-[#111111] text-white shadow-xs dark:bg-[#E1262D]'
                      : 'text-[#5C574F] hover:text-[#111111] dark:text-slate-300'
                  }`}
                >
                  {lbl}
                </button>
              );
            })}
          </div>

          {/* Crisp Bordered Address Input */}
          <div className="mt-4">
            <input
              value={addrDetails}
              onChange={(e) => {
                setAddrDetails(e.target.value);
                setManualAddressTouched(e.target.value.trim().length > 0);
              }}
              placeholder="الشارع، رقم العمارة، الدور، الشقة..."
              className="h-14 w-full rounded-2xl border-2 border-[#111111] bg-white px-4 text-sm font-bold text-[#111111] outline-none placeholder:text-slate-400 focus:border-[#E1262D] dark:border-slate-600 dark:bg-[#161E2E] dark:text-white"
            />
          </div>

          {/* Delivery ETA & Fee Strip */}
          <div className="mt-3 flex items-center justify-between gap-2 px-1 text-xs font-bold">
            <div className="inline-flex items-center gap-1.5 text-[#111111] dark:text-slate-100">
              <Clock size={15} className="text-[#E1262D]" />
              <span className="tabular-nums">
                {estimate.etaMin} - {estimate.etaMax} دقيقة
              </span>
            </div>
            <div className="text-[#6F6A61] tabular-nums dark:text-slate-400">
              {estimate.distanceKm} كم · توصيل {egp(deliveryFee)}
            </div>
          </div>

          {/* Out of Zone Alert */}
          {isOutOfZone && (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-extrabold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertCircle size={16} className="mt-0.5 shrink-0 text-[#E1262D]" />
              <span>{OUT_OF_ZONE_MESSAGE} — حرّك الدبوس داخل المنطقة المظللة في طنطا.</span>
            </div>
          )}

          {/* Login Prompt if guest */}
          {!user && (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-[#111111]/10 bg-white p-3.5 dark:border-slate-800 dark:bg-[#161E2E]">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                سجّل دخول لإرسال الطلب ومتابعة المندوب
              </span>
              <button
                type="button"
                onClick={() => navigate({ name: 'login' })}
                className="shrink-0 rounded-full bg-[#111111] px-4 py-2 text-xs font-black text-white dark:bg-[#E1262D]"
              >
                تسجيل الدخول
              </button>
            </div>
          )}

          {/* Compact Delivery Instructions + Notes */}
          <section className="mt-4 rounded-3xl border border-black/8 bg-white p-4 dark:border-slate-800 dark:bg-[#161E2E]">
            <div className="text-xs font-black text-[#111111] dark:text-white">تعليمات التوصيل</div>
            <div className="mt-2.5 grid grid-cols-3 gap-2">
              {INSTRUCTION_OPTIONS.map((opt) => {
                const selected = instruction === opt.id;
                return (
                  <button
                    type="button"
                    key={opt.id}
                    onClick={() => handlePickInstruction(opt.id)}
                    className={`flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-2xl border px-2 py-2.5 text-center transition ${
                      selected
                        ? 'border-[#111111] bg-[#111111] text-white dark:border-[#E1262D] dark:bg-[#E1262D]'
                        : 'border-slate-200 bg-[#F7F3EC]/70 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300'
                    }`}
                  >
                    <opt.icon size={15} />
                    <span className="text-[11px] font-bold leading-tight">{opt.label}</span>
                  </button>
                );
              })}
            </div>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ملاحظة للمطعم أو المندوب (اختياري)"
              className="mt-2.5 h-10 w-full rounded-xl border border-slate-200 bg-[#F7F3EC]/60 px-3 text-xs font-semibold text-[#111111] outline-none placeholder:text-slate-400 focus:border-[#111111] dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </section>

          {/* Payment & Promo Strip */}
          <section className="mt-3 space-y-3 rounded-3xl border border-black/8 bg-white p-4 dark:border-slate-800 dark:bg-[#161E2E]">
            <div className="text-xs font-black text-[#111111] dark:text-white">طريقة الدفع</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPayMethod('كاش عند الاستلام')}
                className={`flex items-center gap-2.5 rounded-2xl border p-3 text-right transition ${
                  payMethod === 'كاش عند الاستلام'
                    ? 'border-[#111111] bg-[#111111] text-white dark:border-[#E1262D] dark:bg-[#E1262D]'
                    : 'border-slate-200 bg-[#F7F3EC]/60 text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                <Banknote size={18} className="shrink-0" />
                <div>
                  <div className="text-xs font-black">كاش عند الاستلام</div>
                  <div className="text-[10px] opacity-80">الدفع للمندوب</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  showToast('الدفع الإلكتروني عبر Paymob سيتم تفعيله فور ربط مفاتيح التاجر — متاح حالياً كاش عند الاستلام', 'info')
                }
                className="relative flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-100/70 p-3 text-right text-slate-400 transition dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-500"
              >
                <CreditCard size={18} className="shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1 text-xs font-black">
                    <span>الدفع الإلكتروني</span>
                    <span className="text-[9px] font-extrabold text-[#E1262D]">قريباً</span>
                  </div>
                  <div className="text-[10px] opacity-85">Paymob (بعد ربط الحساب)</div>
                </div>
              </button>
            </div>

            {availableCreditEgp > 0 && (
              <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-slate-800">
                <div>
                  <div className="text-xs font-extrabold text-[#111111] dark:text-white">رصيد نقاط الدولي</div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    متاح {egp(availableCreditEgp)} ({user?.points || 0} نقطة)
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={usePointsCredit}
                  onClick={() => setUsePointsCredit((v) => !v)}
                  className={`flex h-7 w-12 items-center rounded-full p-0.5 transition ${
                    usePointsCredit ? 'bg-[#E1262D]' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`h-6 w-6 rounded-full bg-white shadow-xs transition-transform ${
                      usePointsCredit ? '-translate-x-5' : ''
                    }`}
                  />
                </button>
              </div>
            )}

            <div className="border-t border-slate-100 pt-2.5 dark:border-slate-800">
              {promo ? (
                <div className="flex items-center justify-between text-xs font-bold text-emerald-600 dark:text-emerald-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Tag size={14} />
                    تم تفعيل {promo.code} (-{egp(promoDiscount)})
                  </span>
                  <button type="button" onClick={() => setPromo(null)} className="text-red-500 underline">
                    إزالة
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setVoucherOpen((v) => !v)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-extrabold text-[#111111] hover:text-[#E1262D] dark:text-slate-100 dark:hover:text-[#FF6B70]"
                  >
                    <Tag size={14} className="text-[#E1262D]" />
                    هل لديك كود خصم؟
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoucherOpen((v) => !v)}
                    className="text-xs font-bold text-slate-500 underline"
                  >
                    {voucherOpen ? 'إغلاق' : 'إدخال الكود'}
                  </button>
                </div>
              )}

              {voucherOpen && !promo && (
                <div className="mt-2.5 flex gap-2">
                  <input
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    placeholder="كود الخصم..."
                    className="h-10 flex-1 rounded-xl border border-slate-200 bg-[#F7F3EC]/60 px-3 text-xs font-bold outline-none dark:border-slate-700 dark:bg-slate-900"
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={() => void applyPromoCode()}
                    className="rounded-xl bg-[#111111] px-4 text-xs font-black text-white dark:bg-[#E1262D]"
                  >
                    تطبيق
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Summary Strip */}
          <section className="mt-3 space-y-1.5 rounded-3xl border border-black/8 bg-white p-4 text-xs dark:border-slate-800 dark:bg-[#161E2E]">
            <div className="flex justify-between text-slate-600 dark:text-slate-300">
              <span>المجموع الفرعي ({cart.length} صنف)</span>
              <span className="font-bold tabular-nums">{egp(cartTotal)}</span>
            </div>
            <div className="flex justify-between font-bold text-[#111111] dark:text-white">
              <span>سعر التوصيل ({estimate.distanceKm} كم)</span>
              <span className="font-extrabold text-[#E1262D] tabular-nums">{egp(deliveryFee)}</span>
            </div>
            {totalDiscount > 0 && (
              <div className="flex justify-between font-bold text-emerald-600 dark:text-emerald-400">
                <span className="inline-flex items-center gap-1">
                  <Wallet size={12} />
                  الخصم
                </span>
                <span className="tabular-nums">-{egp(totalDiscount)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-dashed border-slate-200 pt-2 text-sm font-black text-[#111111] dark:border-slate-700 dark:text-white">
              <span>الإجمالي النهائي</span>
              <span className="text-[#E1262D] tabular-nums">{egp(total)}</span>
            </div>
          </section>

          {/* Desktop Inline Confirm Button */}
          <div className="mt-5 hidden lg:block">
            <button
              type="button"
              onClick={placeOrder}
              disabled={placing || isOutOfZone}
              className="flex min-h-[58px] w-full items-center justify-between rounded-full bg-[#111111] pr-6 pl-2.5 text-white shadow-lift transition hover:bg-black active:scale-[0.99] disabled:opacity-50"
            >
              <span className="text-base font-black">
                {isOutOfZone
                  ? 'خارج نطاق التوصيل'
                  : placing
                    ? 'جاري تأكيد الطلب...'
                    : 'تأكيد الطلب'}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E1262D] px-4 py-2 text-sm font-black text-white tabular-nums">
                {egp(total)}
                <ArrowLeft size={16} />
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Fixed Bottom Black Pill CTA with Red Price Badge */}
      <div className="fixed inset-x-0 bottom-0 z-40 bg-gradient-to-t from-[#F7F3EC] via-[#F7F3EC]/95 to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 lg:hidden dark:from-[#0B101B] dark:via-[#0B101B]/95">
        <div className="mx-auto max-w-lg">
          <button
            type="button"
            onClick={placeOrder}
            disabled={placing || isOutOfZone}
            className="flex min-h-[58px] w-full items-center justify-between rounded-full bg-[#111111] pr-6 pl-2.5 text-white shadow-[0_14px_30px_rgba(17,17,17,0.28)] transition active:scale-[0.99] disabled:opacity-50"
          >
            <span className="text-base font-black">
              {isOutOfZone
                ? 'خارج نطاق التوصيل'
                : placing
                  ? 'جاري تأكيد الطلب...'
                  : 'تأكيد الطلب'}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E1262D] px-4 py-2 text-sm font-black text-white tabular-nums">
              {egp(total)}
              <ArrowLeft size={16} />
            </span>
          </button>
        </div>
      </div>

      {/* Saved Addresses Modal */}
      {savedModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs sm:items-center"
          onClick={() => setSavedModalOpen(false)}
        >
          <div
            className="max-h-[82vh] w-full max-w-lg overflow-y-auto rounded-t-[32px] bg-[#F7F3EC] p-5 shadow-lift animate-fade-up sm:rounded-[32px] dark:bg-[#111726]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-black text-[#111111] dark:text-white">عناويني المحفوظة</h3>
              <button
                type="button"
                onClick={() => setSavedModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-600 dark:bg-slate-800 dark:text-slate-200"
                aria-label="إغلاق"
              >
                <X size={17} />
              </button>
            </div>
            <div className="space-y-2.5">
              {addresses.map((a) => {
                const selected = activeAddress?.id === a.id;
                const addrInZone =
                  a.lat && a.lng
                    ? isPointInActiveZones({ lat: a.lat, lng: a.lng }, deliveryZones).inZone
                    : false;
                const cleanDetails = cleanAddressText(a.details) || a.details;
                return (
                  <button
                    type="button"
                    key={a.id}
                    onClick={() => {
                      setSelectedAddressId(a.id);
                      if (ADDRESS_LABELS.includes(a.label as AddressLabelKey)) {
                        setAddrLabel(a.label as AddressLabelKey);
                      }
                      setAddrDetails(cleanDetails);
                      setManualAddressTouched(false);
                      if (a.lat && a.lng) {
                        setPinCoords({ lat: a.lat, lng: a.lng });
                      }
                      setSavedModalOpen(false);
                    }}
                    className={`flex min-h-[58px] w-full items-start gap-2.5 rounded-2xl border-2 bg-white p-3.5 text-right transition dark:bg-[#161E2E] ${
                      selected ? 'border-[#111111] dark:border-[#E1262D]' : 'border-transparent'
                    }`}
                  >
                    <CheckCircle2
                      size={18}
                      className={`mt-0.5 shrink-0 ${selected ? 'text-[#E1262D]' : 'text-slate-300'}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black text-[#111111] dark:text-white">{a.label}</span>
                        {!addrInZone && (
                          <span className="text-[10px] font-bold text-[#E1262D]">· خارج نطاق التوصيل</span>
                        )}
                      </div>
                      <div className="line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                        {cleanDetails}
                      </div>
                    </div>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setSavedModalOpen(false);
                  navigate({ name: 'addresses' });
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-300 bg-white/60 text-xs font-extrabold text-[#111111] dark:border-slate-700 dark:bg-slate-800/40 dark:text-white"
              >
                <Plus size={14} />
                إدارة كل العناوين
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
