import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  Clock,
  Compass,
  MapPin,
  ReceiptText,
  ShoppingBag,
  Sparkles,
  Store,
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
import type { Address } from '@/lib/types';

const TANTA_PICKUP_PRESETS: { label: string; address: string; coords: GeoPoint }[] = [
  {
    label: 'شارع البحر / المحطة',
    address: 'وسط البلد — شارع البحر، طنطا',
    coords: { lat: 30.7865, lng: 30.9982 },
  },
  {
    label: 'الاستاد / الجامعة',
    address: 'منطقة الاستاد والجامعة، طنطا',
    coords: { lat: 30.793, lng: 30.995 },
  },
  {
    label: 'شارع النادي / الفاتح',
    address: 'شارع النادي والفاتح، طنطا',
    coords: { lat: 30.7905, lng: 31.0012 },
  },
  {
    label: 'سيجر / المعاهد',
    address: 'منطقة سيجر، طنطا',
    coords: { lat: 30.801, lng: 30.982 },
  },
  {
    label: 'قحافة / العجيزي',
    address: 'منطقة قحافة والعجيزي، طنطا',
    coords: { lat: 30.774, lng: 31.0105 },
  },
];

const QUICK_REQUEST_IDEAS = [
  'أكل ومشروبات',
  'مكتبة وقرطاسية',
  'مخبز وحلواني',
  'مستلزمات بيت',
  'هدايا وورد',
];

const STEP_LABELS = ['بيانات المكان', 'عنوان الاستلام', 'التأكيد'];

