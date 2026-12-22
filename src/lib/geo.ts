import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import type { DeliveryPricingSettings } from './types';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export async function getCurrentPosition(): Promise<GeoPoint> {
  if (Capacitor.isNativePlatform()) {
    try {
      const perm = await Geolocation.checkPermissions();
      if (perm.location === 'prompt' || perm.location === 'prompt-with-rationale') {
        const req = await Geolocation.requestPermissions();
        if (req.location === 'denied') {
          throw new Error('اسمح للتطبيق بالوصول للموقع من إعدادات الجهاز');
        }
      } else if (perm.location === 'denied') {
        throw new Error('اسمح للتطبيق بالوصول للموقع من إعدادات الجهاز');
      }
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 10000,
      });
      return { lat: pos.coords.latitude, lng: pos.coords.longitude };
    } catch (err) {
      if (err instanceof Error && err.message.includes('إعدادات الجهاز')) {
        throw err;
      }
      // Fall through to web geolocation fallback if native plugin throws a transient GPS timeout
    }
  }

  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('الجهاز مش بيدعم تحديد الموقع'));
      return;
    }

    const handleFailure = (err: GeolocationPositionError) => {
      if (err.code === err.PERMISSION_DENIED) {
        reject(new Error('اسمح للتطبيق بالوصول للموقع من إعدادات الجهاز'));
      } else if (err.code === err.POSITION_UNAVAILABLE) {
        reject(new Error('مش قادرين نحدد موقعك دلوقتي — تأكد من تشغيل الـ GPS'));
      } else {
        reject(new Error('انتهت مدة تحديد الموقع — جرب تاني'));
      }
    };

    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          handleFailure(err);
          return;
        }
        // Fallback once to network/Wi-Fi triangulation when high-accuracy GPS times out or is unavailable
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
          handleFailure,
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 10000 }
    );
  });
}

const EARTH_RADIUS_KM = 6371;

export function distanceKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(s));
}

