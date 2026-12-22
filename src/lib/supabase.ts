import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  heroGrillImg,
  logoCrestImg,
  marketFreshImg,
  normalizeLegacyImageUrl,
  pharmacyCareImg,
  pickLocalFoodImage,
  sweetsDrinksImg,
} from './assets';
import { DEFAULT_DELIVERY_PRICING, normalizeDeliveryPricing } from './geo';
import type { DeliveryPricingSettings } from './types';
import { generateSessionToken, isSafeMediaUrl, sha256HexSync } from './utils';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

type Row = Record<string, unknown>;

const STORAGE_KEY = 'dawly_db_v1';
const CHANNEL_NAME = 'dawly_sync';

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function createMockSupabase(): SupabaseClient {
  console.warn('[El Dawly] Supabase env not configured — using local persistent store');

  const nowIso = () => new Date().toISOString();

  const defaultRestaurants: Row[] = [
    { id: 'rest-1', name: 'برجر هاوس', image_url: heroGrillImg, rating: 4.8, delivery_min: 25, delivery_max: 35, is_open: true, category: 'برجر', address: 'شارع القاش، طنطا', lat: 30.7885, lng: 30.9995 },
    { id: 'rest-2', name: 'كشري الزعيم', image_url: heroGrillImg, rating: 4.7, delivery_min: 20, delivery_max: 30, is_open: true, category: 'كشري', address: 'شارع العمدة، طنطا', lat: 30.7852, lng: 30.9968 },
    { id: 'rest-3', name: 'بيتزا روما', image_url: heroGrillImg, rating: 4.6, delivery_min: 30, delivery_max: 40, is_open: true, category: 'بيتزا', address: 'ميدان المحكمة، طنطا', lat: 30.7905, lng: 31.0012 },
    { id: 'rest-4', name: 'شاورما دمشق', image_url: heroGrillImg, rating: 4.9, delivery_min: 20, delivery_max: 30, is_open: true, category: 'شاورما', address: 'شارع السلطان مراد، طنطا', lat: 30.7872, lng: 30.9945 },
    { id: 'rest-5', name: 'فراخ كنتاكي طنطا', image_url: heroGrillImg, rating: 4.5, delivery_min: 25, delivery_max: 35, is_open: true, category: 'فراخ', address: 'شارع المستشفى، طنطا', lat: 30.7918, lng: 30.9978 },
    { id: 'rest-6', name: 'حلويات المدينة', image_url: sweetsDrinksImg, rating: 4.8, delivery_min: 25, delivery_max: 35, is_open: true, category: 'حلويات', address: 'شارع المحطة، طنطا', lat: 30.7834, lng: 30.9941 },
    { id: 'rest-7', name: 'أبو عمار', image_url: heroGrillImg, rating: 4.7, delivery_min: 30, delivery_max: 40, is_open: true, category: 'مشويات', address: 'شارع الجيش، طنطا', lat: 30.7891, lng: 30.9922 },
    { id: 'rest-8', name: 'ماكدونالدز طنطا', image_url: heroGrillImg, rating: 4.5, delivery_min: 25, delivery_max: 35, is_open: true, category: 'برجر', address: 'شارع الجهادية، طنطا', lat: 30.7942, lng: 31.0031 },
    { id: 'rest-9', name: 'صبحي كابر', image_url: heroGrillImg, rating: 4.6, delivery_min: 25, delivery_max: 35, is_open: true, category: 'فول وطعمية', address: 'ميدان القطن، طنطا', lat: 30.7824, lng: 31.0024 },
    { id: 'rest-10', name: 'عصائر القبيصي', image_url: sweetsDrinksImg, rating: 4.9, delivery_min: 15, delivery_max: 25, is_open: true, category: 'عصائر', address: 'شارع الكورنيش، طنطا', lat: 30.7866, lng: 31.0052 },
    { id: 'rest-11', name: 'أسماك البحر', image_url: heroGrillImg, rating: 4.7, delivery_min: 35, delivery_max: 45, is_open: true, category: 'أسماك', address: 'شارع البحر، طنطا', lat: 30.7879, lng: 30.9985 },
    { id: 'rest-12', name: 'فول وطعمية', image_url: marketFreshImg, rating: 4.5, delivery_min: 15, delivery_max: 25, is_open: true, category: 'فول وطعمية', address: 'شارع سعيد، طنطا', lat: 30.7931, lng: 30.9991 },
  ];

  const defaultStores: Row[] = [
    { id: 'store-1', name: 'ماركت أولاد رجب', image_url: marketFreshImg, rating: 4.6, delivery_min: 30, delivery_max: 40, is_open: true, store_type: 'سوبر ماركت', address: 'شارع البحر، طنطا', lat: 30.7871, lng: 30.9972 },
    { id: 'store-2', name: 'هايبر طنطا', image_url: marketFreshImg, rating: 4.7, delivery_min: 35, delivery_max: 45, is_open: true, store_type: 'هايبر ماركت', address: 'طريق المحلة، طنطا', lat: 30.7962, lng: 31.0061 },
    { id: 'store-3', name: 'ماركت المدينة', image_url: marketFreshImg, rating: 4.5, delivery_min: 25, delivery_max: 35, is_open: true, store_type: 'سوبر ماركت', address: 'شارع الحلو، طنطا', lat: 30.7911, lng: 30.9949 },
    { id: 'store-4', name: 'عطارة طنطا', image_url: marketFreshImg, rating: 4.8, delivery_min: 25, delivery_max: 35, is_open: true, store_type: 'عطارة وخضار', address: 'السوق العمومي، طنطا', lat: 30.7845, lng: 30.9958 },
    { id: 'store-5', name: 'مخبز المدينة', image_url: marketFreshImg, rating: 4.6, delivery_min: 20, delivery_max: 30, is_open: true, store_type: 'مخبز', address: 'شارع النحاس، طنطا', lat: 30.7889, lng: 31.0011 },
    { id: 'store-6', name: 'محل حلويات', image_url: sweetsDrinksImg, rating: 4.7, delivery_min: 25, delivery_max: 35, is_open: true, store_type: 'حلويات', address: 'شارع الفاتح، طنطا', lat: 30.7859, lng: 31.0029 },
  ];

  const defaultPharmacies: Row[] = [
    { id: 'pharm-1', name: 'صيدلية النور', image_url: pharmacyCareImg, rating: 4.8, delivery_min: 20, delivery_max: 30, is_open: true, address: 'شارع المستشفى الجامعي، طنطا', lat: 30.7902, lng: 30.9935 },
    { id: 'pharm-2', name: 'صيدلية الشفاء', image_url: pharmacyCareImg, rating: 4.6, delivery_min: 20, delivery_max: 30, is_open: true, address: 'شارع سعيد، طنطا', lat: 30.7924, lng: 30.9986 },
    { id: 'pharm-3', name: 'صيدلية طنطا', image_url: pharmacyCareImg, rating: 4.7, delivery_min: 25, delivery_max: 35, is_open: true, address: 'ميدان الساعة، طنطا', lat: 30.7848, lng: 30.9988 },
    { id: 'pharm-4', name: 'صيدلية المدينة', image_url: pharmacyCareImg, rating: 4.5, delivery_min: 20, delivery_max: 30, is_open: true, address: 'شارع الجيش، طنطا', lat: 30.7881, lng: 30.9918 },
  ];

  const defaultCouriers: Row[] = [
    { id: 'cour-1', name: 'أحمد محمد', phone: '01000000001', photo_url: logoCrestImg, vehicle: 'موتوسيكل', rating: 4.9, is_available: true, is_active: true, lat: 30.7895, lng: 31.0015, earnings_today: 200, orders_today: 8 },
    { id: 'cour-2', name: 'محمود سعيد', phone: '01000000002', photo_url: logoCrestImg, vehicle: 'موتوسيكل', rating: 4.7, is_available: true, is_active: true, lat: 30.7925, lng: 30.995, earnings_today: 150, orders_today: 6 },
    { id: 'cour-3', name: 'كريم عادل', phone: '01000000003', photo_url: logoCrestImg, vehicle: 'دراجة', rating: 4.8, is_available: false, is_active: true, lat: 30.783, lng: 31.01, earnings_today: 90, orders_today: 4 },
  ];

  const defaultPromos: Row[] = [
    { id: 'promo-1', code: 'DAWLY20', discount_percent: 20, is_active: true },
    { id: 'promo-2', code: 'WELCOME10', discount_percent: 10, is_active: true },
  ];

  const defaultAds: Row[] = [
    {
      id: 'ad-1',
      title: 'برجر هاوس — خصم خاص',
      subtitle: 'أقوى وجبات البرجر المشوي والمشويات لحد باب بيتك',
      image_url: heroGrillImg,
      vendor_type: 'restaurant',
      vendor_id: 'rest-1',
      vendor_name: 'برجر هاوس',
      is_active: true,
      sort_order: 1,
      created_at: nowIso(),
    },
    {
      id: 'ad-2',
      title: 'حلويات المدينة',
      subtitle: 'كنافة بالمانجو وبقلاوة بالسمن البلدي',
      image_url: sweetsDrinksImg,
      vendor_type: 'restaurant',
      vendor_id: 'rest-6',
      vendor_name: 'حلويات المدينة',
      is_active: true,
      sort_order: 2,
      created_at: nowIso(),
    },
    {
      id: 'ad-3',
      title: 'ماركت أولاد رجب',
      subtitle: 'كل مستلزمات البيت والطلب اليومي بسعر المكان',
      image_url: marketFreshImg,
      vendor_type: 'store',
      vendor_id: 'store-1',
      vendor_name: 'ماركت أولاد رجب',
      is_active: true,
      sort_order: 3,
      created_at: nowIso(),
    },
  ];

  const rawProducts: Array<[string, string, string, string, number, string, string]> = [
    ['restaurant', 'rest-1', 'برجر لحم مشوي', 'برجر لحم طازج مع جبنة شيدر وصوص خاص', 60, heroGrillImg, 'برجر'],
    ['restaurant', 'rest-1', 'دبل برجر', 'برجر مزدوج بالجبنة الشيدر', 95, heroGrillImg, 'برجر'],
    ['restaurant', 'rest-1', 'برجر دجاج كرسبي', 'قطعة دجاج مقرمشة مع صوص خاص', 55, heroGrillImg, 'برجر'],
    ['restaurant', 'rest-1', 'بطاطس مقلية', 'بطاطس ذهبية مقرمشة', 20, heroGrillImg, 'مقبلات'],
    ['restaurant', 'rest-2', 'كشري وسط', 'كشري بالصلصة والبصل المقرمش', 25, heroGrillImg, 'كشري'],
    ['restaurant', 'rest-2', 'كشري كبير', 'أكبر حجم مع إضافات', 35, heroGrillImg, 'كشري'],
    ['restaurant', 'rest-2', 'كشري عادي', 'حجم مناسب لوجبة خفيفة', 18, heroGrillImg, 'كشري'],
    ['restaurant', 'rest-3', 'بيتزا مارجريتا', 'جبنة موزاريلا وصلصة طماطم', 80, heroGrillImg, 'بيتزا'],
    ['restaurant', 'rest-3', 'بيتزا بيبروني', 'بيبروني وجبنة إضافية', 100, heroGrillImg, 'بيتزا'],
    ['restaurant', 'rest-3', 'بيتزا خضار', 'خضار مشكل طازج', 75, heroGrillImg, 'بيتزا'],
    ['restaurant', 'rest-4', 'ساندويتش شاورما فراخ', 'شاورما فراخ على الطريقة الشامية', 45, heroGrillImg, 'شاورما'],
    ['restaurant', 'rest-4', 'ساندويتش شاورما لحمة', 'شاورما لحمة بالطحينة', 60, heroGrillImg, 'شاورما'],
    ['restaurant', 'rest-4', 'صحن شاورما مشكل', 'شاورما لحمة وفراخ مع خضار', 120, heroGrillImg, 'شاورما'],
    ['restaurant', 'rest-5', 'وجبة فراخ مقرمشة', '8 قطع فراخ مع بطاطس', 140, heroGrillImg, 'فراخ'],
    ['restaurant', 'rest-5', 'ساندويتش زنجر', 'فراخ مقرمشة مع خس ومايونيز', 55, heroGrillImg, 'ساندويتشات'],
    ['restaurant', 'rest-5', 'دبل كرسبي', 'دجاج مقرمش مزدوج', 70, heroGrillImg, 'ساندويتشات'],
    ['restaurant', 'rest-6', 'بقلاوة كيلو', 'بقلاوة فاخرة بالسمن البلدي', 180, sweetsDrinksImg, 'حلويات'],
    ['restaurant', 'rest-6', 'كنافة بالمانجو', 'كنافة طازجة بكريمة المانجو', 160, sweetsDrinksImg, 'حلويات'],
    ['restaurant', 'rest-6', 'بسبوسة', 'بسبوسة بالقشطة', 90, sweetsDrinksImg, 'حلويات'],
    ['restaurant', 'rest-7', 'كفتة مشوية', 'كفتة لحمة على الفحم', 130, heroGrillImg, 'مشويات'],
    ['restaurant', 'rest-7', 'طاجن مشويات', 'مشويات مشكلة في طاجن', 180, heroGrillImg, 'مشويات'],
    ['restaurant', 'rest-7', 'شيش طاووق', 'فراخ مشوية بالتوابل الخاصة', 110, heroGrillImg, 'مشويات'],
    ['restaurant', 'rest-8', 'بيج ماك', 'البرجر الشهير بخبز ثلاثي', 90, heroGrillImg, 'برجر'],
    ['restaurant', 'rest-8', 'ماك تشيكن', 'دجاج مقرمش مع مخلل', 75, heroGrillImg, 'برجر'],
    ['restaurant', 'rest-8', 'هوت دوج', 'ساندويتش سجق مشوي', 45, heroGrillImg, 'ساندويتشات'],
    ['restaurant', 'rest-9', 'فول بالزيت', 'فول مدمس بزيت الزيتون', 12, marketFreshImg, 'فول وطعمية'],
    ['restaurant', 'rest-9', 'طعمية محمصة', 'طعمية خضراء مقرمشة', 10, marketFreshImg, 'فول وطعمية'],
    ['restaurant', 'rest-9', 'فول بالجبنة', 'فول بالجبنة البيضاء والزيت', 25, marketFreshImg, 'فول وطعمية'],
    ['restaurant', 'rest-10', 'عصير مانجو', 'مانجو طبيعي 100%', 25, sweetsDrinksImg, 'عصائر'],
    ['restaurant', 'rest-10', 'عصير برتقال', 'برتقال بلدي طازج', 18, sweetsDrinksImg, 'عصائر'],
    ['restaurant', 'rest-10', 'كوكتيل فواكه', 'خليط فواكه موسمية', 30, sweetsDrinksImg, 'عصائر'],
    ['restaurant', 'rest-11', 'سمك بلطي مشوي', 'بلطي طازج مشوي على الفحم', 120, heroGrillImg, 'أسماك'],
    ['restaurant', 'rest-11', 'جمبري مشوي', 'جمبري كبير بالليمون', 180, heroGrillImg, 'أسماك'],
    ['restaurant', 'rest-11', 'فيليه مشوي', 'فيليه سمك متبل', 150, heroGrillImg, 'أسماك'],
    ['restaurant', 'rest-12', 'ساندويتش فول', 'فول بالطحينة والليمون', 8, marketFreshImg, 'فول وطعمية'],
    ['restaurant', 'rest-12', 'ساندويتش طعمية', 'طعمية طازجة بالخضار', 8, marketFreshImg, 'فول وطعمية'],
    ['restaurant', 'rest-12', 'طبق فول بالسمنة', 'فول بالسمنة البلدية', 18, marketFreshImg, 'فول وطعمية'],
    ['store', 'store-1', 'لبن جهينة 1 لتر', 'لبن كامل الدسم', 42, marketFreshImg, 'ألبان'],
    ['store', 'store-1', 'طبق بيض بلدي', '30 بيضة بلدية طازجة', 135, marketFreshImg, 'ألبان'],
    ['store', 'store-1', 'رز مصري 1 كيلو', 'رز مصري درجة أولى', 38, marketFreshImg, 'بقالة'],
    ['store', 'store-1', 'زيت عافية 1 لتر', 'زيت ذرة نقي', 85, marketFreshImg, 'بقالة'],
    ['store', 'store-1', 'سكر 1 كيلو', 'سكر أبيض ناعم', 32, marketFreshImg, 'بقالة'],
    ['store', 'store-1', 'شيبسي عائلي', 'شيبسي ملح كبير', 20, marketFreshImg, 'سناكس'],
    ['store', 'store-1', 'بيبسي 2.25 لتر', 'مشروب غازي بارد', 35, sweetsDrinksImg, 'مشروبات'],
    ['store', 'store-1', 'شوكولاتة جالاكسي', 'لوح شوكولاتة بالحليب', 55, sweetsDrinksImg, 'سناكس'],
    ['store', 'store-2', 'لبن جهينة 1 لتر', 'لبن كامل الدسم', 40, marketFreshImg, 'ألبان'],
    ['store', 'store-2', 'طبق بيض بلدي', '30 بيضة بلدية طازجة', 130, marketFreshImg, 'ألبان'],
    ['store', 'store-2', 'رز مصري 1 كيلو', 'رز مصري درجة أولى', 36, marketFreshImg, 'بقالة'],
    ['store', 'store-2', 'زيت عافية 1 لتر', 'زيت ذرة نقي', 82, marketFreshImg, 'بقالة'],
    ['store', 'store-3', 'لبن جهينة 1 لتر', 'لبن كامل الدسم', 43, marketFreshImg, 'ألبان'],
    ['store', 'store-3', 'طبق بيض بلدي', '30 بيضة بلدية طازجة', 140, marketFreshImg, 'ألبان'],
    ['store', 'store-4', 'خضار مشكل طازج', 'تشكيلة خضار يومية', 30, marketFreshImg, 'خضار وفاكهة'],
    ['store', 'store-4', 'فاكهة موسمية', 'فاكهة طازجة بالكيلو', 45, marketFreshImg, 'خضار وفاكهة'],
    ['store', 'store-4', 'عسل نحل بلدي', 'عسل طبيعي 100%', 220, marketFreshImg, 'عطارة'],
    ['store', 'store-4', 'بهارات مشكلة', 'بهارات مطحونة طازجة', 25, marketFreshImg, 'عطارة'],
    ['store', 'store-5', 'عيش بلدي', '5 أرغفة عيش بلدي ساخن', 10, marketFreshImg, 'مخبوزات'],
    ['store', 'store-5', 'عيش فينو', 'أرغفة فينو ناعمة', 15, marketFreshImg, 'مخبوزات'],
    ['store', 'store-5', 'كرواسون', 'كرواسون بالشيكولاتة', 20, sweetsDrinksImg, 'مخبوزات'],
    ['store', 'store-6', 'شوكولاتة مشكلة', 'تشكيلة شوكولاتة فاخرة', 150, sweetsDrinksImg, 'حلويات'],
    ['store', 'store-6', 'حلوى شرقية', 'ملبن وبلح الشام', 120, sweetsDrinksImg, 'حلويات'],
    ['pharmacy', 'pharm-1', 'بنادول إكسترا', 'مسكن للصداع والحرارة 24 قرص', 48, pharmacyCareImg, 'مسكنات'],
    ['pharmacy', 'pharm-1', 'فيتامين سي', 'فيتامين سي 1000 ملي جرام', 75, pharmacyCareImg, 'فيتامينات'],
    ['pharmacy', 'pharm-1', 'كمامات طبية', 'علبة 50 كمام طبي', 60, pharmacyCareImg, 'مستلزمات'],
    ['pharmacy', 'pharm-2', 'بنادول إكسترا', 'مسكن للصداع والحرارة 24 قرص', 50, pharmacyCareImg, 'مسكنات'],
    ['pharmacy', 'pharm-2', 'بروفين', 'مسكن ومضاد للالتهاب', 42, pharmacyCareImg, 'مسكنات'],
    ['pharmacy', 'pharm-3', 'فيتامين د', 'فيتامين د3 كبسولات', 90, pharmacyCareImg, 'فيتامينات'],
    ['pharmacy', 'pharm-3', 'حبوب معدة', 'مضاد حموضة وقرحة', 55, pharmacyCareImg, 'علاج معدة'],
    ['pharmacy', 'pharm-4', 'بنادول إكسترا', 'مسكن للصداع والحرارة 24 قرص', 46, pharmacyCareImg, 'مسكنات'],
  ];

  const defaultProducts: Row[] = rawProducts.map(([vendor_type, vendor_id, name, description, price, image_url, category], i) => ({
    id: `prod-${i + 1}`,
    vendor_type,
    vendor_id,
    name,
    description,
    price,
    image_url,
    category,
    is_available: true,
    created_at: nowIso(),
  }));

  const OFFER_TIMEOUT_MS = 20_000;
  const SESSION_TTL_MS = 12 * 3_600_000;
  const ADMIN_GOOGLE_EMAIL = 'samemohammed787@gmail.com';
  const STAFF_HASH_SALT = 'eldawly-staff-hash-v2';

  const hashStaffPass = (accId: string, raw: string): string =>
    sha256HexSync(`${STAFF_HASH_SALT}:${accId}:${raw}`);

  const envSeedPasscode = (import.meta.env.VITE_DEV_STAFF_PASSCODE as string | undefined)?.trim() || '';

  type StaffAcc = {
    id: string;
    role: 'courier' | 'restaurant' | 'admin';
    login_name: string;
    password_hash: string;
    account_id: string | null;
    must_change_password: boolean;
    is_active: boolean;
  };

  type ActiveStaffSession = {
    role: 'courier' | 'restaurant' | 'admin';
    login: string;
    account_id: string | null;
    issued_at: number;
  };

  const PRESEEDED_DIGESTS: Record<string, string> = {
    'staff-admin': '9b704671202e1dc73e4ca2d0b5b548c3e49b53ae4f91884d765d4121b1feca2d',
    'staff-courier-1': '3f2c4c8dbde49ec71cb27d3934c1f0fa70cb95f98bc6fb14f95e21122f1e006d',
    'staff-courier-2': 'da5cc0d8efcf00e0e348b85f5f064025af94bdc33277493f7b861e9f70a93034',
    'staff-courier-3': '66487e0cd3c02805269b6dc5ce27b97d00414ddb7882286386d43f236e9b0406',
    'staff-rest-1': '6bc96391522fea82c8c2c697e676dd056743729c9352bd1eba22ab8fe2400e4c',
  };

  const initialDigestFor = (accId: string): string =>
    envSeedPasscode ? hashStaffPass(accId, envSeedPasscode) : PRESEEDED_DIGESTS[accId] || hashStaffPass(accId, generateSessionToken());

  const defaultStaffAccounts: StaffAcc[] = [
    {
      id: 'staff-admin',
      role: 'admin',
      login_name: 'admin@aldawly.com',
      password_hash: initialDigestFor('staff-admin'),
      account_id: null,
      must_change_password: false,
      is_active: true,
    },
    {
      id: 'staff-courier-1',
      role: 'courier',
      login_name: '01000000001',
      password_hash: initialDigestFor('staff-courier-1'),
      account_id: 'cour-1',
      must_change_password: false,
      is_active: true,
    },
    {
      id: 'staff-courier-2',
      role: 'courier',
      login_name: '01000000002',
      password_hash: initialDigestFor('staff-courier-2'),
      account_id: 'cour-2',
      must_change_password: false,
      is_active: true,
    },
    {
      id: 'staff-courier-3',
      role: 'courier',
      login_name: '01000000003',
      password_hash: initialDigestFor('staff-courier-3'),
      account_id: 'cour-3',
      must_change_password: false,
      is_active: true,
    },
    {
      id: 'staff-rest-1',
      role: 'restaurant',
      login_name: 'burger@aldawly.com',
      password_hash: initialDigestFor('staff-rest-1'),
      account_id: 'rest-1',
      must_change_password: false,
      is_active: true,
    },
  ];

  function createDefaultShifts(): Row[] {
    const now = Date.now();
    const hoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString();
    return [
      {
        id: 'shift-init-1',
        courier_id: 'cour-1',
        courier_name: 'أحمد محمد',
        courier_phone: '01000000001',
        opened_at: hoursAgo(4.5),
        closed_at: null,
        is_open: true,
        orders_count: 8,
        earnings: 200,
        order_ids: [],
      },
      {
        id: 'shift-init-2',
        courier_id: 'cour-2',
        courier_name: 'محمود سعيد',
        courier_phone: '01000000002',
        opened_at: hoursAgo(3.2),
        closed_at: null,
        is_open: true,
        orders_count: 6,
        earnings: 150,
        order_ids: [],
      },
      {
        id: 'shift-init-3',
        courier_id: 'cour-3',
        courier_name: 'كريم عادل',
        courier_phone: '01000000003',
        opened_at: hoursAgo(9),
        closed_at: hoursAgo(2.5),
        is_open: false,
        orders_count: 4,
        earnings: 90,
        order_ids: [],
      },
    ];
  }

  interface PersistedDb {
    orderCounter: number;
    staffAccounts: StaffAcc[];
    activeSessions: Record<string, ActiveStaffSession>;
    deliveryPricing: DeliveryPricingSettings;
    deletedIds?: Record<string, string[]>;
    tables: Record<string, Row[]>;
  }

  function createInitialDb(): PersistedDb {
    return {
      orderCounter: 1000,
      staffAccounts: defaultStaffAccounts,
      activeSessions: {},
      deliveryPricing: { ...DEFAULT_DELIVERY_PRICING },
      deletedIds: {},
      tables: {
        users: [],
        couriers: defaultCouriers,
        courier_shifts: createDefaultShifts(),
        courier_custodies: [],
        restaurants: defaultRestaurants,
        stores: defaultStores,
        pharmacies: defaultPharmacies,
        products: defaultProducts,
        orders: [],
        addresses: [],
        promos: defaultPromos,
        ads: defaultAds,
        ratings: [],
        notifications: [],
      },
    };
  }

  function migrateTableImages(rows: Row[] | undefined, fallbackHintKey: string, defaultImg: string): Row[] | undefined {
    if (!Array.isArray(rows)) return rows;
    return rows.map((row) => {
      const next = { ...row };
      if ('image_url' in next) {
        next.image_url = normalizeLegacyImageUrl(next.image_url, String(next[fallbackHintKey] || next.name || ''), defaultImg);
      }
      if ('photo_url' in next) {
        next.photo_url = normalizeLegacyImageUrl(next.photo_url, '', logoCrestImg);
      }
      return next;
    });
  }

  function migrateStaffAccounts(rawStaff: unknown, deletedStaffIds: string[] = []): StaffAcc[] {
    if (!Array.isArray(rawStaff) || rawStaff.length === 0) return defaultStaffAccounts;
    const deletedSet = new Set(deletedStaffIds);
    const migrated: StaffAcc[] = rawStaff.map((entry) => {
      const raw = entry as Partial<StaffAcc> & { password?: string };
      const id = String(raw.id || uuid());
      const passwordHash =
        typeof raw.password_hash === 'string' && raw.password_hash.length === 64
          ? raw.password_hash
          : typeof raw.password === 'string' && raw.password.length > 0
            ? hashStaffPass(id, raw.password)
            : initialDigestFor(id);
      return {
        id,
        role: (raw.role === 'admin' || raw.role === 'restaurant' ? raw.role : 'courier'),
        login_name: String(raw.login_name || ''),
        password_hash: passwordHash,
        account_id: raw.account_id ?? null,
        must_change_password: Boolean(raw.must_change_password),
        is_active: raw.is_active !== false,
      };
    });
    const existingIds = new Set(migrated.map((s) => `${s.role}:${s.account_id || s.login_name}`));
    for (const def of defaultStaffAccounts) {
      const key = `${def.role}:${def.account_id || def.login_name}`;
      if (!existingIds.has(key) && (def.role === 'admin' || !deletedSet.has(def.id))) {
        migrated.push(def);
      }
    }
    return migrated;
  }

  function loadDb(): PersistedDb {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createInitialDb();
      const parsed = JSON.parse(raw) as Partial<PersistedDb>;
      const base = createInitialDb();
      const rawTables = parsed.tables || {};
      const deletedIds = parsed.deletedIds && typeof parsed.deletedIds === 'object' ? parsed.deletedIds : {};
      const couriersList = migrateTableImages(rawTables.couriers, 'name', logoCrestImg) || base.tables.couriers;
      let shiftsList = Array.isArray(rawTables.courier_shifts) ? rawTables.courier_shifts : base.tables.courier_shifts;
      if (!Array.isArray(rawTables.courier_shifts)) {
        shiftsList = createDefaultShifts();
      }
      const rawSessions = parsed.activeSessions && typeof parsed.activeSessions === 'object' ? parsed.activeSessions : {};
      const nowMs = Date.now();
      const cleanSessions: Record<string, ActiveStaffSession> = {};
      for (const [tok, sess] of Object.entries(rawSessions)) {
        if (sess && typeof sess.issued_at === 'number' && nowMs - sess.issued_at < SESSION_TTL_MS) {
          cleanSessions[tok] = sess;
        }
      }
      return {
        orderCounter: typeof parsed.orderCounter === 'number' ? parsed.orderCounter : base.orderCounter,
        staffAccounts: migrateStaffAccounts(parsed.staffAccounts, Array.isArray(deletedIds.staff) ? deletedIds.staff : []),
        activeSessions: cleanSessions,
        deliveryPricing: normalizeDeliveryPricing(parsed.deliveryPricing),
        deletedIds,
        tables: {
          ...base.tables,
          ...rawTables,
          restaurants: migrateTableImages(rawTables.restaurants, 'category', heroGrillImg) || base.tables.restaurants,
          stores: migrateTableImages(rawTables.stores, 'store_type', marketFreshImg) || base.tables.stores,
          pharmacies: migrateTableImages(rawTables.pharmacies, 'name', pharmacyCareImg) || base.tables.pharmacies,
          products: migrateTableImages(rawTables.products, 'category', heroGrillImg) || base.tables.products,
          ads: migrateTableImages(rawTables.ads, 'vendor_name', heroGrillImg) || base.tables.ads,
          couriers: couriersList,
          courier_shifts: shiftsList,
          courier_custodies: Array.isArray(rawTables.courier_custodies) ? rawTables.courier_custodies : [],
        },
      };
    } catch {
      return createInitialDb();
    }
  }

  let db: PersistedDb = loadDb();

  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;

  function saveDb(broadcastEvent?: { table: string; event: 'INSERT' | 'UPDATE' | 'DELETE'; newRow: Row; oldRow: Row }) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
      if (broadcastEvent && bc) {
        bc.postMessage(broadcastEvent);
      }
    } catch {
      // ignore quota errors
    }
  }

  type Listener = { event: string; table?: string; filter?: string; cb: (payload: { new: Row; old: Row }) => void };
  const channelListeners = new Map<string, Listener[]>();

  const notifyListeners = (table: string, event: 'INSERT' | 'UPDATE' | 'DELETE', newRow: Row, oldRow: Row = {}) => {
    for (const listeners of channelListeners.values()) {
      for (const l of listeners) {
        if (l.table && l.table !== table) continue;
        if (l.event !== '*' && l.event !== event) continue;
        if (l.filter) {
          const [col, rest] = l.filter.split('=eq.');
          if (col && rest !== undefined && String(newRow[col]) !== rest) continue;
        }
        l.cb({ new: newRow, old: oldRow });
      }
    }
  };

  const emitChange = (table: string, event: 'INSERT' | 'UPDATE' | 'DELETE', newRow: Row, oldRow: Row = {}) => {
    saveDb({ table, event, newRow, oldRow });
    notifyListeners(table, event, newRow, oldRow);
  };

  if (bc) {
    bc.onmessage = (e: MessageEvent<{ table: string; event: 'INSERT' | 'UPDATE' | 'DELETE'; newRow: Row; oldRow: Row }>) => {
      db = loadDb();
      if (e.data?.table) {
        notifyListeners(e.data.table, e.data.event, e.data.newRow, e.data.oldRow);
      }
    };
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (e.key === STORAGE_KEY) {
        db = loadDb();
        if (!bc) {
          for (const tbl of ['orders', 'couriers', 'restaurants', 'stores', 'pharmacies', 'products', 'ads', 'promos']) {
            notifyListeners(tbl, 'UPDATE', {});
          }
        }
      }
    });
  }

  const markDeletedId = (table: string, id: unknown) => {
    const strId = String(id || '').trim();
    if (!strId) return;
    if (!db.deletedIds) db.deletedIds = {};
    const list = db.deletedIds[table] || (db.deletedIds[table] = []);
    if (!list.includes(strId)) list.push(strId);
  };

  const unmarkDeletedId = (table: string, id: unknown) => {
    const strId = String(id || '').trim();
    if (!strId || !db.deletedIds?.[table]) return;
    db.deletedIds[table] = db.deletedIds[table].filter((x) => x !== strId);
  };

  const normalizeDigits = (val: string) => val.replace(/\D/g, '');

  const isAuthorizedAdmin = (staffAccounts: StaffAcc[], login: unknown): boolean => {
    const raw = String(login || '').trim().toLowerCase();
    if (!raw) return false;
    if (raw === ADMIN_GOOGLE_EMAIL) return true;
    return staffAccounts.some(
      (s) => s.role === 'admin' && s.is_active && s.login_name.trim().toLowerCase() === raw
    );
  };

  const issueStaffSession = (
    targetDb: PersistedDb,
    role: 'courier' | 'restaurant' | 'admin',
    login: string,
    accountId: string | null
  ): string => {
    const token = generateSessionToken();
    const nowMs = Date.now();
    for (const [k, v] of Object.entries(targetDb.activeSessions)) {
      if (!v || nowMs - v.issued_at >= SESSION_TTL_MS) {
        delete targetDb.activeSessions[k];
      }
    }
    targetDb.activeSessions[token] = {
      role,
      login: login.trim(),
      account_id: accountId,
      issued_at: nowMs,
    };
    saveDb();
    return token;
  };

  const validateStaffSession = (
    targetDb: PersistedDb,
    token: unknown,
    expectedRole?: 'courier' | 'restaurant' | 'admin',
    expectedLogin?: unknown
  ): ActiveStaffSession | null => {
    const tok = String(token || '').trim();
    if (!tok) return null;
    const sess = targetDb.activeSessions[tok];
    if (!sess) return null;
    if (Date.now() - sess.issued_at >= SESSION_TTL_MS) {
      delete targetDb.activeSessions[tok];
      saveDb();
      return null;
    }
    if (expectedRole && sess.role !== expectedRole) return null;
    if (expectedLogin !== undefined && expectedLogin !== null && String(expectedLogin).trim() !== '') {
      const exp = String(expectedLogin).trim().toLowerCase();
      const act = sess.login.trim().toLowerCase();
      if (exp !== act) {
        if (sess.role === 'courier') {
          const expDigits = normalizeDigits(exp);
          const actDigits = normalizeDigits(act);
          if (!(expDigits.length >= 9 && expDigits === actDigits) && exp !== 'courier1@aldawly.com') {
            return null;
          }
        } else {
          return null;
        }
      }
    }
    return sess;
  };

  const verifyAdminCaller = (targetDb: PersistedDb, params: Row): ActiveStaffSession | null => {
    const sess = validateStaffSession(targetDb, params.p_session_token, 'admin', params.p_admin_login);
    if (!sess) return null;
    if (!isAuthorizedAdmin(targetDb.staffAccounts, sess.login)) return null;
    return sess;
  };

  const findStaffForLogin = (staffAccounts: StaffAcc[], role: unknown, rawLogin: unknown): StaffAcc | undefined => {
    const login = String(rawLogin || '').trim();
    const loginLower = login.toLowerCase();
    const digits = normalizeDigits(login);
    return staffAccounts.find((s) => {
      if (s.role !== role) return false;
      if (s.login_name.trim().toLowerCase() === loginLower) return true;
      if (role === 'courier') {
        if (digits.length >= 9 && normalizeDigits(s.login_name) === digits) return true;
        if (loginLower === 'courier1@aldawly.com' && s.account_id === 'cour-1') return true;
      }
      return false;
    });
  };

  const getPickupCoords = (targetDb: PersistedDb, ord: Row): { lat: number; lng: number } => {
    if (typeof ord.pickup_lat === 'number' && typeof ord.pickup_lng === 'number') {
      return { lat: ord.pickup_lat, lng: ord.pickup_lng };
    }
    const vendorId = ord.vendor_id ? String(ord.vendor_id) : '';
    if (vendorId) {
      const pools = [
        ...(targetDb.tables.restaurants || []),
        ...(targetDb.tables.stores || []),
        ...(targetDb.tables.pharmacies || []),
      ];
      const v = pools.find((item) => item.id === vendorId);
      if (v && typeof v.lat === 'number' && typeof v.lng === 'number') {
        return { lat: v.lat, lng: v.lng };
      }
    }
    if (typeof ord.address_lat === 'number' && typeof ord.address_lng === 'number') {
      return { lat: ord.address_lat, lng: ord.address_lng };
    }
    return { lat: 30.7865, lng: 30.9982 };
  };

  const getCourierDistanceKm = (targetDb: PersistedDb, ord: Row, c: Row): number => {
    const pickup = getPickupCoords(targetDb, ord);
    const cLat = typeof c.lat === 'number' ? c.lat : 30.7865;
    const cLng = typeof c.lng === 'number' ? c.lng : 30.9982;
    return Number(haversineKm(pickup.lat, pickup.lng, cLat, cLng).toFixed(2));
  };

  const runAutoDispatch = (targetDb: PersistedDb, nowMs = Date.now(), emitEvents = false): boolean => {
    const allOrders = targetDb.tables.orders || [];
    const allCouriers = targetDb.tables.couriers || [];
    const staffAccs = targetDb.staffAccounts || [];

    const activeStaffCourierIds = new Set(
      staffAccs
        .filter((s) => s.role === 'courier' && s.is_active && s.account_id)
        .map((s) => String(s.account_id))
    );

    const onlineCouriers = allCouriers.filter((c) => {
      if (!c.is_available || c.is_active === false) return false;
      if (activeStaffCourierIds.size > 0 && !activeStaffCourierIds.has(String(c.id))) {
        const hasAnyAcc = staffAccs.some((s) => s.role === 'courier' && s.account_id === c.id);
        if (hasAnyAcc) return false;
      }
      return true;
    });

    const onlineMap = new Map(onlineCouriers.map((c) => [String(c.id), c]));
    let anyChanged = false;

    for (const ord of allOrders) {
      if (ord.courier_id != null) continue;
      if (!['pending', 'accepted', 'preparing'].includes(String(ord.status))) continue;

      const prevSnapshot = { ...ord };
      let orderChanged = false;

      // 1. Expire current offer if > 20s elapsed OR offered courier went offline
      if (ord.offered_courier_id) {
        const offeredId = String(ord.offered_courier_id);
        const offeredAtMs = typeof ord.offered_at === 'string' ? Date.parse(ord.offered_at) : 0;
        const expired = !offeredAtMs || nowMs - offeredAtMs >= OFFER_TIMEOUT_MS;
        const wentOffline = !onlineMap.has(offeredId);

        if (expired || wentOffline) {
          const rejected = Array.isArray(ord.rejected_by) ? [...(ord.rejected_by as string[])] : [];
          if (!rejected.includes(offeredId)) {
            rejected.push(offeredId);
          }
          ord.rejected_by = rejected;
          const history = Array.isArray(ord.dispatch_history) ? [...(ord.dispatch_history as Row[])] : [];
          history.push({
            courier_id: offeredId,
            courier_name: String(ord.offered_courier_name || ''),
            status: 'timeout',
            at: new Date(expired && offeredAtMs ? offeredAtMs + OFFER_TIMEOUT_MS : nowMs).toISOString(),
          });
          ord.dispatch_history = history;
          ord.offered_courier_id = null;
          ord.offered_courier_name = null;
          ord.offered_at = null;
          ord.offer_distance_km = null;
          orderChanged = true;
        }
      }

      // 2. If unassigned & not currently offered, pick nearest available courier
      if (ord.courier_id == null && ord.offered_courier_id == null && onlineCouriers.length > 0) {
        let rejected = Array.isArray(ord.rejected_by) ? (ord.rejected_by as string[]) : [];
        let candidates = onlineCouriers.filter((c) => !rejected.includes(String(c.id)));

        // If every online courier already timed out / skipped this round, start a fresh round from nearest
        if (candidates.length === 0) {
          rejected = [];
          ord.rejected_by = [];
          candidates = [...onlineCouriers];
        }

        const pickup = getPickupCoords(targetDb, ord);
        const sorted = candidates
          .map((c) => {
            const cLat = typeof c.lat === 'number' ? c.lat : 30.7865;
            const cLng = typeof c.lng === 'number' ? c.lng : 30.9982;
            const dist = haversineKm(pickup.lat, pickup.lng, cLat, cLng);
            return { courier: c, dist };
          })
          .sort((a, b) => a.dist - b.dist);

        const nearest = sorted[0];
        if (nearest) {
          const offeredAt = new Date(nowMs).toISOString();
          const distRounded = Number(nearest.dist.toFixed(2));
          ord.offered_courier_id = nearest.courier.id;
          ord.offered_courier_name = nearest.courier.name;
          ord.offered_at = offeredAt;
          ord.offer_distance_km = distRounded;
          ord.dispatch_attempts = Number(ord.dispatch_attempts || 0) + 1;
          const history = Array.isArray(ord.dispatch_history) ? [...(ord.dispatch_history as Row[])] : [];
          history.push({
            courier_id: nearest.courier.id,
            courier_name: nearest.courier.name,
            status: 'offered',
            at: offeredAt,
            distance_km: distRounded,
          });
          ord.dispatch_history = history;
          orderChanged = true;
        }
      }

      if (orderChanged) {
        anyChanged = true;
        if (emitEvents) {
          emitChange('orders', 'UPDATE', ord, prevSnapshot);
        }
      }
    }

    if (anyChanged && !emitEvents) {
      saveDb();
    }
    return anyChanged;
  };

  const markOrderDeliveredStats = (targetDb: PersistedDb, ord: Row) => {
    if (ord._stats_counted) return;
    ord._stats_counted = true;
    ord.delivered_at = nowIso();
    if (!ord.courier_id) return;

    const c = (targetDb.tables.couriers || []).find((x) => x.id === ord.courier_id);
    const fee = Number(ord.delivery_fee || 0);
    if (c) {
      const prevC = { ...c };
      c.orders_today = Number(c.orders_today || 0) + 1;
      c.earnings_today = Number(c.earnings_today || 0) + fee;
      emitChange('couriers', 'UPDATE', c, prevC);
    }

    const shifts = targetDb.tables.courier_shifts || [];
    const activeShift =
      shifts.find((s) => s.courier_id === ord.courier_id && s.is_open) ||
      [...shifts].reverse().find((s) => s.courier_id === ord.courier_id);
    if (activeShift) {
      const ids = Array.isArray(activeShift.order_ids) ? [...(activeShift.order_ids as string[])] : [];
      if (!ids.includes(String(ord.id))) {
        ids.push(String(ord.id));
        activeShift.order_ids = ids;
      }
      activeShift.orders_count = Number(activeShift.orders_count || 0) + 1;
      activeShift.earnings = Number(activeShift.earnings || 0) + fee;
    }
  };

  const getTableRows = (table: string): Row[] => {
    if (table === 'couriers_public') {
      return (db.tables.couriers || []).map(({ id, name, photo_url, vehicle, rating, is_available, lat, lng }) => ({
        id,
        name,
        photo_url,
        vehicle,
        rating,
        is_available,
        lat,
        lng,
      }));
    }
    return db.tables[table] || [];
  };

  class QueryBuilder {
    private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    private payload: unknown = null;
    private filters: Array<(row: Row) => boolean> = [];
    private orderCol: string | null = null;
    private orderAsc = true;
    private limitNum: number | null = null;
    private mode: 'many' | 'single' | 'maybeSingle' = 'many';

    constructor(private table: string) {}

    select(_cols = '*') {
      void _cols;
      if (this.op === 'select') this.op = 'select';
      return this;
    }

    insert(rows: Row | Row[]) {
      this.op = 'insert';
      this.payload = rows;
      return this;
    }

    update(patch: Row) {
      this.op = 'update';
      this.payload = patch;
      return this;
    }

    delete() {
      this.op = 'delete';
      return this;
    }

    eq(col: string, val: unknown) {
      this.filters.push((r) => r[col] === val);
      return this;
    }

    neq(col: string, val: unknown) {
      this.filters.push((r) => r[col] !== val);
      return this;
    }

    gt(col: string, val: unknown) {
      this.filters.push((r) => String(r[col] ?? '') > String(val ?? ''));
      return this;
    }

    in(col: string, vals: unknown[]) {
      this.filters.push((r) => vals.includes(r[col]));
      return this;
    }

    order(col: string, opts?: { ascending?: boolean }) {
      this.orderCol = col;
      this.orderAsc = opts?.ascending !== false;
      return this;
    }

    limit(n: number) {
      this.limitNum = n;
      return this;
    }

    single() {
      this.mode = 'single';
      return this;
    }

    maybeSingle() {
      this.mode = 'maybeSingle';
      return this;
    }

    private exec(): { data: unknown; error: null | { message: string } } {
      db = loadDb();
      const store = db.tables[this.table];

      if (this.op === 'insert') {
        const items = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[];
        const isCatalogTbl = ['products', 'restaurants', 'stores', 'pharmacies', 'ads', 'promos'].includes(this.table);
        const inserted = items.map((item) => {
          const ts = nowIso();
          const base: Row = {
            id: uuid(),
            created_at: ts,
            ...(isCatalogTbl ? { updated_at: ts, local_modified_at: ts } : {}),
            ...(this.table === 'users' ? { name: 'مستخدم الدولي', avatar_url: null, points: 0, blocked: false } : {}),
            ...(this.table === 'products' ? { is_available: true, description: '', category: 'عام' } : {}),
            ...(this.table === 'orders'
              ? {
                  status: 'pending',
                  items: [],
                  subtotal: 0,
                  delivery_fee: 0,
                  discount: 0,
                  total: 0,
                  courier_id: null,
                  courier_name: null,
                  offered_courier_id: null,
                  offered_courier_name: null,
                  offered_at: null,
                  rejected_by: [],
                  dispatch_attempts: 0,
                  dispatch_history: [],
                }
              : {}),
            ...(this.table === 'notifications' ? { is_read: false, body: '' } : {}),
            ...item,
          };
          unmarkDeletedId(this.table, base.id);
          if (store) {
            store.push(base);
          }
          return base;
        });

        if (this.table === 'orders') {
          if (!Array.isArray(db.tables.users)) db.tables.users = [];
          for (const ord of inserted) {
            const phone = String(ord.user_phone || '').trim();
            const uid = String(ord.user_id || '').trim();
            const resolvedUid = uid || (phone ? `phone_${phone}` : '');
            const name = String(ord.user_name || 'عميل الدولي').trim();
            if (resolvedUid) {
              const match = db.tables.users.find(
                (u) => u.uid === resolvedUid || u.id === resolvedUid
              );
              if (!match) {
                db.tables.users.push({
                  id: resolvedUid,
                  uid: resolvedUid,
                  name,
                  phone,
                  email: '',
                  points: 0,
                  blocked: false,
                  profileCompleted: Boolean(phone),
                  created_at: nowIso(),
                });
              } else {
                if (name && name !== 'عميل الدولي') match.name = name;
                if (phone && !match.phone) match.phone = phone;
              }
            }
          }
          runAutoDispatch(db, Date.now(), false);
        }
        for (const base of inserted) {
          emitChange(this.table, 'INSERT', base);
        }

        if (this.mode === 'single' || this.mode === 'maybeSingle') {
          return { data: inserted[0] ?? null, error: null };
        }
        return { data: inserted, error: null };
      }

      if (this.op === 'update') {
        const patch = this.payload as Row;
        const isCatalogTbl = ['products', 'restaurants', 'stores', 'pharmacies', 'ads', 'promos'].includes(this.table);
        const ts = nowIso();
        const matched: Row[] = [];
        if (store) {
          for (const row of store) {
            if (this.filters.every((f) => f(row))) {
              const prev = { ...row };
              Object.assign(row, patch, isCatalogTbl ? { updated_at: ts, local_modified_at: ts } : {});
              if (this.table === 'orders' && patch.status === 'delivered') {
                markOrderDeliveredStats(db, row);
              }
              matched.push(row);
              emitChange(this.table, 'UPDATE', row, prev);
            }
          }
        }
        if (this.mode === 'single' || this.mode === 'maybeSingle') {
          return { data: matched[0] ?? null, error: null };
        }
        return { data: matched, error: null };
      }

      if (this.op === 'delete') {
        if (store) {
          for (let i = store.length - 1; i >= 0; i--) {
            if (this.filters.every((f) => f(store[i]))) {
              const [removed] = store.splice(i, 1);
              markDeletedId(this.table, removed.id);
              emitChange(this.table, 'DELETE', removed, removed);
            }
          }
        }
        return { data: null, error: null };
      }

      if (this.table === 'orders') {
        runAutoDispatch(db, Date.now(), false);
      }

      let rows = [...getTableRows(this.table)].filter((r) => this.filters.every((f) => f(r)));
      if (this.orderCol) {
        const col = this.orderCol;
        const dir = this.orderAsc ? 1 : -1;
        rows.sort((a, b) => {
          const av = a[col];
          const bv = b[col];
          if (av === bv) return 0;
          if (av == null) return 1;
          if (bv == null) return -1;
          return av < bv ? -dir : dir;
        });
      }
      if (this.limitNum !== null) {
        rows = rows.slice(0, this.limitNum);
      }

      if (this.mode === 'single') {
        return { data: rows[0] ?? null, error: rows[0] ? null : { message: 'Row not found' } };
      }
      if (this.mode === 'maybeSingle') {
        return { data: rows[0] ?? null, error: null };
      }
      return { data: rows, error: null };
    }

    then<TResult1 = { data: unknown; error: null | { message: string } }, TResult2 = never>(
      onfulfilled?: ((value: { data: unknown; error: null | { message: string } }) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
    ): Promise<TResult1 | TResult2> {
      return Promise.resolve(this.exec()).then(onfulfilled, onrejected);
    }
  }

  const rpc = async (fn: string, params: Row = {}) => {
    db = loadDb();
    const couriers = db.tables.couriers;
    const shifts = db.tables.courier_shifts;
    const restaurants = db.tables.restaurants;
    const products = db.tables.products;
    const orders = db.tables.orders;
    const staffAccounts = db.staffAccounts;

    switch (fn) {
      case 'next_order_number':
        db.orderCounter += 1;
        saveDb();
        return { data: db.orderCounter, error: null };

      case 'staff_verify': {
        const acc = findStaffForLogin(staffAccounts, params.p_role, params.p_login);
        const inputHash = acc ? hashStaffPass(acc.id, String(params.p_password || '')) : '';
        if (!acc || acc.password_hash !== inputHash) {
          return { data: { ok: false, message: 'بيانات الدخول غير صحيحة' }, error: null };
        }
        if (!acc.is_active) {
          return { data: { ok: false, message: 'الحساب موقوف — تواصل مع الإدارة' }, error: null };
        }
        const sessionToken = issueStaffSession(db, acc.role, acc.login_name, acc.account_id);
        return {
          data: {
            ok: true,
            account_id: acc.account_id,
            login_name: acc.login_name,
            must_change_password: acc.must_change_password,
            session_token: sessionToken,
          },
          error: null,
        };
      }

      case 'staff_issue_external_session': {
        const role = params.p_role as 'courier' | 'restaurant' | 'admin';
        const login = String(params.p_login || '').trim();
        const providerUid = String(params.p_provider_uid || '').trim();
        if (!providerUid || providerUid.length < 6 || !login) {
          return { data: { ok: false, message: 'بيانات التحقق ناقصة' }, error: null };
        }
        if (role === 'admin') {
          if (!isAuthorizedAdmin(staffAccounts, login)) {
            return { data: { ok: false, message: 'هذا الحساب غير مصرح له بالإدارة' }, error: null };
          }
          const sessionToken = issueStaffSession(db, 'admin', login.toLowerCase(), null);
          return {
            data: { ok: true, account_id: null, login_name: login.toLowerCase(), session_token: sessionToken },
            error: null,
          };
        }
        let acc = findStaffForLogin(staffAccounts, role, login);
        if (!acc && params.p_account_id) {
          const reqId = String(params.p_account_id).trim();
          const digits = normalizeDigits(login);
          const matchedPool =
            role === 'courier'
              ? couriers.find((c) => String(c.id) === reqId || (digits.length >= 9 && normalizeDigits(String(c.phone || '')) === digits))
              : restaurants.find((r) => String(r.id) === reqId);
          if (matchedPool) {
            acc = {
              id: uuid(),
              role,
              login_name: login,
              password_hash: initialDigestFor(uuid()),
              account_id: String(matchedPool.id),
              must_change_password: false,
              is_active: true,
            };
            staffAccounts.push(acc);
            saveDb();
          }
        }
        if (!acc || !acc.is_active) {
          return { data: { ok: false, message: 'الحساب غير مسجل أو موقوف' }, error: null };
        }
        const sessionToken = issueStaffSession(db, acc.role, acc.login_name, acc.account_id);
        return {
          data: {
            ok: true,
            account_id: acc.account_id,
            login_name: acc.login_name,
            session_token: sessionToken,
          },
          error: null,
        };
      }

      case 'staff_validate_session': {
        const sess = validateStaffSession(
          db,
          params.p_session_token,
          params.p_role as 'courier' | 'restaurant' | 'admin' | undefined,
          params.p_login
        );
        return {
          data: sess ? { valid: true, role: sess.role, login: sess.login, account_id: sess.account_id } : { valid: false },
          error: null,
        };
      }

      case 'staff_change_password': {
        const sess = validateStaffSession(db, params.p_session_token);
        if (!sess) return { data: false, error: null };
        const acc = staffAccounts.find(
          (s) =>
            s.role === sess.role &&
            (s.login_name.toLowerCase() === String(sess.login || '').trim().toLowerCase() ||
              (s.role === 'courier' && normalizeDigits(s.login_name) === normalizeDigits(String(sess.login || ''))))
        );
        const oldHash = acc ? hashStaffPass(acc.id, String(params.p_old || '')) : '';
        if (!acc || acc.password_hash !== oldHash || String(params.p_new || '').length < 6) {
          return { data: false, error: null };
        }
        acc.password_hash = hashStaffPass(acc.id, String(params.p_new));
        acc.must_change_password = false;
        saveDb();
        return { data: true, error: null };
      }

      case 'staff_set_password': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const target = staffAccounts.find((s) => s.login_name === params.p_login);
        if (!target || String(params.p_new || '').length < 6) return { data: false, error: null };
        target.password_hash = hashStaffPass(target.id, String(params.p_new));
        target.must_change_password = false;
        saveDb();
        return { data: true, error: null };
      }

      case 'staff_create_account': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const role = params.p_role as 'courier' | 'restaurant';
        if ((role !== 'courier' && role !== 'restaurant') || String(params.p_password || '').length < 6) {
          return { data: false, error: null };
        }
        const existing = staffAccounts.find((s) => s.login_name === params.p_login);
        if (existing) {
          existing.password_hash = hashStaffPass(existing.id, String(params.p_password));
          existing.account_id = String(params.p_account_id);
          existing.is_active = true;
          existing.must_change_password = false;
        } else {
          const newId = uuid();
          staffAccounts.push({
            id: newId,
            role,
            login_name: String(params.p_login),
            password_hash: hashStaffPass(newId, String(params.p_password)),
            account_id: String(params.p_account_id),
            must_change_password: false,
            is_active: true,
          });
        }
        saveDb();
        return { data: true, error: null };
      }

      case 'staff_update_order_status': {
        const sess = validateStaffSession(db, params.p_session_token);
        if (!sess) return { data: false, error: { message: 'Unauthorized session' } };
        const ord = orders.find((o) => o.id === params.p_order_id);
        if (!ord) return { data: false, error: null };

        const curStatus = String(ord.status || 'pending');
        const nextStatus = String(params.p_status || '');
        const ALLOWED_STATUSES = [
          'pending',
          'accepted_for_delivery',
          'accepted',
          'preparing',
          'on_the_way_to_vendor',
          'picked_up',
          'on_the_way_to_customer',
          'courier_arrived',
          'delivered',
          'rejected',
          'cancelled',
        ];
        if (!ALLOWED_STATUSES.includes(nextStatus)) return { data: false, error: null };

        if (sess.role === 'courier') {
          if (!sess.account_id || ord.courier_id !== sess.account_id) {
            return { data: false, error: { message: 'Forbidden order access' } };
          }
          const COURIER_FORWARD: Record<string, string[]> = {
            accepted_for_delivery: ['on_the_way_to_vendor', 'picked_up'],
            accepted: ['on_the_way_to_vendor', 'picked_up'],
            preparing: ['on_the_way_to_vendor', 'picked_up'],
            on_the_way_to_vendor: ['picked_up'],
            picked_up: ['on_the_way_to_customer', 'courier_arrived', 'delivered'],
            on_the_way_to_customer: ['courier_arrived', 'delivered'],
            courier_arrived: ['delivered'],
          };
          const allowedNext = COURIER_FORWARD[curStatus] || [];
          if (!allowedNext.includes(nextStatus)) {
            return { data: false, error: { message: 'Invalid order state transition' } };
          }
        } else if (sess.role === 'restaurant') {
          if (!sess.account_id || ord.vendor_id !== sess.account_id) {
            return { data: false, error: { message: 'Forbidden vendor order access' } };
          }
          if (!['pending', 'accepted'].includes(curStatus) || !['accepted', 'preparing', 'rejected'].includes(nextStatus)) {
            return { data: false, error: { message: 'Invalid restaurant order transition' } };
          }
        }

        const photoRaw = typeof params.p_pickup_photo_url === 'string' ? params.p_pickup_photo_url.trim() : '';
        if (photoRaw && !isSafeMediaUrl(photoRaw)) {
          return { data: false, error: { message: 'Unsafe media URL' } };
        }

        const prev = { ...ord };
        ord.status = nextStatus;
        if (photoRaw) {
          ord.pickup_photo_url = photoRaw;
          ord.pickup_photo_at = nowIso();
        }
        if (nextStatus === 'delivered') {
          markOrderDeliveredStats(db, ord);
        }
        if (nextStatus === 'rejected' || nextStatus === 'cancelled') {
          ord.offered_courier_id = null;
          ord.offered_courier_name = null;
          ord.offered_at = null;
        }
        emitChange('orders', 'UPDATE', ord, prev);
        return { data: true, error: null };
      }

      case 'courier_read_self': {
        const sess = validateStaffSession(db, params.p_session_token, 'courier', params.p_login);
        if (!sess) return { data: null, error: null };
        const acc = findStaffForLogin(staffAccounts, 'courier', sess.login);
        const c = acc && acc.is_active ? couriers.find((x) => x.id === acc.account_id) || null : null;
        return { data: c, error: null };
      }

      case 'courier_read_shifts': {
        const sess = validateStaffSession(db, params.p_session_token, 'courier', params.p_login);
        if (!sess) return { data: [], error: null };
        const acc = findStaffForLogin(staffAccounts, 'courier', sess.login);
        const rows = acc && acc.account_id
          ? [...shifts].filter((s) => s.courier_id === acc.account_id).sort((a, b) => String(b.opened_at).localeCompare(String(a.opened_at)))
          : [];
        return { data: rows, error: null };
      }

      case 'courier_read_orders': {
        const sess = validateStaffSession(db, params.p_session_token, 'courier', params.p_login);
        if (!sess) return { data: [], error: null };
        runAutoDispatch(db, Date.now(), true);
        const acc = findStaffForLogin(staffAccounts, 'courier', sess.login);
        const rows = acc && acc.is_active
          ? [...orders].filter((o) => o.courier_id === acc.account_id).reverse().slice(0, 30)
          : [];
        return { data: rows, error: null };
      }

      case 'courier_toggle_availability': {
        const sess = validateStaffSession(db, params.p_session_token, 'courier', params.p_login);
        if (!sess) return { data: false, error: null };
        const acc = findStaffForLogin(staffAccounts, 'courier', sess.login);
        const c = acc && acc.is_active ? couriers.find((x) => x.id === acc.account_id) : null;
        if (!c) return { data: false, error: null };
        const prev = { ...c };
        c.is_available = !c.is_available;

        if (c.is_available) {
          const openShift = shifts.find((s) => s.courier_id === c.id && s.is_open);
          if (!openShift) {
            shifts.push({
              id: uuid(),
              courier_id: c.id,
              courier_name: String(c.name || ''),
              courier_phone: String(c.phone || ''),
              opened_at: nowIso(),
              closed_at: null,
              is_open: true,
              orders_count: 0,
              earnings: 0,
              order_ids: [],
            });
          }
        } else {
          for (const s of shifts) {
            if (s.courier_id === c.id && s.is_open) {
              s.is_open = false;
              s.closed_at = nowIso();
            }
          }
        }

        runAutoDispatch(db, Date.now(), true);
        emitChange('couriers', 'UPDATE', c, prev);
        return { data: true, error: null };
      }

      case 'courier_update_location': {
        const sess = validateStaffSession(db, params.p_session_token, 'courier', params.p_login);
        if (!sess) return { data: false, error: null };
        const acc = findStaffForLogin(staffAccounts, 'courier', sess.login);
        const c = acc && acc.is_active ? couriers.find((x) => x.id === acc.account_id) : null;
        const lat = Number(params.p_lat);
        const lng = Number(params.p_lng);
        if (!c || !Number.isFinite(lat) || !Number.isFinite(lng)) return { data: false, error: null };
        const prev = { ...c };
        c.lat = lat;
        c.lng = lng;
        emitChange('couriers', 'UPDATE', c, prev);
        return { data: true, error: null };
      }

      case 'order_offer_for_courier': {
        const sess = validateStaffSession(db, params.p_session_token, 'courier', params.p_login);
        if (!sess) return { data: [], error: null };
        const acc = findStaffForLogin(staffAccounts, 'courier', sess.login);
        const c = acc && acc.is_active ? couriers.find((x) => x.id === acc.account_id) : null;
        if (!c || !c.is_available || c.is_active === false) {
          runAutoDispatch(db, Date.now(), false);
          return { data: [], error: null };
        }
        const now = Date.now();
        runAutoDispatch(db, now, false);

        const offer = orders.find(
          (o) =>
            o.offered_courier_id === c.id &&
            o.courier_id == null &&
            typeof o.offered_at === 'string' &&
            now - Date.parse(o.offered_at) < OFFER_TIMEOUT_MS
        );
        if (!offer) return { data: [], error: null };

        const dist = getCourierDistanceKm(db, offer, c);
        return {
          data: [
            {
              ...offer,
              offer_distance_km: dist,
              offer_expires_at: new Date(Date.parse(String(offer.offered_at)) + OFFER_TIMEOUT_MS).toISOString(),
            },
          ],
          error: null,
        };
      }

      case 'courier_respond_offer': {
        const sess = validateStaffSession(db, params.p_session_token, 'courier', params.p_login);
        if (!sess) return { data: false, error: null };
        const acc = findStaffForLogin(staffAccounts, 'courier', sess.login);
        const c = acc && acc.is_active ? couriers.find((x) => x.id === acc.account_id) : null;
        const ord = orders.find((o) => o.id === params.p_order_id);
        if (!c || !ord || ord.offered_courier_id !== c.id) return { data: false, error: null };

        const prev = { ...ord };
        const history = Array.isArray(ord.dispatch_history) ? [...(ord.dispatch_history as Row[])] : [];

        if (params.p_accept) {
          ord.courier_id = c.id;
          ord.courier_name = c.name;
          ord.status = 'accepted_for_delivery';
          ord.offered_courier_id = null;
          ord.offered_courier_name = null;
          ord.offered_at = null;
          ord.offer_distance_km = null;
          history.push({
            courier_id: c.id,
            courier_name: c.name,
            status: 'accepted',
            at: nowIso(),
          });
          ord.dispatch_history = history;
          emitChange('orders', 'UPDATE', ord, prev);
          return { data: true, error: null };
        } else {
          const rejected = Array.isArray(ord.rejected_by) ? [...(ord.rejected_by as string[])] : [];
          if (!rejected.includes(String(c.id))) rejected.push(String(c.id));
          ord.rejected_by = rejected;
          ord.offered_courier_id = null;
          ord.offered_courier_name = null;
          ord.offered_at = null;
          ord.offer_distance_km = null;
          history.push({
            courier_id: c.id,
            courier_name: c.name,
            status: 'rejected',
            at: nowIso(),
          });
          ord.dispatch_history = history;
          // Immediately re-route to 2nd nearest courier!
          runAutoDispatch(db, Date.now(), false);
          emitChange('orders', 'UPDATE', ord, prev);
          return { data: true, error: null };
        }
      }

      case 'restaurant_read_self': {
        const sess = validateStaffSession(db, params.p_session_token, 'restaurant', params.p_login);
        if (!sess) return { data: [], error: null };
        const acc = findStaffForLogin(staffAccounts, 'restaurant', sess.login);
        const r = acc && acc.is_active ? restaurants.find((x) => x.id === acc.account_id) : null;
        return { data: r ? [{ id: r.id, name: r.name, category: r.category }] : [], error: null };
      }

      case 'restaurant_read_orders': {
        const sess = validateStaffSession(db, params.p_session_token, 'restaurant', params.p_login);
        if (!sess) return { data: [], error: null };
        runAutoDispatch(db, Date.now(), false);
        const acc = findStaffForLogin(staffAccounts, 'restaurant', sess.login);
        const rows = acc && acc.is_active ? [...orders].filter((o) => o.vendor_id === acc.account_id).reverse().slice(0, 50) : [];
        return { data: rows, error: null };
      }

      case 'restaurant_read_products': {
        const sess = validateStaffSession(db, params.p_session_token, 'restaurant', params.p_login);
        if (!sess) return { data: [], error: null };
        const acc = findStaffForLogin(staffAccounts, 'restaurant', sess.login);
        const rows = acc && acc.is_active ? products.filter((p) => p.vendor_id === acc.account_id) : [];
        return { data: rows, error: null };
      }

      case 'admin_tick_dispatch': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const changed = runAutoDispatch(db, Date.now(), false);
        return { data: changed, error: null };
      }

      case 'admin_read_all': {
        if (!verifyAdminCaller(db, params)) return { data: [], error: null };
        runAutoDispatch(db, Date.now(), false);
        return { data: [...orders].reverse().slice(0, 100), error: null };
      }

      case 'admin_read_couriers': {
        if (!verifyAdminCaller(db, params)) return { data: [], error: null };
        return { data: couriers, error: null };
      }

      case 'admin_read_courier_shifts': {
        if (!verifyAdminCaller(db, params)) return { data: [], error: null };
        const rows = [...shifts].sort((a, b) => String(b.opened_at).localeCompare(String(a.opened_at)));
        return { data: rows, error: null };
      }

      case 'admin_read_staff': {
        if (!verifyAdminCaller(db, params)) return { data: [], error: null };
        const rows = staffAccounts
          .filter((s) => s.role === 'courier' || s.role === 'restaurant')
          .map((s) => {
            const c = s.role === 'courier' ? couriers.find((x) => x.id === s.account_id) : null;
            const r = s.role === 'restaurant' ? restaurants.find((x) => x.id === s.account_id) : null;
            return {
              id: s.id,
              role: s.role,
              login_name: s.login_name,
              account_id: s.account_id,
              display_name: (c?.name || r?.name || s.login_name) as string,
              is_active: s.is_active,
              must_change_password: s.must_change_password,
            };
          });
        return { data: rows, error: null };
      }

      case 'admin_set_courier_active': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const active = Boolean(params.p_active);
        const c = couriers.find((x) => x.id === params.p_courier_id);
        if (c) {
          c.is_active = active;
          if (!active) {
            c.is_available = false;
            for (const sh of shifts) {
              if (sh.courier_id === c.id && sh.is_open) {
                sh.is_open = false;
                sh.closed_at = nowIso();
              }
            }
          }
        }
        const sa = staffAccounts.find((s) => s.role === 'courier' && s.account_id === params.p_courier_id);
        if (sa) sa.is_active = active;
        runAutoDispatch(db, Date.now(), false);
        saveDb();
        return { data: true, error: null };
      }

      case 'admin_toggle_staff_active': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const sa = staffAccounts.find((s) => s.id === params.p_staff_id);
        if (!sa) return { data: false, error: null };
        const active = Boolean(params.p_active);
        sa.is_active = active;
        if (sa.role === 'courier' && sa.account_id) {
          const c = couriers.find((x) => x.id === sa.account_id);
          if (c) {
            c.is_active = active;
            if (!active) {
              c.is_available = false;
              for (const sh of shifts) {
                if (sh.courier_id === c.id && sh.is_open) {
                  sh.is_open = false;
                  sh.closed_at = nowIso();
                }
              }
            }
          }
          runAutoDispatch(db, Date.now(), false);
        } else if (sa.role === 'restaurant' && sa.account_id) {
          const r = restaurants.find((x) => x.id === sa.account_id);
          if (r) r.is_open = active;
        }
        saveDb();
        return { data: true, error: null };
      }

      case 'admin_create_courier': {
        if (!verifyAdminCaller(db, params)) {
          return { data: { ok: false, message: 'غير مصرح' }, error: { message: 'Not authorized' } };
        }
        const name = String(params.p_name || '').trim();
        const phone = normalizeDigits(String(params.p_phone || ''));
        const vehicle = String(params.p_vehicle || '').trim() || 'موتوسيكل';
        const password = String(params.p_password || '');
        if (name.length < 2) {
          return { data: { ok: false, message: 'اكتب اسم المندوب (حرفين على الأقل)' }, error: { message: 'Invalid name' } };
        }
        if (!/^01[0-9]{9}$/.test(phone)) {
          return { data: { ok: false, message: 'اكتب رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01)' }, error: { message: 'Invalid phone' } };
        }
        if (password.length < 6) {
          return { data: { ok: false, message: 'كلمة السر لازم تكون 6 حروف على الأقل' }, error: { message: 'Invalid password' } };
        }
        const dupCourier = couriers.find((c) => normalizeDigits(String(c.phone || '')) === phone);
        const dupStaff = staffAccounts.find((s) => normalizeDigits(s.login_name) === phone || s.login_name === phone);
        if (dupCourier || dupStaff) {
          return { data: { ok: false, message: 'رقم الموبايل ده مسجل لمندوب بالفعل' }, error: { message: 'Duplicate phone' } };
        }

        const courId = uuid();
        const staffId = uuid();
        const newCourier: Row = {
          id: courId,
          name,
          phone,
          photo_url: logoCrestImg,
          vehicle,
          rating: 5.0,
          is_available: false,
          is_active: true,
          lat: typeof params.p_lat === 'number' ? params.p_lat : 30.7865,
          lng: typeof params.p_lng === 'number' ? params.p_lng : 30.9982,
          earnings_today: 0,
          orders_today: 0,
        };
        couriers.push(newCourier);
        staffAccounts.push({
          id: staffId,
          role: 'courier',
          login_name: phone,
          password_hash: hashStaffPass(staffId, password),
          account_id: courId,
          must_change_password: false,
          is_active: true,
        });
        emitChange('couriers', 'INSERT', newCourier);
        return { data: { ok: true, courier_id: courId, phone, name }, error: null };
      }

      case 'admin_create_restaurant': {
        if (!verifyAdminCaller(db, params)) {
          return { data: { ok: false, message: 'غير مصرح' }, error: { message: 'Not authorized' } };
        }
        const name = String(params.p_name || '').trim();
        const email = String(params.p_email || '').trim().toLowerCase();
        const password = String(params.p_password || '');
        if (!name || !email.includes('@') || password.length < 6) {
          return { data: { ok: false, message: 'اتأكد من الاسم وإيميل صحيح وكلمة سر 6 حروف على الأقل' }, error: { message: 'Invalid input' } };
        }
        if (staffAccounts.some((s) => s.login_name.trim().toLowerCase() === email)) {
          return { data: { ok: false, message: 'الإيميل ده مستخدم لحساب تاني بالفعل' }, error: { message: 'Duplicate email' } };
        }
        const restId = uuid();
        const staffId = uuid();
        const ts = nowIso();
        const newRest: Row = {
          id: restId,
          name,
          image_url: normalizeLegacyImageUrl(params.p_image_url, String(params.p_category || ''), pickLocalFoodImage(String(params.p_category || ''))),
          rating: 4.8,
          delivery_min: 20,
          delivery_max: 30,
          is_open: true,
          category: String(params.p_category || '').trim() || 'متنوع',
          address: String(params.p_address || '').trim() || 'طنطا',
          lat: typeof params.p_lat === 'number' ? params.p_lat : 30.7865,
          lng: typeof params.p_lng === 'number' ? params.p_lng : 30.9982,
          updated_at: ts,
          local_modified_at: ts,
        };
        restaurants.push(newRest);
        staffAccounts.push({
          id: staffId,
          role: 'restaurant',
          login_name: email,
          password_hash: hashStaffPass(staffId, password),
          account_id: restId,
          must_change_password: false,
          is_active: true,
        });
        emitChange('restaurants', 'INSERT', newRest);
        return { data: { ok: true, restaurant_id: restId, email, name }, error: null };
      }

      case 'admin_create_store': {
        if (!verifyAdminCaller(db, params)) {
          return { data: { ok: false, message: 'غير مصرح' }, error: { message: 'Not authorized' } };
        }
        const name = String(params.p_name || '').trim();
        if (name.length < 2) {
          return { data: { ok: false, message: 'اكتب اسم المتجر (حرفين على الأقل)' }, error: { message: 'Invalid name' } };
        }
        const storesTbl = db.tables.stores || (db.tables.stores = []);
        const storeId = uuid();
        const ts = nowIso();
        const storeType = String(params.p_store_type || '').trim() || 'سوبر ماركت';
        const newStore: Row = {
          id: storeId,
          name,
          image_url: normalizeLegacyImageUrl(params.p_image_url, storeType, marketFreshImg),
          rating: 4.7,
          delivery_min: 25,
          delivery_max: 35,
          is_open: true,
          store_type: storeType,
          address: String(params.p_address || '').trim() || 'طنطا',
          lat: typeof params.p_lat === 'number' ? params.p_lat : 30.7865,
          lng: typeof params.p_lng === 'number' ? params.p_lng : 30.9982,
          updated_at: ts,
          local_modified_at: ts,
        };
        storesTbl.push(newStore);
        emitChange('stores', 'INSERT', newStore);
        return { data: { ok: true, store: newStore }, error: null };
      }

      case 'admin_create_pharmacy': {
        if (!verifyAdminCaller(db, params)) {
          return { data: { ok: false, message: 'غير مصرح' }, error: { message: 'Not authorized' } };
        }
        const name = String(params.p_name || '').trim();
        if (name.length < 2) {
          return { data: { ok: false, message: 'اكتب اسم الصيدلية (حرفين على الأقل)' }, error: { message: 'Invalid name' } };
        }
        const phTbl = db.tables.pharmacies || (db.tables.pharmacies = []);
        const pharmId = uuid();
        const ts = nowIso();
        const newPharm: Row = {
          id: pharmId,
          name,
          image_url: normalizeLegacyImageUrl(params.p_image_url, name, pharmacyCareImg),
          rating: 4.8,
          delivery_min: 20,
          delivery_max: 30,
          is_open: true,
          address: String(params.p_address || '').trim() || 'طنطا',
          lat: typeof params.p_lat === 'number' ? params.p_lat : 30.7865,
          lng: typeof params.p_lng === 'number' ? params.p_lng : 30.9982,
          updated_at: ts,
          local_modified_at: ts,
        };
        phTbl.push(newPharm);
        emitChange('pharmacies', 'INSERT', newPharm);
        return { data: { ok: true, pharmacy: newPharm }, error: null };
      }

      case 'admin_delete_vendor': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const vendorType = String(params.p_vendor_type || 'restaurant') as 'restaurant' | 'store' | 'pharmacy';
        const vendorId = String(params.p_vendor_id || '').trim();
        if (!vendorId) return { data: false, error: null };
        const tblName = vendorType === 'restaurant' ? 'restaurants' : vendorType === 'store' ? 'stores' : 'pharmacies';
        const pool = db.tables[tblName] || [];
        const vIdx = pool.findIndex((v) => String(v.id) === vendorId);
        if (vIdx >= 0) {
          const [removedVendor] = pool.splice(vIdx, 1);
          markDeletedId(tblName, removedVendor.id);
          emitChange(tblName, 'DELETE', removedVendor, removedVendor);
        } else {
          markDeletedId(tblName, vendorId);
        }

        // Remove all products belonging to this vendor
        for (let i = products.length - 1; i >= 0; i--) {
          if (String(products[i].vendor_id) === vendorId) {
            const [removedProd] = products.splice(i, 1);
            markDeletedId('products', removedProd.id);
            emitChange('products', 'DELETE', removedProd, removedProd);
          }
        }

        // Remove all ads belonging to this vendor
        const adsTbl = db.tables.ads || [];
        for (let i = adsTbl.length - 1; i >= 0; i--) {
          if (String(adsTbl[i].vendor_id) === vendorId) {
            const [removedAd] = adsTbl.splice(i, 1);
            markDeletedId('ads', removedAd.id);
            emitChange('ads', 'DELETE', removedAd, removedAd);
          }
        }

        // Remove associated restaurant staff login accounts
        for (let i = staffAccounts.length - 1; i >= 0; i--) {
          if (staffAccounts[i].role === 'restaurant' && String(staffAccounts[i].account_id || '') === vendorId) {
            markDeletedId('staff', staffAccounts[i].id);
            staffAccounts.splice(i, 1);
          }
        }
        saveDb();
        return { data: true, error: null };
      }

      case 'admin_delete_product': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const prodId = String(params.p_id || '').trim();
        const idx = products.findIndex((p) => String(p.id) === prodId);
        if (idx >= 0) {
          const [removed] = products.splice(idx, 1);
          markDeletedId('products', removed.id);
          emitChange('products', 'DELETE', removed, removed);
        } else if (prodId) {
          markDeletedId('products', prodId);
          saveDb();
        }
        return { data: true, error: null };
      }

      case 'admin_save_product': {
        if (!verifyAdminCaller(db, params)) {
          return { data: { ok: false, message: 'غير مصرح' }, error: { message: 'Not authorized' } };
        }
        const id = String(params.p_id || '').trim();
        const vendorType = String(params.p_vendor_type || 'restaurant') as 'restaurant' | 'store' | 'pharmacy';
        const vendorId = String(params.p_vendor_id || '').trim();
        const name = String(params.p_name || '').trim();
        const price = Number(params.p_price ?? 0);
        const category = String(params.p_category || 'عام').trim() || 'عام';
        const description = String(params.p_description || '').trim();
        const rawImg = String(params.p_image_url || '').trim();
        const isAvailable = params.p_is_available === undefined ? true : Boolean(params.p_is_available);
        if (!vendorId || !name || !Number.isFinite(price) || price < 0) {
          return { data: { ok: false, message: 'بيانات الصنف غير مكتملة' }, error: null };
        }
        const ts = nowIso();
        if (id) {
          const existing = products.find((p) => String(p.id) === id);
          if (existing) {
            const prev = { ...existing };
            existing.name = name;
            existing.price = price;
            existing.category = category;
            existing.description = description;
            existing.is_available = isAvailable;
            if (rawImg && isSafeMediaUrl(rawImg)) existing.image_url = rawImg;
            existing.updated_at = ts;
            existing.local_modified_at = ts;
            unmarkDeletedId('products', existing.id);
            emitChange('products', 'UPDATE', existing, prev);
            return { data: { ok: true, product: existing }, error: null };
          }
        }
        const created: Row = {
          id: id || uuid(),
          vendor_type: vendorType,
          vendor_id: vendorId,
          name,
          description,
          price,
          image_url: rawImg && isSafeMediaUrl(rawImg) ? rawImg : pickLocalFoodImage(category),
          category,
          is_available: isAvailable,
          created_at: ts,
          updated_at: ts,
          local_modified_at: ts,
        };
        unmarkDeletedId('products', created.id);
        products.push(created);
        emitChange('products', 'INSERT', created);
        return { data: { ok: true, product: created }, error: null };
      }

      case 'admin_delete_courier': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const courierId = String(params.p_courier_id || '').trim();
        if (!courierId) return { data: false, error: null };
        const idx = couriers.findIndex((c) => String(c.id) === courierId);
        if (idx >= 0) {
          const [removed] = couriers.splice(idx, 1);
          markDeletedId('couriers', removed.id);
          emitChange('couriers', 'DELETE', removed, removed);
        } else {
          markDeletedId('couriers', courierId);
        }
        for (let i = staffAccounts.length - 1; i >= 0; i--) {
          if (staffAccounts[i].role === 'courier' && String(staffAccounts[i].account_id || '') === courierId) {
            markDeletedId('staff', staffAccounts[i].id);
            staffAccounts.splice(i, 1);
          }
        }
        for (const ord of orders) {
          if (String(ord.offered_courier_id || '') === courierId) {
            ord.offered_courier_id = null;
            ord.offered_courier_name = null;
            ord.offered_at = null;
          }
        }
        runAutoDispatch(db, Date.now(), false);
        saveDb();
        return { data: true, error: null };
      }

      case 'admin_delete_staff': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const staffId = String(params.p_staff_id || '').trim();
        const idx = staffAccounts.findIndex((s) => s.id === staffId && s.role !== 'admin');
        if (idx === -1) return { data: false, error: null };
        markDeletedId('staff', staffAccounts[idx].id);
        staffAccounts.splice(idx, 1);
        saveDb();
        return { data: true, error: null };
      }

      case 'admin_read_promos': {
        if (!verifyAdminCaller(db, params)) return { data: [], error: null };
        return { data: [...(db.tables.promos || [])], error: null };
      }

      case 'admin_save_promo': {
        if (!verifyAdminCaller(db, params)) return { data: { ok: false }, error: null };
        if (!Array.isArray(db.tables.promos)) db.tables.promos = [];
        const code = String(params.p_code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        const pct = Number(params.p_discount_percent ?? 0);
        if (!code || !Number.isFinite(pct) || pct <= 0 || pct > 90) {
          return { data: { ok: false, message: 'اكتب كود صحيح ونسبة خصم بين 1 و 90' }, error: null };
        }
        const existing = db.tables.promos.find((p) => String(p.code).toUpperCase() === code);
        const ts = nowIso();
        if (existing) {
          existing.discount_percent = pct;
          existing.is_active = params.p_is_active === undefined ? true : Boolean(params.p_is_active);
          existing.updated_at = ts;
          existing.local_modified_at = ts;
          emitChange('promos', 'UPDATE', existing);
          return { data: { ok: true, promo: existing }, error: null };
        }
        const created: Row = {
          id: code,
          code,
          discount_percent: pct,
          is_active: true,
          updated_at: ts,
          local_modified_at: ts,
        };
        db.tables.promos.push(created);
        emitChange('promos', 'INSERT', created);
        return { data: { ok: true, promo: created }, error: null };
      }

      case 'admin_delete_promo': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const idOrCode = String(params.p_id || '').trim().toUpperCase();
        const promosTbl = db.tables.promos || [];
        const idx = promosTbl.findIndex((p) => String(p.id).toUpperCase() === idOrCode || String(p.code).toUpperCase() === idOrCode);
        if (idx === -1) return { data: false, error: null };
        const [removed] = promosTbl.splice(idx, 1);
        markDeletedId('promos', removed.id);
        emitChange('promos', 'DELETE', removed, removed);
        return { data: true, error: null };
      }

      case 'admin_delete_order': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const orderId = String(params.p_order_id || '').trim();
        const idx = orders.findIndex((o) => String(o.id) === orderId);
        if (idx >= 0) {
          const [removed] = orders.splice(idx, 1);
          emitChange('orders', 'DELETE', removed, removed);
          return { data: true, error: null };
        }
        return { data: false, error: null };
      }

      case 'admin_read_restaurants': {
        if (!verifyAdminCaller(db, params)) return { data: [], error: null };
        const rows = restaurants.map((r) => {
          const restOrders = orders.filter((o) => o.vendor_id === r.id);
          const validOrders = restOrders.filter((o) => !['rejected', 'cancelled'].includes(String(o.status)));
          const deliveredOrders = restOrders.filter((o) => o.status === 'delivered');
          const staffRow = staffAccounts.find((s) => s.role === 'restaurant' && s.account_id === r.id);
          return {
            ...r,
            orders_count: restOrders.length,
            valid_orders_count: validOrders.length,
            delivered_count: deliveredOrders.length,
            revenue_total: validOrders.reduce((s, o) => s + Number(o.total || 0), 0),
            staff_id: staffRow?.id || null,
            login_email: staffRow?.login_name || null,
            staff_active: staffRow ? staffRow.is_active : Boolean(r.is_open),
          };
        });
        return { data: rows, error: null };
      }

      case 'admin_read_ads': {
        if (!verifyAdminCaller(db, params)) return { data: [], error: null };
        const ads = (db.tables.ads || (db.tables.ads = []));
        const sorted = [...ads].sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
        return { data: sorted, error: null };
      }

      case 'admin_save_ad': {
        if (!verifyAdminCaller(db, params)) {
          return { data: { ok: false, message: 'غير مصرح' }, error: { message: 'Not authorized' } };
        }
        if (!Array.isArray(db.tables.ads)) db.tables.ads = [];
        const ads = db.tables.ads;
        const vendorId = String(params.p_vendor_id || '').trim();
        const vendorType = String(params.p_vendor_type || 'restaurant') as 'restaurant' | 'store' | 'pharmacy';
        const imageUrl = String(params.p_image_url || '').trim();
        if (!vendorId || !imageUrl || !isSafeMediaUrl(imageUrl)) {
          return { data: { ok: false, message: 'اختر صورة صحيحة للإعلان والمطعم أو المتجر' }, error: { message: 'Invalid image or vendor' } };
        }
        const pool =
          vendorType === 'restaurant'
            ? restaurants
            : vendorType === 'store'
              ? (db.tables.stores || [])
              : (db.tables.pharmacies || []);
        const matchedVendor = pool.find((v) => v.id === vendorId);
        const vendorName = String(params.p_vendor_name || matchedVendor?.name || 'الدولي').trim();
        const title = String(params.p_title || '').trim() || vendorName;
        const subtitle = String(params.p_subtitle || '').trim();
        const isActive = params.p_is_active === undefined ? true : Boolean(params.p_is_active);
        const id = String(params.p_id || '').trim();

        if (id) {
          const existing = ads.find((a) => a.id === id);
          if (existing) {
            const prev = { ...existing };
            existing.title = title;
            existing.subtitle = subtitle;
            existing.image_url = imageUrl;
            existing.vendor_type = vendorType;
            existing.vendor_id = vendorId;
            existing.vendor_name = vendorName;
            existing.is_active = isActive;
            emitChange('ads', 'UPDATE', existing, prev);
            return { data: { ok: true, ad: existing }, error: null };
          }
        }

        const maxOrder = ads.reduce((m, a) => Math.max(m, Number(a.sort_order || 0)), 0);
        const created: Row = {
          id: uuid(),
          title,
          subtitle,
          image_url: imageUrl,
          vendor_type: vendorType,
          vendor_id: vendorId,
          vendor_name: vendorName,
          is_active: isActive,
          sort_order: maxOrder + 1,
          created_at: nowIso(),
        };
        ads.push(created);
        emitChange('ads', 'INSERT', created);
        return { data: { ok: true, ad: created }, error: null };
      }

      case 'admin_delete_ad': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const ads = db.tables.ads || [];
        const idx = ads.findIndex((a) => a.id === params.p_id);
        if (idx === -1) return { data: false, error: null };
        const [removed] = ads.splice(idx, 1);
        emitChange('ads', 'DELETE', removed, removed);
        return { data: true, error: null };
      }

      case 'admin_reorder_ad': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const ads = db.tables.ads || [];
        const sorted = [...ads].sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0));
        const idx = sorted.findIndex((a) => a.id === params.p_id);
        const dir = params.p_direction === 'up' ? -1 : 1;
        const swapIdx = idx + dir;
        if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) return { data: false, error: null };
        const cur = sorted[idx];
        const target = sorted[swapIdx];
        const tmp = cur.sort_order;
        cur.sort_order = target.sort_order;
        target.sort_order = tmp;
        emitChange('ads', 'UPDATE', cur);
        return { data: true, error: null };
      }

      case 'admin_read_courier_custodies': {
        if (!verifyAdminCaller(db, params)) return { data: [], error: null };
        const custodies = Array.isArray(db.tables.courier_custodies) ? db.tables.courier_custodies : [];
        const dateFilter = String(params.p_date || '').trim();
        const filtered = dateFilter ? custodies.filter((c) => String(c.date) === dateFilter) : custodies;
        return {
          data: [...filtered].sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''))),
          error: null,
        };
      }

      case 'admin_save_courier_custody': {
        const caller = verifyAdminCaller(db, params);
        if (!caller) {
          return { data: { ok: false, message: 'غير مصرح' }, error: { message: 'Not authorized' } };
        }
        if (!Array.isArray(db.tables.courier_custodies)) db.tables.courier_custodies = [];
        const custodies = db.tables.courier_custodies;
        const courierId = String(params.p_courier_id || '').trim();
        const date = String(params.p_date || '').trim();
        const amountNum = Number(params.p_amount ?? 0);
        const notes = String(params.p_notes || '').trim().slice(0, 300);
        const courierRow = couriers.find((c) => String(c.id) === courierId);
        if (!courierRow || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(amountNum) || amountNum < 0) {
          return { data: { ok: false, message: 'بيانات العهدة غير صحيحة' }, error: null };
        }
        const safeId = `${courierId.replace(/[^a-zA-Z0-9_-]/g, '_')}__${date}`;
        const existingIdx = custodies.findIndex(
          (item) => String(item.id) === safeId || (String(item.courier_id) === courierId && String(item.date) === date)
        );
        const entry: Row = {
          id: safeId,
          courier_id: courierId,
          courier_name: String(courierRow.name || 'مندوب'),
          courier_phone: String(courierRow.phone || ''),
          date,
          amount: Math.min(500000, Math.max(0, Number(amountNum.toFixed(2)))),
          notes,
          updated_at: nowIso(),
          updated_by: caller.login,
        };
        if (existingIdx >= 0) {
          const prev = { ...custodies[existingIdx] };
          custodies[existingIdx] = entry;
          emitChange('courier_custodies', 'UPDATE', entry, prev);
        } else {
          custodies.push(entry);
          emitChange('courier_custodies', 'INSERT', entry);
        }
        return { data: { ok: true, custody: entry }, error: null };
      }

      case 'admin_delete_courier_custody': {
        if (!verifyAdminCaller(db, params)) return { data: false, error: null };
        const custodies = db.tables.courier_custodies || [];
        const idx = custodies.findIndex((item) => String(item.id) === String(params.p_id || ''));
        if (idx === -1) return { data: false, error: null };
        const [removed] = custodies.splice(idx, 1);
        emitChange('courier_custodies', 'DELETE', removed, removed);
        return { data: true, error: null };
      }

      case 'courier_read_custodies': {
        const sess = validateStaffSession(db, params.p_session_token, 'courier', params.p_login);
        if (!sess) return { data: [], error: null };
        const acc = findStaffForLogin(staffAccounts, 'courier', sess.login);
        if (!acc || !acc.account_id) return { data: [], error: null };
        const custodies = Array.isArray(db.tables.courier_custodies) ? db.tables.courier_custodies : [];
        return {
          data: custodies
            .filter((item) => String(item.courier_id) === String(acc.account_id))
            .sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))),
          error: null,
        };
      }

      case 'upsert_customer_replica': {
        if (!Array.isArray(db.tables.users)) db.tables.users = [];
        const id = String(params.p_id || '').trim();
        const uid = String(params.p_uid || id).trim();
        const phone = normalizeDigits(String(params.p_phone || ''));
        const name = String(params.p_name || '').trim();
        const email = String(params.p_email || '').trim();
        if (!id && !uid) return { data: false, error: null };
        const existing = db.tables.users.find(
          (u) => (id && u.id === id) || (uid && (u.uid === uid || u.id === uid))
        );
        if (existing) {
          if (name && name !== 'عميل الدولي') existing.name = name;
          if (phone) existing.phone = phone;
          if (email) existing.email = email;
          if (typeof params.p_points === 'number') existing.points = params.p_points;
          if (params.p_blocked !== undefined) existing.blocked = Boolean(params.p_blocked);
          if (params.p_profile_completed !== undefined) {
            existing.profileCompleted = Boolean(params.p_profile_completed);
          }
        } else {
          db.tables.users.push({
            id: id || uid || uuid(),
            uid: uid || id,
            name: name || 'عميل الدولي',
            phone,
            email,
            points: typeof params.p_points === 'number' ? params.p_points : 0,
            blocked: Boolean(params.p_blocked),
            profileCompleted: Boolean(params.p_profile_completed),
            created_at: nowIso(),
          });
        }
        saveDb();
        return { data: true, error: null };
      }

      case 'admin_read_customers': {
        if (!verifyAdminCaller(db, params)) return { data: [], error: null };
        const userRows = Array.isArray(db.tables.users) ? db.tables.users : [];
        const byKey = new Map<string, Row>();
        const keyFor = (uidVal: unknown, phoneVal: unknown, fallbackId: unknown) => {
          const u = String(uidVal || fallbackId || '').trim();
          if (u) return `uid:${u}`;
          const digits = normalizeDigits(String(phoneVal || ''));
          if (digits.length >= 9) return `ph:${digits}`;
          return `id:${uuid()}`;
        };

        for (const u of userRows) {
          const k = keyFor(u.uid, u.phone, u.id);
          byKey.set(k, {
            id: String(u.id || u.uid || k),
            uid: typeof u.uid === 'string' ? u.uid : undefined,
            name: String(u.name || 'عميل الدولي'),
            phone: String(u.phone || ''),
            email: typeof u.email === 'string' ? u.email : '',
            points: Number(u.points || 0),
            blocked: Boolean(u.blocked),
            profileCompleted: Boolean(u.profileCompleted),
            orders_count: 0,
            total_spent: 0,
            last_order_at: null,
            created_at: String(u.created_at || nowIso()),
            source: 'local',
          });
        }

        for (const o of orders) {
          const k = keyFor(o.user_id, o.user_phone, o.id);
          const valid = !['rejected', 'cancelled'].includes(String(o.status));
          const cur = byKey.get(k) || {
            id: String(o.user_id || o.user_phone || k),
            uid: typeof o.user_id === 'string' ? o.user_id : undefined,
            name: String(o.user_name || 'عميل الدولي'),
            phone: String(o.user_phone || ''),
            email: '',
            points: 0,
            blocked: false,
            profileCompleted: true,
            orders_count: 0,
            total_spent: 0,
            last_order_at: null,
            created_at: String(o.created_at || nowIso()),
            source: 'orders',
          };
          if (o.user_name && (!cur.name || cur.name === 'عميل الدولي' || cur.name === 'مستخدم الدولي')) {
            cur.name = String(o.user_name);
          }
          if (o.user_phone && !cur.phone) {
            cur.phone = String(o.user_phone);
          }
          cur.orders_count = Number(cur.orders_count || 0) + 1;
          if (valid) {
            cur.total_spent = Number((Number(cur.total_spent || 0) + Number(o.total || 0)).toFixed(2));
          }
          const created = String(o.created_at || '');
          if (created && (!cur.last_order_at || created > String(cur.last_order_at))) {
            cur.last_order_at = created;
          }
          byKey.set(k, cur);
        }

        const list = Array.from(byKey.values()).sort((a, b) =>
          String(b.last_order_at || b.created_at || '').localeCompare(String(a.last_order_at || a.created_at || ''))
        );
        return { data: list, error: null };
      }

      case 'public_read_pricing': {
        return { data: normalizeDeliveryPricing(db.deliveryPricing), error: null };
      }

      case 'admin_save_pricing': {
        if (!verifyAdminCaller(db, params)) {
          return { data: { ok: false, message: 'غير مصرح' }, error: { message: 'Not authorized' } };
        }
        const next = normalizeDeliveryPricing({
          basePrice: Number(params.p_base_price),
          pricePerKm: Number(params.p_price_per_km),
          minFee: Number(params.p_min_fee),
          updatedAt: nowIso(),
        });
        db.deliveryPricing = next;
        saveDb();
        return { data: { ok: true, pricing: next }, error: null };
      }

      default:
        return { data: null, error: null };
    }
  };

  const client = {
    from: (table: string) => new QueryBuilder(table),
    rpc,
    channel: (name: string) => {
      const listeners: Listener[] = [];
      channelListeners.set(name, listeners);
      const ch = {
        on: (_type: string, opts: { event: string; table?: string; filter?: string }, cb: (payload: { new: Row; old: Row }) => void) => {
          listeners.push({ event: opts.event, table: opts.table, filter: opts.filter, cb });
          return ch;
        },
        subscribe: () => ch,
      };
      return ch;
    },
    removeChannel: (ch: unknown) => {
      for (const [k] of channelListeners.entries()) {
        if (ch && typeof ch === 'object') {
          channelListeners.delete(k);
          break;
        }
      }
    },
  };

  return client as unknown as SupabaseClient;
}

