import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  Clock,
  MapPin,
  Package,
  Phone,
  User,
  Weight,
  Zap,
} from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { AddressMapPicker } from '@/components/Maps';
import { PageHeader } from '@/components/ui';
import { egp, DELIVERY_PRICES, isValidEgyptianPhone } from '@/lib/utils';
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

const CONTENT_TYPES = ['أوراق ومستندات', 'أدوية', 'ملابس', 'أكل', 'حاجات تانية'];
const WEIGHTS = ['أقل من 1 كجم', '1 - 3 كجم', '3 - 5 كجم', 'أكتر من 5 كجم'];
const HEAVY = 'أكتر من 5 كجم';

const STEP_LABELS = ['الاستلام', 'التسليم', 'المستلم', 'التأكيد'];

export function SendPackageScreen() {
  const {
    user,
    navigate,
    goBack,
    showToast,
    pushNotification,
    dark,
    deliveryZones,
    deliveryPricing,
  } = useApp();

  const [step, setStep] = useState(0);
  const [fromAddress, setFromAddress] = useState('');
  const [fromTouched, setFromTouched] = useState(false);
  const [fromCoords, setFromCoords] = useState<GeoPoint>(TANTA_CENTER);

  const [toAddress, setToAddress] = useState('');
  const [toTouched, setToTouched] = useState(false);
  const [toCoords, setToCoords] = useState<GeoPoint>({ lat: 30.7915, lng: 31.0022 });

  const [contentType, setContentType] = useState(CONTENT_TYPES[0]);
  const [weight, setWeight] = useState('1 - 3 كجم');
  const [receiverName, setReceiverName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [placing, setPlacing] = useState(false);

  const fromZoneCheck = useMemo(
    () => isPointInActiveZones(fromCoords, deliveryZones),
    [fromCoords, deliveryZones]
  );
  const toZoneCheck = useMemo(
    () => isPointInActiveZones(toCoords, deliveryZones),
    [toCoords, deliveryZones]
  );
  const bothInZone = fromZoneCheck.inZone && toZoneCheck.inZone;

  const estimate = useMemo(
    () => computeDistanceDeliveryFee(fromCoords, toCoords, deliveryPricing),
    [fromCoords, toCoords, deliveryPricing]
  );

  const heavy = weight === HEAVY;
  const fee =
    estimate.fee +
    (urgent ? DELIVERY_PRICES.urgentExtra : 0) +
    (heavy ? DELIVERY_PRICES.heavyExtra : 0);

  const valid =
    fromZoneCheck.inZone &&
    toZoneCheck.inZone &&
    receiverName.trim().length >= 2 &&
    isValidEgyptianPhone(receiverPhone);

  const handleBackStep = () => {
    if (step > 0) setStep((s) => s - 1);
    else goBack();
  };

  const goToStep = (targetIdx: number) => {
    if (targetIdx === step) return;
    if (targetIdx < step) {
      setStep(targetIdx);
      return;
    }
    if (targetIdx >= 1 && !fromZoneCheck.inZone) {
      return showToast('عذراً، مش بنوصل لعندك حالياً — نقطة الاستلام خارج نطاق التوصيل', 'error');
    }
    if (targetIdx >= 2 && !toZoneCheck.inZone) {
      return showToast('عذراً، مش بنوصل لعندك حالياً — نقطة التسليم خارج نطاق التوصيل', 'error');
    }
    if (targetIdx >= 3 && (receiverName.trim().length < 2 || !isValidEgyptianPhone(receiverPhone))) {
      return showToast('اكتب اسم ورقم المستلم صح (11 رقم)', 'error');
    }
    setStep(targetIdx);
  };

  const next = () => {
    if (step === 0 && !fromZoneCheck.inZone) {
      return showToast('عذراً، مش بنوصل لعندك حالياً — نقطة الاستلام خارج نطاق التوصيل', 'error');
    }
    if (step === 1 && !toZoneCheck.inZone) {
      return showToast('عذراً، مش بنوصل لعندك حالياً — نقطة التسليم خارج نطاق التوصيل', 'error');
    }
    if (step === 2 && (receiverName.trim().length < 2 || !isValidEgyptianPhone(receiverPhone))) {
      return showToast('اكتب اسم ورقم المستلم صح (11 رقم)', 'error');
    }
    setStep((s) => s + 1);
  };

  const send = async () => {
    if (!user?.uid) {
      showToast('سجّل دخول الأول عشان تبعت شحنة', 'error');
      navigate({ name: 'login' });
      return;
    }
    if (!user.profileCompleted || !isValidEgyptianPhone(user.phone)) {
      showToast('كمّل بيانات حسابك الأول', 'info');
      navigate({ name: 'complete-profile' });
      return;
    }
    if (!bothInZone) {
      showToast(OUT_OF_ZONE_MESSAGE, 'error');
      return;
    }
    const rl = RateLimiter.consume(`package_submit:${user.uid}`, { capacity: 3, refillPerSec: 0.25 });
    if (!rl.allowed) {
      showToast('انتظر لحظة قبل إرسال شحنة جديدة', 'info');
      return;
    }

    setPlacing(true);
    try {
      const cleanFrom =
        cleanAddressText(fromAddress) ||
        fromAddress.trim() ||
        `موقع محدد على الخريطة (${fromZoneCheck.zoneName || 'طنطا'})`;
      const cleanTo =
        cleanAddressText(toAddress) ||
        toAddress.trim() ||
        `موقع محدد على الخريطة (${toZoneCheck.zoneName || 'طنطا'})`;

      const userUid = user.uid;
      const userPhone = user.phone;
      const userName = user.name;
      const shardId = DomainServices.orders.shardFor(userUid, toCoords.lat);
      const idempKey = `pkg:${userUid}:${fromCoords.lat.toFixed(4)}:${toCoords.lat.toFixed(4)}:${receiverPhone.trim()}:${fee}`;

      const orderId = await Idempotency.runOnce(idempKey, async () => {
        const { data: seq } = await supabase.rpc('next_order_number');
        const orderNumber = typeof seq === 'number' ? seq : Math.floor(1000 + (Date.now() % 89000));
        const newOrderId = makeSafeId('pkg');
        const details = {
          from_address: cleanFrom,
          to_address: cleanTo,
          content_type: contentType,
          weight,
          receiver_name: receiverName.trim(),
          receiver_phone: receiverPhone.trim(),
          is_urgent: urgent,
          distance_km: estimate.distanceKm,
          shard_id: shardId,
        };

        if (auth.currentUser) {
          await createFirestoreOrder(userUid, {
            id: newOrderId,
            orderNumber,
            userPhone,
            userName,
            orderType: 'package',
            vendorName: 'ابعت حاجة (طرد)',
            items: [{ name: `شحن ${contentType} (${weight})`, price: fee, quantity: 1 }],
            subtotal: 0,
            deliveryFee: fee,
            discount: 0,
            total: fee,
            paymentMethod: 'كاش عند الاستلام',
            addressText: `${cleanFrom} ← ${cleanTo}`,
            addressLat: toCoords.lat,
            addressLng: toCoords.lng,
            pickupLat: fromCoords.lat,
            pickupLng: fromCoords.lng,
            receiverName: receiverName.trim(),
            receiverPhone: receiverPhone.trim(),
            isUrgent: urgent,
            notes: `المستلم: ${receiverName.trim()} (${receiverPhone.trim()})`,
            etaMinutes: urgent ? Math.max(15, estimate.etaMin) : estimate.etaMax,
          });
        }

        const serverPublish = publishOrderToDispatchServer({
          id: newOrderId,
          order_number: orderNumber,
          user_phone: userPhone,
          user_name: userName,
          order_type: 'package',
          vendor_name: 'ابعت حاجة (طرد)',
          items: [{ name: `شحن ${contentType} (${weight})`, price: fee, quantity: 1 }],
          subtotal: 0,
          delivery_fee: fee,
          discount: 0,
          total: fee,
          payment_method: 'كاش عند الاستلام',
          address_text: cleanTo,
          address_lat: toCoords.lat,
          address_lng: toCoords.lng,
          pickup_lat: fromCoords.lat,
          pickup_lng: fromCoords.lng,
          receiver_name: receiverName.trim(),
          receiver_phone: receiverPhone.trim(),
          is_urgent: urgent,
          notes: `المستلم: ${receiverName.trim()} (${receiverPhone.trim()})`,
          package_details: details,
          eta_minutes: urgent ? Math.max(15, estimate.etaMin) : estimate.etaMax,
        });

        const supaInsert = supabase
          .from('orders')
          .insert({
            id: newOrderId,
            order_number: orderNumber,
            user_id: userUid,
            user_phone: userPhone,
            user_name: userName,
            order_type: 'package',
            vendor_name: 'ابعت حاجة',
            items: [{ name: `شحن ${contentType} (${weight})`, price: fee, quantity: 1 }],
            subtotal: 0,
            delivery_fee: fee,
            discount: 0,
            total: fee,
            payment_method: 'كاش عند الاستلام',
            address_text: cleanTo,
            address_lat: toCoords.lat,
            address_lng: toCoords.lng,
            pickup_lat: fromCoords.lat,
            pickup_lng: fromCoords.lng,
            receiver_name: receiverName.trim(),
            receiver_phone: receiverPhone.trim(),
            is_urgent: urgent,
            package_details: details,
            eta_minutes: urgent ? Math.max(15, estimate.etaMin) : estimate.etaMax,
          });

        await Promise.all([
          serverPublish,
          !auth.currentUser ? supaInsert : Promise.resolve(supaInsert).catch(() => {}),
        ]);

        void pushNotification('تم استلام طلب الشحن', `طلب #${orderNumber} — المندوب في الطريق للاستلام`);
        return newOrderId;
      });

      navigate({ name: 'tracking', orderId });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'حصل خطأ، حاول تاني', 'error');
    } finally {
      setPlacing(false);
    }
  };

  const isMapStep = step === 0 || step === 1;
  const activeZoneOk = step === 0 ? fromZoneCheck.inZone : toZoneCheck.inZone;
  const ctaDisabled =
    (step === 0 && !fromZoneCheck.inZone) ||
    (step === 1 && !toZoneCheck.inZone) ||
    (step === 2 && !valid) ||
    (step === 3 && (placing || !bothInZone));

  return (
    <div className="min-h-screen bg-[#F7F3EC] pb-[calc(7.5rem+env(safe-area-inset-bottom))] lg:pb-12 dark:bg-[#0B101B]">
      {!isMapStep && (
        <PageHeader
          title="ابعت حاجة"
          subtitle={`الخطوة ${step + 1} من 4`}
          onBack={handleBackStep}
        />
      )}

      {isMapStep ? (
        <div className="mx-auto max-w-6xl md:px-5 md:pt-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-7 lg:px-6 lg:py-6">
          {/* Map Header Panel */}
          <div className="lg:sticky lg:top-20 lg:col-span-6">
            <AddressMapPicker
              variant="sheet-header"
              hideDetectedBanner
              onBack={handleBackStep}
              value={step === 0 ? fromCoords : toCoords}
              onChange={step === 0 ? setFromCoords : setToCoords}
              onAddressLabel={(txt) => {
                const cleaned = cleanAddressText(txt) || txt;
                if (step === 0) {
                  if (!fromTouched || !fromAddress.trim()) setFromAddress(cleaned);
                } else {
                  if (!toTouched || !toAddress.trim()) setToAddress(cleaned);
                }
              }}
              zones={deliveryZones}
              dark={dark}
              heightClass="h-[35svh] min-h-[240px] max-h-[340px] sm:h-[330px] sm:max-h-none md:h-[400px] lg:h-[520px]"
            />
          </div>

          {/* Warm Cream Sheet */}
          <div className="relative z-10 -mt-6 rounded-t-[32px] bg-[#F7F3EC] px-4 pb-8 pt-5 md:mx-2 lg:col-span-6 lg:mx-0 lg:mt-0 lg:rounded-[32px] lg:border lg:border-black/5 lg:p-6 lg:shadow-soft dark:bg-[#101725] dark:lg:border-white/10">
            {/* Interactive Step Progress Tabs */}
            <div className="mb-4 grid grid-cols-4 gap-1.5 rounded-2xl bg-[#EBE5DA] p-1.5 dark:bg-slate-800/80">
              {STEP_LABELS.map((lbl, idx) => (
                <button
                  type="button"
                  key={lbl}
                  onClick={() => goToStep(idx)}
                  className={`min-h-[34px] cursor-pointer rounded-xl py-1.5 text-center text-[11px] font-black transition active:scale-95 ${
                    idx === step
                      ? 'bg-[#111111] text-white shadow-xs dark:bg-[#E1262D]'
                      : idx < step
                        ? 'text-[#E1262D] hover:bg-white/60 dark:text-[#E1262D]'
                        : 'text-[#6F6A61] hover:bg-white/50 dark:text-slate-400'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {step === 0 ? (
              <div className="space-y-4 animate-fade-up">
                <div>
                  <h1 className="text-2xl font-black tracking-tight text-[#111111] dark:text-white">
                    نستلم الشحنة منين؟
                  </h1>
                  <p className="mt-1 text-xs font-semibold text-[#6F6A61] dark:text-slate-400">
                    لو حابب تكتب تفاصيل العنوان (اختياري)
                  </p>
                </div>

                <input
                  value={fromAddress}
                  onChange={(e) => {
                    setFromAddress(e.target.value);
                    setFromTouched(e.target.value.trim().length > 0);
                  }}
                  placeholder="لو حابب تكتب تفاصيل العنوان — الشارع، العمارة (اختياري)..."
                  className="h-14 w-full rounded-2xl border-2 border-[#111111] bg-white px-4 text-sm font-bold text-[#111111] outline-none placeholder:text-slate-400 focus:border-[#E1262D] dark:border-slate-600 dark:bg-[#161E2E] dark:text-white"
                />

                {!fromZoneCheck.inZone ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-extrabold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <AlertCircle size={16} className="mt-0.5 shrink-0 text-[#E1262D]" />
                    <span>{OUT_OF_ZONE_MESSAGE}</span>
                  </div>
                ) : fromZoneCheck.zoneName ? (
                  <div className="flex items-center gap-1.5 px-1 text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 size={14} />
                    <span>داخل نطاق التوصيل: {fromZoneCheck.zoneName}</span>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="space-y-4 animate-fade-up">
                <div>
                  <h1 className="text-2xl font-black tracking-tight text-[#111111] dark:text-white">
                    هنوصلها فين وإيه المحتوى؟
                  </h1>
                  <p className="mt-1 text-xs font-semibold text-[#6F6A61] dark:text-slate-400">
                    حدد نقطة التسليم على الخريطة ولو حابب تكتب تفاصيل العنوان (اختياري)
                  </p>
                </div>

                <input
                  value={toAddress}
                  onChange={(e) => {
                    setToAddress(e.target.value);
                    setToTouched(e.target.value.trim().length > 0);
                  }}
                  placeholder="لو حابب تكتب تفاصيل العنوان — الشارع، العمارة (اختياري)..."
                  className="h-14 w-full rounded-2xl border-2 border-[#111111] bg-white px-4 text-sm font-bold text-[#111111] outline-none placeholder:text-slate-400 focus:border-[#E1262D] dark:border-slate-600 dark:bg-[#161E2E] dark:text-white"
                />

                <div className="flex items-center justify-between px-1 text-xs font-bold">
                  <span className="inline-flex items-center gap-1.5 text-[#111111] dark:text-slate-100">
                    <Clock size={14} className="text-[#E1262D]" />
                    {estimate.etaMin} - {estimate.etaMax} دقيقة
                  </span>
                  <span className="text-[#6F6A61] tabular-nums dark:text-slate-400">
                    {estimate.distanceKm} كم · توصيل {egp(fee)}
                  </span>
                </div>

                {!toZoneCheck.inZone && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-extrabold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <AlertCircle size={16} className="mt-0.5 shrink-0 text-[#E1262D]" />
                    <span>{OUT_OF_ZONE_MESSAGE}</span>
                  </div>
                )}

                <section className="space-y-3 rounded-3xl border border-black/8 bg-white p-4 dark:border-slate-800 dark:bg-[#161E2E]">
                  <div>
                    <div className="mb-2 text-xs font-black text-[#111111] dark:text-white">نوع المحتوى</div>
                    <div className="flex flex-wrap gap-2">
                      {CONTENT_TYPES.map((c) => (
                        <button
                          type="button"
                          key={c}
                          onClick={() => setContentType(c)}
                          className={`min-h-[36px] rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                            contentType === c
                              ? 'bg-[#111111] text-white dark:bg-[#E1262D]'
                              : 'bg-[#F7F3EC] text-[#5C574F] dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="mb-2 flex items-center gap-1 text-xs font-black text-[#111111] dark:text-white">
                      <Weight size={13} className="text-[#E1262D]" />
                      الوزن التقريبي
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {WEIGHTS.map((w) => (
                        <button
                          type="button"
                          key={w}
                          onClick={() => setWeight(w)}
                          className={`min-h-[36px] rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                            weight === w
                              ? 'bg-[#111111] text-white dark:bg-[#E1262D]'
                              : 'bg-[#F7F3EC] text-[#5C574F] dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* Desktop Action Pill */}
            <div className="mt-5 hidden lg:flex lg:gap-3">
              {step > 0 && (
                <button
                  type="button"
                  onClick={handleBackStep}
                  className="min-h-[54px] rounded-full border-2 border-[#111111] px-6 text-sm font-black text-[#111111] transition hover:bg-black/5 dark:border-slate-600 dark:text-white"
                >
                  السابق
                </button>
              )}
              <button
                type="button"
                onClick={next}
                disabled={ctaDisabled}
                className="flex min-h-[54px] flex-1 items-center justify-between rounded-full bg-[#111111] pr-6 pl-2.5 text-white shadow-lift transition hover:bg-black disabled:opacity-50"
              >
                <span className="text-sm font-black">
                  {!activeZoneOk ? 'خارج نطاق التوصيل' : 'التالي'}
                </span>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#E1262D] text-white">
                  <ArrowLeft size={17} />
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="mx-auto max-w-2xl px-4 py-4">
          <div className="mb-5 grid grid-cols-4 gap-1.5 rounded-2xl bg-[#EBE5DA] p-1.5 dark:bg-slate-800/80">
            {STEP_LABELS.map((lbl, idx) => (
              <button
                type="button"
                key={lbl}
                onClick={() => goToStep(idx)}
                className={`min-h-[34px] cursor-pointer rounded-xl py-1.5 text-center text-[11px] font-black transition active:scale-95 ${
                  idx === step
                    ? 'bg-[#111111] text-white shadow-xs dark:bg-[#E1262D]'
                    : idx < step
                      ? 'text-[#E1262D] hover:bg-white/60'
                      : 'text-[#6F6A61] hover:bg-white/50 dark:text-slate-400'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {step === 2 && (
            <div className="space-y-4 rounded-[28px] border border-black/8 bg-white p-5 shadow-soft animate-fade-up dark:border-slate-800 dark:bg-[#161E2E]">
              <div className="flex items-center gap-2 text-base font-black text-[#111111] dark:text-white">
                <User size={18} className="text-[#E1262D]" />
                بيانات المستلم
              </div>
              <input
                value={receiverName}
                onChange={(e) => setReceiverName(e.target.value)}
                placeholder="اسم المستلم"
                className="h-14 w-full rounded-2xl border-2 border-[#111111] bg-white px-4 text-sm font-bold text-[#111111] outline-none placeholder:text-slate-400 focus:border-[#E1262D] dark:border-slate-600 dark:bg-[#101725] dark:text-white"
              />
              <div className="relative">
                <Phone size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={receiverPhone}
                  onChange={(e) => setReceiverPhone(e.target.value.replace(/\D/g, '').slice(0, 11))}
                  inputMode="numeric"
                  dir="ltr"
                  placeholder="01000000000"
                  className="h-14 w-full rounded-2xl border-2 border-[#111111] bg-white pr-11 pl-4 text-right text-sm font-bold text-[#111111] outline-none placeholder:text-slate-400 focus:border-[#E1262D] dark:border-slate-600 dark:bg-[#101725] dark:text-white"
                />
              </div>
              <button
                type="button"
                onClick={() => setUrgent((v) => !v)}
                className={`flex min-h-[58px] w-full items-center justify-between rounded-2xl border-2 p-3.5 transition ${
                  urgent
                    ? 'border-[#111111] bg-[#F7F3EC] dark:border-[#E1262D] dark:bg-red-950/20'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-2.5 text-right">
                  <Zap size={17} className={urgent ? 'text-[#E1262D]' : 'text-slate-400'} />
                  <div>
                    <div className="text-sm font-black text-[#111111] dark:text-white">توصيل فوري مستعجل</div>
                    <div className="text-[11px] font-bold text-slate-500">+{egp(DELIVERY_PRICES.urgentExtra)}</div>
                  </div>
                </div>
                <div
                  className={`flex h-6 w-11 items-center rounded-full p-0.5 transition ${
                    urgent ? 'bg-[#E1262D]' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <div className={`h-5 w-5 rounded-full bg-white transition-transform ${urgent ? '-translate-x-5' : ''}`} />
                </div>
              </button>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4 animate-fade-up">
              {!bothInZone && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs font-extrabold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                >
                  <AlertCircle size={17} className="mt-0.5 shrink-0 text-[#E1262D]" />
                  <span>{OUT_OF_ZONE_MESSAGE}</span>
                </div>
              )}
              <div className="space-y-2.5 rounded-[28px] border border-black/8 bg-white p-5 text-sm shadow-soft dark:border-slate-800 dark:bg-[#161E2E]">
                <div className="flex items-center gap-2 text-base font-black text-[#111111] dark:text-white">
                  <Package size={17} className="text-[#E1262D]" />
                  مراجعة الشحنة
                </div>
                <Row
                  label="من"
                  value={cleanAddressText(fromAddress) || fromAddress.trim() || `موقع على الخريطة (${fromZoneCheck.zoneName || 'طنطا'})`}
                />
                <Row
                  label="إلى"
                  value={cleanAddressText(toAddress) || toAddress.trim() || `موقع على الخريطة (${toZoneCheck.zoneName || 'طنطا'})`}
                />
                <Row label="المسافة على الخريطة" value={`${estimate.distanceKm} كم`} />
                <Row label="المحتوى" value={`${contentType} — ${weight}`} />
                <Row label="المستلم" value={`${receiverName} — ${receiverPhone}`} />
                <Row label="نوع التوصيل" value={urgent ? 'مستعجل' : 'عادي'} />
              </div>

              <div className="rounded-[28px] border border-black/8 bg-white p-5 shadow-soft dark:border-slate-800 dark:bg-[#161E2E]">
                <div className="mb-3 flex items-center gap-2 text-sm font-black text-[#111111] dark:text-white">
                  <Clock size={16} className="text-[#E1262D]" />
                  الوصول خلال {estimate.etaMin} - {estimate.etaMax} دقيقة
                </div>
                <div className="flex items-center gap-3 rounded-2xl border-2 border-[#111111] bg-[#F7F3EC] p-3 dark:border-[#E1262D] dark:bg-slate-800/60">
                  <Banknote size={16} className="text-[#E1262D]" />
                  <span className="flex-1 text-right text-sm font-black text-[#111111] dark:text-white">
                    كاش عند الاستلام
                  </span>
                  <CheckCircle2 size={16} className="text-[#E1262D]" />
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-dashed border-slate-200 pt-3 dark:border-slate-700">
                  <span className="text-sm font-extrabold text-[#111111] dark:text-white">
                    رسوم التوصيل (محسوبة بالمسافة)
                  </span>
                  <span className="text-lg font-black text-[#E1262D] tabular-nums">{egp(fee)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Desktop Action Row for Steps 2 & 3 */}
          <div className="mt-5 hidden gap-3 lg:flex">
            <button
              type="button"
              onClick={handleBackStep}
              className="min-h-[54px] rounded-full border-2 border-[#111111] px-6 text-sm font-black text-[#111111] transition hover:bg-black/5 dark:border-slate-600 dark:text-white"
            >
              السابق
            </button>
            {step < 3 ? (
              <button
                type="button"
                onClick={next}
                disabled={ctaDisabled}
                className="flex min-h-[54px] flex-1 items-center justify-between rounded-full bg-[#111111] pr-6 pl-2.5 text-white shadow-lift transition hover:bg-black disabled:opacity-50"
              >
                <span className="text-sm font-black">التالي</span>
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#E1262D] text-white">
                  <ArrowLeft size={17} />
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={send}
                disabled={ctaDisabled}
                className="flex min-h-[54px] flex-1 items-center justify-between rounded-full bg-[#111111] pr-6 pl-2.5 text-white shadow-lift transition hover:bg-black disabled:opacity-50"
              >
                <span className="text-sm font-black">
                  {!bothInZone ? 'خارج نطاق التوصيل' : placing ? 'جاري الإرسال...' : 'تأكيد وابعت'}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E1262D] px-4 py-2 text-sm font-black text-white tabular-nums">
                  {egp(fee)}
                  <ArrowLeft size={16} />
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Mobile & Tablet Fixed Bottom Pill CTA */}
      <div className="fixed inset-x-0 bottom-0 z-40 bg-gradient-to-t from-[#F7F3EC] via-[#F7F3EC]/95 to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 lg:hidden dark:from-[#0B101B] dark:via-[#0B101B]/95">
        <div className="mx-auto flex max-w-lg items-center gap-2">
          {step > 0 && (
            <button
              type="button"
              onClick={handleBackStep}
              className="min-h-[54px] rounded-full border-2 border-[#111111] bg-white px-5 text-xs font-black text-[#111111] dark:border-slate-600 dark:bg-[#161E2E] dark:text-white"
            >
              السابق
            </button>
          )}
          {step < 3 ? (
            <button
              type="button"
              onClick={next}
              disabled={ctaDisabled}
              className="flex min-h-[54px] flex-1 items-center justify-between rounded-full bg-[#111111] pr-6 pl-2.5 text-white shadow-[0_14px_30px_rgba(17,17,17,0.28)] transition active:scale-[0.99] disabled:opacity-50"
            >
              <span className="text-sm font-black">
                {isMapStep && !activeZoneOk ? 'خارج نطاق التوصيل' : 'التالي'}
              </span>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#E1262D] text-white">
                <ArrowLeft size={17} />
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={send}
              disabled={ctaDisabled}
              className="flex min-h-[54px] flex-1 items-center justify-between rounded-full bg-[#111111] pr-6 pl-2.5 text-white shadow-[0_14px_30px_rgba(17,17,17,0.28)] transition active:scale-[0.99] disabled:opacity-50"
            >
              <span className="text-sm font-black">
                {!bothInZone ? 'خارج نطاق التوصيل' : placing ? 'جاري الإرسال...' : 'تأكيد وابعت'}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E1262D] px-4 py-2 text-sm font-black text-white tabular-nums">
                {egp(fee)}
                <ArrowLeft size={16} />
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-[#6F6A61] dark:text-slate-400">
        <MapPin size={12} className="text-[#E1262D]" />
        {label}
      </span>
      <span className="text-left text-xs font-black text-[#111111] dark:text-slate-100">{value}</span>
    </div>
  );
}
