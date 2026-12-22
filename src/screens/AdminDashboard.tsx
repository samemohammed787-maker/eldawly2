import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ShieldCheck,
  Loader2,
  Plus,
  Power,
  Lock,
  X,
  Bike,
  Store,
  LogOut,
  RefreshCw,
  MapPin,
  Trash2,
  Wallet,
  Clock,
  ClipboardList,
  Users,
  Timer,
  Search,
  Camera,
  FileSpreadsheet,
  Megaphone,
  ImagePlus,
  ChevronUp,
  ChevronDown,
  Pencil,
  UtensilsCrossed,
  Link2,
  Cloud,
  Calculator,
  UserCheck,
  Phone,
  Headphones,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  ADMIN_EMAIL,
  adminDeleteAdFromFirestore,
  adminDeleteCourierCustodyFromFirestore,
  adminDeleteCourierFromFirestore,
  adminDeleteOrderFromFirestore,
  adminDeletePharmacyFromFirestore,
  adminDeleteProductFromFirestore,
  adminDeletePromoFromFirestore,
  adminDeleteRestaurantFromFirestore,
  adminDeleteStoreFromFirestore,
  adminDeleteZoneFromFirestore,
  adminFetchAllOrders,
  adminFetchAllUsers,
  adminSaveAdToFirestore,
  adminSaveCourierCustodyToFirestore,
  adminSaveCourierToFirestore,
  adminSaveDeliveryPricingToFirestore,
  adminSavePharmacyToFirestore,
  adminSavePromoToFirestore,
  adminSaveRestaurantToFirestore,
  adminSaveStoreToFirestore,
  adminSaveZoneToFirestore,
  adminSyncAllToFirestore,
  adminUpdateCourierActiveInFirestore,
  adminUpdateRestaurantOpenInFirestore,
  auth,
  fetchFirestoreCatalogList,
  fetchFirestoreCourierCustodies,
  fetchFirestoreCourierShifts,
  fetchFirestoreDeliveryPricing,
  mapFirestoreAd,
  mapFirestorePharmacy,
  mapFirestoreProduct,
  mapFirestorePromo,
  mapFirestoreRestaurant,
  mapFirestoreStore,
  mapFirestoreZone,
  makeSafeId,
  saveProductToFirestore,
  signInWithGooglePopup,
  signOutFirebase,
  updateFirestoreOrderStatus,
} from '@/lib/firebase';
import { invalidateCatalogCache } from '@/lib/api';
import { pickLocalFoodImage } from '@/lib/assets';
import {
  cancelOrderAdminOnDispatchServer,
  connectDispatchSocket,
  deleteCourierFromDispatchServer,
  deleteOrderAdminOnDispatchServer,
  fetchAdminDispatchStateFromServer,
  setStaffPasswordOnDispatchServer,
  syncCourierToDispatchServer,
  syncRestaurantStaffToDispatchServer,
} from '@/lib/dispatch-api';
import {
  connectSupportSocket,
  fetchSupportTicketsFromServer,
  fetchTicketMessagesFromServer,
  markSupportTicketReadUnified,
  mergeMessages,
  mergeTickets,
  sendSupportMessageUnified,
  subscribeAdminSupportTickets,
  subscribeSupportMessagesInFirestore,
  updateSupportTicketStatusUnified,
} from '@/lib/support-api';
import { AdminSupportConsole } from '@/components/AdminSupportConsole';
import { getLocalCatalogSyncMeta, supabase } from '@/lib/supabase';
import { egp, isSafeMediaUrl, sanitizeTelHref } from '@/lib/utils';
import { STATUS_LABELS } from '@/lib/types';
import { useStaffAuth } from '@/lib/staff-auth';
import { StaffLogin, ForceChangePassword } from '@/screens/StaffLogin';
import {
  cleanAddressText,
  DeliveryZone,
  GeoPoint,
  getSavedDeliveryPricing,
  getSavedDeliveryZones,
  normalizeDeliveryPricing,
  saveDeliveryPricing,
  saveDeliveryZones,
  TANTA_CENTER,
} from '@/lib/geo';
import {
  exportCustomersExcel,
  exportDailyCourierExcel,
  type CustomerExcelRow,
  type DailyCourierExcelRow,
  type DailyCustodyExcelRow,
  type DailyShiftExcelRow,
} from '@/lib/excel';
import { compressImageFile } from '@/lib/image-utils';
import { CircleDrawingMapPicker } from '@/components/Maps';
import type {
  Order,
  Courier,
  CourierCustody,
  CourierShift,
  CustomerRecord,
  AppAd,
  DeliveryPricingSettings,
  VendorType,
  Pharmacy,
  Product,
  Promo,
  Restaurant,
  Store as StoreType,
  SupportMessage,
  SupportTicket,
  SupportTicketStatus,
} from '@/lib/types';

interface StaffRow {
  id: string;
  role: 'courier' | 'restaurant';
  login_name: string;
  account_id: string | null;
  display_name: string;
  is_active: boolean;
  must_change_password: boolean;
}

interface AdminRestaurantRow {
  id: string;
  name: string;
  category: string;
  address?: string;
  image_url?: string;
  is_open?: boolean;
  orders_count: number;
  valid_orders_count: number;
  delivered_count: number;
  revenue_total: number;
  staff_id: string | null;
  login_email: string | null;
  staff_active: boolean;
}

interface VendorOption {
  key: string;
  vendor_type: VendorType;
  vendor_id: string;
  name: string;
  image_url?: string;
}

type AdminTab = 'finance' | 'shifts' | 'orders' | 'support' | 'customers' | 'restaurants' | 'ads' | 'accounts' | 'zones';

const RESTAURANT_CATEGORIES = [
  'برجر',
  'بيتزا',
  'مشويات',
  'شاورما',
  'فراخ',
  'كشري',
  'فول وطعمية',
  'أسماك',
  'حلويات',
  'عصائر',
  'متنوع',
];

const VEHICLES = ['موتوسيكل', 'دراجة'];

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ar-EG', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTimeOnly(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('ar-EG', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDuration(openedIso: string, closedIso: string | null, nowMs: number): string {
  const start = Date.parse(openedIso);
  const end = closedIso ? Date.parse(closedIso) : nowMs;
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return '—';
  const totalMins = Math.floor((end - start) / 60_000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours === 0) return `${mins} دقيقة`;
  return `${hours} س ${mins} د`;
}

function formatHoursAsHrMin(hoursDecimal: number): string {
  const totalMins = Math.max(0, Math.round(hoursDecimal * 60));
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  if (h === 0) return `${m} د`;
  if (m === 0) return `${h} س`;
  return `${h} س ${m} د`;
}

function toLocalDateInputValue(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getDayBoundsMs(dateStr: string): { dayStart: number; dayEnd: number } {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    const n = new Date();
    const s = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
    return { dayStart: s, dayEnd: s + 86_400_000 };
  }
  const s = new Date(parts[0], parts[1] - 1, parts[2]).getTime();
  return { dayStart: s, dayEnd: s + 86_400_000 };
}

function isSameLocalDay(iso: string, nowMs: number): boolean {
  const d = new Date(iso);
  const n = new Date(nowMs);
  return (
    d.getFullYear() === n.getFullYear() &&
    d.getMonth() === n.getMonth() &&
    d.getDate() === n.getDate()
  );
}