function isValidHttpUrl(value: string | undefined): value is string {
  if (!value) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function initSupabase(): SupabaseClient {
  if (isValidHttpUrl(supabaseUrl) && supabaseAnonKey?.trim()) {
    try {
      return createClient(supabaseUrl.trim(), supabaseAnonKey.trim(), {
        auth: { persistSession: false },
      });
    } catch (err) {
      console.warn('[El Dawly] Invalid Supabase config, falling back to local store:', err);
    }
  }
  return createMockSupabase();
}

export const supabase: SupabaseClient = initSupabase();

export function getLocalCatalogSyncMeta(table: 'restaurants' | 'stores' | 'pharmacies' | 'products' | 'ads'): {
  deletedIds: Set<string>;
  modifiedById: Map<string, { row: Record<string, unknown>; modifiedAtMs: number }>;
} {
  const deletedIds = new Set<string>();
  const modifiedById = new Map<string, { row: Record<string, unknown>; modifiedAtMs: number }>();
  if (typeof localStorage === 'undefined') return { deletedIds, modifiedById };
  try {
    const raw = localStorage.getItem('eldawly_local_db_v3');
    if (!raw) return { deletedIds, modifiedById };
    const parsed = JSON.parse(raw) as {
      deletedIds?: Record<string, string[]>;
      tables?: Record<string, Record<string, unknown>[]>;
    };
    const delList = parsed.deletedIds?.[table];
    if (Array.isArray(delList)) {
      for (const id of delList) deletedIds.add(String(id));
    }
    const rows = parsed.tables?.[table];
    if (Array.isArray(rows)) {
      for (const r of rows) {
        if (typeof r?.local_modified_at === 'string') {
          const ms = Date.parse(r.local_modified_at);
          if (!Number.isNaN(ms)) {
            modifiedById.set(String(r.id), { row: r, modifiedAtMs: ms });
          }
        }
      }
    }
  } catch {
    // ignore storage parse failure
  }
  return { deletedIds, modifiedById };
}