export function formatDistance(km: number): string {
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} متر`;
  return `${km.toFixed(1)} كم`;
}

// Tanta center fallback so the map still works without GPS
export const TANTA_CENTER: GeoPoint = { lat: 30.7865, lng: 30.9982 };

export interface DeliveryZone {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusKm: number;
  isActive: boolean;
}

const ZONES_STORAGE_KEY = 'dawly_delivery_zones_v1';

export const DEFAULT_DELIVERY_ZONES: DeliveryZone[] = [
  { id: 'zone_1', name: 'منطقة الاستاد والجامعة', lat: 30.7930, lng: 30.9950, radiusKm: 3.5, isActive: true },
  { id: 'zone_2', name: 'وسط البلد وشارع البحر', lat: 30.7865, lng: 30.9982, radiusKm: 3.0, isActive: true },
  { id: 'zone_3', name: 'سيجر والمعاهد', lat: 30.8010, lng: 30.9820, radiusKm: 4.0, isActive: true },
  { id: 'zone_4', name: 'العجيزي وقحافة', lat: 30.7720, lng: 31.0120, radiusKm: 3.5, isActive: true },
];

export function getSavedDeliveryZones(): DeliveryZone[] {
  try {
    const raw = localStorage.getItem(ZONES_STORAGE_KEY);
    if (!raw) return DEFAULT_DELIVERY_ZONES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // ignore
  }
  return DEFAULT_DELIVERY_ZONES;
}

export function saveDeliveryZones(zones: DeliveryZone[]): void {
  try {
    localStorage.setItem(ZONES_STORAGE_KEY, JSON.stringify(zones));
  } catch {
    // ignore
  }
}

export const OUT_OF_ZONE_MESSAGE = 'عذراً، مش بنوصل لعندك حالياً — الموقع المحدد خارج نطاق التوصيل المتاح.';

export function getPrimaryActiveZoneCenter(zones?: DeliveryZone[]): GeoPoint {
  const source = zones && zones.length > 0 ? zones : getSavedDeliveryZones();
  const firstActive = source.find((z) => z.isActive);
  return firstActive ? { lat: firstActive.lat, lng: firstActive.lng } : TANTA_CENTER;
}

export function getActiveZonesBounds(zones?: DeliveryZone[]): {
  north: number;
  south: number;
  east: number;
  west: number;
} {
  const source = zones && zones.length > 0 ? zones : getSavedDeliveryZones();
  const activeList = source.filter((z) => z.isActive);
  if (activeList.length === 0) {
    const padLat = 0.04;
    const padLng = 0.045;
    return {
      north: TANTA_CENTER.lat + padLat,
      south: TANTA_CENTER.lat - padLat,
      east: TANTA_CENTER.lng + padLng,
      west: TANTA_CENTER.lng - padLng,
    };
  }

  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;

  for (const zone of activeList) {
    const latDelta = zone.radiusKm / 111.32;
    const cosLat = Math.max(0.2, Math.cos((zone.lat * Math.PI) / 180));
    const lngDelta = zone.radiusKm / (111.32 * cosLat);
    north = Math.max(north, zone.lat + latDelta);
    south = Math.min(south, zone.lat - latDelta);
    east = Math.max(east, zone.lng + lngDelta);
    west = Math.min(west, zone.lng - lngDelta);
  }

  return {
    north: Math.min(85, Number((north + 0.002).toFixed(6))),
    south: Math.max(-85, Number((south - 0.002).toFixed(6))),
    east: Math.min(180, Number((east + 0.002).toFixed(6))),
    west: Math.max(-180, Number((west - 0.002).toFixed(6))),
  };
}

const OUTSIDE_CITY_KEYWORDS = [
  'القاهرة',
  'القاهره',
  'الجيزة',
  'الجيزه',
  'الهرم',
  'فيصل',
  'المقطم',
  'مدينة نصر',
  'مدينه نصر',
  'المعادي',
  'المعادى',
  '6 أكتوبر',
  '٦ أكتوبر',
  'السادس من أكتوبر',
  'الشيخ زايد',
  'التجمع',
  'مصر الجديدة',
  'شبرا الخيمة',
  'الإسكندرية',
  'الاسكندرية',
  'الاسكندريه',
  'شبين الكوم',
  'المنصورة',
  'الزقازيق',
  'cairo',
  'giza',
  'haram',
  'faisal',
  'mokattam',
  'nasr city',
  'maadi',
  'october',
  'sheikh zayed',
  'alexandria',
  'shebin',
];

export function isLikelyOutsideServiceCity(text: string): boolean {
  const lower = (text || '').trim().toLowerCase();
  if (!lower) return false;
  if (lower.includes('طنطا') || lower.includes('tanta')) return false;
  return OUTSIDE_CITY_KEYWORDS.some((kw) => lower.includes(kw));
}

export function isPointInActiveZones(pt: GeoPoint, zones?: DeliveryZone[]): { inZone: boolean; zoneName?: string } {
  const source = zones && zones.length > 0 ? zones : getSavedDeliveryZones();
  const activeList = source.filter((z) => z.isActive);
  if (activeList.length === 0) return { inZone: false };

  for (const zone of activeList) {
    const d = distanceKm(pt, { lat: zone.lat, lng: zone.lng });
    if (d <= zone.radiusKm) {
      return { inZone: true, zoneName: zone.name };
    }
  }
  return { inZone: false };
}

export function etaMinutesFromDistance(km: number): number {
  return Math.max(2, Math.round((km / 25) * 60));
}

export interface DistanceDeliveryEstimate {
  distanceKm: number;
  fee: number;
  etaMin: number;
  etaMax: number;
}

const PRICING_STORAGE_KEY = 'dawly_delivery_pricing_v1';

export const DEFAULT_DELIVERY_PRICING: DeliveryPricingSettings = {
  basePrice: 12,
  pricePerKm: 3.5,
  minFee: 15,
};

export function normalizeDeliveryPricing(input?: Partial<DeliveryPricingSettings> | null): DeliveryPricingSettings {
  const baseRaw = Number(input?.basePrice);
  const perKmRaw = Number(input?.pricePerKm);
  const minRaw = Number(input?.minFee);
  const basePrice = Number.isFinite(baseRaw) ? Math.max(0, Math.min(200, Math.round(baseRaw * 2) / 2)) : DEFAULT_DELIVERY_PRICING.basePrice;
  const pricePerKm = Number.isFinite(perKmRaw) ? Math.max(0, Math.min(50, Math.round(perKmRaw * 2) / 2)) : DEFAULT_DELIVERY_PRICING.pricePerKm;
  const minFee = Number.isFinite(minRaw) ? Math.max(0, Math.min(250, Math.round(minRaw))) : DEFAULT_DELIVERY_PRICING.minFee;
  return {
    basePrice,
    pricePerKm,
    minFee,
    updatedAt: typeof input?.updatedAt === 'string' ? input.updatedAt : undefined,
  };
}

export function getSavedDeliveryPricing(): DeliveryPricingSettings {
  try {
    const raw = localStorage.getItem(PRICING_STORAGE_KEY);
    if (!raw) return DEFAULT_DELIVERY_PRICING;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return normalizeDeliveryPricing(parsed);
    }
  } catch {
    // ignore
  }
  return DEFAULT_DELIVERY_PRICING;
}

export function saveDeliveryPricing(pricing: DeliveryPricingSettings): DeliveryPricingSettings {
  const normalized = normalizeDeliveryPricing({
    ...pricing,
    updatedAt: pricing.updatedAt || new Date().toISOString(),
  });
  try {
    localStorage.setItem(PRICING_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore
  }
  return normalized;
}

/**
 * Dynamic distance-based delivery fee calculation configured via dashboard (basePrice + km * pricePerKm).
 */
export function computeDistanceDeliveryFee(
  from: GeoPoint,
  to: GeoPoint,
  pricing?: Partial<DeliveryPricingSettings> | null
): DistanceDeliveryEstimate {
  const cfg = pricing ? normalizeDeliveryPricing(pricing) : getSavedDeliveryPricing();
  const km = Math.max(0.3, distanceKm(from, to));
  const rawFee = Math.round(cfg.basePrice + km * cfg.pricePerKm);
  const fee = Math.min(250, Math.max(cfg.minFee, rawFee));

  const baseMins = Math.max(15, Math.round(14 + km * 3.5));
  return {
    distanceKm: Number(km.toFixed(1)),
    fee,
    etaMin: baseMins,
    etaMax: baseMins + 10,
  };
}

/**
 * Strips Google Maps Open Location / Plus Codes (e.g. "Q2H2+CH7,", "8G2RQ2H2+CH7، "),
 * trailing country names (", Egypt", "، مصر"), and stray punctuation so only readable
 * street and neighborhood names appear.
 */
export function cleanAddressText(raw: string | null | undefined): string {
  if (!raw) return '';
  let text = String(raw).trim();
  text = text.replace(
    /(?:^|[\s،,])([23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,4})(?=$|[\s،,])/gi,
    ' '
  );
  text = text.replace(/(?:^|[\s،,])([A-Z0-9]{4,6}\+[A-Z0-9]{2,4})(?=$|[\s،,])/gi, ' ');
  text = text
    .replace(/[،,]\s*مصر\s*$/i, '')
    .replace(/[،,]\s*Egypt\s*$/i, '')
    .replace(/^[\s،,\-·]+/, '')
    .replace(/[\s،,\-·]+$/, '')
    .replace(/\s*[،,]\s*[،,]+\s*/g, '، ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return text;
}