export function AdminDashboard() {
  const { session, mustChangePassword, issueExternalSession, signOut } = useStaffAuth();
  const [fbAdminEmail, setFbAdminEmail] = useState<string | null>(() =>
    auth.currentUser?.emailVerified && auth.currentUser.email?.toLowerCase() === ADMIN_EMAIL
      ? auth.currentUser.email
      : null
  );

  const [tab, setTab] = useState<AdminTab>('finance');
  const [orders, setOrders] = useState<Order[]>([]);
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [shifts, setShifts] = useState<CourierShift[]>([]);
  const [custodies, setCustodies] = useState<CourierCustody[]>([]);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [restaurants, setRestaurants] = useState<AdminRestaurantRow[]>([]);
  const [storesList, setStoresList] = useState<StoreType[]>([]);
  const [pharmaciesList, setPharmaciesList] = useState<Pharmacy[]>([]);
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [promos, setPromos] = useState<Promo[]>([]);
  const [ads, setAds] = useState<AppAd[]>([]);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Accounts, Restaurants, Stores, Pharmacies creation forms
  const [creating, setCreating] = useState<null | 'courier' | 'restaurant' | 'store' | 'pharmacy'>(null);
  const [newCourierName, setNewCourierName] = useState('');
  const [newCourierPhone, setNewCourierPhone] = useState('');
  const [newCourierVehicle, setNewCourierVehicle] = useState('موتوسيكل');
  const [newRestName, setNewRestName] = useState('');
  const [newRestCategory, setNewRestCategory] = useState('برجر');
  const [newRestAddress, setNewRestAddress] = useState('');
  const [newRestImage, setNewRestImage] = useState('');
  const [newStoreName, setNewStoreName] = useState('');
  const [newStoreType, setNewStoreType] = useState('سوبر ماركت');
  const [newStoreAddress, setNewStoreAddress] = useState('');
  const [newStoreImage, setNewStoreImage] = useState('');
  const [newPharmName, setNewPharmName] = useState('');
  const [newPharmAddress, setNewPharmAddress] = useState('');
  const [newPharmImage, setNewPharmImage] = useState('');
  const [restUploading, setRestUploading] = useState(false);
  const [restSearch, setRestSearch] = useState('');
  const [newLogin, setNewLogin] = useState('');
  const [newPass, setNewPass] = useState('');
  const [msg, setMsg] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);

  // Admin Menu/Products modal & confirmation modal
  const [menuVendorTarget, setMenuVendorTarget] = useState<{
    vendorType: VendorType;
    vendorId: string;
    vendorName: string;
    defaultCategory?: string;
  } | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<
    | { kind: 'vendor'; vendorType: VendorType; id: string; name: string; loginEmail?: string | null }
    | { kind: 'product'; product: Product }
    | { kind: 'courier'; courier: Courier }
    | { kind: 'staff'; staffRow: StaffRow }
    | { kind: 'order'; order: Order }
    | { kind: 'promo'; promo: Promo }
    | null
  >(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoDiscountInput, setPromoDiscountInput] = useState('15');

  // Ads management form
  const [adFormOpen, setAdFormOpen] = useState(false);
  const [editingAdId, setEditingAdId] = useState<string | null>(null);
  const [adTitle, setAdTitle] = useState('');
  const [adSubtitle, setAdSubtitle] = useState('');
  const [adImageUrl, setAdImageUrl] = useState('');
  const [adVendorKey, setAdVendorKey] = useState('');
  const [adUploading, setAdUploading] = useState(false);

  const [passwordTarget, setPasswordTarget] = useState<StaffRow | null>(null);
  const [passwordDraft, setPasswordDraft] = useState('');
  const [passwordErr, setPasswordErr] = useState<string | null>(null);

  // Filters & Excel report date
  const [orderFilter, setOrderFilter] = useState<'all' | 'live' | 'done'>('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [shiftCourierFilter, setShiftCourierFilter] = useState<string>('all');
  const [shiftPeriodFilter, setShiftPeriodFilter] = useState<'all' | 'today'>('all');
  const [reportDate, setReportDate] = useState<string>(() => toLocalDateInputValue(Date.now()));
  const [photoPreviewOrder, setPhotoPreviewOrder] = useState<Order | null>(null);

  // Daily courier custody form
  const [custodyCourierId, setCustodyCourierId] = useState<string>('');
  const [custodyAmount, setCustodyAmount] = useState<string>('');
  const [custodyNotes, setCustodyNotes] = useState<string>('');
  const [custodySaving, setCustodySaving] = useState(false);

  // Delivery zones & distance pricing
  const [zones, setZones] = useState<DeliveryZone[]>(getSavedDeliveryZones);
  const [isDrawingZone, setIsDrawingZone] = useState(false);
  const [newZoneCenter, setNewZoneCenter] = useState<GeoPoint>(TANTA_CENTER);
  const [newZoneRadius, setNewZoneRadius] = useState<number>(3.5);
  const [newZoneName, setNewZoneName] = useState<string>('');
  const [pricingDraft, setPricingDraft] = useState<DeliveryPricingSettings>(() => getSavedDeliveryPricing());
  const [savedPricing, setSavedPricing] = useState<DeliveryPricingSettings>(() => getSavedDeliveryPricing());
  const [pricingSaving, setPricingSaving] = useState(false);

  const [cloudSyncing, setCloudSyncing] = useState(false);

  // Complaints & Live Chat state
  const [fbSupportTickets, setFbSupportTickets] = useState<SupportTicket[]>([]);
  const [serverSupportTickets, setServerSupportTickets] = useState<SupportTicket[]>([]);
  const [optimisticSupportTickets, setOptimisticSupportTickets] = useState<SupportTicket[]>([]);
  const [selectedSupportTicketId, setSelectedSupportTicketId] = useState<string | null>(null);
  const [fbSupportMessages, setFbSupportMessages] = useState<SupportMessage[]>([]);
  const [serverSupportMessages, setServerSupportMessages] = useState<SupportMessage[]>([]);
  const [optimisticSupportMessages, setOptimisticSupportMessages] = useState<SupportMessage[]>([]);
  const selectedSupportIdRef = useRef<string | null>(null);
  selectedSupportIdRef.current = selectedSupportTicketId;

  const supportTickets = useMemo(
    () => mergeTickets([optimisticSupportTickets, serverSupportTickets, fbSupportTickets]),
    [optimisticSupportTickets, serverSupportTickets, fbSupportTickets]
  );

  const activeSupportMessages = useMemo(
    () => mergeMessages([optimisticSupportMessages, serverSupportMessages, fbSupportMessages]),
    [optimisticSupportMessages, serverSupportMessages, fbSupportMessages]
  );

  const adminSupportUnreadCount = useMemo(
    () => supportTickets.reduce((sum, t) => sum + (t.adminUnreadCount || 0), 0),
    [supportTickets]
  );

  const loadInFlightRef = useRef<Promise<void> | null>(null);
  const loadDebounceRef = useRef<number | null>(null);
  const ordersSliceInFlightRef = useRef(false);

  const toggleZoneActive = (id: string) => {
    const next = zones.map((z) => (z.id === id ? { ...z, isActive: !z.isActive } : z));
    setZones(next);
    saveDeliveryZones(next);
    const updated = next.find((z) => z.id === id);
    if (fbAdminEmail && updated) {
      void adminSaveZoneToFirestore(updated).catch(() => {});
    }
  };

  const deleteZone = (id: string) => {
    const next = zones.filter((z) => z.id !== id);
    setZones(next);
    saveDeliveryZones(next);
    if (fbAdminEmail) {
      void adminDeleteZoneFromFirestore(id).catch(() => {});
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      if (u?.emailVerified && u.email?.toLowerCase() === ADMIN_EMAIL) {
        setFbAdminEmail(u.email);
      } else {
        setFbAdminEmail(null);
      }
    });
    return unsub;
  }, []);

  const adminToken = session?.role === 'admin' ? session.sessionToken : undefined;
  const adminServerToken =
    session?.role === 'admin'
      ? session.serverToken || (session.sessionToken?.startsWith('s1.') ? session.sessionToken : undefined)
      : undefined;
  const hasStaffAdmin = Boolean(session && session.role === 'admin' && !mustChangePassword && (adminToken || adminServerToken));
  const isAdminReady = hasStaffAdmin || Boolean(fbAdminEmail);
  const adminLoginName = session?.login || fbAdminEmail || ADMIN_EMAIL;

  useEffect(() => {
    if (!fbAdminEmail) return;
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    if (session?.role === 'admin' && session.sessionToken && session.serverToken) return;
    void issueExternalSession({ role: 'admin', login: fbAdminEmail, accountId: null }, uid).catch(() => {});
  }, [fbAdminEmail, session?.role, session?.sessionToken, session?.serverToken, issueExternalSession]);

  const runFullLoad = useCallback(async () => {
    if (!isAdminReady) return;
    const localAdminTok = adminToken && !adminToken.startsWith('s1.') ? adminToken : undefined;
    const rpcTokenParams = { p_session_token: localAdminTok, p_admin_login: adminLoginName };
    const [
      o,
      c,
      sh,
      custRes,
      s,
      restRes,
      adsRes,
      stRes,
      phRes,
      prodsRes,
      promosRes,
      localCustRes,
      fbOrders,
      fbShifts,
      fbCustodies,
      fbZones,
      fbAds,
      fbRestaurants,
      fbStores,
      fbPharmacies,
      fbProducts,
      fbPromos,
      fbPricing,
      rpcPricing,
      fbUsers,
      srvState,
    ] = await Promise.all([
      localAdminTok ? supabase.rpc('admin_read_all', rpcTokenParams) : Promise.resolve({ data: [] }),
      localAdminTok ? supabase.rpc('admin_read_couriers', rpcTokenParams) : Promise.resolve({ data: [] }),
      localAdminTok ? supabase.rpc('admin_read_courier_shifts', rpcTokenParams) : Promise.resolve({ data: [] }),
      localAdminTok ? supabase.rpc('admin_read_courier_custodies', rpcTokenParams) : Promise.resolve({ data: [] }),
      localAdminTok ? supabase.rpc('admin_read_staff', rpcTokenParams) : Promise.resolve({ data: [] }),
      localAdminTok ? supabase.rpc('admin_read_restaurants', rpcTokenParams) : Promise.resolve({ data: [] }),
      localAdminTok ? supabase.rpc('admin_read_ads', rpcTokenParams) : Promise.resolve({ data: [] }),
      supabase.from('stores').select('*'),
      supabase.from('pharmacies').select('*'),
      supabase.from('products').select('*'),
      localAdminTok ? supabase.rpc('admin_read_promos', rpcTokenParams) : Promise.resolve({ data: [] }),
      localAdminTok ? supabase.rpc('admin_read_customers', rpcTokenParams) : Promise.resolve({ data: [] }),
      fbAdminEmail ? adminFetchAllOrders().catch(() => [] as Order[]) : Promise.resolve([] as Order[]),
      fbAdminEmail ? fetchFirestoreCourierShifts().catch(() => [] as CourierShift[]) : Promise.resolve([] as CourierShift[]),
      fbAdminEmail ? fetchFirestoreCourierCustodies().catch(() => [] as CourierCustody[]) : Promise.resolve([] as CourierCustody[]),
      fetchFirestoreCatalogList('zones', mapFirestoreZone).catch(() => [] as DeliveryZone[]),
      fetchFirestoreCatalogList('ads', mapFirestoreAd).catch(() => [] as AppAd[]),
      fetchFirestoreCatalogList('restaurants', mapFirestoreRestaurant).catch(() => [] as Restaurant[]),
      fetchFirestoreCatalogList('stores', mapFirestoreStore).catch(() => [] as StoreType[]),
      fetchFirestoreCatalogList('pharmacies', mapFirestorePharmacy).catch(() => [] as Pharmacy[]),
      fetchFirestoreCatalogList('products', mapFirestoreProduct).catch(() => [] as Product[]),
      fetchFirestoreCatalogList('promos', mapFirestorePromo).catch(() => [] as Promo[]),
      fetchFirestoreDeliveryPricing().catch(() => null),
      supabase.rpc('public_read_pricing'),
      fbAdminEmail ? adminFetchAllUsers().catch(() => [] as CustomerRecord[]) : Promise.resolve([] as CustomerRecord[]),
      fetchAdminDispatchStateFromServer(adminServerToken),
    ]);

    const mergedMap = new Map<string, Order>();
    for (const ord of fbOrders) mergedMap.set(ord.id, ord);
    for (const ord of (o.data as Order[]) || []) mergedMap.set(ord.id, ord);
    for (const ord of srvState?.orders || []) mergedMap.set(ord.id, ord);

    const merged = Array.from(mergedMap.values()).sort((a, b) =>
      b.created_at > a.created_at ? 1 : -1
    );
    setOrders(merged);
    const courierMap = new Map<string, Courier>();
    for (const cr of (c.data as Courier[]) || []) courierMap.set(cr.id, cr);
    for (const cr of srvState?.couriers || []) {
      const existing = courierMap.get(cr.id);
      courierMap.set(cr.id, existing ? { ...existing, ...cr } : cr);
    }
    const courierRowsData = Array.from(courierMap.values());
    setCouriers(courierRowsData);
    setCustodyCourierId((prev) => prev || courierRowsData[0]?.id || '');

    const shiftMap = new Map<string, CourierShift>();
    for (const row of fbShifts) shiftMap.set(row.id, row);
    for (const row of (sh.data as CourierShift[]) || []) shiftMap.set(row.id, row);
    setShifts(
      Array.from(shiftMap.values()).sort((a, b) => (b.opened_at > a.opened_at ? 1 : -1))
    );

    const custodyMap = new Map<string, CourierCustody>();
    for (const row of fbCustodies) custodyMap.set(`${row.courier_id}__${row.date}`, row);
    for (const row of (custRes.data as CourierCustody[]) || []) custodyMap.set(`${row.courier_id}__${row.date}`, row);
    setCustodies(
      Array.from(custodyMap.values()).sort((a, b) => (b.updated_at > a.updated_at ? 1 : -1))
    );

    const staffList = ((s.data as StaffRow[]) || []).map((r) => ({
      ...r,
      role: r.role as 'courier' | 'restaurant',
    }));
    setStaff(staffList);

    // Merge local + Firestore restaurants respecting deletedIds & fresh local edits
    const restMeta = getLocalCatalogSyncMeta('restaurants');
    const localRests = (restRes.data as AdminRestaurantRow[]) || [];
    const restById = new Map<string, AdminRestaurantRow>();
    for (const fr of fbRestaurants) {
      if (restMeta.deletedIds.has(fr.id)) continue;
      const stMatch = staffList.find((x) => x.role === 'restaurant' && x.account_id === fr.id);
      restById.set(fr.id, {
        id: fr.id,
        name: fr.name,
        category: fr.category,
        address: fr.address,
        image_url: fr.image_url,
        is_open: fr.is_open,
        orders_count: 0,
        valid_orders_count: 0,
        delivered_count: 0,
        revenue_total: 0,
        staff_id: stMatch?.id || null,
        login_email: stMatch?.login_name || null,
        staff_active: stMatch ? stMatch.is_active : fr.is_open,
      });
    }
    for (const lr of localRests) {
      if (restMeta.deletedIds.has(lr.id)) continue;
      restById.set(lr.id, lr);
    }
    setRestaurants(Array.from(restById.values()));

    // Merge ads respecting deletedIds
    const adsMeta = getLocalCatalogSyncMeta('ads');
    const localAds = (adsRes.data as AppAd[]) || [];
    const adMap = new Map<string, AppAd>();
    for (const a of fbAds) {
      if (!adsMeta.deletedIds.has(a.id)) adMap.set(a.id, a);
    }
    for (const a of localAds) {
      if (!adsMeta.deletedIds.has(a.id)) adMap.set(a.id, a);
    }
    setAds(Array.from(adMap.values()).sort((a, b) => a.sort_order - b.sort_order));

    if (fbZones.length > 0) {
      setZones(fbZones);
      saveDeliveryZones(fbZones);
    }

    const latestPricing =
      fbPricing ||
      (rpcPricing.data ? normalizeDeliveryPricing(rpcPricing.data as Partial<DeliveryPricingSettings>) : null);
    if (latestPricing) {
      saveDeliveryPricing(latestPricing);
      setSavedPricing(latestPricing);
      setPricingDraft((cur) => (pricingSaving ? cur : latestPricing));
    }

    // Merge customers from Firestore /users + Supabase users + live merged orders
    const custMap = new Map<string, CustomerRecord>();
    const custKey = (uidVal?: string, phoneVal?: string, idVal?: string) => {
      const u = (uidVal || idVal || '').trim();
      if (u) return `uid:${u}`;
      const digits = (phoneVal || '').replace(/\D/g, '');
      if (digits.length >= 9) return `ph:${digits}`;
      return '';
    };
    const absorbCustomer = (rec: CustomerRecord) => {
      const k = custKey(rec.uid, rec.phone, rec.id);
      if (!k) return;
      const cur = custMap.get(k);
      if (!cur) {
        custMap.set(k, { ...rec, orders_count: 0, total_spent: 0, last_order_at: null });
      } else {
        if (rec.name && rec.name !== 'عميل الدولي' && rec.name !== 'مستخدم الدولي') cur.name = rec.name;
        if (rec.phone && !cur.phone) cur.phone = rec.phone;
        if (rec.email && !cur.email) cur.email = rec.email;
        cur.points = Math.max(cur.points || 0, rec.points || 0);
        if (rec.created_at && (!cur.created_at || rec.created_at < cur.created_at)) cur.created_at = rec.created_at;
      }
    };
    for (const row of (localCustRes.data as CustomerRecord[]) || []) absorbCustomer(row);
    for (const row of fbUsers) absorbCustomer(row);
    for (const ord of merged) {
      const k = custKey(ord.user_id, ord.user_phone, ord.id);
      if (!k) continue;
      const valid = !['rejected', 'cancelled'].includes(ord.status);
      const existing = custMap.get(k) || {
        id: ord.user_id || ord.user_phone || k,
        uid: ord.user_id,
        name: ord.user_name || 'عميل الدولي',
        phone: ord.user_phone || '',
        email: '',
        points: 0,
        blocked: false,
        profileCompleted: Boolean(ord.user_phone),
        orders_count: 0,
        total_spent: 0,
        last_order_at: null,
        created_at: ord.created_at,
        source: 'orders',
      };
      if (ord.user_name && (!existing.name || existing.name === 'عميل الدولي' || existing.name === 'مستخدم الدولي')) {
        existing.name = ord.user_name;
      }
      if (ord.user_phone && !existing.phone) existing.phone = ord.user_phone;
      existing.orders_count += 1;
      if (valid) existing.total_spent = Number((existing.total_spent + Number(ord.total || 0)).toFixed(2));
      if (!existing.last_order_at || ord.created_at > existing.last_order_at) {
        existing.last_order_at = ord.created_at;
      }
      custMap.set(k, existing);
    }
    setCustomers(
      Array.from(custMap.values()).sort((a, b) =>
        (b.last_order_at || b.created_at || '').localeCompare(a.last_order_at || a.created_at || '')
      )
    );

    // Merge stores, pharmacies, products & promos
    const stMeta = getLocalCatalogSyncMeta('stores');
    const storeMap = new Map<string, StoreType>();
    for (const sItem of fbStores) {
      if (!stMeta.deletedIds.has(sItem.id)) storeMap.set(sItem.id, sItem);
    }
    for (const sItem of (stRes.data as StoreType[]) || []) {
      if (!stMeta.deletedIds.has(sItem.id)) storeMap.set(sItem.id, sItem);
    }
    setStoresList(Array.from(storeMap.values()));

    const phMeta = getLocalCatalogSyncMeta('pharmacies');
    const phMap = new Map<string, Pharmacy>();
    for (const pItem of fbPharmacies) {
      if (!phMeta.deletedIds.has(pItem.id)) phMap.set(pItem.id, pItem);
    }
    for (const pItem of (phRes.data as Pharmacy[]) || []) {
      if (!phMeta.deletedIds.has(pItem.id)) phMap.set(pItem.id, pItem);
    }
    setPharmaciesList(Array.from(phMap.values()));

    const prodMeta = getLocalCatalogSyncMeta('products');
    const prodMap = new Map<string, Product>();
    for (const prod of fbProducts) {
      if (!prodMeta.deletedIds.has(prod.id)) prodMap.set(prod.id, prod);
    }
    for (const prod of (prodsRes.data as Product[]) || []) {
      if (prodMeta.deletedIds.has(prod.id)) continue;
      const mod = prodMeta.modifiedById.get(prod.id);
      const existingCloud = prodMap.get(prod.id);
      const cloudMs = existingCloud?.updated_at ? Date.parse(existingCloud.updated_at) : 0;
      if (!existingCloud || (mod && (Number.isNaN(cloudMs) || mod.modifiedAtMs >= cloudMs))) {
        prodMap.set(prod.id, prod);
      }
    }
    setAllProducts(Array.from(prodMap.values()));

    const promoMap = new Map<string, Promo>();
    for (const pr of fbPromos) promoMap.set(pr.code.toUpperCase(), pr);
    for (const pr of (promosRes.data as Promo[]) || []) promoMap.set(pr.code.toUpperCase(), pr);
    setPromos(Array.from(promoMap.values()));

    setNowMs(Date.now());
    setLoading(false);
  }, [isAdminReady, adminToken, adminServerToken, adminLoginName, fbAdminEmail, pricingSaving]);

  const load = useCallback(() => {
    if (loadInFlightRef.current) return loadInFlightRef.current;
    const p = runFullLoad().finally(() => {
      loadInFlightRef.current = null;
    });
    loadInFlightRef.current = p;
    return p;
  }, [runFullLoad]);

  const scheduleReload = useCallback(
    (delayMs = 400) => {
      if (loadDebounceRef.current !== null) {
        window.clearTimeout(loadDebounceRef.current);
      }
      loadDebounceRef.current = window.setTimeout(() => {
        loadDebounceRef.current = null;
        void load();
      }, delayMs);
    },
    [load]
  );

  // Lightweight order-only refresh used by the 1-second dispatch tick under high load
  const refreshOrdersSlice = useCallback(async () => {
    if (!isAdminReady || ordersSliceInFlightRef.current) return;
    ordersSliceInFlightRef.current = true;
    try {
      const localAdminTok = adminToken && !adminToken.startsWith('s1.') ? adminToken : undefined;
      const rpcTokenParams = { p_session_token: localAdminTok, p_admin_login: adminLoginName };
      const [localOrdRes, fbOrdList, srvState] = await Promise.all([
        localAdminTok ? supabase.rpc('admin_read_all', rpcTokenParams) : Promise.resolve({ data: [] }),
        fbAdminEmail ? adminFetchAllOrders().catch(() => [] as Order[]) : Promise.resolve([] as Order[]),
        fetchAdminDispatchStateFromServer(adminServerToken),
      ]);
      const mergedMap = new Map<string, Order>();
      for (const ord of fbOrdList) mergedMap.set(ord.id, ord);
      for (const ord of (localOrdRes.data as Order[]) || []) mergedMap.set(ord.id, ord);
      for (const ord of srvState?.orders || []) mergedMap.set(ord.id, ord);
      setOrders(Array.from(mergedMap.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1)));
      if (srvState?.couriers && srvState.couriers.length > 0) {
        setCouriers((prev) => {
          const map = new Map(prev.map((cr) => [cr.id, cr]));
          for (const cr of srvState.couriers) {
            const ex = map.get(cr.id);
            map.set(cr.id, ex ? { ...ex, ...cr } : cr);
          }
          return Array.from(map.values());
        });
      }
    } finally {
      ordersSliceInFlightRef.current = false;
    }
  }, [isAdminReady, adminToken, adminServerToken, adminLoginName, fbAdminEmail]);

  useEffect(() => {
    if (!isAdminReady) return;
    void load();
    const channel = supabase
      .channel('admin-orders')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => void refreshOrdersSlice())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'couriers' }, () => scheduleReload(400))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'restaurants' }, () => scheduleReload(450))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, () => scheduleReload(450))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pharmacies' }, () => scheduleReload(450))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => scheduleReload(450))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ads' }, () => scheduleReload(450))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'promos' }, () => scheduleReload(450))
      .subscribe();
    return () => {
      if (loadDebounceRef.current !== null) {
        window.clearTimeout(loadDebounceRef.current);
        loadDebounceRef.current = null;
      }
      supabase.removeChannel(channel);
    };
  }, [isAdminReady, load, scheduleReload, refreshOrdersSlice]);

  // Real-time WebSocket stream for instant cross-device order & courier dispatch updates
  useEffect(() => {
    if (!isAdminReady) return;
    const unsubWs = connectDispatchSocket({
      scope: 'admin',
      token: adminServerToken,
      onEvent: (evt) => {
        if (evt.type === 'admin:sync') {
          setOrders((prev) => {
            const map = new Map(prev.map((o) => [o.id, o]));
            for (const o of evt.orders) map.set(o.id, o);
            return Array.from(map.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
          });
          if (evt.couriers.length > 0) {
            setCouriers((prev) => {
              const map = new Map(prev.map((cr) => [cr.id, cr]));
              for (const cr of evt.couriers) {
                const ex = map.get(cr.id);
                map.set(cr.id, ex ? { ...ex, ...cr } : cr);
              }
              return Array.from(map.values());
            });
          }
          setLoading(false);
        } else if (evt.type === 'order:created' || evt.type === 'order:updated') {
          setOrders((prev) => {
            const map = new Map(prev.map((o) => [o.id, o]));
            map.set(evt.order.id, evt.order);
            return Array.from(map.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
          });
        } else if (evt.type === 'order:deleted') {
          setOrders((prev) => prev.filter((o) => o.id !== evt.orderId));
        } else if (evt.type === 'courier:updated') {
          setCouriers((prev) => {
            const map = new Map(prev.map((cr) => [cr.id, cr]));
            const ex = map.get(evt.courier.id);
            map.set(evt.courier.id, ex ? { ...ex, ...evt.courier } : evt.courier);
            return Array.from(map.values());
          });
        }
      },
      onReconnectSync: () => {
        void refreshOrdersSlice();
      },
    });
    return unsubWs;
  }, [isAdminReady, adminServerToken, refreshOrdersSlice]);

  // 1-second live tick to advance expired 20s offers & refresh live dispatch countdowns without hitting heavy catalog/user queries
  useEffect(() => {
    if (!isAdminReady) return;
    const localAdminTok = adminToken && !adminToken.startsWith('s1.') ? adminToken : undefined;
    let ticking = false;
    const timer = window.setInterval(async () => {
      setNowMs(Date.now());
      if (!localAdminTok || ticking) return;
      ticking = true;
      try {
        const { data: changed } = await supabase.rpc('admin_tick_dispatch', {
          p_session_token: localAdminTok,
          p_admin_login: adminLoginName,
        });
        if (changed) {
          void refreshOrdersSlice();
        }
      } finally {
        ticking = false;
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isAdminReady, adminToken, adminLoginName, refreshOrdersSlice]);

  // Real-time Complaints & Support Live Chat subscription (Firestore + Server WebSocket)
  useEffect(() => {
    if (!isAdminReady || !fbAdminEmail) {
      setFbSupportTickets([]);
      setServerSupportTickets([]);
      return;
    }

    const loadServerSupport = () => {
      void fetchSupportTicketsFromServer(80, 'admin').then((list) => {
        if (list.length > 0) {
          setServerSupportTickets(list);
        }
      });
    };
    loadServerSupport();

    const unsubFb = subscribeAdminSupportTickets((list) => {
      setFbSupportTickets(list);
    });

    const unsubWs = connectSupportSocket({
      scope: 'admin',
      onEvent: (evt) => {
        if (evt.type === 'ticket:created' || evt.type === 'ticket:updated') {
          setServerSupportTickets((prev) => mergeTickets([[evt.ticket], prev]));
          if (evt.type === 'ticket:created') {
            setMsg({ text: `شكوى جديدة من ${evt.ticket.userName}: ${evt.ticket.subject}`, kind: 'ok' });
          }
        } else if (evt.type === 'message:created') {
          const { ticket: t, message: m } = evt;
          setServerSupportTickets((prev) => mergeTickets([[t], prev]));
          if (selectedSupportIdRef.current === t.id) {
            setServerSupportMessages((prev) => mergeMessages([prev, [m]]));
            if (m.senderRole === 'customer') {
              void markSupportTicketReadUnified(t.id, 'admin');
            }
          }
        }
      },
      onReconnectSync: () => {
        loadServerSupport();
        if (selectedSupportIdRef.current) {
          void fetchTicketMessagesFromServer(selectedSupportIdRef.current, 'admin').then((res) => {
            if (res.messages.length > 0) {
              setServerSupportMessages((prev) => mergeMessages([prev, res.messages]));
            }
          });
        }
      },
    });

    return () => {
      unsubFb();
      unsubWs();
    };
  }, [isAdminReady, fbAdminEmail]);

  // Subscribe to messages for only the currently selected support ticket
  useEffect(() => {
    if (!selectedSupportTicketId || !fbAdminEmail) {
      setFbSupportMessages([]);
      setServerSupportMessages([]);
      setOptimisticSupportMessages([]);
      return;
    }

    let alive = true;
    setFbSupportMessages([]);
    setServerSupportMessages([]);
    setOptimisticSupportMessages([]);

    void fetchTicketMessagesFromServer(selectedSupportTicketId, 'admin').then((res) => {
      if (!alive) return;
      if (res.messages.length > 0) setServerSupportMessages(res.messages);
      if (res.ticket) {
        setServerSupportTickets((prev) => mergeTickets([[res.ticket!], prev]));
      }
    });

    void markSupportTicketReadUnified(selectedSupportTicketId, 'admin');

    const unsubMsgs = subscribeSupportMessagesInFirestore(selectedSupportTicketId, (msgs) => {
      if (!alive) return;
      setFbSupportMessages(msgs);
    });

    return () => {
      alive = false;
      unsubMsgs();
    };
  }, [selectedSupportTicketId, fbAdminEmail]);

  // Financial Computations
  const finance = useMemo(() => {
    const valid = orders.filter((o) => !['rejected', 'cancelled'].includes(o.status));
    const delivered = orders.filter((o) => o.status === 'delivered');
    const cancelled = orders.filter((o) => ['rejected', 'cancelled'].includes(o.status));
    const inProgress = orders.filter((o) => !['delivered', 'rejected', 'cancelled'].includes(o.status));

    const collectedTotal = delivered.reduce((s, o) => s + Number(o.total || 0), 0);
    const allValidTotal = valid.reduce((s, o) => s + Number(o.total || 0), 0);
    const pendingTotal = inProgress.reduce((s, o) => s + Number(o.total || 0), 0);
    const goodsSubtotal = valid.reduce((s, o) => s + Number(o.subtotal || 0), 0);
    const deliveredGoodsSubtotal = delivered.reduce((s, o) => s + Number(o.subtotal || 0), 0);
    const deliveryFeesAll = valid.reduce((s, o) => s + Number(o.delivery_fee || 0), 0);
    const deliveryFeesCollected = delivered.reduce((s, o) => s + Number(o.delivery_fee || 0), 0);
    const totalDiscounts = valid.reduce((s, o) => s + Number(o.discount || 0), 0);
    const cancelledTotal = cancelled.reduce((s, o) => s + Number(o.total || 0), 0);
    const todayTotal = valid
      .filter((o) => isSameLocalDay(o.created_at, nowMs))
      .reduce((s, o) => s + Number(o.total || 0), 0);

    const byVendorMap = new Map<
      string,
      { name: string; count: number; deliveredCount: number; subtotal: number; delivery: number; discount: number; total: number }
    >();
    for (const o of valid) {
      const key =
        o.vendor_name ||
        (o.order_type === 'package'
          ? 'ابعت حاجة (طرود)'
          : o.order_type === 'custom'
            ? 'اطلب من أي مكان'
            : 'طلبات خاصة');
      const cur = byVendorMap.get(key) || {
        name: key,
        count: 0,
        deliveredCount: 0,
        subtotal: 0,
        delivery: 0,
        discount: 0,
        total: 0,
      };
      cur.count += 1;
      if (o.status === 'delivered') cur.deliveredCount += 1;
      cur.subtotal += Number(o.subtotal || 0);
      cur.delivery += Number(o.delivery_fee || 0);
      cur.discount += Number(o.discount || 0);
      cur.total += Number(o.total || 0);
      byVendorMap.set(key, cur);
    }

    const byPaymentMap = new Map<string, { method: string; count: number; total: number }>();
    for (const o of valid) {
      const m = o.payment_method || 'كاش عند الاستلام';
      const cur = byPaymentMap.get(m) || { method: m, count: 0, total: 0 };
      cur.count += 1;
      cur.total += Number(o.total || 0);
      byPaymentMap.set(m, cur);
    }

    return {
      collectedTotal,
      allValidTotal,
      pendingTotal,
      goodsSubtotal,
      deliveredGoodsSubtotal,
      deliveryFeesAll,
      deliveryFeesCollected,
      totalDiscounts,
      cancelledTotal,
      todayTotal,
      deliveredCount: delivered.length,
      inProgressCount: inProgress.length,
      cancelledCount: cancelled.length,
      vendors: Array.from(byVendorMap.values()).sort((a, b) => b.total - a.total),
      payments: Array.from(byPaymentMap.values()),
    };
  }, [orders, nowMs]);

  const liveOrders = useMemo(
    () => orders.filter((o) => !['delivered', 'rejected', 'cancelled'].includes(o.status)),
    [orders]
  );

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderFilter === 'live' && ['delivered', 'rejected', 'cancelled'].includes(o.status)) return false;
      if (orderFilter === 'done' && !['delivered', 'rejected', 'cancelled'].includes(o.status)) return false;
      if (q) {
        const hay = `${o.order_number} ${o.user_name} ${o.user_phone} ${o.vendor_name} ${o.courier_name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, orderFilter, orderSearch]);

  const filteredShifts = useMemo(() => {
    return shifts.filter((sh) => {
      if (shiftCourierFilter !== 'all' && sh.courier_id !== shiftCourierFilter) return false;
      if (shiftPeriodFilter === 'today' && !isSameLocalDay(sh.opened_at, nowMs)) return false;
      return true;
    });
  }, [shifts, shiftCourierFilter, shiftPeriodFilter, nowMs]);

  const dateCustodies = useMemo(
    () => custodies.filter((item) => item.date === reportDate),
    [custodies, reportDate]
  );

  const dailyReport = useMemo(() => {
    const { dayStart, dayEnd } = getDayBoundsMs(reportDate);
    const effectiveCap = Math.min(nowMs, dayEnd);
    const isToday = reportDate === toLocalDateInputValue(nowMs);
    const custodyByCourier = new Map<string, CourierCustody>();
    for (const item of dateCustodies) {
      custodyByCourier.set(item.courier_id, item);
    }

    const courierRows: DailyCourierExcelRow[] = couriers.map((c) => {
      const dayShifts = shifts
        .filter((sh) => {
          if (sh.courier_id !== c.id) return false;
          const st = Date.parse(sh.opened_at);
          const en = sh.closed_at ? Date.parse(sh.closed_at) : nowMs;
          if (Number.isNaN(st) || Number.isNaN(en)) return false;
          return st < dayEnd && en >= dayStart;
        })
        .sort((a, b) => Date.parse(a.opened_at) - Date.parse(b.opened_at));

      let totalMs = 0;
      for (const sh of dayShifts) {
        const st = Math.max(dayStart, Date.parse(sh.opened_at));
        const rawEnd = sh.closed_at ? Date.parse(sh.closed_at) : nowMs;
        const en = Math.min(effectiveCap, rawEnd);
        if (en > st) totalMs += en - st;
      }
      const totalHours = Number((totalMs / 3_600_000).toFixed(2));

      const deliveredOnDate = orders.filter((o) => {
        if (o.courier_id !== c.id || o.status !== 'delivered') return false;
        const ts = Date.parse(o.delivered_at || o.created_at);
        return !Number.isNaN(ts) && ts >= dayStart && ts < dayEnd;
      });

      const shiftsOnDate = dayShifts.filter((sh) => {
        const st = Date.parse(sh.opened_at);
        return st >= dayStart && st < dayEnd;
      });
      const shiftOrdersSum = shiftsOnDate.reduce((s, sh) => s + Number(sh.orders_count || 0), 0);
      const shiftEarningsSum = shiftsOnDate.reduce((s, sh) => s + Number(sh.earnings || 0), 0);

      const ordersCount = Math.max(
        deliveredOnDate.length,
        shiftOrdersSum,
        isToday ? Number(c.orders_today || 0) : 0
      );
      const deliveredEarnings = deliveredOnDate.reduce((s, o) => s + Number(o.delivery_fee || 0), 0);
      const earnings = Number(
        Math.max(
          deliveredEarnings,
          shiftEarningsSum,
          isToday ? Number(c.earnings_today || 0) : 0
        ).toFixed(2)
      );

      const custody = custodyByCourier.get(c.id);
      const custodyAmount = Number(custody?.amount || 0);
      const custodyNotes = custody?.notes || '';
      const collectedCash = Number(
        deliveredOnDate.reduce((s, o) => s + Number(o.total || 0), 0).toFixed(2)
      );
      const totalSettlement = Number((collectedCash + custodyAmount).toFixed(2));

      const hasOpenShift = dayShifts.some((sh) => sh.is_open);
      const openedAt = dayShifts.length > 0 ? formatTimeOnly(dayShifts[0].opened_at) : 'لم يفتح';
      const lastShift = dayShifts[dayShifts.length - 1];
      const closedAt =
        dayShifts.length === 0
          ? '—'
          : hasOpenShift
            ? 'مفتوح حتى الآن'
            : formatTimeOnly(lastShift?.closed_at);

      return {
        name: c.name,
        phone: c.phone,
        vehicle: c.vehicle,
        date: reportDate,
        openedAt,
        closedAt,
        totalHours,
        ordersCount,
        earnings,
        custodyAmount,
        custodyNotes,
        collectedCash,
        totalSettlement,
        shiftStatus: hasOpenShift ? 'في الشفت الآن' : dayShifts.length > 0 ? 'مقفل' : 'لم يعمل',
      };
    });

    const shiftRows: DailyShiftExcelRow[] = shifts
      .filter((sh) => {
        const st = Date.parse(sh.opened_at);
        const en = sh.closed_at ? Date.parse(sh.closed_at) : nowMs;
        return !Number.isNaN(st) && !Number.isNaN(en) && st < dayEnd && en >= dayStart;
      })
      .sort((a, b) => Date.parse(a.opened_at) - Date.parse(b.opened_at))
      .map((sh) => {
        const st = Math.max(dayStart, Date.parse(sh.opened_at));
        const rawEnd = sh.closed_at ? Date.parse(sh.closed_at) : nowMs;
        const en = Math.min(effectiveCap, rawEnd);
        const hours = Number((Math.max(0, en - st) / 3_600_000).toFixed(2));
        return {
          courierName: sh.courier_name,
          courierPhone: sh.courier_phone,
          openedAt: formatDateTime(sh.opened_at),
          closedAt: sh.is_open ? 'مفتوح حتى الآن' : formatDateTime(sh.closed_at),
          hours,
          ordersCount: Number(sh.orders_count || 0),
          earnings: Number(sh.earnings || 0),
          status: sh.is_open ? 'مفتوح' : 'مغلق',
        };
      });

    const custodyRows: DailyCustodyExcelRow[] = dateCustodies.map((c) => ({
      courierName: c.courier_name,
      courierPhone: c.courier_phone,
      date: c.date,
      amount: Number(c.amount || 0),
      notes: c.notes || '',
      updatedAt: formatDateTime(c.updated_at),
    }));

    return { courierRows, shiftRows, custodyRows };
  }, [couriers, shifts, orders, dateCustodies, reportDate, nowMs]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) =>
      `${c.name} ${c.phone} ${c.email || ''}`.toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  const exportCustomersSheet = () => {
    const rows: CustomerExcelRow[] = filteredCustomers.map((c) => ({
      name: c.name || 'عميل الدولي',
      phone: c.phone || '—',
      email: c.email || '—',
      points: Number(c.points || 0),
      ordersCount: Number(c.orders_count || 0),
      totalSpent: Number(c.total_spent || 0),
      lastOrderAt: formatDateTime(c.last_order_at),
      createdAt: formatDateTime(c.created_at),
      status: c.blocked ? 'محظور' : 'نشط',
    }));
    exportCustomersExcel(rows);
    setMsg({ text: `تم تنزيل شيت إكسل لـ ${rows.length} عميل`, kind: 'ok' });
  };

  const mergedRestaurants = useMemo(() => {
    const q = restSearch.trim().toLowerCase();
    return restaurants
      .map((r) => {
        const restOrders = orders.filter((o) => o.vendor_id === r.id);
        const valid = restOrders.filter((o) => !['rejected', 'cancelled'].includes(o.status));
        const delivered = restOrders.filter((o) => o.status === 'delivered');
        return {
          ...r,
          orders_count: Math.max(r.orders_count || 0, restOrders.length),
          valid_orders_count: Math.max(r.valid_orders_count || 0, valid.length),
          delivered_count: Math.max(r.delivered_count || 0, delivered.length),
          revenue_total: Math.max(
            Number(r.revenue_total || 0),
            valid.reduce((s, o) => s + Number(o.total || 0), 0)
          ),
        };
      })
      .filter((r) => {
        if (!q) return true;
        return `${r.name} ${r.category} ${r.address || ''} ${r.login_email || ''}`.toLowerCase().includes(q);
      });
  }, [restaurants, orders, restSearch]);

  const vendorOptions = useMemo<VendorOption[]>(() => {
    const list: VendorOption[] = [];
    for (const r of restaurants) {
      list.push({
        key: `restaurant::${r.id}`,
        vendor_type: 'restaurant',
        vendor_id: r.id,
        name: r.name,
        image_url: r.image_url,
      });
    }
    for (const st of storesList) {
      list.push({
        key: `store::${st.id}`,
        vendor_type: 'store',
        vendor_id: st.id,
        name: st.name,
        image_url: st.image_url,
      });
    }
    for (const ph of pharmaciesList) {
      list.push({
        key: `pharmacy::${ph.id}`,
        vendor_type: 'pharmacy',
        vendor_id: ph.id,
        name: ph.name,
        image_url: ph.image_url,
      });
    }
    return list;
  }, [restaurants, storesList, pharmaciesList]);

  if (session && session.role === 'admin' && mustChangePassword) return <ForceChangePassword />;
  if (!isAdminReady) {
    return (
      <div className="min-h-screen bg-gray-50 pb-10 dark:bg-[#0a0f1c]">
        <StaffLogin role="admin" />
        <div className="mx-auto -mt-8 max-w-sm px-4">
          <button
            type="button"
            onClick={() => void signInWithGooglePopup().catch(() => {})}
            className="btn-outline w-full !py-3 !text-xs"
          >
            <ShieldCheck size={15} className="text-dawly-500" />
            أو الدخول السريع بحساب Google الأدمن
          </button>
        </div>
      </div>
    );
  }

  const cancelOrderAdmin = async (o: Order) => {
    await cancelOrderAdminOnDispatchServer(adminServerToken, o.id);
    if (fbAdminEmail) {
      await updateFirestoreOrderStatus(o.id, 'cancelled').catch(() => {});
    }
    if (adminToken && !adminToken.startsWith('s1.')) {
      await supabase.rpc('staff_update_order_status', {
        p_session_token: adminToken,
        p_order_id: o.id,
        p_status: 'cancelled',
        p_role: 'admin',
        p_login: adminLoginName,
      });
    }
    void load();
  };

  const createAccount = async () => {
    setMsg(null);
    if (!creating) return;
    if (!adminToken) {
      setMsg({ text: 'جاري التحقق من جلسة الإدارة — حاول بعد لحظة', kind: 'err' });
      return;
    }

    if (creating === 'restaurant') {
      if (!newRestName.trim() || !newLogin.trim() || !newPass) {
        setMsg({ text: 'اكتب اسم المطعم والإيميل وكلمة السر', kind: 'err' });
        return;
      }
      const { data: created, error } = await supabase.rpc('admin_create_restaurant', {
        p_session_token: adminToken,
        p_admin_login: adminLoginName,
        p_name: newRestName.trim(),
        p_category: newRestCategory.trim() || 'متنوع',
        p_image_url: newRestImage.trim(),
        p_email: newLogin.trim(),
        p_password: newPass,
        p_address: newRestAddress.trim(),
      });
      const res = created as { ok?: boolean; message?: string; email?: string; restaurant_id?: string } | null;
      if (error || !res?.ok) {
        setMsg({
          text: res?.message || 'حصل خطأ — اتأكد إن الإيميل مش مستخدم وكلمة السر 6 حروف على الأقل',
          kind: 'err',
        });
        return;
      }
      if (res.restaurant_id) {
        void syncRestaurantStaffToDispatchServer(adminServerToken, {
          vendorId: res.restaurant_id,
          email: res.email || newLogin.trim(),
          password: newPass,
          isActive: true,
        });
      }
      if (fbAdminEmail && res.restaurant_id) {
        void adminSaveRestaurantToFirestore(
          {
            id: res.restaurant_id,
            name: newRestName.trim(),
            image_url: newRestImage.trim(),
            rating: 4.8,
            delivery_min: 20,
            delivery_max: 30,
            is_open: true,
            category: newRestCategory.trim() || 'متنوع',
            address: newRestAddress.trim() || 'طنطا',
            lat: TANTA_CENTER.lat,
            lng: TANTA_CENTER.lng,
          },
          res.email || newLogin.trim()
        ).catch(() => {});
      }
      setMsg({
        text: `تم إضافة مطعم "${newRestName.trim()}" بنجاح — الدخول بالإيميل ${res.email}`,
        kind: 'ok',
      });
      setCreating(null);
      setNewLogin('');
      setNewPass('');
      setNewRestName('');
      setNewRestCategory('برجر');
      setNewRestAddress('');
      setNewRestImage('');
      void load();
      return;
    }

    if (creating === 'store') {
      if (!newStoreName.trim()) {
        setMsg({ text: 'اكتب اسم السوبر ماركت أو المتجر', kind: 'err' });
        return;
      }
      if (newStoreImage.trim() && !isSafeMediaUrl(newStoreImage.trim())) {
        setMsg({ text: 'الصورة كبيرة أو اللينك غير صالح', kind: 'err' });
        return;
      }
      const { data: created, error } = await supabase.rpc('admin_create_store', {
        p_session_token: adminToken,
        p_admin_login: adminLoginName,
        p_name: newStoreName.trim(),
        p_store_type: newStoreType.trim() || 'سوبر ماركت',
        p_address: newStoreAddress.trim(),
        p_image_url: newStoreImage.trim(),
      });
      const res = created as { ok?: boolean; message?: string; store?: StoreType } | null;
      if (error || !res?.ok || !res.store) {
        setMsg({ text: res?.message || 'حصل خطأ في إضافة المتجر', kind: 'err' });
        return;
      }
      if (fbAdminEmail) {
        void adminSaveStoreToFirestore(res.store).catch(() => {});
      }
      invalidateCatalogCache('stores');
      setMsg({ text: `تم إضافة "${res.store.name}" بنجاح`, kind: 'ok' });
      setCreating(null);
      setNewStoreName('');
      setNewStoreType('سوبر ماركت');
      setNewStoreAddress('');
      setNewStoreImage('');
      void load();
      return;
    }

    if (creating === 'pharmacy') {
      if (!newPharmName.trim()) {
        setMsg({ text: 'اكتب اسم الصيدلية', kind: 'err' });
        return;
      }
      if (newPharmImage.trim() && !isSafeMediaUrl(newPharmImage.trim())) {
        setMsg({ text: 'الصورة كبيرة أو اللينك غير صالح', kind: 'err' });
        return;
      }
      const { data: created, error } = await supabase.rpc('admin_create_pharmacy', {
        p_session_token: adminToken,
        p_admin_login: adminLoginName,
        p_name: newPharmName.trim(),
        p_address: newPharmAddress.trim(),
        p_image_url: newPharmImage.trim(),
      });
      const res = created as { ok?: boolean; message?: string; pharmacy?: Pharmacy } | null;
      if (error || !res?.ok || !res.pharmacy) {
        setMsg({ text: res?.message || 'حصل خطأ في إضافة الصيدلية', kind: 'err' });
        return;
      }
      if (fbAdminEmail) {
        void adminSavePharmacyToFirestore(res.pharmacy).catch(() => {});
      }
      invalidateCatalogCache('pharmacies');
      setMsg({ text: `تم إضافة صيدلية "${res.pharmacy.name}" بنجاح`, kind: 'ok' });
      setCreating(null);
      setNewPharmName('');
      setNewPharmAddress('');
      setNewPharmImage('');
      void load();
      return;
    }

    if (!newCourierName.trim() || !newCourierPhone.trim() || !newPass) {
      setMsg({ text: 'اكتب اسم المندوب ورقم التليفون وكلمة السر', kind: 'err' });
      return;
    }
    const { data: created, error } = await supabase.rpc('admin_create_courier', {
      p_session_token: adminToken,
      p_admin_login: adminLoginName,
      p_name: newCourierName.trim(),
      p_phone: newCourierPhone.trim(),
      p_vehicle: newCourierVehicle,
      p_password: newPass,
    });
    const res = created as { ok?: boolean; message?: string; phone?: string; courier_id?: string } | null;
    if (error || !res?.ok) {
      setMsg({
        text: res?.message || 'تعذر إضافة المندوب — اتأكد من رقم الموبايل (11 رقم) وكلمة السر (6 حروف+)',
        kind: 'err',
      });
      return;
    }
    if (res.courier_id) {
      void syncCourierToDispatchServer(adminServerToken, {
        id: res.courier_id,
        name: newCourierName.trim(),
        phone: res.phone || newCourierPhone.trim(),
        vehicle: newCourierVehicle,
        password: newPass,
        is_active: true,
        is_available: false,
      });
    }
    if (fbAdminEmail && res.courier_id) {
      void adminSaveCourierToFirestore({
        id: res.courier_id,
        name: newCourierName.trim(),
        phone: res.phone || newCourierPhone.trim(),
        photo_url: '',
        vehicle: newCourierVehicle,
        rating: 5,
        is_available: false,
        is_active: true,
        lat: TANTA_CENTER.lat,
        lng: TANTA_CENTER.lng,
        earnings_today: 0,
        orders_today: 0,
      }).catch(() => {});
    }
    setMsg({
      text: `تم إضافة المندوب "${newCourierName.trim()}" بنجاح — الدخول برقم ${res.phone}`,
      kind: 'ok',
    });
    setCreating(null);
    setNewCourierName('');
    setNewCourierPhone('');
    setNewCourierVehicle('موتوسيكل');
    setNewPass('');
    void load();
  };

  const executeConfirmedDelete = async () => {
    if (!confirmDeleteTarget || !adminToken) return;
    setDeletingBusy(true);
    setMsg(null);
    try {
      const target = confirmDeleteTarget;
      const baseParams = { p_session_token: adminToken, p_admin_login: adminLoginName };
      if (target.kind === 'vendor') {
        await supabase.rpc('admin_delete_vendor', {
          ...baseParams,
          p_vendor_type: target.vendorType,
          p_vendor_id: target.id,
        });
        if (fbAdminEmail) {
          if (target.vendorType === 'restaurant') {
            await adminDeleteRestaurantFromFirestore(target.id, target.loginEmail).catch(() => {});
          } else if (target.vendorType === 'store') {
            await adminDeleteStoreFromFirestore(target.id).catch(() => {});
          } else {
            await adminDeletePharmacyFromFirestore(target.id).catch(() => {});
          }
        }
        invalidateCatalogCache();
        setMsg({ text: `تم حذف "${target.name}" وجميع منتجاته وإعلاناته بنجاح`, kind: 'ok' });
      } else if (target.kind === 'product') {
        await supabase.rpc('admin_delete_product', {
          ...baseParams,
          p_id: target.product.id,
        });
        if (fbAdminEmail) {
          await adminDeleteProductFromFirestore(target.product.id).catch(() => {});
        }
        invalidateCatalogCache('products');
        setMsg({ text: `تم حذف الصنف "${target.product.name}" بنجاح`, kind: 'ok' });
      } else if (target.kind === 'courier') {
        await Promise.all([
          deleteCourierFromDispatchServer(adminServerToken, target.courier.id),
          adminToken && !adminToken.startsWith('s1.')
            ? supabase.rpc('admin_delete_courier', {
                ...baseParams,
                p_courier_id: target.courier.id,
              })
            : Promise.resolve(),
        ]);
        if (fbAdminEmail) {
          await adminDeleteCourierFromFirestore(target.courier.id, target.courier.phone).catch(() => {});
        }
        setMsg({ text: `تم حذف المندوب "${target.courier.name}" وحسابه بنجاح`, kind: 'ok' });
      } else if (target.kind === 'staff') {
        await supabase.rpc('admin_delete_staff', {
          ...baseParams,
          p_staff_id: target.staffRow.id,
        });
        setMsg({ text: `تم حذف حساب الدخول "${target.staffRow.display_name}"`, kind: 'ok' });
      } else if (target.kind === 'order') {
        await Promise.all([
          deleteOrderAdminOnDispatchServer(adminServerToken, target.order.id),
          adminToken && !adminToken.startsWith('s1.')
            ? supabase.rpc('admin_delete_order', {
                ...baseParams,
                p_order_id: target.order.id,
              })
            : Promise.resolve(),
        ]);
        if (fbAdminEmail) {
          await adminDeleteOrderFromFirestore(target.order.id).catch(() => {});
        }
        setMsg({ text: `تم حذف الطلب #${target.order.order_number}`, kind: 'ok' });
      } else if (target.kind === 'promo') {
        await supabase.rpc('admin_delete_promo', {
          ...baseParams,
          p_id: target.promo.id || target.promo.code,
        });
        if (fbAdminEmail) {
          await adminDeletePromoFromFirestore(target.promo.code).catch(() => {});
        }
        setMsg({ text: `تم حذف كود الخصم ${target.promo.code}`, kind: 'ok' });
      }
      setConfirmDeleteTarget(null);
      await load();
    } finally {
      setDeletingBusy(false);
    }
  };

  const savePromoAdmin = async () => {
    setMsg(null);
    if (!adminToken) return;
    const code = promoCodeInput.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const pct = Number(promoDiscountInput);
    if (!code || !Number.isFinite(pct) || pct <= 0 || pct > 90) {
      setMsg({ text: 'اكتب كود خصم بالإنجليزي ونسبة بين 1 و 90', kind: 'err' });
      return;
    }
    const { data } = await supabase.rpc('admin_save_promo', {
      p_session_token: adminToken,
      p_admin_login: adminLoginName,
      p_code: code,
      p_discount_percent: pct,
      p_is_active: true,
    });
    const res = data as { ok?: boolean; message?: string; promo?: Promo } | null;
    if (!res?.ok || !res.promo) {
      setMsg({ text: res?.message || 'تعذر حفظ كود الخصم', kind: 'err' });
      return;
    }
    if (fbAdminEmail) {
      void adminSavePromoToFirestore(res.promo).catch(() => {});
    }
    setPromoCodeInput('');
    setMsg({ text: `تم حفظ كود الخصم ${res.promo.code} (${res.promo.discount_percent}%)`, kind: 'ok' });
    void load();
  };

  const togglePromoAdmin = async (pr: Promo) => {
    if (!adminToken) return;
    const { data } = await supabase.rpc('admin_save_promo', {
      p_session_token: adminToken,
      p_admin_login: adminLoginName,
      p_code: pr.code,
      p_discount_percent: pr.discount_percent,
      p_is_active: !pr.is_active,
    });
    const res = data as { ok?: boolean; promo?: Promo } | null;
    if (fbAdminEmail && res?.promo) {
      void adminSavePromoToFirestore(res.promo).catch(() => {});
    }
    void load();
  };

  const toggleStaff = async (s: StaffRow) => {
    if (!adminToken && !adminServerToken) return;
    const nextActive = !s.is_active;
    if (adminToken && !adminToken.startsWith('s1.')) {
      await supabase.rpc('admin_toggle_staff_active', {
        p_session_token: adminToken,
        p_admin_login: adminLoginName,
        p_staff_id: s.id,
        p_active: nextActive,
      });
    }
    if (s.account_id) {
      if (s.role === 'courier') {
        const courierRow = couriers.find((c) => c.id === s.account_id);
        void syncCourierToDispatchServer(adminServerToken, {
          id: s.account_id,
          name: courierRow?.name || s.display_name,
          phone: courierRow?.phone || s.login_name,
          vehicle: courierRow?.vehicle || 'موتوسيكل',
          is_active: nextActive,
        });
      } else if (s.role === 'restaurant') {
        void syncRestaurantStaffToDispatchServer(adminServerToken, {
          vendorId: s.account_id,
          email: s.login_name,
          isActive: nextActive,
        });
      }
    }
    if (fbAdminEmail && s.account_id) {
      if (s.role === 'courier') {
        void adminUpdateCourierActiveInFirestore(s.account_id, s.login_name, nextActive);
      } else if (s.role === 'restaurant') {
        void adminUpdateRestaurantOpenInFirestore(s.account_id, s.login_name, nextActive);
        invalidateCatalogCache('restaurants');
      }
    }
    void load();
  };

  const saveNewPassword = async () => {
    if (!passwordTarget || (!adminToken && !adminServerToken)) return;
    if (passwordDraft.trim().length < 6) {
      setPasswordErr('كلمة السر لازم تكون 6 حروف على الأقل');
      return;
    }
    await Promise.all([
      setStaffPasswordOnDispatchServer(adminServerToken, passwordTarget.login_name, passwordDraft.trim()),
      adminToken && !adminToken.startsWith('s1.')
        ? supabase.rpc('staff_set_password', {
            p_session_token: adminToken,
            p_admin_login: adminLoginName,
            p_login: passwordTarget.login_name,
            p_new: passwordDraft.trim(),
          })
        : Promise.resolve(),
    ]);
    setMsg({ text: 'تم تغيير كلمة سر ' + passwordTarget.display_name, kind: 'ok' });
    setPasswordTarget(null);
    setPasswordDraft('');
    setPasswordErr(null);
    void load();
  };

  const handleCatalogImageUpload = async (
    target: 'restaurant' | 'store' | 'pharmacy',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestUploading(true);
    try {
      const dataUrl = await compressImageFile(file, 900, 0.78);
      if (target === 'restaurant') setNewRestImage(dataUrl);
      else if (target === 'store') setNewStoreImage(dataUrl);
      else setNewPharmImage(dataUrl);
    } catch {
      setMsg({ text: 'تعذر قراءة الصورة — جرب صورة تانية', kind: 'err' });
    } finally {
      setRestUploading(false);
      e.target.value = '';
    }
  };

  const handleAdImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAdUploading(true);
    try {
      const dataUrl = await compressImageFile(file, 1080, 0.8);
      setAdImageUrl(dataUrl);
    } catch {
      setMsg({ text: 'تعذر قراءة صورة الإعلان — جرب صورة تانية', kind: 'err' });
    } finally {
      setAdUploading(false);
      e.target.value = '';
    }
  };

  const openNewAdForm = () => {
    setEditingAdId(null);
    setAdTitle('');
    setAdSubtitle('');
    setAdImageUrl('');
    setAdVendorKey(vendorOptions[0]?.key || '');
    setAdFormOpen(true);
    setMsg(null);
  };

  const openEditAdForm = (ad: AppAd) => {
    setEditingAdId(ad.id);
    setAdTitle(ad.title || '');
    setAdSubtitle(ad.subtitle || '');
    setAdImageUrl(ad.image_url || '');
    setAdVendorKey(`${ad.vendor_type}::${ad.vendor_id}`);
    setAdFormOpen(true);
    setMsg(null);
  };

  const saveAd = async () => {
    setMsg(null);
    if (!adminToken) {
      setMsg({ text: 'جاري التحقق من جلسة الإدارة — حاول بعد لحظة', kind: 'err' });
      return;
    }
    const selected = vendorOptions.find((v) => v.key === adVendorKey);
    if (!selected) {
      setMsg({ text: 'اختار المطعم أو المتجر المرتبط بالإعلان', kind: 'err' });
      return;
    }
    const imgToUse = adImageUrl.trim() || selected.image_url || '';
    if (!imgToUse || !isSafeMediaUrl(imgToUse)) {
      setMsg({ text: 'ارفع صورة صحيحة للإعلان أو حط لينك آمن (https)', kind: 'err' });
      return;
    }
    const { data, error } = await supabase.rpc('admin_save_ad', {
      p_session_token: adminToken,
      p_admin_login: adminLoginName,
      p_id: editingAdId || '',
      p_title: adTitle.trim() || selected.name,
      p_subtitle: adSubtitle.trim(),
      p_image_url: imgToUse,
      p_vendor_type: selected.vendor_type,
      p_vendor_id: selected.vendor_id,
      p_vendor_name: selected.name,
      p_is_active: true,
    });
    const res = data as { ok?: boolean; message?: string; ad?: AppAd } | null;
    if (error || !res?.ok) {
      setMsg({ text: res?.message || 'حصل خطأ في حفظ الإعلان', kind: 'err' });
      return;
    }
    if (fbAdminEmail && res.ad) {
      void adminSaveAdToFirestore(res.ad).catch(() => {});
    }
    invalidateCatalogCache('ads');
    setMsg({
      text: editingAdId ? 'تم تحديث الإعلان بنجاح' : `تم إضافة إعلان "${selected.name}" وعرضه بالتطبيق`,
      kind: 'ok',
    });
    setAdFormOpen(false);
    setEditingAdId(null);
    void load();
  };

  const toggleAdActive = async (ad: AppAd) => {
    if (!adminToken) return;
    await supabase.rpc('admin_save_ad', {
      p_session_token: adminToken,
      p_admin_login: adminLoginName,
      p_id: ad.id,
      p_title: ad.title,
      p_subtitle: ad.subtitle || '',
      p_image_url: ad.image_url,
      p_vendor_type: ad.vendor_type,
      p_vendor_id: ad.vendor_id,
      p_vendor_name: ad.vendor_name,
      p_is_active: !ad.is_active,
    });
    if (fbAdminEmail) {
      void adminSaveAdToFirestore({ ...ad, is_active: !ad.is_active }).catch(() => {});
    }
    invalidateCatalogCache('ads');
    void load();
  };

  const deleteAd = async (ad: AppAd) => {
    if (!adminToken) return;
    await supabase.rpc('admin_delete_ad', {
      p_session_token: adminToken,
      p_admin_login: adminLoginName,
      p_id: ad.id,
    });
    if (fbAdminEmail) {
      void adminDeleteAdFromFirestore(ad.id).catch(() => {});
    }
    invalidateCatalogCache('ads');
    setMsg({ text: 'تم حذف الإعلان', kind: 'ok' });
    void load();
  };

  const reorderAd = async (adId: string, direction: 'up' | 'down') => {
    if (!adminToken) return;
    await supabase.rpc('admin_reorder_ad', {
      p_session_token: adminToken,
      p_admin_login: adminLoginName,
      p_id: adId,
      p_direction: direction,
    });
    if (fbAdminEmail) {
      const sorted = [...ads].sort((a, b) => a.sort_order - b.sort_order);
      const idx = sorted.findIndex((a) => a.id === adId);
      const swapIdx = idx + (direction === 'up' ? -1 : 1);
      if (idx >= 0 && swapIdx >= 0 && swapIdx < sorted.length) {
        const cur = sorted[idx];
        const target = sorted[swapIdx];
        void adminSaveAdToFirestore({ ...cur, sort_order: target.sort_order }).catch(() => {});
        void adminSaveAdToFirestore({ ...target, sort_order: cur.sort_order }).catch(() => {});
      }
    }
    invalidateCatalogCache('ads');
    void load();
  };

  const saveCourierCustody = async () => {
    setMsg(null);
    if (!adminToken) {
      setMsg({ text: 'جاري التحقق من جلسة الإدارة — حاول بعد لحظة', kind: 'err' });
      return;
    }
    const targetCourier = couriers.find((c) => c.id === custodyCourierId);
    const parsedAmount = Number(custodyAmount);
    if (!targetCourier) {
      setMsg({ text: 'اختر المندوب الأول', kind: 'err' });
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      setMsg({ text: 'اكتب مبلغ عهدة صحيح (0 أو أكثر)', kind: 'err' });
      return;
    }
    setCustodySaving(true);
    try {
      const { data, error } = await supabase.rpc('admin_save_courier_custody', {
        p_session_token: adminToken,
        p_admin_login: adminLoginName,
        p_courier_id: targetCourier.id,
        p_date: reportDate,
        p_amount: parsedAmount,
        p_notes: custodyNotes.trim(),
      });
      const res = data as { ok?: boolean; message?: string; custody?: CourierCustody } | null;
      if (error || !res?.ok || !res.custody) {
        setMsg({ text: res?.message || 'تعذر حفظ العهدة — حاول تاني', kind: 'err' });
        return;
      }
      if (fbAdminEmail) {
        await adminSaveCourierCustodyToFirestore(res.custody).catch(() => {});
      }
      setMsg({
        text: `تم تسجيل عهدة ${egp(parsedAmount)} للمندوب ${targetCourier.name} بتاريخ ${reportDate}`,
        kind: 'ok',
      });
      setCustodyAmount('');
      setCustodyNotes('');
      await load();
    } finally {
      setCustodySaving(false);
    }
  };

  const deleteCourierCustody = async (entry: CourierCustody) => {
    if (!adminToken) return;
    await supabase.rpc('admin_delete_courier_custody', {
      p_session_token: adminToken,
      p_admin_login: adminLoginName,
      p_id: entry.id,
    });
    if (fbAdminEmail) {
      void adminDeleteCourierCustodyFromFirestore(entry.id).catch(() => {});
    }
    setMsg({ text: `تم مسح عهدة ${entry.courier_name} (${entry.date})`, kind: 'ok' });
    void load();
  };

  const saveDeliveryPricingConfig = async () => {
    setMsg(null);
    const baseNum = Number(pricingDraft.basePrice);
    const perKmNum = Number(pricingDraft.pricePerKm);
    const minNum = Number(pricingDraft.minFee);
    if (
      !Number.isFinite(baseNum) ||
      baseNum < 0 ||
      !Number.isFinite(perKmNum) ||
      perKmNum < 0 ||
      !Number.isFinite(minNum) ||
      minNum < 0
    ) {
      setMsg({ text: 'اكتب أرقام صحيحة لأسعار التوصيل (0 أو أكثر)', kind: 'err' });
      return;
    }
    setPricingSaving(true);
    try {
      const normalized = saveDeliveryPricing({
        basePrice: baseNum,
        pricePerKm: perKmNum,
        minFee: minNum,
        updatedAt: new Date().toISOString(),
      });
      if (adminToken) {
        await supabase.rpc('admin_save_pricing', {
          p_session_token: adminToken,
          p_admin_login: adminLoginName,
          p_base_price: normalized.basePrice,
          p_price_per_km: normalized.pricePerKm,
          p_min_fee: normalized.minFee,
        });
      }
      if (fbAdminEmail) {
        await adminSaveDeliveryPricingToFirestore(normalized);
      }
      setSavedPricing(normalized);
      setPricingDraft(normalized);
      setMsg({
        text: `تم تحديث تسعيرة التوصيل: البداية ${egp(normalized.basePrice)} + ${normalized.pricePerKm} ج/كم (الحد الأدنى ${egp(normalized.minFee)})`,
        kind: 'ok',
      });
    } catch {
      setMsg({ text: 'تعذر حفظ التسعيرة على السحابة — اتأكد من الاتصال وحاول تاني', kind: 'err' });
    } finally {
      setPricingSaving(false);
    }
  };

  const syncAllCloudNow = async () => {
    if (!fbAdminEmail) {
      try {
        await signInWithGooglePopup();
      } catch {
        setMsg({ text: 'يلزم تسجيل الدخول بحساب Google الأدمن لتفعيل المزامنة السحابية', kind: 'err' });
      }
      return;
    }
    setCloudSyncing(true);
    setMsg(null);
    try {
      const [rRes, sRes, pRes, prRes, promoRes] = await Promise.all([
        supabase.from('restaurants').select('*'),
        supabase.from('stores').select('*'),
        supabase.from('pharmacies').select('*'),
        supabase.from('products').select('*'),
        supabase.from('promos').select('*'),
      ]);
      await adminSyncAllToFirestore({
        restaurants: (rRes.data as Restaurant[]) || [],
        stores: (sRes.data as StoreType[]) || [],
        pharmacies: (pRes.data as Pharmacy[]) || [],
        products: (prRes.data as Product[]) || [],
        ads,
        zones,
        promos: (promoRes.data as Promo[]) || [],
        couriers,
        staffRestaurants: staff
          .filter((st) => st.role === 'restaurant')
          .map((st) => ({ accountId: st.account_id, login: st.login_name, isActive: st.is_active })),
      });
      invalidateCatalogCache();
      setMsg({ text: 'تمت مزامنة كل المطاعم والمتاجر والمنتجات والنطاقات والإعلانات على السحابة بنجاح!', kind: 'ok' });
    } catch {
      setMsg({ text: 'تعذرت المزامنة — تأكد من تسجيل الدخول بحساب الأدمن والاتصال بالإنترنت', kind: 'err' });
    } finally {
      setCloudSyncing(false);
    }
  };

  const TABS: { k: AdminTab; label: string; icon: typeof Wallet }[] = [
    { k: 'finance', label: 'المالية والحسابات', icon: Wallet },
    { k: 'shifts', label: 'المناديب والشفتات', icon: Clock },
    { k: 'orders', label: `الطلبات (${liveOrders.length})`, icon: ClipboardList },
    {
      k: 'support',
      label:
        adminSupportUnreadCount > 0
          ? `الشكاوى (${adminSupportUnreadCount} جديد)`
          : `الشكاوى (${supportTickets.length})`,
      icon: Headphones,
    },
    { k: 'customers', label: `العملاء (${customers.length})`, icon: UserCheck },
    { k: 'restaurants', label: `المطاعم والمتاجر (${restaurants.length + storesList.length + pharmaciesList.length})`, icon: UtensilsCrossed },
    { k: 'ads', label: `الإعلانات (${ads.filter((a) => a.is_active).length})`, icon: Megaphone },
    { k: 'accounts', label: `الحسابات (${staff.length})`, icon: Users },
    { k: 'zones', label: `النطاقات (${zones.filter((z) => z.isActive).length})`, icon: MapPin },
  ];

  return (
    <div className="min-h-screen bg-slate-50 pb-16 dark:bg-[#090D16]">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-5 py-3.5 backdrop-blur dark:border-slate-800 dark:bg-[#0D121F]/95">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-dawly-50 text-dawly-600 dark:bg-dawly-950/60 dark:text-dawly-300">
              <ShieldCheck size={20} />
            </div>
            <div>
              <div className="text-sm font-black text-slate-900 dark:text-white">لوحة إدارة الدولي</div>
              <div className="text-[11px] font-semibold text-slate-400">إدارة المناديب والمطاعم والحسابات</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void syncAllCloudNow()}
              disabled={cloudSyncing}
              className={`flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-extrabold transition ${
                fbAdminEmail
                  ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300'
              }`}
              title="مزامنة البيانات عبر جميع الأجهزة"
            >
              {cloudSyncing ? <Loader2 size={14} className="animate-spin" /> : <Cloud size={14} />}
              <span className="hidden sm:inline">
                {fbAdminEmail ? 'مزامنة السحابة' : 'ربط السحابة (Google)'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void load()}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-600 transition hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
              aria-label="تحديث"
            >
              <RefreshCw size={15} />
            </button>
            <button
              type="button"
              onClick={() => {
                signOut();
                if (fbAdminEmail) void signOutFirebase();
              }}
              className="flex min-h-[40px] items-center gap-1.5 rounded-full bg-red-50 px-3.5 py-2 text-xs font-extrabold text-red-600 dark:bg-red-900/30 dark:text-red-300"
            >
              <LogOut size={14} />
              خروج
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-6 px-5 py-5">
        {/* Top Segmented Tabs */}
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-[#0D121F]">
          {TABS.map((t) => {
            const active = tab === t.k;
            return (
              <button
                type="button"
                key={t.k}
                onClick={() => setTab(t.k)}
                className={`flex min-h-[42px] shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                  active
                    ? 'bg-dawly-600 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <t.icon size={15} />
                {t.label}
              </button>
            );
          })}
        </div>

        {msg && (
          <div
            className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-xs font-extrabold ${
              msg.kind === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-red-200 bg-red-50 text-red-600 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300'
            }`}
          >
            <span>{msg.text}</span>
            <button type="button" onClick={() => setMsg(null)} aria-label="إغلاق" className="opacity-70 hover:opacity-100">
              <X size={14} />
            </button>
          </div>
        )}

        {/* TAB 1: FINANCIALS & ACCOUNTS */}
        {tab === 'finance' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="إجمالي الفلوس المحصلة (المكتمل)" value={egp(finance.collectedTotal)} accent="emerald" />
              <StatCard label="قيمة مبيعات المطاعم والمتاجر" value={egp(finance.goodsSubtotal)} />
              <StatCard label="إجمالي رسوم التوصيل (للمناديب)" value={egp(finance.deliveryFeesAll)} accent="dawly" />
              <StatCard label="إجمالي الخصومات والكوبونات" value={egp(finance.totalDiscounts)} accent="amber" />
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="إيراد النهاردة (شامل)" value={egp(finance.todayTotal)} />
              <StatCard label="طلبات جارية (تحت التحصيل)" value={`${egp(finance.pendingTotal)} (${finance.inProgressCount})`} />
              <StatCard label="الطلبات المكتملة" value={String(finance.deliveredCount)} />
              <StatCard label="ملغاة / مرفوضة" value={`${egp(finance.cancelledTotal)} (${finance.cancelledCount})`} />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-[#0D121F]">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-dawly-50 text-dawly-600 dark:bg-dawly-950/50 dark:text-dawly-300">
                  <Calculator size={18} />
                </div>
                <div>
                  <div className="text-xs font-black text-slate-900 dark:text-white">
                    تسعيرة التوصيل الحالية بالكيلومتر
                  </div>
                  <div className="text-[11px] font-bold text-slate-500 tabular-nums dark:text-slate-400">
                    سعر البداية {egp(savedPricing.basePrice)} · لكل كم {savedPricing.pricePerKm} ج · الحد الأدنى {egp(savedPricing.minFee)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTab('zones')}
                className="btn-outline min-h-[38px] !rounded-xl !px-3.5 !py-1.5 !text-xs"
              >
                <Pencil size={13} />
                تعديل سعر البداية والكيلو
              </button>
            </div>

            {/* Financial Summary by Vendor / Service */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D121F]">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-black text-slate-900 dark:text-white">التفاصيل المالية حسب المطعم والخدمة</h2>
                <span className="text-xs font-bold text-slate-400 tabular-nums">الإجمالي العام: {egp(finance.allValidTotal)}</span>
              </div>
              {finance.vendors.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  لا توجد معاملات مالية مسجلة حتى الآن — ستظهر تفاصيل كل طلب فور إنشائه.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <th className="py-2.5 pl-3 font-bold">المطعم / الخدمة</th>
                        <th className="px-3 py-2.5 font-bold">الطلبات</th>
                        <th className="px-3 py-2.5 font-bold">المكتمل</th>
                        <th className="px-3 py-2.5 font-bold">مبيعات الأصناف</th>
                        <th className="px-3 py-2.5 font-bold">رسوم التوصيل</th>
                        <th className="px-3 py-2.5 font-bold">الخصم</th>
                        <th className="py-2.5 pr-3 font-bold">صافي المحصل</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {finance.vendors.map((v) => (
                        <tr key={v.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 pl-3 font-extrabold text-slate-900 dark:text-white">{v.name}</td>
                          <td className="px-3 py-3 tabular-nums">{v.count}</td>
                          <td className="px-3 py-3 tabular-nums text-emerald-600 dark:text-emerald-400">{v.deliveredCount}</td>
                          <td className="px-3 py-3 tabular-nums">{egp(v.subtotal)}</td>
                          <td className="px-3 py-3 tabular-nums">{egp(v.delivery)}</td>
                          <td className="px-3 py-3 tabular-nums text-amber-600">{egp(v.discount)}</td>
                          <td className="py-3 pr-3 font-black tabular-nums text-slate-900 dark:text-white">{egp(v.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Payment Method Breakdown */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D121F]">
              <h2 className="mb-3 text-sm font-black text-slate-900 dark:text-white">طرق الدفع وتوزيع المناديب</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {finance.payments.length === 0 ? (
                  <div className="col-span-full py-4 text-xs text-slate-400">مفيش عمليات دفع مسجلة لسه</div>
                ) : (
                  finance.payments.map((p) => (
                    <div key={p.method} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                      <div className="text-xs font-bold text-slate-500">{p.method}</div>
                      <div className="mt-1 text-lg font-black tabular-nums text-slate-900 dark:text-white">{egp(p.total)}</div>
                      <div className="text-[11px] text-slate-400 tabular-nums">{p.count} طلب</div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: COURIERS & SHIFTS REPORT */}
        {tab === 'shifts' && (
          <div className="space-y-6">
            {/* Couriers Overview Cards / Table + Daily Excel Export */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D121F]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-black text-slate-900 dark:text-white">تقرير المناديب والشفتات اليومي</h2>
                  <p className="text-xs text-slate-400">
                    إجمالي المناديب: {couriers.length} · متاحين في الشفت الآن: {couriers.filter((c) => c.is_available).length}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={reportDate}
                    onChange={(e) => setReportDate(e.target.value || toLocalDateInputValue(Date.now()))}
                    className="input-field !w-auto !py-2 !text-xs"
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      exportDailyCourierExcel({
                        date: reportDate,
                        courierRows: dailyReport.courierRows,
                        shiftRows: dailyReport.shiftRows,
                        custodyRows: dailyReport.custodyRows,
                      });
                      setMsg({ text: `تم تنزيل شيت إكسل اليومي (${reportDate}) شامل العهدة والتسوية بنجاح`, kind: 'ok' });
                    }}
                    className="btn-accent min-h-[38px] !rounded-xl !px-3.5 !py-1.5 !text-xs"
                  >
                    <FileSpreadsheet size={14} />
                    تنزيل شيت إكسل
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('accounts');
                      setCreating('courier');
                    }}
                    className="btn-primary min-h-[38px] !rounded-xl !px-3.5 !py-1.5 !text-xs"
                  >
                    <Plus size={13} />
                    إضافة مندوب
                  </button>
                </div>
              </div>

              <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard
                  label="إجمالي العهدة اليومية"
                  value={egp(dailyReport.courierRows.reduce((s, r) => s + r.custodyAmount, 0))}
                  accent="amber"
                />
                <StatCard
                  label="تحصيل الأوردرات"
                  value={egp(dailyReport.courierRows.reduce((s, r) => s + r.collectedCash, 0))}
                  accent="dawly"
                />
                <StatCard
                  label="إجمالي المطلوب توريده"
                  value={egp(dailyReport.courierRows.reduce((s, r) => s + r.totalSettlement, 0))}
                  accent="emerald"
                />
                <StatCard
                  label="أرباح التوصيل للمناديب"
                  value={egp(dailyReport.courierRows.reduce((s, r) => s + r.earnings, 0))}
                />
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="py-2.5 pl-3 font-bold">المندوب</th>
                      <th className="px-3 py-2.5 font-bold">التليفون</th>
                      <th className="px-3 py-2.5 font-bold">الوسيلة</th>
                      <th className="px-3 py-2.5 font-bold">فتح الشفت</th>
                      <th className="px-3 py-2.5 font-bold">قفل الشفت</th>
                      <th className="px-3 py-2.5 font-bold">ساعات اليوم</th>
                      <th className="px-3 py-2.5 font-bold">الأوردرات</th>
                      <th className="px-3 py-2.5 font-bold">العهدة</th>
                      <th className="px-3 py-2.5 font-bold">التحصيل</th>
                      <th className="px-3 py-2.5 font-bold">المطلوب توريده</th>
                      <th className="px-3 py-2.5 font-bold">الأرباح</th>
                      <th className="py-2.5 pr-3 font-bold">الحالة / عهدة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {dailyReport.courierRows.map((row, idx) => {
                      const c = couriers[idx];
                      return (
                        <tr key={c?.id || row.phone} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 pl-3 font-extrabold text-slate-900 dark:text-white">{row.name}</td>
                          <td className="px-3 py-3 tabular-nums" dir="ltr">{row.phone}</td>
                          <td className="px-3 py-3">{row.vehicle}</td>
                          <td className="px-3 py-3 tabular-nums">{row.openedAt}</td>
                          <td className="px-3 py-3 tabular-nums">{row.closedAt}</td>
                          <td className="px-3 py-3 font-semibold tabular-nums">
                            {row.totalHours > 0 ? `${formatHoursAsHrMin(row.totalHours)} (${row.totalHours})` : '0'}
                          </td>
                          <td className="px-3 py-3 font-bold tabular-nums">{row.ordersCount}</td>
                          <td className="px-3 py-3 font-black tabular-nums text-amber-600 dark:text-amber-400">
                            {egp(row.custodyAmount)}
                          </td>
                          <td className="px-3 py-3 font-bold tabular-nums">{egp(row.collectedCash)}</td>
                          <td className="px-3 py-3 font-black tabular-nums text-dawly-600 dark:text-dawly-300">
                            {egp(row.totalSettlement)}
                          </td>
                          <td className="px-3 py-3 font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                            {egp(row.earnings)}
                          </td>
                          <td className="py-3 pr-3 font-bold">
                              <div className="flex items-center gap-2">
                                <span className={row.shiftStatus === 'في الشفت الآن' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}>
                                  {row.shiftStatus}
                                </span>
                                {c && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCustodyCourierId(c.id);
                                        setCustodyAmount(row.custodyAmount > 0 ? String(row.custodyAmount) : '');
                                        setCustodyNotes(row.custodyNotes || '');
                                      }}
                                      className="whitespace-nowrap rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-black text-amber-700 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300"
                                    >
                                      {row.custodyAmount > 0 ? 'تعديل عهدة' : '+ عهدة'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteTarget({ kind: 'courier', courier: c })}
                                      className="flex h-7 w-7 items-center justify-center rounded-lg bg-red-50 text-red-500 hover:bg-red-100 dark:bg-red-900/30"
                                      title="حذف المندوب"
                                      aria-label="حذف المندوب"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Daily Courier Custody Manager */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D121F]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-black text-slate-900 dark:text-white">
                    إضافة وتعديل عهدة المندوب اليومية ({reportDate})
                  </h2>
                  <p className="text-xs text-slate-400">
                    سجّل العهدة النقدية المستلمة لكل مندوب يومياً ليتم حساب إجمالي التوريد ونزولها تلقائياً في شيت الإكسل
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-900/50">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-500">المندوب</label>
                  <select
                    value={custodyCourierId}
                    onChange={(e) => setCustodyCourierId(e.target.value)}
                    className="input-field !py-2.5 !text-xs"
                  >
                    <option value="">اختر المندوب...</option>
                    {couriers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.phone})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-500">مبلغ العهدة (ج.م)</label>
                  <input
                    type="number"
                    min="0"
                    step="10"
                    value={custodyAmount}
                    onChange={(e) => setCustodyAmount(e.target.value)}
                    placeholder="مثال: 500"
                    className="input-field !py-2.5 !text-xs"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-500">ملاحظة (اختياري)</label>
                  <input
                    value={custodyNotes}
                    onChange={(e) => setCustodyNotes(e.target.value)}
                    placeholder="عهدة فكة أول الشفت..."
                    className="input-field !py-2.5 !text-xs"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={custodySaving}
                    onClick={() => void saveCourierCustody()}
                    className="btn-primary min-h-[42px] w-full !rounded-xl !py-2.5 !text-xs"
                  >
                    <Wallet size={14} />
                    {custodySaving ? 'جاري الحفظ...' : 'حفظ العهدة'}
                  </button>
                </div>
              </div>

              {dateCustodies.length > 0 && (
                <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
                  {dateCustodies.map((entry) => (
                    <div key={entry.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-extrabold text-slate-900 dark:text-white">
                          {entry.courier_name} · <span className="tabular-nums text-amber-600 dark:text-amber-400">{egp(entry.amount)}</span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {entry.notes ? `${entry.notes} · ` : ''}تاريخ {entry.date} · تحديث {formatDateTime(entry.updated_at)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCustodyCourierId(entry.courier_id);
                            setCustodyAmount(String(entry.amount));
                            setCustodyNotes(entry.notes || '');
                          }}
                          className="rounded-lg bg-slate-100 px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                        >
                          تعديل
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteCourierCustody(entry)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-500 hover:bg-red-100 dark:bg-red-900/30"
                          aria-label="حذف العهدة"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Detailed Shift History Log */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D121F]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-black text-slate-900 dark:text-white">
                  سجل الشفتات التفصيلي ({filteredShifts.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={shiftCourierFilter}
                    onChange={(e) => setShiftCourierFilter(e.target.value)}
                    className="input-field !w-auto !py-1.5 !text-xs"
                  >
                    <option value="all">كل المناديب</option>
                    {couriers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                    {(
                      [
                        { k: 'all', label: 'كل الأوقات' },
                        { k: 'today', label: 'النهاردة' },
                      ] as const
                    ).map((f) => (
                      <button
                        type="button"
                        key={f.k}
                        onClick={() => setShiftPeriodFilter(f.k)}
                        className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                          shiftPeriodFilter === f.k
                            ? 'bg-white text-dawly-600 shadow-xs dark:bg-[#111726] dark:text-dawly-300'
                            : 'text-slate-500'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {filteredShifts.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">لا توجد شفتات مطابقة للفلتر المحدد</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <th className="py-2.5 pl-3 font-bold">المندوب</th>
                        <th className="px-3 py-2.5 font-bold">وقت فتح الشفت</th>
                        <th className="px-3 py-2.5 font-bold">وقت قفل الشفت</th>
                        <th className="px-3 py-2.5 font-bold">المدة</th>
                        <th className="px-3 py-2.5 font-bold">الأوردرات المنفذة</th>
                        <th className="px-3 py-2.5 font-bold">أرباح الشفت</th>
                        <th className="py-2.5 pr-3 font-bold">الحالة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {filteredShifts.map((sh) => (
                        <tr key={sh.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 pl-3">
                            <div className="font-extrabold text-slate-900 dark:text-white">{sh.courier_name}</div>
                            <div className="text-[11px] text-slate-400 tabular-nums" dir="ltr">{sh.courier_phone}</div>
                          </td>
                          <td className="px-3 py-3 tabular-nums">{formatDateTime(sh.opened_at)}</td>
                          <td className="px-3 py-3 tabular-nums">
                            {sh.is_open ? 'مفتوح حتى الآن' : formatDateTime(sh.closed_at)}
                          </td>
                          <td className="px-3 py-3 tabular-nums font-semibold">
                            {formatDuration(sh.opened_at, sh.closed_at, nowMs)}
                          </td>
                          <td className="px-3 py-3 font-bold tabular-nums">{sh.orders_count} أوردر</td>
                          <td className="px-3 py-3 font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                            {egp(sh.earnings)}
                          </td>
                          <td className="py-3 pr-3 font-bold">
                            {sh.is_open ? (
                              <span className="text-emerald-600 dark:text-emerald-400">مفتوح</span>
                            ) : (
                              <span className="text-slate-500">مغلق</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: ORDERS & 10s AUTO-DISPATCH MONITOR */}
        {tab === 'orders' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D121F]">
              <div className="text-sm font-black text-slate-900 dark:text-white">
                مراقبة الطلبات والتوزيع التلقائي ({filteredOrders.length})
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="بحث برقم الطلب أو العميل..."
                    className="input-field !w-48 !py-1.5 !pr-9 !text-xs"
                  />
                </div>
                <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                  {(
                    [
                      { k: 'all', label: 'الكل' },
                      { k: 'live', label: `جارية (${liveOrders.length})` },
                      { k: 'done', label: 'منتهية' },
                    ] as const
                  ).map((f) => (
                    <button
                      type="button"
                      key={f.k}
                      onClick={() => setOrderFilter(f.k)}
                      className={`rounded-lg px-3 py-1 text-xs font-bold transition ${
                        orderFilter === f.k
                          ? 'bg-white text-dawly-600 shadow-xs dark:bg-[#111726] dark:text-dawly-300'
                          : 'text-slate-500'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {loading ? (
              <Loader2 className="mx-auto animate-spin text-dawly-500" size={26} />
            ) : filteredOrders.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-400 dark:border-slate-800 dark:bg-[#0D121F]">
                مفيش طلبات مطابقة حالياً
              </div>
            ) : (
              <div className="space-y-3">
                {filteredOrders.slice(0, 50).map((o) => {
                  const isDone = ['delivered', 'rejected', 'cancelled'].includes(o.status);
                  const secsLeft =
                    o.offered_courier_id && o.offered_at
                      ? Math.max(0, Math.min(20, Math.ceil((Date.parse(o.offered_at) + 20_000 - nowMs) / 1000)))
                      : 0;
                  const rejectedCount = Array.isArray(o.rejected_by) ? o.rejected_by.length : 0;

                  return (
                    <div
                      key={o.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D121F]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                          #{o.order_number} · {o.vendor_name || 'شحن خاص'}
                        </div>
                        <div className="flex items-center gap-2 text-xs font-bold">
                          <span className="text-slate-400 tabular-nums">{formatDateTime(o.created_at)}</span>
                          <span className="text-dawly-600 dark:text-dawly-300">· {STATUS_LABELS[o.status]}</span>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTarget({ kind: 'order', order: o })}
                            className="flex h-7 w-7 items-center justify-center rounded-lg bg-red-50 text-red-500 hover:bg-red-100 dark:bg-red-900/30"
                            title="حذف الطلب"
                            aria-label="حذف الطلب"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span>{o.user_name}</span>
                        <span>·</span>
                        <span dir="ltr">{o.user_phone}</span>
                        <span>·</span>
                        <span className="font-black text-slate-800 dark:text-slate-100 tabular-nums">
                          الإجمالي: {egp(o.total)} (توصيل {egp(o.delivery_fee)})
                        </span>
                      </div>
                      {o.address_text && (
                        <div className="mt-1 text-xs text-slate-400">
                          العنوان: {cleanAddressText(o.address_text) || o.address_text}
                        </div>
                      )}
                      {o.notes && (
                        <div className="mt-1.5 rounded-xl bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                          {o.notes}
                        </div>
                      )}

                      {o.pickup_photo_url && isSafeMediaUrl(o.pickup_photo_url) && (
                        <button
                          type="button"
                          onClick={() => setPhotoPreviewOrder(o)}
                          className="mt-2.5 flex w-full items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-right transition hover:bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                        >
                          <div className="flex items-center gap-2.5">
                            <img
                              src={o.pickup_photo_url}
                              alt={`صورة استلام طلب #${o.order_number}`}
                              className="h-11 w-11 shrink-0 rounded-lg object-cover ring-1 ring-emerald-300"
                            />
                            <div>
                              <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                                <Camera size={13} />
                                صورة استلام الأوردر من {o.vendor_name || 'المكان'}
                              </div>
                              {o.pickup_photo_at && (
                                <div className="text-[11px] text-emerald-600/80 dark:text-emerald-400/80 tabular-nums">
                                  {formatDateTime(o.pickup_photo_at)}
                                </div>
                              )}
                            </div>
                          </div>
                          <span className="text-[11px] font-black text-dawly-600 dark:text-dawly-300">عرض الصورة</span>
                        </button>
                      )}

                      {/* Auto-dispatch status strip */}
                      {!isDone && (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/50">
                          {o.courier_id ? (
                            <div className="font-extrabold text-emerald-600 dark:text-emerald-400">
                              تم القبول والتعيين للمندوب: {o.courier_name}
                            </div>
                          ) : o.offered_courier_id ? (
                            <div className="flex items-center gap-2 font-extrabold text-flame-600 dark:text-flame-400 tabular-nums">
                              <Timer size={14} />
                              <span>
                                معروض تلقائياً على أقرب مندوب ({o.offered_courier_name || 'مندوب'})
                                {typeof o.offer_distance_km === 'number' ? ` · ${o.offer_distance_km} كم` : ''}
                                {' '}· متبقي {secsLeft} ث
                              </span>
                            </div>
                          ) : (
                            <div className="font-bold text-amber-600 dark:text-amber-400">
                              جاري البحث عن أقرب مندوب متاح في الشفت...
                            </div>
                          )}

                          <div className="flex items-center gap-3">
                            {rejectedCount > 0 && !o.courier_id && (
                              <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                                تم التمرير بعد {rejectedCount} محاولة
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => cancelOrderAdmin(o)}
                              className="text-xs font-bold text-red-500 hover:underline"
                            >
                              إلغاء الطلب
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 3.2: CUSTOMERS DATABASE & EXCEL EXPORT */}
        {tab === 'customers' && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="إجمالي العملاء المسجلين" value={String(customers.length)} accent="dawly" />
              <StatCard
                label="عملاء ليهم أرقام موبايل"
                value={String(customers.filter((c) => Boolean(c.phone)).length)}
                accent="emerald"
              />
              <StatCard
                label="عملاء طلبوا أوردر واحد+"
                value={String(customers.filter((c) => c.orders_count > 0).length)}
              />
              <StatCard
                label="إجمالي مشتريات العملاء"
                value={egp(customers.reduce((s, c) => s + Number(c.total_spent || 0), 0))}
                accent="emerald"
              />
            </div>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D121F]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-black text-slate-900 dark:text-white">قاعدة بيانات العملاء وأرقامهم</h2>
                  <p className="text-xs text-slate-400">
                    تُسجل بيانات كل عميل تلقائياً عند الدخول أو إتمام أي طلب ويمكنك تصديرها في شيت إكسل
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      value={customerSearch}
                      onChange={(e) => setCustomerSearch(e.target.value)}
                      placeholder="ابحث بالاسم، الموبايل، الإيميل..."
                      className="input-field !w-56 !py-1.5 !pr-9 !text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={exportCustomersSheet}
                    disabled={filteredCustomers.length === 0}
                    className="flex min-h-[40px] items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-black text-white shadow-soft transition hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <FileSpreadsheet size={15} />
                    تنزيل شيت إكسل العملاء
                  </button>
                </div>
              </div>

              {filteredCustomers.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  {customerSearch ? `مفيش عميل مطابق لـ "${customerSearch}"` : 'لسه مفيش عملاء مسجلين'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="border-b border-slate-100 text-[11px] font-bold text-slate-400 dark:border-slate-800">
                      <tr>
                        <th className="py-2.5 pl-3">العميل</th>
                        <th className="py-2.5 pl-3">رقم الموبايل</th>
                        <th className="py-2.5 pl-3">البريد الإلكتروني</th>
                        <th className="py-2.5 pl-3">النقاط</th>
                        <th className="py-2.5 pl-3">عدد الطلبات</th>
                        <th className="py-2.5 pl-3">إجمالي الطلبات</th>
                        <th className="py-2.5">آخر طلب</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredCustomers.map((cust) => (
                        <tr key={`${cust.id}-${cust.phone}`}>
                          <td className="py-3 pl-3 font-extrabold text-slate-900 dark:text-white">
                            {cust.name || 'عميل الدولي'}
                          </td>
                          <td className="py-3 pl-3">
                            {cust.phone ? (
                              <a
                                href={sanitizeTelHref(cust.phone)}
                                dir="ltr"
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 font-extrabold text-dawly-600 tabular-nums hover:bg-dawly-50 dark:bg-slate-800 dark:text-dawly-300"
                              >
                                <Phone size={11} />
                                {cust.phone}
                              </a>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3 pl-3 text-slate-500 dark:text-slate-400" dir="ltr">
                            {cust.email || '—'}
                          </td>
                          <td className="py-3 pl-3 font-bold text-amber-600 tabular-nums">{cust.points || 0}</td>
                          <td className="py-3 pl-3 font-extrabold tabular-nums">{cust.orders_count}</td>
                          <td className="py-3 pl-3 font-black text-emerald-600 tabular-nums">
                            {egp(cust.total_spent)}
                          </td>
                          <td className="py-3 text-slate-400 tabular-nums">
                            {formatDateTime(cust.last_order_at || cust.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3.5: RESTAURANTS MANAGEMENT & ORDER TOTALS */}
        {tab === 'restaurants' && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="إجمالي المطاعم المسجلة" value={String(restaurants.length)} accent="dawly" />
              <StatCard
                label="المطاعم الشغالة الآن"
                value={String(mergedRestaurants.filter((r) => r.staff_active).length)}
                accent="emerald"
              />
              <StatCard
                label="إجمالي أوردرات المطاعم"
                value={String(mergedRestaurants.reduce((s, r) => s + r.orders_count, 0))}
              />
              <StatCard
                label="إجمالي مبيعات المطاعم"
                value={egp(mergedRestaurants.reduce((s, r) => s + r.revenue_total, 0))}
                accent="emerald"
              />
            </div>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D121F]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-black text-slate-900 dark:text-white">المطاعم وإجمالي الأوردرات</h2>
                  <p className="text-xs text-slate-400">إضافة مطاعم جديدة ومتابعة عدد الطلبات والمبيعات لكل مطعم</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      value={restSearch}
                      onChange={(e) => setRestSearch(e.target.value)}
                      placeholder="ابحث باسم المطعم..."
                      className="input-field !w-44 !py-1.5 !pr-9 !text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCreating(creating === 'restaurant' ? null : 'restaurant');
                      setMsg(null);
                    }}
                    className="btn-primary min-h-[38px] !rounded-xl !px-3.5 !py-1.5 !text-xs"
                  >
                    <Plus size={13} />
                    إضافة مطعم جديد
                  </button>
                </div>
              </div>

              {creating === 'restaurant' && (
                <div className="mb-5 space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/50">
                  <div className="text-xs font-black text-slate-700 dark:text-slate-200">بيانات المطعم الجديد</div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      value={newRestName}
                      onChange={(e) => setNewRestName(e.target.value)}
                      placeholder="اسم المطعم (مثال: برجر هاوس)"
                      className="input-field"
                    />
                    <select
                      value={newRestCategory}
                      onChange={(e) => setNewRestCategory(e.target.value)}
                      className="input-field"
                    >
                      {RESTAURANT_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          التصنيف: {c}
                        </option>
                      ))}
                    </select>
                    <input
                      value={newRestAddress}
                      onChange={(e) => setNewRestAddress(e.target.value)}
                      placeholder="عنوان المطعم في طنطا (نقطة الاستلام)"
                      className="input-field sm:col-span-2"
                    />
                    <input
                      value={newLogin}
                      onChange={(e) => setNewLogin(e.target.value)}
                      placeholder="إيميل المطعم للدخول (مثال: shop@aldawly.com)"
                      className="input-field"
                      dir="ltr"
                    />
                    <input
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      placeholder="كلمة السر (6 حروف على الأقل)"
                      className="input-field"
                      dir="ltr"
                    />
                    <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                      <label className="btn-outline min-h-[40px] cursor-pointer !rounded-xl !px-3.5 !py-2 !text-xs">
                        <ImagePlus size={14} />
                        {restUploading ? 'جاري التحميل...' : 'رفع صورة المطعم من الجهاز'}
                        <input type="file" accept="image/*" onChange={(e) => void handleCatalogImageUpload('restaurant', e)} className="hidden" />
                      </label>
                      <input
                        value={newRestImage}
                        onChange={(e) => setNewRestImage(e.target.value)}
                        placeholder="أو لينك صورة المطعم (اختياري)"
                        className="input-field flex-1"
                        dir="ltr"
                      />
                      {newRestImage && isSafeMediaUrl(newRestImage) && (
                        <img src={newRestImage} alt="معاينة المطعم" className="h-10 w-10 rounded-xl object-cover ring-1 ring-slate-200" />
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={createAccount} className="btn-primary flex-1 !py-2.5 !text-xs">
                      حفظ وإضافة المطعم
                    </button>
                    <button type="button" onClick={() => setCreating(null)} className="btn-outline !rounded-xl !px-4 !py-2.5 !text-xs">
                      إلغاء
                    </button>
                  </div>
                </div>
              )}

              {mergedRestaurants.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">مفيش مطاعم مسجلة حالياً</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <th className="py-2.5 pl-3 font-bold">المطعم</th>
                        <th className="px-3 py-2.5 font-bold">التصنيف</th>
                        <th className="px-3 py-2.5 font-bold">الأصناف</th>
                        <th className="px-3 py-2.5 font-bold">إجمالي الأوردرات</th>
                        <th className="px-3 py-2.5 font-bold">إجمالي المبيعات</th>
                        <th className="px-3 py-2.5 font-bold">حساب الدخول</th>
                        <th className="py-2.5 pr-3 font-bold">إدارة وحذف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {mergedRestaurants.map((r) => {
                        const matchedStaff = staff.find((s) => s.id === r.staff_id);
                        const prodCount = allProducts.filter((p) => p.vendor_id === r.id).length;
                        return (
                          <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-3 pl-3">
                              <div className="flex items-center gap-2.5">
                                {r.image_url && isSafeMediaUrl(r.image_url) ? (
                                  <img src={r.image_url} alt={r.name} className="h-10 w-10 shrink-0 rounded-xl object-cover" />
                                ) : (
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-dawly-50 text-dawly-600 dark:bg-dawly-900/40">
                                    <Store size={16} />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="font-extrabold text-slate-900 dark:text-white">{r.name}</div>
                                  {r.address && <div className="truncate text-[11px] text-slate-400">{r.address}</div>}
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-3 font-semibold text-slate-600 dark:text-slate-300">{r.category || 'عام'}</td>
                            <td className="px-3 py-3">
                              <button
                                type="button"
                                onClick={() =>
                                  setMenuVendorTarget({
                                    vendorType: 'restaurant',
                                    vendorId: r.id,
                                    vendorName: r.name,
                                    defaultCategory: r.category,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-black text-amber-700 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300"
                              >
                                <UtensilsCrossed size={11} />
                                المنيو ({prodCount})
                              </button>
                            </td>
                            <td className="px-3 py-3">
                              <span className="inline-flex items-center rounded-lg bg-dawly-50 px-2.5 py-1 text-xs font-black tabular-nums text-dawly-700 dark:bg-dawly-900/40 dark:text-dawly-200">
                                {r.orders_count} أوردر
                              </span>
                            </td>
                            <td className="px-3 py-3 font-black tabular-nums text-slate-900 dark:text-white">
                              {egp(r.revenue_total)}
                            </td>
                            <td className="px-3 py-3 text-[11px] text-slate-500 tabular-nums" dir="ltr">
                              {r.login_email || '—'}
                            </td>
                            <td className="py-3 pr-3">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const url = `${window.location.origin}/restaurant?vendor=${encodeURIComponent(r.id)}`;
                                    navigator.clipboard?.writeText(url).catch(() => {});
                                    setMsg({
                                      text: `تم نسخ رابط لوحة مطعم "${r.name}" — تقدر تبعته للمطعم للدخول المباشر لإدارة الطلبات والمنيو`,
                                      kind: 'ok',
                                    });
                                  }}
                                  className="flex h-8 items-center gap-1 rounded-lg bg-dawly-50 px-2.5 text-[11px] font-extrabold text-dawly-600 transition hover:bg-dawly-100 dark:bg-dawly-950/50 dark:text-dawly-300"
                                  title="نسخ رابط لوحة المطعم"
                                >
                                  <Link2 size={12} />
                                  الرابط
                                </button>
                                {matchedStaff && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPasswordTarget(matchedStaff);
                                        setPasswordDraft('');
                                        setPasswordErr(null);
                                      }}
                                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                                      title="تغيير كلمة السر"
                                      aria-label="تغيير كلمة السر"
                                    >
                                      <Lock size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => toggleStaff(matchedStaff)}
                                      className={`flex min-h-[32px] items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-black transition ${
                                        matchedStaff.is_active
                                          ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30'
                                          : 'bg-red-50 text-red-500 dark:bg-red-900/30'
                                      }`}
                                    >
                                      <Power size={11} />
                                      {matchedStaff.is_active ? 'شغال' : 'موقوف'}
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmDeleteTarget({
                                      kind: 'vendor',
                                      vendorType: 'restaurant',
                                      id: r.id,
                                      name: r.name,
                                      loginEmail: r.login_email,
                                    })
                                  }
                                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-500 hover:bg-red-100 dark:bg-red-900/30"
                                  title="حذف المطعم بالكامل"
                                  aria-label={`حذف ${r.name}`}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Stores / Supermarkets Management */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D121F]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-black text-slate-900 dark:text-white">
                    السوبر ماركت والمتاجر ({storesList.length})
                  </h2>
                  <p className="text-xs text-slate-400">إضافة، تعديل منتجات، أو حذف أي ماركت من التطبيق</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCreating(creating === 'store' ? null : 'store');
                    setMsg(null);
                  }}
                  className="btn-primary min-h-[38px] !rounded-xl !px-3.5 !py-1.5 !text-xs"
                >
                  <Plus size={13} />
                  إضافة سوبر ماركت
                </button>
              </div>

              {creating === 'store' && (
                <div className="mb-5 space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/50">
                  <div className="text-xs font-black text-slate-700 dark:text-slate-200">بيانات المتجر الجديد</div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      value={newStoreName}
                      onChange={(e) => setNewStoreName(e.target.value)}
                      placeholder="اسم المتجر (مثال: هايبر طنطا)"
                      className="input-field"
                    />
                    <input
                      value={newStoreType}
                      onChange={(e) => setNewStoreType(e.target.value)}
                      placeholder="النوع (سوبر ماركت، خضار وفاكهة...)"
                      className="input-field"
                    />
                    <input
                      value={newStoreAddress}
                      onChange={(e) => setNewStoreAddress(e.target.value)}
                      placeholder="العنوان في طنطا"
                      className="input-field sm:col-span-2"
                    />
                    <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                      <label className="btn-outline min-h-[40px] cursor-pointer !rounded-xl !px-3.5 !py-2 !text-xs">
                        <ImagePlus size={14} />
                        {restUploading ? 'جاري التحميل...' : 'رفع صورة المتجر'}
                        <input type="file" accept="image/*" onChange={(e) => void handleCatalogImageUpload('store', e)} className="hidden" />
                      </label>
                      <input
                        value={newStoreImage}
                        onChange={(e) => setNewStoreImage(e.target.value)}
                        placeholder="أو لينك الصورة (اختياري)"
                        className="input-field flex-1"
                        dir="ltr"
                      />
                      {newStoreImage && isSafeMediaUrl(newStoreImage) && (
                        <img src={newStoreImage} alt="معاينة المتجر" className="h-10 w-10 rounded-xl object-cover ring-1 ring-slate-200" />
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={createAccount} className="btn-primary flex-1 !py-2.5 !text-xs">
                      حفظ وإضافة المتجر
                    </button>
                    <button type="button" onClick={() => setCreating(null)} className="btn-outline !rounded-xl !px-4 !py-2.5 !text-xs">
                      إلغاء
                    </button>
                  </div>
                </div>
              )}

              {storesList.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">مفيش متاجر مسجلة</div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {storesList.map((st) => {
                    const count = allProducts.filter((p) => p.vendor_id === st.id).length;
                    return (
                      <div key={st.id} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 p-3 dark:border-slate-800">
                        <div className="flex min-w-0 items-center gap-2.5">
                          {st.image_url && isSafeMediaUrl(st.image_url) ? (
                            <img src={st.image_url} alt={st.name} className="h-11 w-11 shrink-0 rounded-xl object-cover" />
                          ) : (
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800">
                              <Store size={16} />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="truncate text-xs font-extrabold text-slate-900 dark:text-white">{st.name}</div>
                            <div className="truncate text-[11px] text-slate-400">
                              {st.store_type || 'سوبر ماركت'} · {st.address || 'طنطا'}
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setMenuVendorTarget({
                                vendorType: 'store',
                                vendorId: st.id,
                                vendorName: st.name,
                                defaultCategory: st.store_type || 'بقالة',
                              })
                            }
                            className="rounded-lg bg-dawly-50 px-2.5 py-1.5 text-[11px] font-extrabold text-dawly-600 hover:bg-dawly-100 dark:bg-dawly-950/50 dark:text-dawly-300"
                          >
                            المنتجات ({count})
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeleteTarget({
                                kind: 'vendor',
                                vendorType: 'store',
                                id: st.id,
                                name: st.name,
                              })
                            }
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-500 hover:bg-red-100 dark:bg-red-900/30"
                            title="حذف المتجر"
                            aria-label={`حذف ${st.name}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Pharmacies Management */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D121F]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-black text-slate-900 dark:text-white">
                    الصيدليات ({pharmaciesList.length})
                  </h2>
                  <p className="text-xs text-slate-400">إضافة صيدلية أو إدارة الأدوية وحذف أي صيدلية من التطبيق</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCreating(creating === 'pharmacy' ? null : 'pharmacy');
                    setMsg(null);
                  }}
                  className="btn-primary min-h-[38px] !rounded-xl !px-3.5 !py-1.5 !text-xs"
                >
                  <Plus size={13} />
                  إضافة صيدلية
                </button>
              </div>

              {creating === 'pharmacy' && (
                <div className="mb-5 space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/50">
                  <div className="text-xs font-black text-slate-700 dark:text-slate-200">بيانات الصيدلية الجديدة</div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      value={newPharmName}
                      onChange={(e) => setNewPharmName(e.target.value)}
                      placeholder="اسم الصيدلية (مثال: صيدلية الشفاء)"
                      className="input-field"
                    />
                    <input
                      value={newPharmAddress}
                      onChange={(e) => setNewPharmAddress(e.target.value)}
                      placeholder="العنوان في طنطا"
                      className="input-field"
                    />
                    <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                      <label className="btn-outline min-h-[40px] cursor-pointer !rounded-xl !px-3.5 !py-2 !text-xs">
                        <ImagePlus size={14} />
                        {restUploading ? 'جاري التحميل...' : 'رفع صورة الصيدلية'}
                        <input type="file" accept="image/*" onChange={(e) => void handleCatalogImageUpload('pharmacy', e)} className="hidden" />
                      </label>
                      <input
                        value={newPharmImage}
                        onChange={(e) => setNewPharmImage(e.target.value)}
                        placeholder="أو لينك الصورة (اختياري)"
                        className="input-field flex-1"
                        dir="ltr"
                      />
                      {newPharmImage && isSafeMediaUrl(newPharmImage) && (
                        <img src={newPharmImage} alt="معاينة الصيدلية" className="h-10 w-10 rounded-xl object-cover ring-1 ring-slate-200" />
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={createAccount} className="btn-primary flex-1 !py-2.5 !text-xs">
                      حفظ وإضافة الصيدلية
                    </button>
                    <button type="button" onClick={() => setCreating(null)} className="btn-outline !rounded-xl !px-4 !py-2.5 !text-xs">
                      إلغاء
                    </button>
                  </div>
                </div>
              )}

              {pharmaciesList.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">مفيش صيدليات مسجلة</div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {pharmaciesList.map((ph) => {
                    const count = allProducts.filter((p) => p.vendor_id === ph.id).length;
                    return (
                      <div key={ph.id} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-100 p-3 dark:border-slate-800">
                        <div className="flex min-w-0 items-center gap-2.5">
                          {ph.image_url && isSafeMediaUrl(ph.image_url) ? (
                            <img src={ph.image_url} alt={ph.name} className="h-11 w-11 shrink-0 rounded-xl object-cover" />
                          ) : (
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-950/40">
                              <Store size={16} />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="truncate text-xs font-extrabold text-slate-900 dark:text-white">{ph.name}</div>
                            <div className="truncate text-[11px] text-slate-400">{ph.address || 'طنطا'}</div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setMenuVendorTarget({
                                vendorType: 'pharmacy',
                                vendorId: ph.id,
                                vendorName: ph.name,
                                defaultCategory: 'أدوية وعناية',
                              })
                            }
                            className="rounded-lg bg-dawly-50 px-2.5 py-1.5 text-[11px] font-extrabold text-dawly-600 hover:bg-dawly-100 dark:bg-dawly-950/50 dark:text-dawly-300"
                          >
                            الأصناف ({count})
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDeleteTarget({
                                kind: 'vendor',
                                vendorType: 'pharmacy',
                                id: ph.id,
                                name: ph.name,
                              })
                            }
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-500 hover:bg-red-100 dark:bg-red-900/30"
                            title="حذف الصيدلية"
                            aria-label={`حذف ${ph.name}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3.8: IN-APP ADS MANAGER */}
        {tab === 'ads' && (
          <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D121F]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white">إدارة صور الإعلانات داخل التطبيق</h2>
                <p className="text-xs text-slate-400">
                  الصور بتتعرض ورا بعض في الصفحة الرئيسية، والضغط على «اطلب الآن» يحول العميل للمطعم أو المتجر فوراً
                </p>
              </div>
              <button
                type="button"
                onClick={() => (adFormOpen ? setAdFormOpen(false) : openNewAdForm())}
                className="btn-primary min-h-[40px] !rounded-xl !px-3.5 !py-1.5 !text-xs"
              >
                <Plus size={13} />
                {adFormOpen ? 'إغلاق النموذج' : 'إضافة إعلان جديد'}
              </button>
            </div>

            {adFormOpen && (
              <div className="space-y-4 rounded-2xl border border-dawly-200 bg-slate-50 p-4 dark:border-dawly-900/40 dark:bg-slate-900/60">
                <div className="text-xs font-black text-slate-800 dark:text-slate-100">
                  {editingAdId ? 'تعديل الإعلان' : 'إعلان جديد'}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-500">المطعم أو المتجر المرتبط بالإعلان</label>
                    <select
                      value={adVendorKey}
                      onChange={(e) => setAdVendorKey(e.target.value)}
                      className="input-field"
                    >
                      <option value="">اختر الجهة...</option>
                      <optgroup label="المطاعم">
                        {vendorOptions
                          .filter((v) => v.vendor_type === 'restaurant')
                          .map((v) => (
                            <option key={v.key} value={v.key}>
                              {v.name}
                            </option>
                          ))}
                      </optgroup>
                      <optgroup label="السوبر ماركت والمتاجر">
                        {vendorOptions
                          .filter((v) => v.vendor_type === 'store')
                          .map((v) => (
                            <option key={v.key} value={v.key}>
                              {v.name}
                            </option>
                          ))}
                      </optgroup>
                      <optgroup label="الصيدليات">
                        {vendorOptions
                          .filter((v) => v.vendor_type === 'pharmacy')
                          .map((v) => (
                            <option key={v.key} value={v.key}>
                              {v.name}
                            </option>
                          ))}
                      </optgroup>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-500">عنوان الإعلان (اختياري)</label>
                    <input
                      value={adTitle}
                      onChange={(e) => setAdTitle(e.target.value)}
                      placeholder="مثال: وجبة السماش المزدوج"
                      className="input-field"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-bold text-slate-500">وصف مختصر يظهر تحت العنوان (اختياري)</label>
                    <input
                      value={adSubtitle}
                      onChange={(e) => setAdSubtitle(e.target.value)}
                      placeholder="مثال: خصم خاص لفترة محدودة أو توصيل سريع"
                      className="input-field"
                    />
                  </div>

                  <div className="space-y-2 sm:col-span-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="btn-primary min-h-[40px] cursor-pointer !rounded-xl !px-3.5 !py-2 !text-xs">
                        <ImagePlus size={14} />
                        {adUploading ? 'جاري ضغط الصورة...' : 'اختيار صورة من الجهاز'}
                        <input type="file" accept="image/*" onChange={handleAdImageUpload} className="hidden" />
                      </label>
                      {(() => {
                        const matched = vendorOptions.find((v) => v.key === adVendorKey);
                        if (!matched?.image_url) return null;
                        return (
                          <button
                            type="button"
                            onClick={() => setAdImageUrl(matched.image_url || '')}
                            className="btn-outline min-h-[40px] !rounded-xl !px-3.5 !py-2 !text-xs"
                          >
                            استخدام صورة {matched.name}
                          </button>
                        );
                      })()}
                      <input
                        value={adImageUrl}
                        onChange={(e) => setAdImageUrl(e.target.value)}
                        placeholder="أو الصق لينك الصورة هنا..."
                        className="input-field min-w-[200px] flex-1"
                        dir="ltr"
                      />
                    </div>

                    {adImageUrl && isSafeMediaUrl(adImageUrl) && (
                      <div className="relative h-44 w-full overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
                        <img src={adImageUrl} alt="معاينة الإعلان" className="h-full w-full object-cover" />
                        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-transparent" />
                        <div className="absolute inset-x-4 bottom-3 flex items-end justify-between gap-2">
                          <div className="text-white">
                            <div className="text-sm font-black">
                              {adTitle.trim() || vendorOptions.find((v) => v.key === adVendorKey)?.name || 'عنوان الإعلان'}
                            </div>
                            {adSubtitle.trim() && <div className="text-[11px] text-white/80">{adSubtitle.trim()}</div>}
                          </div>
                          <span className="rounded-xl bg-flame-500 px-3 py-1.5 text-xs font-black text-white">اطلب الآن</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex gap-2">
                  <button type="button" onClick={saveAd} className="btn-primary flex-1 !py-2.5 !text-xs">
                    {editingAdId ? 'حفظ التعديلات' : 'نشر الإعلان بالتطبيق'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdFormOpen(false);
                      setEditingAdId(null);
                    }}
                    className="btn-outline !rounded-xl !px-4 !py-2.5 !text-xs"
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            )}

            {ads.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                لا توجد إعلانات مضافة بعد — أضف أول صورة إعلان لعرضها بالصفحة الرئيسية
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {ads.map((ad, index) => (
                  <div
                    key={ad.id}
                    className={`overflow-hidden rounded-2xl border transition ${
                      ad.is_active
                        ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111726]'
                        : 'border-slate-200/70 bg-slate-50 opacity-70 dark:border-slate-800 dark:bg-slate-900/40'
                    }`}
                  >
                    <div className="relative h-36 w-full bg-slate-100 dark:bg-slate-800">
                      {isSafeMediaUrl(ad.image_url) ? (
                        <img src={ad.image_url} alt={ad.title} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-slate-200 text-slate-400 dark:bg-slate-800">
                          <Megaphone size={24} />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-transparent to-transparent" />
                      <div className="absolute right-3 top-3 rounded-lg bg-slate-900/80 px-2 py-0.5 text-[10px] font-extrabold text-white backdrop-blur-xs">
                        #{index + 1} · {ad.vendor_type === 'restaurant' ? 'مطعم' : ad.vendor_type === 'store' ? 'متجر' : 'صيدلية'}
                      </div>
                      <div className="absolute inset-x-3 bottom-2.5 flex items-end justify-between gap-2">
                        <div className="min-w-0 text-white">
                          <div className="truncate text-sm font-black">{ad.title || ad.vendor_name}</div>
                          <div className="truncate text-[11px] text-white/80">{ad.vendor_name}</div>
                        </div>
                        <span className="shrink-0 rounded-lg bg-flame-500 px-2.5 py-1 text-[11px] font-black text-white">
                          اطلب الآن
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => reorderAd(ad.id, 'up')}
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 disabled:opacity-30 dark:bg-slate-800 dark:text-slate-300"
                          title="تحريك للأعلى"
                          aria-label="تحريك للأعلى"
                        >
                          <ChevronUp size={14} />
                        </button>
                        <button
                          type="button"
                          disabled={index === ads.length - 1}
                          onClick={() => reorderAd(ad.id, 'down')}
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 disabled:opacity-30 dark:bg-slate-800 dark:text-slate-300"
                          title="تحريك للأسفل"
                          aria-label="تحريك للأسفل"
                        >
                          <ChevronDown size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditAdForm(ad)}
                          className="flex h-8 items-center gap-1 rounded-lg bg-dawly-50 px-2.5 text-[11px] font-bold text-dawly-600 dark:bg-dawly-900/40 dark:text-dawly-300"
                        >
                          <Pencil size={12} />
                          تعديل
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleAdActive(ad)}
                          className={`flex h-8 items-center gap-1 rounded-lg px-2.5 text-[11px] font-black transition ${
                            ad.is_active
                              ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30'
                              : 'bg-amber-50 text-amber-600 dark:bg-amber-900/30'
                          }`}
                        >
                          <Power size={11} />
                          {ad.is_active ? 'معروض' : 'متوقف'}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteAd(ad)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-500 hover:bg-red-100 dark:bg-red-900/30"
                          title="حذف الإعلان"
                          aria-label="حذف الإعلان"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Promo / Discount Codes Manager */}
            <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-800">
              <div className="mb-3">
                <h3 className="text-sm font-black text-slate-900 dark:text-white">أكواد الخصم والكوبونات ({promos.length})</h3>
                <p className="text-xs text-slate-400">إضافة أو تعطيل أو حذف أي كود خصم يظهر للعملاء عند الدفع</p>
              </div>
              <div className="mb-4 grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900/50">
                <input
                  value={promoCodeInput}
                  onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                  placeholder="الكود (مثال: TANTA15)"
                  className="input-field !py-2 !text-xs font-extrabold uppercase"
                  dir="ltr"
                />
                <input
                  type="number"
                  min="1"
                  max="90"
                  value={promoDiscountInput}
                  onChange={(e) => setPromoDiscountInput(e.target.value)}
                  placeholder="نسبة الخصم (%)"
                  className="input-field !py-2 !text-xs font-extrabold tabular-nums"
                  dir="ltr"
                />
                <button
                  type="button"
                  onClick={() => void savePromoAdmin()}
                  className="btn-primary min-h-[40px] !rounded-xl !py-2 !text-xs"
                >
                  <Plus size={13} />
                  حفظ الكود
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {promos.map((pr) => (
                  <div
                    key={pr.id || pr.code}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 px-3.5 py-2.5 text-xs dark:border-slate-800"
                  >
                    <div>
                      <div className="font-black text-slate-900 dark:text-white" dir="ltr">
                        {pr.code} · <span className="text-flame-500">{pr.discount_percent}%</span>
                      </div>
                      <div className="text-[11px] text-slate-400">{pr.is_active ? 'مفعل للعملاء' : 'متوقف'}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void togglePromoAdmin(pr)}
                        className={`rounded-lg px-2 py-1 text-[11px] font-black ${
                          pr.is_active ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30' : 'bg-amber-50 text-amber-600 dark:bg-amber-900/30'
                        }`}
                      >
                        {pr.is_active ? 'مفعل' : 'متوقف'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteTarget({ kind: 'promo', promo: pr })}
                        className="flex h-7 w-7 items-center justify-center rounded-lg bg-red-50 text-red-500 hover:bg-red-100 dark:bg-red-900/30"
                        title="حذف الكود"
                        aria-label={`حذف ${pr.code}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* TAB 4: ACCOUNTS (ADD COURIERS & RESTAURANTS) */}
        {tab === 'accounts' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D121F]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-black text-slate-900 dark:text-white">حسابات المناديب والمطاعم</h2>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreating(creating === 'courier' ? null : 'courier');
                    setMsg(null);
                  }}
                  className="btn-primary min-h-[40px] !rounded-xl !px-3.5 !py-1.5 !text-xs"
                >
                  <Plus size={13} />
                  إضافة مندوب
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreating(creating === 'restaurant' ? null : 'restaurant');
                    setMsg(null);
                  }}
                  className="btn-outline min-h-[40px] !rounded-xl !px-3.5 !py-1.5 !text-xs"
                >
                  <Plus size={13} />
                  إضافة مطعم
                </button>
              </div>
            </div>

            {creating === 'courier' && (
              <div className="mb-5 space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/50">
                <div className="text-xs font-black text-slate-700 dark:text-slate-200">إضافة مندوب جديد</div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    value={newCourierName}
                    onChange={(e) => setNewCourierName(e.target.value)}
                    placeholder="اسم المندوب الكامل"
                    className="input-field"
                  />
                  <input
                    value={newCourierPhone}
                    onChange={(e) => setNewCourierPhone(e.target.value.replace(/\D/g, '').slice(0, 11))}
                    placeholder="رقم التليفون (11 رقم للدخول — مثال 01012345678)"
                    className="input-field"
                    inputMode="numeric"
                    dir="ltr"
                  />
                  <select
                    value={newCourierVehicle}
                    onChange={(e) => setNewCourierVehicle(e.target.value)}
                    className="input-field"
                  >
                    {VEHICLES.map((v) => (
                      <option key={v} value={v}>
                        الوسيلة: {v}
                      </option>
                    ))}
                  </select>
                  <input
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    placeholder="كلمة السر (6 حروف على الأقل)"
                    className="input-field"
                    dir="ltr"
                  />
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={createAccount} className="btn-primary flex-1 !py-2.5 !text-xs">
                    حفظ وإضافة المندوب
                  </button>
                  <button type="button" onClick={() => setCreating(null)} className="btn-outline !rounded-xl !px-4 !py-2.5 !text-xs">
                    إلغاء
                  </button>
                </div>
              </div>
            )}

            {creating === 'restaurant' && (
              <div className="mb-5 space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/50">
                <div className="text-xs font-black text-slate-700 dark:text-slate-200">إضافة مطعم جديد</div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    value={newRestName}
                    onChange={(e) => setNewRestName(e.target.value)}
                    placeholder="اسم المطعم (مثال: برجر هاوس)"
                    className="input-field"
                  />
                  <select
                    value={newRestCategory}
                    onChange={(e) => setNewRestCategory(e.target.value)}
                    className="input-field"
                  >
                    {RESTAURANT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        التصنيف: {c}
                      </option>
                    ))}
                  </select>
                  <input
                    value={newRestAddress}
                    onChange={(e) => setNewRestAddress(e.target.value)}
                    placeholder="عنوان المطعم في طنطا (نقطة الاستلام)"
                    className="input-field sm:col-span-2"
                  />
                  <input
                    value={newLogin}
                    onChange={(e) => setNewLogin(e.target.value)}
                    placeholder="إيميل المطعم للدخول (مثال: shop@aldawly.com)"
                    className="input-field"
                    dir="ltr"
                  />
                  <input
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    placeholder="كلمة السر (6 حروف على الأقل)"
                    className="input-field"
                    dir="ltr"
                  />
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={createAccount} className="btn-primary flex-1 !py-2.5 !text-xs">
                    حفظ وإضافة المطعم
                  </button>
                  <button type="button" onClick={() => setCreating(null)} className="btn-outline !rounded-xl !px-4 !py-2.5 !text-xs">
                    إلغاء
                  </button>
                </div>
              </div>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {staff.map((s) => (
                <div key={s.id} className="flex items-center gap-3 py-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-dawly-50 text-dawly-500 dark:bg-dawly-900/40">
                    {s.role === 'courier' ? <Bike size={17} /> : <Store size={17} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold text-slate-900 dark:text-white">{s.display_name}</div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400">
                      <span>{s.role === 'courier' ? 'مندوب' : 'مطعم'}</span>
                      <span>·</span>
                      <span dir="ltr" className="tabular-nums">{s.login_name}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPasswordTarget(s);
                      setPasswordDraft('');
                      setPasswordErr(null);
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800"
                    aria-label="تغيير كلمة السر"
                    title="تغيير كلمة السر"
                  >
                    <Lock size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleStaff(s)}
                    className={`flex min-h-[36px] items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-black transition ${
                      s.is_active ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30' : 'bg-red-50 text-red-500 dark:bg-red-900/30'
                    }`}
                  >
                    <Power size={12} />
                    {s.is_active ? 'شغال' : 'موقوف'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const matchedCourier =
                        s.role === 'courier' && s.account_id
                          ? couriers.find((c) => c.id === s.account_id)
                          : undefined;
                      if (matchedCourier) {
                        setConfirmDeleteTarget({ kind: 'courier', courier: matchedCourier });
                      } else {
                        setConfirmDeleteTarget({ kind: 'staff', staffRow: s });
                      }
                    }}
                    className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50 text-red-500 hover:bg-red-100 dark:bg-red-900/30"
                    title="حذف الحساب"
                    aria-label={`حذف ${s.display_name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              {staff.length === 0 && !loading && (
                <div className="py-6 text-center text-xs text-gray-400">مفيش حسابات — اعمل أول حساب من الزراير فوق</div>
              )}
            </div>
          </section>
        )}

        {/* TAB 5: DELIVERY ZONES & KM PRICING */}
        {tab === 'zones' && (
          <div className="space-y-5">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D121F]">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-dawly-50 text-dawly-600 dark:bg-dawly-950/50 dark:text-dawly-300">
                    <Calculator size={18} />
                  </div>
                  <div>
                    <h2 className="text-sm font-black text-slate-900 dark:text-white">
                      تسعير التوصيل بالكيلومتر (تُضبط مرة واحدة من هنا)
                    </h2>
                    <p className="text-xs text-slate-400">
                      حدّد سعر البداية وسعر الكيلو مرة واحدة وسيتطبق تلقائياً ويظهر في فاتورة كل عميل
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-900/50">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-500">سعر البداية (جنيه)</label>
                  <input
                    type="number"
                    min="0"
                    max="200"
                    step="0.5"
                    value={pricingDraft.basePrice}
                    onChange={(e) =>
                      setPricingDraft((p) => ({ ...p, basePrice: Number(e.target.value) }))
                    }
                    className="input-field !py-2.5 !text-xs font-extrabold tabular-nums"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-500">سعر كل كيلومتر (جنيه / كم)</label>
                  <input
                    type="number"
                    min="0"
                    max="50"
                    step="0.5"
                    value={pricingDraft.pricePerKm}
                    onChange={(e) =>
                      setPricingDraft((p) => ({ ...p, pricePerKm: Number(e.target.value) }))
                    }
                    className="input-field !py-2.5 !text-xs font-extrabold tabular-nums"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-500">الحد الأدنى للتوصيل (جنيه)</label>
                  <input
                    type="number"
                    min="0"
                    max="250"
                    step="1"
                    value={pricingDraft.minFee}
                    onChange={(e) =>
                      setPricingDraft((p) => ({ ...p, minFee: Number(e.target.value) }))
                    }
                    className="input-field !py-2.5 !text-xs font-extrabold tabular-nums"
                    dir="ltr"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={pricingSaving}
                    onClick={() => void saveDeliveryPricingConfig()}
                    className="btn-primary min-h-[42px] w-full !rounded-xl !py-2.5 !text-xs"
                  >
                    {pricingSaving ? 'جاري الحفظ...' : 'حفظ التسعيرة'}
                  </button>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[1, 3, 5, 10].map((km) => {
                  const baseVal = Number.isFinite(pricingDraft.basePrice) ? Math.max(0, pricingDraft.basePrice) : 0;
                  const perKmVal = Number.isFinite(pricingDraft.pricePerKm) ? Math.max(0, pricingDraft.pricePerKm) : 0;
                  const minVal = Number.isFinite(pricingDraft.minFee) ? Math.max(0, pricingDraft.minFee) : 0;
                  const fee = Math.min(250, Math.max(minVal, Math.round(baseVal + km * perKmVal)));
                  return (
                    <div
                      key={km}
                      className="rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-center dark:border-slate-800 dark:bg-slate-900/40"
                    >
                      <div className="text-[11px] font-bold text-slate-500 tabular-nums">مسافة {km} كم</div>
                      <div className="mt-0.5 text-sm font-black text-dawly-600 tabular-nums dark:text-dawly-300">
                        {egp(fee)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D121F]">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MapPin size={18} className="text-dawly-500" />
                  <div className="text-sm font-extrabold">نطاقات التوصيل في طنطا</div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDrawingZone(true)}
                  className="btn-primary min-h-[40px] !rounded-xl !px-3.5 !py-1.5 !text-xs"
                >
                  <Plus size={13} />
                  حدد نطاق جديد بالماوس على الخريطة
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {zones.map((z) => (
                  <div key={z.id} className="flex items-center justify-between rounded-2xl border border-gray-100 px-4 py-3 dark:border-gray-800">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold">{z.name}</div>
                      <div className="text-[11px] text-gray-400 tabular-nums">نطاق التغطية: ~{z.radiusKm} كم</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleZoneActive(z.id)}
                        className={`flex min-h-[36px] items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-black transition ${
                          z.isActive ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30' : 'bg-red-50 text-red-500 dark:bg-red-900/30'
                        }`}
                      >
                        <Power size={12} />
                        {z.isActive ? 'مفعل' : 'معطل'}
                      </button>
                      {zones.length > 1 && (
                        <button
                          type="button"
                          onClick={() => deleteZone(z.id)}
                          className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-50 text-red-500 hover:bg-red-100 dark:bg-red-900/30"
                          title="حذف"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB: COMPLAINTS & LIVE SUPPORT CHAT */}
        {tab === 'support' && (
          <AdminSupportConsole
            fbAdminEmail={fbAdminEmail}
            onConnectGoogle={async () => {
              await signInWithGooglePopup();
            }}
            tickets={supportTickets}
            selectedTicketId={selectedSupportTicketId}
            onSelectTicket={(tid) => setSelectedSupportTicketId(tid)}
            messages={activeSupportMessages}
            onSendReply={async (ticket, body) => {
              const msgId = makeSafeId('msg');
              const senderId = auth.currentUser?.uid || 'admin';
              const optimistic: SupportMessage = {
                id: msgId,
                ticketId: ticket.id,
                userId: ticket.userId,
                senderRole: 'admin',
                senderId,
                senderName: 'خدمة عملاء الدولي',
                body,
                createdAt: new Date().toISOString(),
              };
              setOptimisticSupportMessages((prev) => mergeMessages([prev, [optimistic]]));
              const res = await sendSupportMessageUnified({
                ticket,
                senderRole: 'admin',
                senderId,
                senderName: 'خدمة عملاء الدولي',
                body,
                clientMsgId: msgId,
              });
              if (!res.ok) {
                setOptimisticSupportMessages((prev) => prev.filter((m) => m.id !== msgId));
                return { ok: false, error: res.error };
              }
              if (res.ticket) {
                setOptimisticSupportTickets((prev) => mergeTickets([[res.ticket!], prev]));
              }
              return { ok: true };
            }}
            onUpdateStatus={async (ticketId, status: SupportTicketStatus) => {
              const updated = await updateSupportTicketStatusUnified(ticketId, status);
              if (updated) {
                setOptimisticSupportTickets((prev) => mergeTickets([[updated], prev]));
              } else {
                setOptimisticSupportTickets((prev) =>
                  prev.map((t) =>
                    t.id === ticketId
                      ? { ...t, status, adminUnreadCount: 0, updatedAt: new Date().toISOString() }
                      : t
                  )
                );
              }
            }}
          />
        )}
      </div>

      {/* Password reset modal */}
      {passwordTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-5 backdrop-blur-sm"
          onClick={() => setPasswordTarget(null)}
        >
          <div className="card w-full max-w-sm space-y-3 p-5 animate-fade-up" onClick={(e) => e.stopPropagation()}>
            <div className="text-base font-black">تغيير كلمة السر</div>
            <div className="text-xs text-gray-500 dark:text-gray-300">
              كلمة سر جديدة لـ <span className="font-extrabold">{passwordTarget.display_name}</span>
            </div>
            <input
              type="password"
              value={passwordDraft}
              onChange={(e) => setPasswordDraft(e.target.value)}
              placeholder="6 حروف على الأقل"
              className="input-field"
              dir="ltr"
              autoFocus
            />
            {passwordErr && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-500 dark:bg-red-900/30">
                {passwordErr}
              </div>
            )}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPasswordTarget(null)}
                className="btn-outline flex-1 !py-2.5 !text-xs"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={saveNewPassword}
                className="btn-primary flex-1 !py-2.5 !text-xs"
              >
                حفظ كلمة السر
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Map Zone Drawer Modal */}
      {isDrawingZone && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm">
          <div className="card w-full max-w-xl space-y-4 bg-white p-6 animate-fade-up dark:bg-[#111726]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-base font-black">
                <MapPin size={20} className="text-dawly-500" />
                تحديد نطاق توصيل دائري بالماوس على الخريطة
              </div>
              <button type="button" onClick={() => setIsDrawingZone(false)} className="rounded-full bg-gray-100 p-2 text-gray-500 dark:bg-gray-800">
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-gray-400">
              اضغط على الخريطة واسحب لرسم الدائرة وتحديد نطاق العمل.
            </p>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-gray-700 dark:text-gray-300">اسم المنطقة (اختياري)</label>
                <input
                  value={newZoneName}
                  onChange={(e) => setNewZoneName(e.target.value)}
                  placeholder={`منطقة عمل رقم ${zones.length + 1}`}
                  className="input-field"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs font-bold text-gray-700 dark:text-gray-300">
                  <span>نصف القطر (نطاق الدائرة)</span>
                  <span className="font-extrabold text-dawly-600 tabular-nums">{newZoneRadius} كم</span>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="12"
                  step="0.5"
                  value={newZoneRadius}
                  onChange={(e) => setNewZoneRadius(parseFloat(e.target.value) || 3.0)}
                  className="w-full cursor-pointer accent-dawly-600"
                />
              </div>

              <div className="h-72 w-full overflow-hidden rounded-2xl border border-gray-200 dark:border-gray-800">
                <CircleDrawingMapPicker
                  center={newZoneCenter}
                  radiusKm={newZoneRadius}
                  onChangeCenter={(pt) => setNewZoneCenter(pt)}
                  onChangeRadius={(r) => setNewZoneRadius(r)}
                  heightClass="h-72"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsDrawingZone(false)}
                  className="btn-outline flex-1 !py-2.5 !text-xs"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const zName = newZoneName.trim() || `منطقة عمل رقم ${zones.length + 1}`;
                    const created: DeliveryZone = {
                      id: 'zone_' + Date.now(),
                      name: zName,
                      lat: newZoneCenter.lat,
                      lng: newZoneCenter.lng,
                      radiusKm: newZoneRadius,
                      isActive: true,
                    };
                    const next = [...zones, created];
                    setZones(next);
                    saveDeliveryZones(next);
                    if (fbAdminEmail) {
                      void adminSaveZoneToFirestore(created).catch(() => {});
                    }
                    setNewZoneName('');
                    setIsDrawingZone(false);
                    setMsg({ text: `تم حفظ "${zName}" بنجاح على الخريطة!`, kind: 'ok' });
                  }}
                  className="btn-primary flex-1 !py-2.5 !text-xs"
                >
                  حفظ النطاق الجغرافي
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pickup Photo Lightbox Modal */}
      {photoPreviewOrder?.pickup_photo_url && isSafeMediaUrl(photoPreviewOrder.pickup_photo_url) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm"
          onClick={() => setPhotoPreviewOrder(null)}
        >
          <div
            className="card w-full max-w-lg space-y-3 bg-white p-4 animate-fade-up dark:bg-[#111726]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-black text-slate-900 dark:text-white">
                صورة استلام طلب #{photoPreviewOrder.order_number}
                {photoPreviewOrder.courier_name ? ` · ${photoPreviewOrder.courier_name}` : ''}
              </div>
              <button
                type="button"
                onClick={() => setPhotoPreviewOrder(null)}
                className="rounded-full bg-gray-100 p-2 text-gray-500 dark:bg-gray-800"
              >
                <X size={16} />
              </button>
            </div>
            <img
              src={photoPreviewOrder.pickup_photo_url}
              alt={`صورة طلب #${photoPreviewOrder.order_number}`}
              className="max-h-[70vh] w-full rounded-2xl object-contain bg-slate-100 dark:bg-slate-900"
            />
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>{photoPreviewOrder.vendor_name || 'مكان الاستلام'}</span>
              {photoPreviewOrder.pickup_photo_at && (
                <span className="tabular-nums">{formatDateTime(photoPreviewOrder.pickup_photo_at)}</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Admin Vendor Menu / Products Manager Modal */}
      {menuVendorTarget && adminToken && (
        <AdminVendorProductsModal
          vendorTarget={menuVendorTarget}
          products={allProducts.filter((p) => p.vendor_id === menuVendorTarget.vendorId)}
          adminToken={adminToken}
          adminLoginName={adminLoginName}
          fbAdminEmail={fbAdminEmail}
          onClose={() => setMenuVendorTarget(null)}
          onChanged={(notice) => {
            invalidateCatalogCache('products');
            if (notice) setMsg({ text: notice, kind: 'ok' });
            void load();
          }}
          onRequestDelete={(prod) => setConfirmDeleteTarget({ kind: 'product', product: prod })}
        />
      )}

      {/* Global Admin Delete Confirmation Modal */}
      {confirmDeleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm"
          onClick={() => !deletingBusy && setConfirmDeleteTarget(null)}
        >
          <div
            className="card w-full max-w-sm space-y-3 bg-white p-5 text-center animate-fade-up dark:bg-[#111726]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400">
              <Trash2 size={22} />
            </div>
            <div className="text-base font-black text-slate-900 dark:text-white">
              {confirmDeleteTarget.kind === 'vendor'
                ? `حذف ${confirmDeleteTarget.name}؟`
                : confirmDeleteTarget.kind === 'product'
                  ? `حذف "${confirmDeleteTarget.product.name}"؟`
                  : confirmDeleteTarget.kind === 'courier'
                    ? `حذف المندوب ${confirmDeleteTarget.courier.name}؟`
                    : confirmDeleteTarget.kind === 'staff'
                      ? `حذف حساب ${confirmDeleteTarget.staffRow.display_name}؟`
                      : confirmDeleteTarget.kind === 'order'
                        ? `حذف الطلب #${confirmDeleteTarget.order.order_number}؟`
                        : `حذف كود الخصم ${confirmDeleteTarget.promo.code}؟`}
            </div>
            <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
              {confirmDeleteTarget.kind === 'vendor'
                ? 'سيتم حذف المكان نهائياً مع جميع أصناف المنيو والإعلانات وحساب الدخول المرتبط به.'
                : confirmDeleteTarget.kind === 'courier'
                  ? 'سيتم حذف المندوب وحساب دخوله نهائياً من النظام.'
                  : 'هذا الإجراء لا يمكن التراجع عنه وسيتم التحديث فوراً بالتطبيق.'}
            </p>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setConfirmDeleteTarget(null)}
                className="btn-outline flex-1 !py-2.5 !text-xs"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => void executeConfirmedDelete()}
                className="flex min-h-[44px] flex-1 items-center justify-center rounded-2xl bg-red-600 py-2.5 text-xs font-black text-white transition hover:bg-red-700 disabled:opacity-60"
              >
                {deletingBusy ? 'جاري الحذف...' : 'تأكيد الحذف'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AdminVendorProductsModal({
  vendorTarget,
  products,
  adminToken,
  adminLoginName,
  fbAdminEmail,
  onClose,
  onChanged,
  onRequestDelete,
}: {
  vendorTarget: { vendorType: VendorType; vendorId: string; vendorName: string; defaultCategory?: string };
  products: Product[];
  adminToken: string;
  adminLoginName: string;
  fbAdminEmail: string | null;
  onClose: () => void;
  onChanged: (notice?: string) => void;
  onRequestDelete: (p: Product) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [category, setCategory] = useState(vendorTarget.defaultCategory || 'عام');
  const [description, setDescription] = useState('');
  const [image, setImage] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setFormOpen(false);
    setName('');
    setPrice('');
    setCategory(vendorTarget.defaultCategory || 'عام');
    setDescription('');
    setImage('');
    setErr(null);
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErr(null);
    try {
      const dataUrl = await compressImageFile(file, 800, 0.78);
      if (!isSafeMediaUrl(dataUrl)) {
        setErr('الصورة كبيرة جداً — اختر صورة أصغر');
        return;
      }
      setImage(dataUrl);
    } catch {
      setErr('تعذر قراءة الصورة');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const saveProduct = async () => {
    const numPrice = Number(price);
    if (!name.trim() || !price || !Number.isFinite(numPrice) || numPrice < 0) {
      setErr('اكتب اسم الصنف وسعر صحيح');
      return;
    }
    const cleanImg = image.trim();
    if (cleanImg && !isSafeMediaUrl(cleanImg)) {
      setErr('الصورة أو اللينك غير صالح');
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const { data } = await supabase.rpc('admin_save_product', {
        p_session_token: adminToken,
        p_admin_login: adminLoginName,
        p_id: editingId || '',
        p_vendor_type: vendorTarget.vendorType,
        p_vendor_id: vendorTarget.vendorId,
        p_name: name.trim(),
        p_price: numPrice,
        p_category: category.trim() || 'عام',
        p_description: description.trim(),
        p_image_url: cleanImg || pickLocalFoodImage(category),
        p_is_available: true,
      });
      const res = data as { ok?: boolean; message?: string; product?: Product } | null;
      if (!res?.ok || !res.product) {
        setErr(res?.message || 'حصل خطأ في الحفظ');
        return;
      }
      if (fbAdminEmail) {
        await saveProductToFirestore(res.product).catch(() => false);
      }
      resetForm();
      onChanged(`تم حفظ "${res.product.name}" في منيو ${vendorTarget.vendorName}`);
    } finally {
      setSaving(false);
    }
  };

  const toggleProdAvailable = async (p: Product) => {
    const { data } = await supabase.rpc('admin_save_product', {
      p_session_token: adminToken,
      p_admin_login: adminLoginName,
      p_id: p.id,
      p_vendor_type: p.vendor_type,
      p_vendor_id: p.vendor_id,
      p_name: p.name,
      p_price: p.price,
      p_category: p.category || 'عام',
      p_description: p.description || '',
      p_image_url: p.image_url || '',
      p_is_available: !p.is_available,
    });
    const res = data as { ok?: boolean; product?: Product } | null;
    if (res?.ok && res.product) {
      if (fbAdminEmail) {
        await saveProductToFirestore(res.product).catch(() => false);
      }
      onChanged();
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 px-4 py-6 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="card max-h-[88vh] w-full max-w-2xl overflow-y-auto bg-white p-5 animate-fade-up dark:bg-[#111726]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-black text-slate-900 dark:text-white">
              إدارة أصناف {vendorTarget.vendorName} ({products.length})
            </div>
            <div className="text-[11px] text-slate-400">تعديل الأسعار والصور وإضافة أو حذف الأصناف فوراً</div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (formOpen && !editingId) {
                  resetForm();
                } else {
                  setEditingId(null);
                  setName('');
                  setPrice('');
                  setCategory(vendorTarget.defaultCategory || 'عام');
                  setDescription('');
                  setImage('');
                  setErr(null);
                  setFormOpen(true);
                }
              }}
              className="btn-primary min-h-[36px] !rounded-xl !px-3 !py-1.5 !text-xs"
            >
              <Plus size={13} />
              صنف جديد
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-slate-100 p-2 text-slate-500 dark:bg-slate-800"
              aria-label="إغلاق"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {formOpen && (
          <div className="mb-4 space-y-2.5 rounded-2xl border border-dawly-200 bg-slate-50 p-4 dark:border-dawly-900/40 dark:bg-slate-900/60">
            <div className="text-xs font-black text-slate-700 dark:text-slate-200">
              {editingId ? 'تعديل الصنف' : 'إضافة صنف جديد'}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="اسم الصنف"
                className="input-field !py-2 !text-xs sm:col-span-2"
              />
              <input
                value={price}
                onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ''))}
                inputMode="decimal"
                placeholder="السعر (جنيه)"
                className="input-field !py-2 !text-xs"
                dir="ltr"
              />
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="التصنيف (برجر، مشروبات...)"
                className="input-field !py-2 !text-xs"
              />
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="الوصف (اختياري)"
                className="input-field !py-2 !text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="btn-outline min-h-[38px] cursor-pointer !rounded-xl !px-3 !py-1.5 !text-xs">
                <ImagePlus size={14} />
                {uploading ? 'جاري التحميل...' : 'رفع صورة'}
                <input type="file" accept="image/*" onChange={handleUpload} className="hidden" />
              </label>
              <input
                value={image}
                onChange={(e) => setImage(e.target.value)}
                placeholder="أو لينك الصورة (اختياري)"
                className="input-field min-w-[160px] flex-1 !py-2 !text-xs"
                dir="ltr"
              />
              {image && isSafeMediaUrl(image) && (
                <div className="flex items-center gap-1.5">
                  <img src={image} alt="معاينة" className="h-9 w-9 rounded-lg object-cover ring-1 ring-slate-200" />
                  <button
                    type="button"
                    onClick={() => setImage('')}
                    className="rounded-lg bg-red-50 px-2 py-1 text-[11px] font-bold text-red-600"
                  >
                    حذف الصورة
                  </button>
                </div>
              )}
            </div>
            {err && <div className="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-500">{err}</div>}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveProduct()}
                className="btn-primary flex-1 !py-2 !text-xs"
              >
                {saving ? 'جاري الحفظ...' : 'حفظ الصنف'}
              </button>
              <button type="button" onClick={resetForm} className="btn-outline !rounded-xl !px-4 !py-2 !text-xs">
                إلغاء
              </button>
            </div>
          </div>
        )}

        {products.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">لا توجد أصناف مسجلة لهذا المكان بعد</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {products.map((p) => (
              <div key={p.id} className="flex items-center gap-3 py-2.5 text-xs">
                {p.image_url && isSafeMediaUrl(p.image_url) ? (
                  <img src={p.image_url} alt={p.name} className="h-11 w-11 shrink-0 rounded-xl object-cover" />
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800">
                    <UtensilsCrossed size={15} />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-extrabold text-slate-900 dark:text-white">{p.name}</div>
                  <div className="text-[11px] text-slate-400">
                    <span className="font-black text-flame-500 tabular-nums">{egp(p.price)}</span> · {p.category || 'عام'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void toggleProdAvailable(p)}
                  className={`rounded-lg px-2 py-1 text-[11px] font-black ${
                    p.is_available ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30' : 'bg-red-50 text-red-500 dark:bg-red-900/30'
                  }`}
                >
                  {p.is_available ? 'متوفر' : 'موقوف'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(p.id);
                    setName(p.name);
                    setPrice(String(p.price));
                    setCategory(p.category || 'عام');
                    setDescription(p.description || '');
                    setImage(p.image_url || '');
                    setErr(null);
                    setFormOpen(true);
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-dawly-50 text-dawly-600 dark:bg-dawly-900/40"
                  title="تعديل"
                >
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => onRequestDelete(p)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-red-500 hover:bg-red-100 dark:bg-red-900/30"
                  title="حذف الصنف"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({ label, value, accent }: { label: string; value: string; accent?: 'emerald' | 'dawly' | 'amber' }) {
  const colorClass =
    accent === 'emerald'
      ? 'text-emerald-600 dark:text-emerald-400'
      : accent === 'dawly'
        ? 'text-dawly-600 dark:text-dawly-400'
        : accent === 'amber'
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-slate-900 dark:text-white';
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D121F]">
      <div className={`text-xl font-black tabular-nums ${colorClass}`}>{value}</div>
      <div className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">{label}</div>
    </div>
  );
}
