import { useMemo, useState } from 'react';
import { Plus, MapPin, Trash2, Home, Briefcase, Heart, CheckCircle2, AlertCircle } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { PageHeader, EmptyState } from '@/components/ui';
import { AddressMapPicker } from '@/components/Maps';
import { cleanAddressText, isPointInActiveZones, OUT_OF_ZONE_MESSAGE, TANTA_CENTER, type GeoPoint } from '@/lib/geo';
import type { Address } from '@/lib/types';

const LABELS = [
  { key: 'بيت', icon: Home },
  { key: 'شغل', icon: Briefcase },
  { key: 'تاني', icon: Heart },
];

export function AddressesScreen() {
  const {
    user,
    addresses,
    selectedAddressId,
    setSelectedAddressId,
    addAddress,
    removeAddress,
    showToast,
    dark,
    navigate,
    deliveryZones,
  } = useApp();
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState('بيت');
  const [details, setDetails] = useState('');
  const [manualEdited, setManualEdited] = useState(false);
  const [building, setBuilding] = useState('');
  const [floor, setFloor] = useState('');
  const [apartment, setApartment] = useState('');
  const [coords, setCoords] = useState<GeoPoint>(TANTA_CENTER);
  const [pinTouched, setPinTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  const draftZoneCheck = useMemo(
    () => isPointInActiveZones(coords, deliveryZones),
    [coords, deliveryZones]
  );

  if (!user) {
    return (
      <div className="min-h-screen bg-[#F7F3EC] pb-28 dark:bg-[#0B101B]">
        <PageHeader title="عناويني" />
        <EmptyState icon={<MapPin size={30} />} title="سجّل دخول عشان تحفظ عناوينك" />
        <div className="mx-auto max-w-md px-4">
          <button type="button" onClick={() => navigate({ name: 'login' })} className="btn-primary w-full">
            تسجيل الدخول
          </button>
        </div>
      </div>
    );
  }

  const save = async () => {
    if (!draftZoneCheck.inZone) {
      return showToast(OUT_OF_ZONE_MESSAGE, 'error');
    }
    if (details.trim().length < 4) return showToast('اكتب اسم الشارع أو العنوان بالتفصيل', 'error');
    setSaving(true);
    try {
      const sanitizedDetails = cleanAddressText(details) || details.trim();
      await addAddress({
        label,
        details: sanitizedDetails,
        building: building.trim() || undefined,
        floor: floor.trim() || undefined,
        apartment: apartment.trim() || undefined,
        lat: coords.lat,
        lng: coords.lng,
        isDefault: addresses.length === 0,
      });
      setDetails('');
      setManualEdited(false);
      setBuilding('');
      setFloor('');
      setApartment('');
      setCoords(TANTA_CENTER);
      setPinTouched(false);
      setAdding(false);
      showToast('تم حفظ العنوان وتحديده على الخريطة');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'حصل خطأ في الحفظ، حاول تاني', 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await removeAddress(id);
      showToast('تم حذف العنوان', 'info');
    } catch {
      showToast('تعذر حذف العنوان', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F3EC] pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-12 dark:bg-[#0B101B]">
      <PageHeader
        title="عناويني"
        right={
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#111111] text-white shadow-soft transition active:scale-90 dark:bg-[#E1262D]"
            aria-label="أضف عنوان"
          >
            <Plus size={18} />
          </button>
        }
      />

      <div className="mx-auto max-w-4xl space-y-4 px-4 py-4">
        {adding && (
          <div className="overflow-hidden rounded-[32px] border border-black/8 bg-white shadow-soft animate-fade-up dark:border-slate-800 dark:bg-[#161E2E]">
            <AddressMapPicker
              variant="sheet-header"
              hideDetectedBanner
              value={coords}
              onChange={(pt) => {
                setCoords(pt);
                setPinTouched(true);
              }}
              onAddressLabel={(txt) => {
                const cleaned = cleanAddressText(txt) || txt;
                setPinTouched(true);
                if (!manualEdited || !details.trim()) {
                  setDetails(cleaned);
                }
              }}
              zones={deliveryZones}
              dark={dark}
              heightClass="h-[34svh] min-h-[240px] sm:h-72 md:h-80"
            />

            <div className="space-y-3.5 bg-[#F7F3EC] p-4 sm:p-5 dark:bg-[#101725]">
              <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#EBE5DA] p-1.5 dark:bg-slate-800/80">
                {LABELS.map((l) => {
                  const active = label === l.key;
                  return (
                    <button
                      type="button"
                      key={l.key}
                      onClick={() => setLabel(l.key)}
                      className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl text-xs font-black transition ${
                        active
                          ? 'bg-[#111111] text-white shadow-xs dark:bg-[#E1262D]'
                          : 'text-[#5C574F] dark:text-slate-300'
                      }`}
                    >
                      <l.icon size={13} />
                      {l.key}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between text-[11px] font-bold text-[#6F6A61] dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 size={13} className={pinTouched ? 'text-emerald-600' : 'text-[#E1262D]'} />
                  {pinTouched ? 'تم تحديد النقطة على الخريطة' : 'حرّك الدبوس أو اضغط على موقعك'}
                </span>
                {draftZoneCheck.inZone && draftZoneCheck.zoneName && (
                  <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                    ✓ {draftZoneCheck.zoneName}
                  </span>
                )}
              </div>

              {!draftZoneCheck.inZone && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-extrabold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                >
                  <AlertCircle size={15} className="mt-0.5 shrink-0 text-[#E1262D]" />
                  <span>{OUT_OF_ZONE_MESSAGE}</span>
                </div>
              )}

              <textarea
                value={details}
                onChange={(e) => {
                  setDetails(e.target.value);
                  setManualEdited(e.target.value.trim().length > 0);
                }}
                rows={2}
                placeholder="الشارع، المنطقة، علامة مميزة..."
                className="w-full resize-none rounded-2xl border-2 border-[#111111] bg-white px-4 py-3 text-sm font-bold text-[#111111] outline-none placeholder:text-slate-400 focus:border-[#E1262D] dark:border-slate-600 dark:bg-[#161E2E] dark:text-white"
              />

              <div className="grid grid-cols-3 gap-2">
                <input
                  value={building}
                  onChange={(e) => setBuilding(e.target.value)}
                  placeholder="عمارة / رقم"
                  className="h-11 rounded-xl border border-black/10 bg-white px-3 text-xs font-bold text-[#111111] outline-none focus:border-[#111111] dark:border-slate-700 dark:bg-[#161E2E] dark:text-white"
                />
                <input
                  value={floor}
                  onChange={(e) => setFloor(e.target.value)}
                  placeholder="الدور"
                  className="h-11 rounded-xl border border-black/10 bg-white px-3 text-xs font-bold text-[#111111] outline-none focus:border-[#111111] dark:border-slate-700 dark:bg-[#161E2E] dark:text-white"
                />
                <input
                  value={apartment}
                  onChange={(e) => setApartment(e.target.value)}
                  placeholder="شقة"
                  className="h-11 rounded-xl border border-black/10 bg-white px-3 text-xs font-bold text-[#111111] outline-none focus:border-[#111111] dark:border-slate-700 dark:bg-[#161E2E] dark:text-white"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAdding(false)}
                  className="min-h-[46px] rounded-full border-2 border-[#111111] px-5 text-xs font-black text-[#111111] dark:border-slate-600 dark:text-white"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={save}
                  disabled={saving || !draftZoneCheck.inZone}
                  className="min-h-[46px] flex-1 rounded-full bg-[#111111] px-5 text-sm font-black text-white shadow-soft transition hover:bg-black disabled:opacity-50 dark:bg-[#E1262D]"
                >
                  {!draftZoneCheck.inZone
                    ? 'خارج نطاق التوصيل — مش بنوصل هنا'
                    : saving
                      ? 'جاري الحفظ...'
                      : 'حفظ العنوان'}
                </button>
              </div>
            </div>
          </div>
        )}

        {addresses.length === 0 && !adding ? (
          <div className="space-y-4">
            <EmptyState
              icon={<MapPin size={30} />}
              title="مفيش عناوين محفوظة"
              subtitle="حدد موقعك على الخريطة عشان المندوب يوصل ليك بالظبط ونحسبلك التوصيل تلقائياً"
            />
            <div className="mx-auto max-w-xs">
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full bg-[#111111] px-6 text-sm font-black text-white shadow-lift dark:bg-[#E1262D]"
              >
                <Plus size={16} />
                إضافة عنوان على الخريطة
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {addresses.map((a: Address) => {
              const isSelected = selectedAddressId === a.id || (!selectedAddressId && addresses[0]?.id === a.id);
              const addrZone =
                a.lat && a.lng ? isPointInActiveZones({ lat: a.lat, lng: a.lng }, deliveryZones) : { inZone: false };
              return (
                <div
                  key={a.id}
                  onClick={() => {
                    setSelectedAddressId(a.id);
                    showToast(
                      addrZone.inZone
                        ? `تم اختيار عنوان "${a.label}" للتوصيل`
                        : `تم اختيار "${a.label}" — تنبيه: العنوان خارج نطاق التوصيل حالياً`,
                      addrZone.inZone ? 'success' : 'error'
                    );
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      setSelectedAddressId(a.id);
                      showToast(
                        addrZone.inZone
                          ? `تم اختيار عنوان "${a.label}" للتوصيل`
                          : `تم اختيار "${a.label}" — تنبيه: العنوان خارج نطاق التوصيل حالياً`,
                        addrZone.inZone ? 'success' : 'error'
                      );
                    }
                  }}
                  className={`flex cursor-pointer items-center gap-3 rounded-[24px] border-2 bg-white p-4 shadow-soft transition dark:bg-[#161E2E] ${
                    isSelected
                      ? addrZone.inZone
                        ? 'border-[#111111] dark:border-[#E1262D]'
                        : 'border-red-400'
                      : 'border-transparent hover:border-black/15'
                  }`}
                >
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                      isSelected
                        ? 'bg-[#111111] text-white dark:bg-[#E1262D]'
                        : 'bg-[#F7F3EC] text-[#E1262D] dark:bg-slate-800'
                    }`}
                  >
                    <MapPin size={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-black text-[#111111] dark:text-white">{a.label}</span>
                      {isSelected && (
                        <span className="text-[11px] font-black text-[#E1262D]">· الأساسي</span>
                      )}
                      {addrZone.inZone ? (
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                          · داخل النطاق
                        </span>
                      ) : (
                        <span className="text-[11px] font-extrabold text-red-600 dark:text-red-400">
                          · خارج النطاق
                        </span>
                      )}
                    </div>
                    <div className="truncate text-xs font-semibold text-[#6F6A61] dark:text-slate-400">
                      {cleanAddressText(a.details) || a.details}
                    </div>
                    {(a.building || a.floor || a.apartment) && (
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {a.building ? `عمارة ${a.building}` : ''}
                        {a.floor ? ` · دور ${a.floor}` : ''}
                        {a.apartment ? ` · شقة ${a.apartment}` : ''}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void remove(a.id);
                    }}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-500 transition active:scale-90 dark:bg-red-900/30"
                    aria-label="حذف"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