export function OrderAnywhereScreen() {
  const {
    user,
    addresses,
    selectedAddressId,
    navigate,
    goBack,
    showToast,
    pushNotification,
    dark,
    deliveryZones,
    deliveryPricing,
  } = useApp();

  const primaryAddress = useMemo(
    () => addresses.find((a) => a.id === selectedAddressId) || addresses[0] || null,
    [addresses, selectedAddressId]
  );

  const [step, setStep] = useState(0);

  // Step 0: Place Name + Place Address + Pickup Pin + What the customer wants
  const [placeName, setPlaceName] = useState('');
  const [placeAddress, setPlaceAddress] = useState('');
  const [placeAddrTouched, setPlaceAddrTouched] = useState(false);
  const [pickupCoords, setPickupCoords] = useState<GeoPoint>(TANTA_CENTER);
  const [requestDetails, setRequestDetails] = useState('');
  const [estimatedBudget, setEstimatedBudget] = useState('');

  // Step 1: Dropoff Address ("العنوان اللي تستلم منه") + Saved address shortcut + Dropoff Pin
  const [chosenSavedId, setChosenSavedId] = useState<string | null>(primaryAddress?.id || null);
  const [dropoffAddress, setDropoffAddress] = useState(
    primaryAddress ? cleanAddressText(primaryAddress.details) || primaryAddress.details : ''
  );
  const [dropoffTouched, setDropoffTouched] = useState(Boolean(primaryAddress?.details));
  const [dropoffCoords, setDropoffCoords] = useState<GeoPoint>(
    primaryAddress?.lat && primaryAddress?.lng
      ? { lat: primaryAddress.lat, lng: primaryAddress.lng }
      : { lat: 30.7915, lng: 31.0018 }
  );
  const [urgent, setUrgent] = useState(false);
  const [placing, setPlacing] = useState(false);

  // Sync primary saved address when user addresses hydrate asynchronously
  useEffect(() => {
    if (!primaryAddress || dropoffTouched) return;
    setChosenSavedId(primaryAddress.id);
    setDropoffAddress(cleanAddressText(primaryAddress.details) || primaryAddress.details);
    if (primaryAddress.lat && primaryAddress.lng) {
      setDropoffCoords({ lat: primaryAddress.lat, lng: primaryAddress.lng });
    }
  }, [primaryAddress, dropoffTouched]);

  const pickupZoneCheck = useMemo(
    () => isPointInActiveZones(pickupCoords, deliveryZones),
    [pickupCoords, deliveryZones]
  );
  const dropoffZoneCheck = useMemo(
    () => isPointInActiveZones(dropoffCoords, deliveryZones),
    [dropoffCoords, deliveryZones]
  );
  const bothInZone = pickupZoneCheck.inZone && dropoffZoneCheck.inZone;

  const estimate = useMemo(
    () => computeDistanceDeliveryFee(pickupCoords, dropoffCoords, deliveryPricing),
    [pickupCoords, dropoffCoords, deliveryPricing]
  );

  const fee = estimate.fee + (urgent ? DELIVERY_PRICES.urgentExtra : 0);

  const step0Valid =
    placeName.trim().length >= 2 &&
    placeAddress.trim().length >= 4 &&
    requestDetails.trim().length >= 3 &&
    pickupZoneCheck.inZone;

  const step1Valid =
    dropoffAddress.trim().length >= 4 &&
    dropoffZoneCheck.inZone;

  const handleSelectSavedAddress = (addr: Address) => {
    setChosenSavedId(addr.id);
    const cleaned = cleanAddressText(addr.details) || addr.details;
    const extra = [
      addr.building ? `عمارة ${addr.building}` : '',
      addr.floor ? `دور ${addr.floor}` : '',
      addr.apartment ? `شقة ${addr.apartment}` : '',
    ]
      .filter(Boolean)
      .join(' - ');
    setDropoffAddress(extra ? `${cleaned} (${extra})` : cleaned);
    setDropoffTouched(true);
    if (addr.lat && addr.lng) {
      setDropoffCoords({ lat: addr.lat, lng: addr.lng });
    }
  };

  const handleBackStep = () => {
    if (step > 0) setStep((s) => s - 1);
    else goBack();
  };

  const validateStep = (idx: number): boolean => {
    if (idx === 0) {
      if (placeName.trim().length < 2) {
        showToast('اكتب اسم المكان أو المحل اللي عايزنا نجيبلك منه', 'error');
        return false;
      }
      if (placeAddress.trim().length < 4) {
        showToast('اكتب عنوان المكان أو المنطقة داخل طنطا', 'error');
        return false;
      }
      if (requestDetails.trim().length < 3) {
        showToast('اكتب تفاصيل الحاجة اللي محتاج المندوب يجيبها', 'error');
        return false;
      }
      if (!pickupZoneCheck.inZone) {
        showToast('موقع المكان على الخريطة خارج نطاق التوصيل حالياً', 'error');
        return false;
      }
    }
    if (idx === 1) {
      if (dropoffAddress.trim().length < 4) {
        showToast('اكتب أو اختار العنوان اللي هتستلم فيه الطلب', 'error');
        return false;
      }
      if (!dropoffZoneCheck.inZone) {
        showToast('عنوان الاستلام خارج نطاق التوصيل حالياً', 'error');
        return false;
      }
    }
    return true;
  };

  const goToStep = (targetIdx: number) => {
    if (targetIdx === step) return;
    if (targetIdx < step) {
      setStep(targetIdx);
      return;
    }
    for (let i = 0; i < targetIdx; i += 1) {
      if (!validateStep(i)) return;
    }
    setStep(targetIdx);
  };

  const next = () => {
    if (!validateStep(step)) return;
    setStep((s) => Math.min(2, s + 1));
  };

  const submitCustomOrder = async () => {
    if (!user?.uid) {
      showToast('سجّل دخول الأول عشان نبعتلك المندوب', 'error');
      navigate({ name: 'login' });
      return;
    }
    if (!user.profileCompleted || !isValidEgyptianPhone(user.phone)) {
      showToast('كمّل بيانات حسابك الأول', 'info');
      navigate({ name: 'complete-profile' });
      return;
    }
    if (!step0Valid || !step1Valid || !bothInZone) {
      showToast(OUT_OF_ZONE_MESSAGE, 'error');
      return;
    }

    const rl = RateLimiter.consume(`custom_order_submit:${user.uid}`, {
      capacity: 3,
      refillPerSec: 0.25,
    });
    if (!rl.allowed) {
      showToast('انتظر لحظة قبل إرسال طلب جديد', 'info');
      return;
    }

    setPlacing(true);
    try {
      const cleanPlace = placeName.trim().slice(0, 120);
      const cleanPlaceAddr =
        (cleanAddressText(placeAddress) || placeAddress.trim()).slice(0, 160);
      const cleanDropoff =
        (cleanAddressText(dropoffAddress) || dropoffAddress.trim()).slice(0, 320);
      const cleanRequest = requestDetails.trim().slice(0, 120);
      const cleanBudget = estimatedBudget.replace(/\D/g, '').slice(0, 6);

      const notesParts = [
        `عنوان المكان: ${cleanPlaceAddr}`,
        `الطلب: ${requestDetails.trim()}`,
      ];
      if (cleanBudget) {
        notesParts.push(`ميزانية متوقعة: ~${cleanBudget} ج.م`);
      }
      const composedNotes = notesParts.join(' · ').slice(0, 380);

      const etaMins = Math.max(
        10,
        Math.min(240, urgent ? Math.max(15, estimate.etaMin) : estimate.etaMax)
      );

      const shardId = DomainServices.orders.shardFor(user.uid, dropoffCoords.lat);
      const idempKey = `custom:${user.uid}:${cleanPlace}:${cleanDropoff}:${cleanRequest}:${fee}`;

      const orderId = await Idempotency.runOnce(idempKey, async () => {
        const { data: seq } = await supabase.rpc('next_order_number');
        const orderNumber =
          typeof seq === 'number' ? seq : Math.floor(1000 + (Date.now() % 89000));
        const newOrderId = makeSafeId('cst');

        const orderItems = [
          {
            name: cleanRequest,
            price: 0,
            quantity: 1,
          },
        ];

        if (auth.currentUser) {
          await createFirestoreOrder(auth.currentUser.uid, {
            id: newOrderId,
            orderNumber,
            userPhone: user.phone,
            userName: user.name,
            orderType: 'custom',
            vendorName: cleanPlace,
            items: orderItems,
            subtotal: 0,
            deliveryFee: fee,
            discount: 0,
            total: fee,
            paymentMethod: 'كاش عند الاستلام',
            addressText: cleanDropoff,
            addressLat: dropoffCoords.lat,
            addressLng: dropoffCoords.lng,
            pickupLat: pickupCoords.lat,
            pickupLng: pickupCoords.lng,
            isUrgent: urgent,
            notes: composedNotes,
            etaMinutes: etaMins,
          });
        }

        const customPackageDetails = {
          from_address: `${cleanPlace} — ${cleanPlaceAddr}`,
          to_address: cleanDropoff,
          content_type: cleanRequest,
          weight: 'طلب خاص من أي مكان',
          receiver_name: user.name,
          receiver_phone: user.phone,
          is_urgent: urgent,
          distance_km: estimate.distanceKm,
          shard_id: shardId,
        };

        const serverPublish = publishOrderToDispatchServer({
          id: newOrderId,
          order_number: orderNumber,
          user_phone: user.phone,
          user_name: user.name,
          order_type: 'custom',
          vendor_name: cleanPlace,
          items: orderItems,
          subtotal: 0,
          delivery_fee: fee,
          discount: 0,
          total: fee,
          payment_method: 'كاش عند الاستلام',
          address_text: cleanDropoff,
          address_lat: dropoffCoords.lat,
          address_lng: dropoffCoords.lng,
          pickup_lat: pickupCoords.lat,
          pickup_lng: pickupCoords.lng,
          is_urgent: urgent,
          notes: composedNotes,
          package_details: customPackageDetails,
          eta_minutes: etaMins,
        });

        const supaInsert = supabase.from('orders').insert({
          id: newOrderId,
          order_number: orderNumber,
          user_id: user.uid,
          user_phone: user.phone,
          user_name: user.name,
          order_type: 'custom',
          vendor_name: cleanPlace,
          items: orderItems,
          subtotal: 0,
          delivery_fee: fee,
          discount: 0,
          total: fee,
          payment_method: 'كاش عند الاستلام',
          address_text: cleanDropoff,
          address_lat: dropoffCoords.lat,
          address_lng: dropoffCoords.lng,
          pickup_lat: pickupCoords.lat,
          pickup_lng: pickupCoords.lng,
          is_urgent: urgent,
          notes: composedNotes,
          package_details: customPackageDetails,
          eta_minutes: etaMins,
        });

        await Promise.all([
          serverPublish,
          !auth.currentUser ? supaInsert : Promise.resolve(supaInsert).catch(() => {}),
        ]);

        void pushNotification(
          'تم إرسال طلبك بنجاح',
          `طلب #${orderNumber} من ${cleanPlace} — جاري تعيين أقرب مندوب`
        );
        return newOrderId;
      });

      navigate({ name: 'tracking', orderId });
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'حصل خطأ أثناء إرسال الطلب — حاول تاني', 'error');
    } finally {
      setPlacing(false);
    }
  };

  const isMapStep = step === 0 || step === 1;
  const activeZoneOk = step === 0 ? pickupZoneCheck.inZone : dropoffZoneCheck.inZone;
  const ctaDisabled =
    (step === 0 && !step0Valid) ||
    (step === 1 && !step1Valid) ||
    (step === 2 && (placing || !bothInZone));

  return (
    <div className="min-h-screen bg-[#F7F3EC] pb-[calc(7.5rem+env(safe-area-inset-bottom))] lg:pb-12 dark:bg-[#0B101B]">
      {!isMapStep && (
        <PageHeader
          title="اطلب من أي مكان"
          subtitle={`الخطوة ${step + 1} من 3`}
          onBack={handleBackStep}
        />
      )}

      {isMapStep ? (
        <div className="mx-auto max-w-6xl md:px-5 md:pt-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-7 lg:px-6 lg:py-6">
          {/* Interactive Map Picker */}
          <div className="lg:sticky lg:top-20 lg:col-span-6">
            <AddressMapPicker
              variant="sheet-header"
              hideDetectedBanner
              onBack={handleBackStep}
              value={step === 0 ? pickupCoords : dropoffCoords}
              onChange={step === 0 ? setPickupCoords : setDropoffCoords}
              onAddressLabel={(txt) => {
                const cleaned = cleanAddressText(txt) || txt;
                if (step === 0) {
                  if (!placeAddrTouched || !placeAddress.trim()) setPlaceAddress(cleaned);
                } else {
                  if (!dropoffTouched || !dropoffAddress.trim()) setDropoffAddress(cleaned);
                }
              }}
              zones={deliveryZones}
              dark={dark}
              heightClass="h-[34svh] min-h-[240px] max-h-[340px] sm:h-[330px] sm:max-h-none md:h-[400px] lg:h-[520px]"
            />
          </div>

          {/* Warm Cream Sheet */}
          <div className="relative z-10 -mt-6 rounded-t-[32px] bg-[#F7F3EC] px-4 pb-8 pt-5 md:mx-2 lg:col-span-6 lg:mx-0 lg:mt-0 lg:rounded-[32px] lg:border lg:border-black/5 lg:p-6 lg:shadow-soft dark:bg-[#101725] dark:lg:border-white/10">
            {/* 3-Step Tabs */}
            <div className="mb-4 grid grid-cols-3 gap-1.5 rounded-2xl bg-[#EBE5DA] p-1.5 dark:bg-slate-800/80">
              {STEP_LABELS.map((lbl, idx) => (
                <button
                  type="button"
                  key={lbl}
                  onClick={() => goToStep(idx)}
                  className={`min-h-[36px] cursor-pointer rounded-xl py-1.5 text-center text-[11px] font-black transition active:scale-95 ${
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
                  <div className="inline-flex items-center gap-1.5 text-xs font-black text-[#E1262D]">
                    <Sparkles size={14} />
                    نجيبلك أي حاجة من أي مكان في طنطا
                  </div>
                  <h1 className="mt-1 text-2xl font-black tracking-tight text-[#111111] dark:text-white">
                    هنجيبلك منين وإيه المطلوب؟
                  </h1>
                  <p className="mt-1 text-xs font-semibold text-[#6F6A61] dark:text-slate-400">
                    اكتب اسم المكان وعنوانه وحدده على الخريطة، واكتب طلبك والمندوب هيشتريهولك فوراً
                  </p>
                </div>

                {/* Place Name */}
                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-black text-[#111111] dark:text-white">
                    <Store size={14} className="text-[#E1262D]" />
                    اسم المكان أو المحل
                  </label>
                  <input
                    value={placeName}
                    onChange={(e) => setPlaceName(e.target.value)}
                    placeholder="مثال: حلواني العبد، مكتبة سمير وعلي، محمصة، محل ورد..."
                    className="h-14 w-full rounded-2xl border-2 border-[#111111] bg-white px-4 text-sm font-bold text-[#111111] outline-none placeholder:text-slate-400 focus:border-[#E1262D] dark:border-slate-600 dark:bg-[#161E2E] dark:text-white"
                  />
                </div>

                {/* Place Address */}
                <div className="space-y-2">
                  <label className="flex items-center gap-1.5 text-xs font-black text-[#111111] dark:text-white">
                    <MapPin size={14} className="text-[#E1262D]" />
                    عنوان المكان
                  </label>
                  <input
                    value={placeAddress}
                    onChange={(e) => {
                      setPlaceAddress(e.target.value);
                      setPlaceAddrTouched(e.target.value.trim().length > 0);
                    }}
                    placeholder="مثال: شارع البحر أمام المحافظة / شارع النادي..."
                    className="h-14 w-full rounded-2xl border-2 border-[#111111] bg-white px-4 text-sm font-bold text-[#111111] outline-none placeholder:text-slate-400 focus:border-[#E1262D] dark:border-slate-600 dark:bg-[#161E2E] dark:text-white"
                  />
                  {/* Quick Tanta Landmark Shortcuts */}
                  <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
                    {TANTA_PICKUP_PRESETS.map((preset) => (
                      <button
                        type="button"
                        key={preset.label}
                        onClick={() => {
                          setPlaceAddress(preset.address);
                          setPlaceAddrTouched(true);
                          setPickupCoords(preset.coords);
                        }}
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-black/10 bg-white px-3 text-[11px] font-extrabold text-[#111111] transition hover:border-[#E1262D] dark:border-slate-700 dark:bg-[#161E2E] dark:text-slate-200"
                      >
                        <Compass size={12} className="text-[#E1262D]" />
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {!pickupZoneCheck.inZone ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-extrabold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <AlertCircle size={16} className="mt-0.5 shrink-0 text-[#E1262D]" />
                    <span>{OUT_OF_ZONE_MESSAGE}</span>
                  </div>
                ) : pickupZoneCheck.zoneName ? (
                  <div className="flex items-center gap-1.5 px-1 text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 size={14} />
                    <span>موقع المكان داخل نطاق طنطا: {pickupZoneCheck.zoneName}</span>
                  </div>
                ) : null}

                {/* What the customer wants */}
                <div className="space-y-2 rounded-3xl border border-black/8 bg-white p-4 dark:border-slate-800 dark:bg-[#161E2E]">
                  <label className="flex items-center gap-1.5 text-xs font-black text-[#111111] dark:text-white">
                    <ShoppingBag size={14} className="text-[#E1262D]" />
                    اكتب طلبك بالتفصيل
                  </label>
                  <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
                    {QUICK_REQUEST_IDEAS.map((idea) => (
                      <button
                        type="button"
                        key={idea}
                        onClick={() =>
                          setRequestDetails((prev) =>
                            prev.trim() ? `${prev.trim()} — ${idea}` : idea
                          )
                        }
                        className="min-h-[32px] shrink-0 rounded-xl bg-[#F7F3EC] px-3 py-1 text-[11px] font-extrabold text-[#5C574F] transition hover:text-[#111111] dark:bg-slate-800 dark:text-slate-300"
                      >
                        + {idea}
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={requestDetails}
                    onChange={(e) => setRequestDetails(e.target.value)}
                    rows={3}
                    placeholder="مثال: 2 كيلو كنافة بالمانجو، أو كراسة رسم وعلبة ألوان، أو أي منتج من المكان..."
                    className="w-full resize-none rounded-2xl border border-slate-200 bg-[#FBF9F5] px-3.5 py-2.5 text-sm font-bold text-[#111111] outline-none placeholder:text-slate-400 focus:border-[#111111] dark:border-slate-700 dark:bg-[#101725] dark:text-white"
                  />
                  <div className="flex items-center gap-2 pt-1">
                    <ReceiptText size={14} className="shrink-0 text-slate-400" />
                    <input
                      value={estimatedBudget}
                      onChange={(e) => setEstimatedBudget(e.target.value.replace(/\D/g, '').slice(0, 5))}
                      inputMode="numeric"
                      placeholder="الميزانية التقريبية للمشتريات (اختياري) — بالجنيه"
                      className="h-10 flex-1 rounded-xl border border-slate-200 bg-[#FBF9F5] px-3 text-xs font-bold text-[#111111] outline-none placeholder:text-slate-400 focus:border-[#111111] dark:border-slate-700 dark:bg-[#101725] dark:text-white"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4 animate-fade-up">
                <div>
                  <h1 className="text-2xl font-black tracking-tight text-[#111111] dark:text-white">
                    العنوان اللي هتستلم منه فين؟
                  </h1>
                  <p className="mt-1 text-xs font-semibold text-[#6F6A61] dark:text-slate-400">
                    اختار عنوان محفوظ أو اكتب عنوان الاستلام وحدد الدبوس على الخريطة
                  </p>
                </div>

                {addresses.length > 0 && (
                  <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                    {addresses.map((addr) => {
                      const active = chosenSavedId === addr.id;
                      return (
                        <button
                          type="button"
                          key={addr.id}
                          onClick={() => handleSelectSavedAddress(addr)}
                          className={`flex min-h-[44px] shrink-0 items-center gap-2 rounded-2xl border-2 px-3.5 py-2 text-right transition ${
                            active
                              ? 'border-[#111111] bg-[#111111] text-white dark:border-[#E1262D] dark:bg-[#E1262D]'
                              : 'border-black/10 bg-white text-[#111111] dark:border-slate-700 dark:bg-[#161E2E] dark:text-slate-200'
                          }`}
                        >
                          <MapPin size={14} className={active ? 'text-white' : 'text-[#E1262D]'} />
                          <div className="max-w-[170px]">
                            <div className="text-xs font-black">{addr.label}</div>
                            <div className={`truncate text-[10px] ${active ? 'text-white/80' : 'text-slate-400'}`}>
                              {cleanAddressText(addr.details) || addr.details}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                <textarea
                  value={dropoffAddress}
                  onChange={(e) => {
                    setDropoffAddress(e.target.value);
                    setDropoffTouched(e.target.value.trim().length > 0);
                    setChosenSavedId(null);
                  }}
                  rows={2}
                  placeholder="اكتب عنوان الاستلام بالتفصيل (الشارع، رقم العمارة، الدور، الشقة)..."
                  className="w-full resize-none rounded-2xl border-2 border-[#111111] bg-white px-4 py-3 text-sm font-bold text-[#111111] outline-none placeholder:text-slate-400 focus:border-[#E1262D] dark:border-slate-600 dark:bg-[#161E2E] dark:text-white"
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

                {!dropoffZoneCheck.inZone && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-extrabold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <AlertCircle size={16} className="mt-0.5 shrink-0 text-[#E1262D]" />
                    <span>{OUT_OF_ZONE_MESSAGE}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setUrgent((v) => !v)}
                  className={`flex min-h-[58px] w-full items-center justify-between rounded-2xl border-2 bg-white p-3.5 transition dark:bg-[#161E2E] ${
                    urgent
                      ? 'border-[#111111] dark:border-[#E1262D]'
                      : 'border-black/8 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2.5 text-right">
                    <Zap size={17} className={urgent ? 'text-[#E1262D]' : 'text-slate-400'} />
                    <div>
                      <div className="text-sm font-black text-[#111111] dark:text-white">
                        أولوية وتوصيل مستعجل
                      </div>
                      <div className="text-[11px] font-bold text-slate-500">
                        +{egp(DELIVERY_PRICES.urgentExtra)}
                      </div>
                    </div>
                  </div>
                  <div
                    className={`flex h-6 w-11 items-center rounded-full p-0.5 transition ${
                      urgent ? 'bg-[#E1262D]' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <div
                      className={`h-5 w-5 rounded-full bg-white transition-transform ${
                        urgent ? '-translate-x-5' : ''
                      }`}
                    />
                  </div>
                </button>
              </div>
            )}

            {/* Desktop Action Row */}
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
                  {!activeZoneOk ? 'خارج نطاق التوصيل' : 'التالي للمراجعة'}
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
          <div className="mb-5 grid grid-cols-3 gap-1.5 rounded-2xl bg-[#EBE5DA] p-1.5 dark:bg-slate-800/80">
            {STEP_LABELS.map((lbl, idx) => (
              <button
                type="button"
                key={lbl}
                onClick={() => goToStep(idx)}
                className={`min-h-[36px] cursor-pointer rounded-xl py-1.5 text-center text-[11px] font-black transition active:scale-95 ${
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

            <div className="space-y-3 rounded-[28px] border border-black/8 bg-white p-5 text-sm shadow-soft dark:border-slate-800 dark:bg-[#161E2E]">
              <div className="flex items-center gap-2 text-base font-black text-[#111111] dark:text-white">
                <Store size={17} className="text-[#E1262D]" />
                ملخص طلبك من أي مكان
              </div>
              <SummaryRow label="اسم المكان" value={placeName.trim()} />
              <SummaryRow
                label="عنوان المكان"
                value={cleanAddressText(placeAddress) || placeAddress.trim()}
              />
              <SummaryRow
                label="عنوان الاستلام"
                value={cleanAddressText(dropoffAddress) || dropoffAddress.trim()}
              />
              <SummaryRow label="الطلبات المطلوبة" value={requestDetails.trim()} />
              {estimatedBudget.trim() && (
                <SummaryRow
                  label="ميزانية متوقعة"
                  value={`حوالي ${estimatedBudget.trim()} ج.م (يُحسب بالفاتورة)`}
                />
              )}
              <SummaryRow label="المسافة المقدّرة" value={`${estimate.distanceKm} كم`} />
              <SummaryRow label="نوع التوصيل" value={urgent ? 'مستعجل' : 'عادي'} />
            </div>

            <div className="rounded-[28px] border border-black/8 bg-white p-5 shadow-soft dark:border-slate-800 dark:bg-[#161E2E]">
              <div className="mb-3 flex items-center gap-2 text-sm font-black text-[#111111] dark:text-white">
                <Clock size={16} className="text-[#E1262D]" />
                الوصول المتوقع خلال {estimate.etaMin} - {estimate.etaMax} دقيقة
              </div>
              <div className="flex items-center gap-3 rounded-2xl border-2 border-[#111111] bg-[#F7F3EC] p-3 dark:border-[#E1262D] dark:bg-slate-800/60">
                <Banknote size={16} className="text-[#E1262D]" />
                <div className="flex-1 text-right">
                  <div className="text-sm font-black text-[#111111] dark:text-white">
                    كاش عند الاستلام
                  </div>
                  <div className="text-[11px] font-semibold text-[#6F6A61] dark:text-slate-400">
                    بتدفع ثمن الطلبات حسب فاتورة المكان + رسوم التوصيل الموضحة
                  </div>
                </div>
                <CheckCircle2 size={16} className="text-[#E1262D]" />
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-dashed border-slate-200 pt-3 dark:border-slate-700">
                <span className="text-sm font-extrabold text-[#111111] dark:text-white">
                  رسوم التوصيل فقط (بالكيلومتر)
                </span>
                <span className="text-lg font-black text-[#E1262D] tabular-nums">{egp(fee)}</span>
              </div>
            </div>
          </div>

          <div className="mt-5 hidden gap-3 lg:flex">
            <button
              type="button"
              onClick={handleBackStep}
              className="min-h-[54px] rounded-full border-2 border-[#111111] px-6 text-sm font-black text-[#111111] transition hover:bg-black/5 dark:border-slate-600 dark:text-white"
            >
              تعديل
            </button>
            <button
              type="button"
              onClick={() => void submitCustomOrder()}
              disabled={ctaDisabled}
              className="flex min-h-[54px] flex-1 items-center justify-between rounded-full bg-[#111111] pr-6 pl-2.5 text-white shadow-lift transition hover:bg-black disabled:opacity-50"
            >
              <span className="text-sm font-black">
                {!bothInZone
                  ? 'خارج نطاق التوصيل'
                  : placing
                    ? 'جاري إرسال طلبك...'
                    : 'تأكيد وإرسال المندوب'}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E1262D] px-4 py-2 text-sm font-black text-white tabular-nums">
                {egp(fee)}
                <ArrowLeft size={16} />
              </span>
            </button>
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
          {step < 2 ? (
            <button
              type="button"
              onClick={next}
              disabled={ctaDisabled}
              className="flex min-h-[54px] flex-1 items-center justify-between rounded-full bg-[#111111] pr-6 pl-2.5 text-white shadow-[0_14px_30px_rgba(17,17,17,0.28)] transition active:scale-[0.99] disabled:opacity-50"
            >
              <span className="text-sm font-black">
                {isMapStep && !activeZoneOk ? 'خارج نطاق التوصيل' : 'التالي للمراجعة'}
              </span>
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#E1262D] text-white">
                <ArrowLeft size={17} />
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void submitCustomOrder()}
              disabled={ctaDisabled}
              className="flex min-h-[54px] flex-1 items-center justify-between rounded-full bg-[#111111] pr-6 pl-2.5 text-white shadow-[0_14px_30px_rgba(17,17,17,0.28)] transition active:scale-[0.99] disabled:opacity-50"
            >
              <span className="text-sm font-black">
                {!bothInZone
                  ? 'خارج نطاق التوصيل'
                  : placing
                    ? 'جاري إرسال طلبك...'
                    : 'تأكيد وإرسال المندوب'}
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

function SummaryRow({ label, value }: { label: string; value: string }) {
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
