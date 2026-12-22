import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Store,
  LogOut,
  TrendingUp,
  ClipboardList,
  Plus,
  Pencil,
  Trash2,
  Archive,
  Clock,
  Banknote,
  MapPin,
  User,
  UtensilsCrossed,
  RefreshCw,
  Printer,
  SlidersHorizontal,
  X,
  ImagePlus,
  Check,
} from 'lucide-react';
import { EmptyState, Spinner, SafeImage } from '@/components/ui';
import { fetchAllProducts, fetchVendorById, invalidateCatalogCache } from '@/lib/api';
import { pickLocalFoodImage } from '@/lib/assets';
import { compressImageFile } from '@/lib/image-utils';
import {
  auth,
  deleteProductFromFirestore,
  fetchRestaurantOrdersFromFirestore,
  saveProductToFirestore,
  subscribeFirestoreOrdersForVendor,
  subscribeFirestoreProductsForVendor,
  updateFirestoreOrderStatus,
} from '@/lib/firebase';
import {
  connectDispatchSocket,
  fetchRestaurantStateFromServer,
  updateRestaurantOrderStatusOnServer,
} from '@/lib/dispatch-api';
import { supabase } from '@/lib/supabase';
import { cleanAddressText } from '@/lib/geo';
import { egp, formatDate, isSafeMediaUrl } from '@/lib/utils';
import { STATUS_LABELS } from '@/lib/types';
import { useStaffAuth } from '@/lib/staff-auth';
import { StaffLogin, ForceChangePassword } from '@/screens/StaffLogin';
import type { Order, OrderStatus, Product, VendorType } from '@/lib/types';

interface ReceiptSettings {
  paperWidth: '80mm' | '58mm' | 'A4';
  fontScale: 'sm' | 'md' | 'lg';
  themeStyle: 'classic' | 'boxed' | 'minimal';
  headerTitle: string;
  footerMessage: string;
  showOrderBadge: boolean;
  showLogo: boolean;
  showCustomer: boolean;
  showAddress: boolean;
  showCourier: boolean;
  showNotes: boolean;
}

const DEFAULT_RECEIPT_SETTINGS: ReceiptSettings = {
  paperWidth: '80mm',
  fontScale: 'md',
  themeStyle: 'boxed',
  headerTitle: 'فاتورة طلب — تحضير طازج',
  footerMessage: 'نتمنى لك وجبة شهية — شكراً لطلبك من خلال الدولي',
  showOrderBadge: true,
  showLogo: true,
  showCustomer: true,
  showAddress: true,
  showCourier: true,
  showNotes: true,
};

function loadReceiptSettings(vendorId: string | null): ReceiptSettings {
  try {
    const raw = localStorage.getItem(`dawly_receipt_cfg_${vendorId || 'default'}`);
    if (!raw) return DEFAULT_RECEIPT_SETTINGS;
    const p = JSON.parse(raw) as Partial<ReceiptSettings>;
    return {
      paperWidth: p.paperWidth === '58mm' || p.paperWidth === 'A4' ? p.paperWidth : '80mm',
      fontScale: p.fontScale === 'sm' || p.fontScale === 'lg' ? p.fontScale : 'md',
      themeStyle: p.themeStyle === 'classic' || p.themeStyle === 'minimal' ? p.themeStyle : 'boxed',
      headerTitle: typeof p.headerTitle === 'string' ? p.headerTitle.slice(0, 120) : DEFAULT_RECEIPT_SETTINGS.headerTitle,
      footerMessage: typeof p.footerMessage === 'string' ? p.footerMessage.slice(0, 160) : DEFAULT_RECEIPT_SETTINGS.footerMessage,
      showOrderBadge: typeof p.showOrderBadge === 'boolean' ? p.showOrderBadge : DEFAULT_RECEIPT_SETTINGS.showOrderBadge,
      showLogo: typeof p.showLogo === 'boolean' ? p.showLogo : DEFAULT_RECEIPT_SETTINGS.showLogo,
      showCustomer: typeof p.showCustomer === 'boolean' ? p.showCustomer : DEFAULT_RECEIPT_SETTINGS.showCustomer,
      showAddress: typeof p.showAddress === 'boolean' ? p.showAddress : DEFAULT_RECEIPT_SETTINGS.showAddress,
      showCourier: typeof p.showCourier === 'boolean' ? p.showCourier : DEFAULT_RECEIPT_SETTINGS.showCourier,
      showNotes: typeof p.showNotes === 'boolean' ? p.showNotes : DEFAULT_RECEIPT_SETTINGS.showNotes,
    };
  } catch {
    return DEFAULT_RECEIPT_SETTINGS;
  }
}

function saveReceiptSettings(vendorId: string | null, cfg: ReceiptSettings) {
  try {
    localStorage.setItem(`dawly_receipt_cfg_${vendorId || 'default'}`, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function printOrderReceiptHtml(o: Order, vendorName: string, cfg: ReceiptSettings) {
  const widthCss = cfg.paperWidth === '58mm' ? '58mm' : cfg.paperWidth === 'A4' ? '190mm' : '80mm';
  const baseFontPx = cfg.fontScale === 'sm' ? '11px' : cfg.fontScale === 'lg' ? '14px' : '12.5px';
  const items = o.items || [];
  const itemsRows = items
    .map(
      (it) => `
      <tr>
        <td style="padding:5px 0;font-weight:700;">${escapeHtml(it.name)}</td>
        <td style="padding:5px 6px;text-align:center;font-weight:700;white-space:nowrap;">× ${Number(it.quantity || 1)}</td>
        <td style="padding:5px 0;text-align:left;font-weight:800;white-space:nowrap;">${escapeHtml(egp(Number(it.price || 0) * Number(it.quantity || 1)))}</td>
      </tr>`
    )
    .join('');

  const borderStyle =
    cfg.themeStyle === 'boxed'
      ? 'border:2px solid #0f172a;border-radius:10px;padding:10px;'
      : cfg.themeStyle === 'classic'
        ? 'border-top:2px dashed #334155;border-bottom:2px dashed #334155;padding:10px 4px;'
        : 'padding:6px 2px;';

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>ريسيت طلب #${escapeHtml(String(o.order_number))}</title>
<style>
  @page { size: ${cfg.paperWidth === 'A4' ? 'A4' : `${widthCss} auto`}; margin: ${cfg.paperWidth === 'A4' ? '12mm' : '4mm'}; }
  * { box-sizing: border-box; }
  body {
    margin: 0 auto;
    width: ${widthCss};
    max-width: 100%;
    font-family: 'Cairo', 'Tajawal', 'Segoe UI', Tahoma, Arial, sans-serif;
    font-size: ${baseFontPx};
    color: #0f172a;
    background: #fff;
    line-height: 1.5;
  }
  .wrap { ${borderStyle} }
  .center { text-align: center; }
  .vendor { font-size: 1.35em; font-weight: 900; margin-bottom: 2px; }
  .sub { font-size: 0.85em; color: #475569; margin-bottom: 8px; }
  .order-box {
    margin: 8px 0;
    padding: 8px;
    border-radius: 8px;
    text-align: center;
    background: ${cfg.themeStyle === 'minimal' ? '#f8fafc' : '#0f172a'};
    color: ${cfg.themeStyle === 'minimal' ? '#0f172a' : '#ffffff'};
    border: ${cfg.themeStyle === 'minimal' ? '1.5px solid #0f172a' : 'none'};
  }
  .order-num { font-size: 1.5em; font-weight: 900; letter-spacing: 0.5px; }
  .divider { border-top: 1.5px dashed #cbd5e1; margin: 8px 0; }
  .meta-row { display: flex; justify-content: space-between; gap: 8px; font-size: 0.9em; margin-bottom: 3px; }
  table { width: 100%; border-collapse: collapse; margin: 6px 0; }
  th { border-bottom: 1.5px solid #0f172a; padding: 4px 0; text-align: right; font-size: 0.85em; color: #475569; }
  .totals-row { display: flex; justify-content: space-between; font-size: 0.95em; margin: 3px 0; }
  .grand { font-size: 1.25em; font-weight: 900; border-top: 1.5px solid #0f172a; padding-top: 6px; margin-top: 6px; }
  .notes { background: #fef3c7; border: 1px solid #f59e0b; border-radius: 6px; padding: 6px 8px; font-size: 0.9em; font-weight: 700; margin-top: 8px; }
  .footer { text-align: center; font-size: 0.85em; color: #475569; margin-top: 10px; font-weight: 700; }
</style>
</head>
<body>
  <div class="wrap">
    ${cfg.showLogo ? `<div class="center vendor">${escapeHtml(vendorName || 'المطعم')}</div>` : ''}
    ${cfg.headerTitle ? `<div class="center sub">${escapeHtml(cfg.headerTitle)}</div>` : ''}
    ${
      cfg.showOrderBadge
        ? `<div class="order-box">
             <div style="font-size:0.78em;opacity:0.85;">رقم الأوردر (للتسليم للمندوب)</div>
             <div class="order-num">#${escapeHtml(String(o.order_number))}</div>
           </div>`
        : `<div class="center" style="font-weight:900;">طلب #${escapeHtml(String(o.order_number))}</div>`
    }
    <div class="meta-row"><span>التاريخ:</span><span dir="ltr">${escapeHtml(formatDate(o.created_at))}</span></div>
    <div class="meta-row"><span>الحالة:</span><span>${escapeHtml(STATUS_LABELS[o.status] || o.status)}</span></div>
    <div class="meta-row"><span>الدفع:</span><span>${escapeHtml(o.payment_method || 'كاش عند الاستلام')}</span></div>
    ${cfg.showCourier && o.courier_name ? `<div class="meta-row"><span>المندوب:</span><span>${escapeHtml(o.courier_name)}</span></div>` : ''}
    ${
      cfg.showCustomer
        ? `<div class="divider"></div>
           <div class="meta-row"><span>العميل:</span><span>${escapeHtml(o.user_name || 'عميل')}</span></div>
           <div class="meta-row"><span>الموبايل:</span><span dir="ltr">${escapeHtml(o.user_phone || '—')}</span></div>`
        : ''
    }
    ${cfg.showAddress && o.address_text ? `<div style="font-size:0.88em;margin-top:3px;"><strong>العنوان:</strong> ${escapeHtml(cleanAddressText(o.address_text) || o.address_text)}</div>` : ''}
    <div class="divider"></div>
    <table>
      <thead>
        <tr>
          <th>الصنف</th>
          <th style="text-align:center;">الكمية</th>
          <th style="text-align:left;">السعر</th>
        </tr>
      </thead>
      <tbody>${itemsRows}</tbody>
    </table>
    <div class="divider"></div>
    <div class="totals-row"><span>مجموع الأصناف</span><span>${escapeHtml(egp(o.subtotal))}</span></div>
    <div class="totals-row"><span>رسوم التوصيل</span><span>${escapeHtml(egp(o.delivery_fee))}</span></div>
    ${o.discount > 0 ? `<div class="totals-row"><span>الخصم</span><span>-${escapeHtml(egp(o.discount))}</span></div>` : ''}
    <div class="totals-row grand"><span>الإجمالي المطلوب</span><span>${escapeHtml(egp(o.total))}</span></div>
    ${cfg.showNotes && o.notes ? `<div class="notes">ملاحظة العميل: ${escapeHtml(o.notes)}</div>` : ''}
    ${cfg.footerMessage ? `<div class="footer">${escapeHtml(cfg.footerMessage)}</div>` : ''}
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.srcdoc = html;
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        iframe.remove();
      }, 1500);
    }
  };
  document.body.appendChild(iframe);
}

const ARCHIVE_FILTERS = [
  { k: 'all', label: 'الكل' },
  { k: 'pending', label: 'جديد' },
  { k: 'preparing', label: 'قيد التجهيز' },
  { k: 'ready', label: 'جاهز' },
  { k: 'courier', label: 'مع المندوب' },
  { k: 'delivered', label: 'تم التوصيل' },
  { k: 'gone', label: 'ملغي' },
] as const;

type ArchiveFilter = (typeof ARCHIVE_FILTERS)[number]['k'];

const READY_STATUSES = ['on_the_way_to_vendor', 'picked_up', 'on_the_way_to_customer', 'courier_arrived'];
const GONE_STATUSES = ['delivered', 'rejected', 'cancelled'];

const CATEGORIES = ['عام', 'برجر', 'بيتزا', 'مشويات', 'شاورما', 'فراخ', 'كشري', 'فول وطعمية', 'حلويات', 'عصائر', 'مشروبات'];

export function RestaurantDashboard() {
  const { session, mustChangePassword, signOut } = useStaffAuth();
  const [tab, setTab] = useState<'orders' | 'archive' | 'menu'>('orders');
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [vendorType, setVendorType] = useState<VendorType>('restaurant');
  const [vendorName, setVendorName] = useState('');
  const [vendorCategory, setVendorCategory] = useState('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [prepFor, setPrepFor] = useState<string | null>(null);
  const [archiveFilter, setArchiveFilter] = useState<ArchiveFilter>('all');
  const [newOrderAlert, setNewOrderAlert] = useState(false);
  const [receiptSettings, setReceiptSettings] = useState<ReceiptSettings>(() => loadReceiptSettings(null));
  const [printOrder, setPrintOrder] = useState<Order | null>(null);
  const [customizerOpen, setCustomizerOpen] = useState(false);

  const login = session?.role === 'restaurant' ? session.login : '';
  const sessionToken = session?.role === 'restaurant' ? session.sessionToken : undefined;
  const serverToken =
    session?.role === 'restaurant'
      ? session.serverToken || (session.sessionToken?.startsWith('s1.') ? session.sessionToken : undefined)
      : undefined;

  const load = useCallback(async () => {
    if (!login || (!sessionToken && !serverToken) || mustChangePassword) {
      setLoading(false);
      return;
    }
    const isLocalTok = Boolean(sessionToken && !sessionToken.startsWith('s1.'));
    const [srvState, self, o, prods] = await Promise.all([
      serverToken ? fetchRestaurantStateFromServer(serverToken) : Promise.resolve(null),
      isLocalTok
        ? supabase.rpc('restaurant_read_self', { p_login: login, p_session_token: sessionToken })
        : Promise.resolve({ data: null }),
      isLocalTok
        ? supabase.rpc('restaurant_read_orders', { p_login: login, p_session_token: sessionToken })
        : Promise.resolve({ data: [] }),
      isLocalTok
        ? supabase.rpc('restaurant_read_products', { p_login: login, p_session_token: sessionToken })
        : Promise.resolve({ data: [] }),
    ]);
    const selfRow = (self.data as unknown as { id: string; name: string; category: string }[] | null)?.[0];
    let resolvedVendorId: string | null = selfRow?.id || session?.accountId || null;

    if (selfRow) {
      setVendorId(selfRow.id);
      setVendorName(selfRow.name);
      setVendorCategory(selfRow.category || '');
      setReceiptSettings(loadReceiptSettings(selfRow.id));
    } else if (resolvedVendorId) {
      const cloudVendor = await fetchVendorById('restaurant', resolvedVendorId).catch(() => null);
      if (cloudVendor) {
        resolvedVendorId = cloudVendor.id;
        setVendorId(cloudVendor.id);
        setVendorName(cloudVendor.name);
        setVendorCategory('category' in cloudVendor ? cloudVendor.category : '');
        setReceiptSettings(loadReceiptSettings(cloudVendor.id));
      }
    }

    const localOrders = (o.data as unknown as Order[]) || [];
    const srvOrders = srvState?.orders || [];
    const fbOrders =
      resolvedVendorId && auth.currentUser
        ? await fetchRestaurantOrdersFromFirestore(resolvedVendorId).catch(() => [] as Order[])
        : [];
    const mergedMap = new Map<string, Order>();
    for (const ord of fbOrders) mergedMap.set(ord.id, ord);
    for (const ord of localOrders) mergedMap.set(ord.id, ord);
    for (const ord of srvOrders) mergedMap.set(ord.id, ord);
    setOrders(
      Array.from(mergedMap.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1))
    );

    const localProds = (prods.data as unknown as Product[]) || [];
    let prodList = localProds;
    if (resolvedVendorId) {
      const mergedAll = await fetchAllProducts().catch(() => null);
      if (Array.isArray(mergedAll)) {
        prodList = mergedAll.filter((p) => p.vendor_id === resolvedVendorId);
      }
    }
    setProducts(prodList);
    if (prodList.length > 0) setVendorType((prodList[0].vendor_type as VendorType) || 'restaurant');
    setLoading(false);
  }, [login, sessionToken, serverToken, mustChangePassword, session?.accountId]);

  useEffect(() => {
    if (!login || mustChangePassword) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void load();
    let timer: number | null = null;
    const scheduleLoad = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        void load();
      }, 400);
    };
    const unsubWs = serverToken
      ? connectDispatchSocket({
          scope: 'restaurant',
          token: serverToken,
          onEvent: (evt) => {
            if (evt.type === 'restaurant:sync') {
              setOrders((prev) => {
                const map = new Map(prev.map((o) => [o.id, o]));
                for (const o of evt.orders) map.set(o.id, o);
                return Array.from(map.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
              });
              setLoading(false);
            } else if (evt.type === 'order:created' || evt.type === 'order:updated') {
              setOrders((prev) => {
                const map = new Map(prev.map((o) => [o.id, o]));
                map.set(evt.order.id, evt.order);
                return Array.from(map.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
              });
            } else if (evt.type === 'order:deleted') {
              setOrders((prev) => prev.filter((o) => o.id !== evt.orderId));
            }
          },
          onReconnectSync: () => {
            void load();
          },
        })
      : () => {};

    const channel = supabase
      .channel('restaurant-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleLoad)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, scheduleLoad)
      .subscribe();
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      unsubWs();
      supabase.removeChannel(channel);
    };
  }, [login, mustChangePassword, serverToken, load]);

  useEffect(() => {
    if (!vendorId) return;
    let timer: number | null = null;
    const scheduleProductReload = () => {
      invalidateCatalogCache('products');
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        void load();
      }, 400);
    };
    const unsubOrders = auth.currentUser
      ? subscribeFirestoreOrdersForVendor(vendorId, (fbOrders) => {
          if (fbOrders.length === 0) return;
          setOrders((prev) => {
            const map = new Map<string, Order>();
            for (const o of prev) map.set(o.id, o);
            for (const o of fbOrders) map.set(o.id, o);
            return Array.from(map.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
          });
        })
      : () => {};
    const unsubProducts = subscribeFirestoreProductsForVendor(vendorId, scheduleProductReload);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      unsubOrders();
      unsubProducts();
    };
  }, [vendorId, load]);

  const revenue = useMemo(
    () => orders.filter((o) => o.status !== 'rejected' && o.status !== 'cancelled').reduce((s, o) => s + o.total, 0),
    [orders]
  );

  const pendingCount = orders.filter((o) => o.status === 'pending').length;
  const knownPending = useRef<Set<string>>(new Set());
  const firstLoad = useRef(true);

  useEffect(() => {
    if (loading) return;
    if (firstLoad.current) {
      orders.filter((o) => o.status === 'pending').forEach((o) => knownPending.current.add(o.id));
      firstLoad.current = false;
      return;
    }
    const fresh = orders.filter((o) => o.status === 'pending' && !knownPending.current.has(o.id));
    if (fresh.length > 0) {
      fresh.forEach((o) => knownPending.current.add(o.id));
      playOrderSound();
      setNewOrderAlert(true);
      window.setTimeout(() => setNewOrderAlert(false), 8000);
    }
  }, [orders, loading]);

  if (!session || session.role !== 'restaurant') return <StaffLogin role="restaurant" />;
  if (mustChangePassword) return <ForceChangePassword />;

  const accept = async (o: Order, prepMinutes: number) => {
    if (!sessionToken && !serverToken) return;
    const localTok = sessionToken && !sessionToken.startsWith('s1.') ? sessionToken : null;
    const [srvRes, ok] = await Promise.all([
      serverToken ? updateRestaurantOrderStatusOnServer(serverToken, o.id, 'accepted') : Promise.resolve({ ok: false }),
      localTok
        ? supabase.rpc('staff_update_order_status', {
            p_order_id: o.id,
            p_status: 'accepted',
            p_role: 'restaurant',
            p_login: login,
            p_session_token: localTok,
          })
        : Promise.resolve({ data: null }),
    ]);
    if (!srvRes.ok && !ok.data) return;
    void updateFirestoreOrderStatus(o.id, 'accepted').catch(() => {});
    await supabase.from('notifications').insert({
      user_id: o.user_id || (o.user_phone ? `phone_${o.user_phone}` : undefined),
      user_phone: o.user_phone,
      title: 'المطعم قبل طلبك',
      body: `طلب #${o.order_number} تحت التحضير — هيوصل في ~${prepMinutes + 15} دقيقة`,
    });
    setPrepFor(null);
    setOrders((os) => os.map((x) => (x.id === o.id ? { ...x, status: 'accepted', eta_minutes: prepMinutes + 15 } : x)));
  };

  const reject = async (o: Order) => {
    if (!sessionToken && !serverToken) return;
    const localTok = sessionToken && !sessionToken.startsWith('s1.') ? sessionToken : null;
    const [srvRes, ok] = await Promise.all([
      serverToken ? updateRestaurantOrderStatusOnServer(serverToken, o.id, 'rejected') : Promise.resolve({ ok: false }),
      localTok
        ? supabase.rpc('staff_update_order_status', {
            p_order_id: o.id,
            p_status: 'rejected',
            p_role: 'restaurant',
            p_login: login,
            p_session_token: localTok,
          })
        : Promise.resolve({ data: null }),
    ]);
    if (!srvRes.ok && !ok.data) return;
    void updateFirestoreOrderStatus(o.id, 'rejected').catch(() => {});
    await supabase.from('notifications').insert({
      user_id: o.user_id || (o.user_phone ? `phone_${o.user_phone}` : undefined),
      user_phone: o.user_phone,
      title: 'تم رفض الطلب',
      body: `المطعم اضطر يرفض طلب #${o.order_number} — تواصل معنا لو اتخصم مبلغ`,
    });
    setOrders((os) => os.map((x) => (x.id === o.id ? { ...x, status: 'rejected' } : x)));
  };

  const advance = async (o: Order) => {
    const flow: OrderStatus[] = ['pending', 'accepted_for_delivery', 'accepted', 'preparing', 'on_the_way_to_vendor', 'picked_up', 'on_the_way_to_customer', 'courier_arrived', 'delivered'];
    const idx = flow.indexOf(o.status);
    const next = idx >= 0 && idx < flow.length - 1 ? flow[idx + 1] : null;
    if (!next || (!sessionToken && !serverToken)) return;
    const localTok = sessionToken && !sessionToken.startsWith('s1.') ? sessionToken : null;
    const [srvRes, ok] = await Promise.all([
      serverToken ? updateRestaurantOrderStatusOnServer(serverToken, o.id, next) : Promise.resolve({ ok: false }),
      localTok
        ? supabase.rpc('staff_update_order_status', {
            p_order_id: o.id,
            p_status: next,
            p_role: 'restaurant',
            p_login: login,
            p_session_token: localTok,
          })
        : Promise.resolve({ data: null }),
    ]);
    if (srvRes.ok || ok.data) {
      void updateFirestoreOrderStatus(o.id, next).catch(() => {});
      setOrders((os) => os.map((x) => (x.id === o.id ? { ...x, status: next } : x)));
    }
  };

  const active = orders.filter((o) => !GONE_STATUSES.includes(o.status));
  const archive = orders.filter((o) => {
    if (archiveFilter === 'all') return GONE_STATUSES.includes(o.status) || o.status === 'delivered';
    if (archiveFilter === 'pending') return o.status === 'pending';
    if (archiveFilter === 'preparing') return o.status === 'preparing';
    if (archiveFilter === 'ready') return o.status === 'accepted' || o.status === 'preparing';
    if (archiveFilter === 'courier') return READY_STATUSES.includes(o.status);
    if (archiveFilter === 'delivered') return o.status === 'delivered';
    return o.status === 'rejected' || o.status === 'cancelled';
  });

  return (
    <div className="min-h-screen pb-28">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-4 py-3.5 backdrop-blur dark:border-slate-800 dark:bg-[#0D121F]/95">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300">
              <Store size={18} />
            </div>
            <div>
              <div className="text-sm font-black text-slate-900 dark:text-white">{vendorName || 'بوابة المطعم'}</div>
              <div className="text-[11px] font-semibold text-slate-400">إدارة الطلبات والمنيو</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCustomizerOpen(true)}
              className="flex h-10 items-center gap-1.5 rounded-full bg-dawly-50 px-3 text-xs font-extrabold text-dawly-600 transition hover:bg-dawly-100 dark:bg-dawly-900/40 dark:text-dawly-300"
              title="تخصيص شكل الريسيت"
            >
              <SlidersHorizontal size={14} />
              <span className="hidden sm:inline">شكل الريسيت</span>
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
              onClick={signOut}
              className="flex h-10 items-center gap-1.5 rounded-full bg-red-50 px-3.5 text-xs font-extrabold text-red-600 dark:bg-red-900/30 dark:text-red-300"
              aria-label="خروج"
            >
              <LogOut size={15} className="rotate-180" />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-3xl px-4 py-4">
        <div className="mb-4 grid grid-cols-3 gap-2 rounded-2xl bg-gray-100 p-1 dark:bg-gray-800">
          {(
            [
              { k: 'orders', label: `الطلبات (${active.length})` },
              { k: 'archive', label: 'الأرشيف' },
              { k: 'menu', label: 'المنيو' },
            ] as const
          ).map((t) => (
            <button
              type="button"
              key={t.k}
              onClick={() => setTab(t.k)}
              className={`min-h-[40px] rounded-xl py-2 text-xs font-bold transition ${
                tab === t.k ? 'bg-white text-dawly-600 shadow-soft dark:bg-[#0d1626] dark:text-dawly-300' : 'text-gray-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {newOrderAlert && (
          <div className="mb-3 flex items-center gap-2 rounded-2xl bg-flame-500 px-4 py-3 text-sm font-black text-white animate-fade-up">
            <UtensilsCrossed size={16} />
            عندك طلب جديد — شوف صفحة الطلبات!
          </div>
        )}

        {tab === 'orders' && (
          <>
            <div className="card mb-4 flex items-center gap-3 p-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-500 dark:bg-emerald-900/30">
                <TrendingUp size={20} />
              </div>
              <div className="flex-1">
                <div className="text-xs text-gray-400">إيراد آخر الطلبات</div>
                <div className="text-xl font-black text-emerald-500">{egp(revenue)}</div>
              </div>
              {pendingCount > 0 && (
                <span className="badge animate-pulse bg-flame-500 text-white">
                  {pendingCount} طلب جديد
                </span>
              )}
            </div>
            {loading ? (
              <Spinner />
            ) : active.length === 0 ? (
              <EmptyState icon={<ClipboardList size={28} />} title="مفيش طلبات شغالة" />
            ) : (
              <div className="space-y-3">
                {active.map((o) => (
                  <OrderCard
                    key={o.id}
                    o={o}
                    prepFor={prepFor}
                    setPrepFor={setPrepFor}
                    accept={accept}
                    reject={reject}
                    advance={advance}
                    onPrint={() => setPrintOrder(o)}
                  />
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'archive' && (
          <>
            <div className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto pb-1">
              {ARCHIVE_FILTERS.map((f) => (
                <button
                  type="button"
                  key={f.k}
                  onClick={() => setArchiveFilter(f.k)}
                  className={`min-h-[36px] whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    archiveFilter === f.k ? 'bg-dawly-500 text-white' : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            {loading ? (
              <Spinner />
            ) : archive.length === 0 ? (
              <EmptyState icon={<Archive size={28} />} title="مفيش طلبات هنا" />
            ) : (
              <div className="space-y-2.5">
                {archive.map((o) => (
                  <div key={o.id} className="card p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center rounded-xl bg-dawly-600 px-3 py-1 text-xs font-black text-white tabular-nums">
                        أوردر #{o.order_number}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="badge bg-dawly-50 text-dawly-600 dark:bg-dawly-900/50 dark:text-dawly-300">
                          {STATUS_LABELS[o.status]}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPrintOrder(o)}
                          className="flex h-8 items-center gap-1 rounded-xl bg-slate-100 px-2.5 text-[11px] font-extrabold text-slate-700 transition hover:bg-dawly-50 hover:text-dawly-600 dark:bg-slate-800 dark:text-slate-200"
                          title="طباعة ريسيت هذا الطلب"
                        >
                          <Printer size={13} />
                          طباعة
                        </button>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-3 text-[11px] text-gray-400">
                      <span className="flex items-center gap-1">
                        <Clock size={11} />
                        {formatDate(o.created_at)}
                      </span>
                      <span className="font-black text-flame-500">{egp(o.total)}</span>
                      {o.user_name && <span>· {o.user_name}</span>}
                    </div>
                    <div className="mt-1 text-xs text-gray-500 dark:text-gray-300">
                      {(o.items || []).map((it) => `${it.name} × ${it.quantity}`).join('، ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'menu' && (
          <MenuManager
            vendorId={vendorId}
            vendorType={vendorType}
            vendorCategory={vendorCategory}
            products={products}
            setProducts={setProducts}
          />
        )}
      </div>

      {/* Receipt Preview & Print Modal */}
      {printOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 py-6 backdrop-blur-sm"
          onClick={() => setPrintOrder(null)}
        >
          <div
            className="card max-h-[90vh] w-full max-w-md overflow-y-auto bg-white p-5 animate-fade-up dark:bg-[#111726]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
                <Printer size={17} className="text-dawly-500" />
                معاينة وطباعة الريسيت
              </div>
              <button
                type="button"
                onClick={() => setPrintOrder(null)}
                className="rounded-full bg-slate-100 p-2 text-slate-500 dark:bg-slate-800"
              >
                <X size={15} />
              </button>
            </div>

            <ReceiptPreview order={printOrder} vendorName={vendorName} cfg={receiptSettings} />

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => printOrderReceiptHtml(printOrder, vendorName, receiptSettings)}
                className="btn-primary flex-1 !py-3 !text-xs"
              >
                <Printer size={15} />
                طباعة الريسيت الآن
              </button>
              <button
                type="button"
                onClick={() => {
                  setPrintOrder(null);
                  setCustomizerOpen(true);
                }}
                className="btn-outline !rounded-xl !px-3.5 !py-3 !text-xs"
              >
                <SlidersHorizontal size={14} />
                تخصيص الشكل
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Receipt Appearance Customizer Modal */}
      {customizerOpen && (
        <ReceiptCustomizerModal
          settings={receiptSettings}
          vendorName={vendorName}
          sampleOrder={orders[0] || SAMPLE_PREVIEW_ORDER}
          onSave={(next) => {
            setReceiptSettings(next);
            saveReceiptSettings(vendorId, next);
            setCustomizerOpen(false);
          }}
          onClose={() => setCustomizerOpen(false)}
        />
      )}
    </div>
  );
}

function OrderCard({
  o, prepFor, setPrepFor, accept, reject, advance, onPrint,
}: {
  o: Order;
  prepFor: string | null;
  setPrepFor: (v: string | null) => void;
  accept: (o: Order, m: number) => void;
  reject: (o: Order) => void;
  advance: (o: Order) => void;
  onPrint: () => void;
}) {
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center rounded-xl bg-dawly-600 px-3 py-1.5 text-sm font-black text-white shadow-xs tabular-nums">
          رقم الأوردر #{o.order_number}
        </span>
        <div className="flex items-center gap-1.5">
          <span className="badge bg-dawly-50 text-dawly-600 dark:bg-dawly-900/50 dark:text-dawly-300">
            {STATUS_LABELS[o.status]}
          </span>
          <button
            type="button"
            onClick={onPrint}
            className="flex h-9 items-center gap-1 rounded-xl bg-slate-100 px-3 text-xs font-extrabold text-slate-700 transition hover:bg-dawly-50 hover:text-dawly-600 dark:bg-slate-800 dark:text-slate-200"
            title="طباعة الريسيت"
          >
            <Printer size={14} />
            طباعة الريسيت
          </button>
        </div>
      </div>
      <div className="mt-2.5 space-y-1 text-xs text-gray-600 dark:text-gray-300">
        <div className="flex items-center gap-1.5">
          <User size={12} className="shrink-0 text-dawly-500" />
          {o.user_name || 'عميل'} — <span dir="ltr">{o.user_phone}</span>
        </div>
        <div className="flex items-start gap-1.5">
          <MapPin size={12} className="mt-0.5 shrink-0 text-flame-500" />
          {cleanAddressText(o.address_text) || o.address_text || '—'}
        </div>
        <div className="flex items-center gap-1.5">
          <Banknote size={12} className="shrink-0 text-emerald-500" />
          {o.payment_method}
        </div>
      </div>
      <div className="mt-2 rounded-xl bg-gray-50 p-2.5 dark:bg-gray-800/60">
        {(o.items || []).map((it, i) => (
          <div key={i} className="flex justify-between py-0.5 text-xs">
            <span className="text-gray-600 dark:text-gray-300">{it.name} × {it.quantity}</span>
            <span className="font-bold">{egp(it.price * it.quantity)}</span>
          </div>
        ))}
        <div className="mt-1.5 flex justify-between border-t border-dashed border-gray-200 pt-1.5 text-xs text-gray-400 dark:border-gray-700">
          <span>التوصيل</span>
          <span>{egp(o.delivery_fee)}</span>
        </div>
        <div className="flex justify-between text-xs font-black">
          <span>الإجمالي</span>
          <span className="text-dawly-600 dark:text-dawly-300">{egp(o.total)}</span>
        </div>
      </div>
      {o.notes && <div className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-600 dark:bg-amber-900/20">ملحوظة: {o.notes}</div>}
      <div className="mt-2 text-[11px] font-bold text-gray-500">
        {o.courier_name ? (
          <span className="text-emerald-600 dark:text-emerald-400">المندوب المعيّن: {o.courier_name} (هيستلم برقم #{o.order_number})</span>
        ) : o.offered_courier_name ? (
          <span className="text-amber-600">جاري عرض التوصيل على: {o.offered_courier_name}</span>
        ) : (
          <span>جاري البحث عن أقرب مندوب...</span>
        )}
      </div>
      <div className="mt-3 flex items-center justify-end gap-2">
        {(o.status === 'pending' || o.status === 'accepted_for_delivery') ? (
          <>
            <button
              type="button"
              onClick={() => reject(o)}
              className="min-h-[42px] rounded-xl bg-red-50 px-4 py-2 text-xs font-bold text-red-500 transition active:scale-95 dark:bg-red-900/30"
            >
              ارفض
            </button>
            <button
              type="button"
              onClick={() => setPrepFor(prepFor === o.id ? null : o.id)}
              className="btn-primary min-h-[42px] !rounded-xl !px-4 !py-2 !text-xs"
            >
              اقبل وابدأ التحضير
            </button>
          </>
        ) : (
          <button type="button" onClick={() => advance(o)} className="btn-primary min-h-[42px] !rounded-xl !px-4 !py-2 !text-xs">
            {o.status === 'accepted' ? 'ابدأ التحضير' : o.status === 'preparing' ? 'الطلب جاهز' : 'تقدم للمرحلة الجاية'}
          </button>
        )}
      </div>
      {prepFor === o.id && (
        <div className="mt-3 rounded-2xl bg-gray-50 p-3 animate-fade-up dark:bg-gray-800/60">
          <div className="mb-2 text-xs font-bold text-gray-500">هيجهز في كام دقيقة؟</div>
          <div className="flex gap-2">
            {[10, 15, 20, 30].map((m) => (
              <button
                type="button"
                key={m}
                onClick={() => accept(o, m)}
                className="min-h-[40px] flex-1 rounded-xl bg-dawly-500 py-2 text-xs font-black text-white transition active:scale-95"
              >
                {m} دقيقة
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function MenuManager({
  vendorId, vendorType, vendorCategory, products, setProducts,
}: {
  vendorId: string | null;
  vendorType: VendorType;
  vendorCategory: string;
  products: Product[];
  setProducts: React.Dispatch<React.SetStateAction<Product[]>>;
}) {
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', price: '', category: vendorCategory || 'عام', description: '', image: '' });

  const flashToast = (text: string) => {
    setToastMsg(text);
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === text ? null : cur));
    }, 3200);
  };

  const handleDishImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    setErr(null);
    try {
      const dataUrl = await compressImageFile(file, 800, 0.78);
      if (!isSafeMediaUrl(dataUrl)) {
        setErr('الصورة كبيرة جداً — جرب صورة تانية أصغر');
        return;
      }
      setForm((f) => ({ ...f, image: dataUrl }));
    } catch {
      setErr('تعذر قراءة الصورة — جرب صورة تانية');
    } finally {
      setUploadingImg(false);
      e.target.value = '';
    }
  };

  const guardVendor = () => {
    if (!vendorId) {
      setErr('مفيش مطعم مربوط بالحساب — تواصل مع الدعم');
      return false;
    }
    return true;
  };

  const resetForm = () => {
    setForm({ name: '', price: '', category: vendorCategory || 'عام', description: '', image: '' });
    setAdding(false);
    setEditingId(null);
    setErr(null);
  };

  const saveNew = async () => {
    const parsedPrice = parseFloat(form.price);
    if (!guardVendor() || !form.name.trim() || !form.price || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      return setErr('اكتب الاسم وسعر صحيح');
    }
    const trimmedImg = form.image.trim();
    if (trimmedImg && !isSafeMediaUrl(trimmedImg)) {
      return setErr('الصورة كبيرة أو اللينك غير صالح — اختار صورة أصغر أو لينك https');
    }
    setBusy(true);
    const { data, error } = await supabase
      .from('products')
      .insert({
        vendor_type: vendorType,
        vendor_id: vendorId,
        name: form.name.trim(),
        description: form.description.trim(),
        price: parsedPrice,
        image_url: trimmedImg || pickLocalFoodImage(form.category),
        category: form.category.trim() || 'عام',
      })
      .select()
      .single();
    setBusy(false);
    if (error) return setErr('حصل خطأ في الحفظ — جرب تاني');
    const createdProd = data as Product;
    invalidateCatalogCache('products');
    setProducts((p) => [...p, createdProd]);
    resetForm();
    const synced = await saveProductToFirestore(createdProd).catch(() => false);
    flashToast(synced ? 'تم إضافة الصنف ونشره فوراً على جميع الأجهزة' : 'تم حفظ الصنف وتحديثه في المنيو فوراً');
  };

  const saveEdit = async (p: Product) => {
    const parsedPrice = parseFloat(form.price);
    if (!form.name.trim() || !form.price || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      return setErr('اكتب الاسم وسعر صحيح');
    }
    const trimmedImg = form.image.trim();
    if (trimmedImg && !isSafeMediaUrl(trimmedImg)) {
      return setErr('الصورة كبيرة أو اللينك غير صالح — اختار صورة أصغر أو لينك https');
    }
    setBusy(true);
    const nextImageUrl = trimmedImg || pickLocalFoodImage(form.category);
    const { data, error } = await supabase
      .from('products')
      .update({
        name: form.name.trim(),
        description: form.description.trim(),
        price: parsedPrice,
        category: form.category.trim() || 'عام',
        image_url: nextImageUrl,
      })
      .eq('id', p.id)
      .eq('vendor_id', vendorId)
      .select()
      .single();
    setBusy(false);
    if (error) return setErr('حصل خطأ في الحفظ — جرب تاني');
    const updatedProd = data as Product;
    invalidateCatalogCache('products');
    setProducts((ps) => ps.map((x) => (x.id === p.id ? updatedProd : x)));
    resetForm();
    const synced = await saveProductToFirestore(updatedProd).catch(() => false);
    flashToast(synced ? 'تم تحديث الصنف والصورة فوراً للعملاء' : 'تم تحديث الصنف والصورة فوراً في التطبيق');
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    await supabase.from('products').delete().eq('id', target.id).eq('vendor_id', vendorId);
    invalidateCatalogCache('products');
    setProducts((ps) => ps.filter((x) => x.id !== target.id));
    await deleteProductFromFirestore(target.id).catch(() => false);
    flashToast('تم حذف الصنف من المنيو فوراً');
  };

  const toggleAvailable = async (p: Product) => {
    const { data, error } = await supabase
      .from('products')
      .update({ is_available: !p.is_available })
      .eq('id', p.id)
      .eq('vendor_id', vendorId)
      .select()
      .single();
    if (!error && data) {
      const updatedProd = data as Product;
      invalidateCatalogCache('products');
      setProducts((ps) => ps.map((x) => (x.id === p.id ? updatedProd : x)));
      await saveProductToFirestore(updatedProd).catch(() => false);
      flashToast(updatedProd.is_available ? 'تم تفعيل الصنف للعملاء' : 'تم إيقاف الصنف مؤقتاً');
    }
  };

  const grouped = useMemo(() => {
    const map = new Map<string, Product[]>();
    products.forEach((p) => {
      const k = p.category || 'عام';
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(p);
    });
    return Array.from(map.entries());
  }, [products]);

  return (
    <>
      {!vendorId && !busy ? (
        <EmptyState icon={<Store size={28} />} title="مفيش مطعم مربوط بالحساب" subtitle="تواصل مع الإدارة لربط الحساب بمطعمك" />
      ) : (
        <>
          {toastMsg && (
            <div className="mb-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-extrabold text-emerald-700 animate-fade-up dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
              {toastMsg}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setForm({ name: '', price: '', category: vendorCategory || 'عام', description: '', image: '' });
              setEditingId(null);
              setErr(null);
              setAdding((v) => !v);
            }}
            className="btn-outline mb-3 w-full !py-2.5 !text-xs"
          >
            <Plus size={14} />
            ضيف صنف جديد
          </button>

          {(adding || editingId) && (
            <div className="card mb-3 space-y-2.5 p-4 animate-fade-up">
              <div className="text-xs font-bold text-gray-500">{editingId ? 'تعديل صنف' : 'صنف جديد'}</div>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="اسم الصنف" className="input-field" />
              <div className="flex gap-2">
                <input value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value.replace(/[^\d.]/g, '') })} inputMode="decimal" placeholder="السعر (جنيه)" className="input-field flex-1" dir="ltr" />
                <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="input-field flex-1">
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} placeholder="الوصف (اختياري)" className="input-field resize-none" />
              <div className="flex flex-wrap items-center gap-2">
                <label className="btn-outline min-h-[40px] cursor-pointer !rounded-xl !px-3 !py-2 !text-xs">
                  <ImagePlus size={14} />
                  {uploadingImg ? 'جاري التحميل...' : 'رفع صورة الصنف'}
                  <input type="file" accept="image/*" onChange={handleDishImageUpload} className="hidden" />
                </label>
                <input value={form.image} onChange={(e) => setForm({ ...form, image: e.target.value })} placeholder="أو لينك الصورة (اختياري)" className="input-field min-w-[160px] flex-1" dir="ltr" />
                {form.image && isSafeMediaUrl(form.image) && (
                  <div className="flex items-center gap-1.5">
                    <img src={form.image} alt="معاينة الصنف" className="h-10 w-10 rounded-xl object-cover ring-1 ring-slate-200" />
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, image: '' }))}
                      className="rounded-lg bg-red-50 px-2 py-1 text-[11px] font-bold text-red-600 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300"
                    >
                      حذف الصورة
                    </button>
                  </div>
                )}
              </div>
              {err && <div className="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-500 dark:bg-red-900/30">{err}</div>}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => (editingId ? saveEdit(products.find((p) => p.id === editingId)!) : saveNew())}
                  disabled={busy}
                  className="btn-primary flex-1 !py-2.5 !text-xs"
                >
                  {busy ? 'جاري الحفظ...' : 'حفظ'}
                </button>
                <button type="button" onClick={resetForm} className="btn-outline !rounded-xl !px-4 !py-2.5 !text-xs">
                  إلغاء
                </button>
              </div>
            </div>
          )}

          {products.length === 0 && !adding ? (
            <EmptyState icon={<Store size={26} />} title="المنيو فاضي" subtitle="ضيف أول صنف" />
          ) : (
            <div className="space-y-4">
              {grouped.map(([cat, items]) => (
                <div key={cat}>
                  <div className="mb-1.5 text-xs font-black text-gray-400">{cat}</div>
                  <div className="space-y-2">
                    {items.map((p) => (
                      <div key={p.id} className="card flex items-center gap-3 p-3">
                        <SafeImage src={p.image_url || ''} alt={p.name} className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-bold">{p.name}</div>
                          {p.description && <div className="truncate text-[10px] text-gray-400">{p.description}</div>}
                          <div className="text-xs font-black text-flame-500">{egp(p.price)}</div>
                        </div>
                        <div className="flex flex-col gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(editingId === p.id ? null : p.id);
                              setAdding(false);
                              setErr(null);
                              setForm({ name: p.name, price: String(p.price), category: p.category || 'عام', description: p.description || '', image: p.image_url || '' });
                            }}
                            className="flex h-9 w-9 items-center justify-center rounded-lg bg-dawly-50 text-dawly-500 dark:bg-dawly-900/40"
                            aria-label="تعديل"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50 text-red-400 dark:bg-red-900/30"
                            aria-label="حذف"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleAvailable(p)}
                          className={`badge min-h-[36px] w-16 justify-center transition ${
                            p.is_available ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30' : 'bg-red-50 text-red-400 dark:bg-red-900/30'
                          }`}
                        >
                          {p.is_available ? 'متوفر' : 'مش متوفر'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-5 backdrop-blur-sm"
          onClick={() => setDeleteTarget(null)}
        >
          <div className="card w-full max-w-sm p-5 text-center animate-fade-up" onClick={(e) => e.stopPropagation()}>
            <div className="text-base font-black">حذف الصنف؟</div>
            <p className="mt-2 text-xs text-gray-500 dark:text-gray-300">
              هل أنت متأكد من حذف "{deleteTarget.name}" من المنيو؟
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="btn-outline flex-1 !py-2.5 !text-xs"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="flex min-h-[44px] flex-1 items-center justify-center rounded-2xl bg-red-500 py-2.5 text-xs font-extrabold text-white transition active:scale-95"
              >
                حذف
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function playOrderSound() {
  try {
    const ctx = new AudioContext();
    const times = [0, 0.25, 0.5];
    times.forEach((t) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.3, ctx.currentTime + t);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + t);
      osc.stop(ctx.currentTime + t + 0.2);
    });
  } catch {
    // audio unavailable (e.g. no user gesture yet)
  }
}

const SAMPLE_PREVIEW_ORDER: Order = {
  id: 'preview-1',
  order_number: 1042,
  user_name: 'أحمد محمود',
  user_phone: '01012345678',
  order_type: 'food',
  vendor_type: 'restaurant',
  vendor_id: 'rest-1',
  vendor_name: 'المطعم',
  items: [
    { name: 'برجر سماش دبل', price: 145, quantity: 2 },
    { name: 'بطاطس مقرمشة', price: 45, quantity: 1 },
  ],
  subtotal: 335,
  delivery_fee: 25,
  discount: 0,
  total: 360,
  promo_code: null,
  payment_method: 'كاش عند الاستلام',
  status: 'accepted',
  package_details: null,
  address_text: 'شارع البحر — بجوار مسجد السيد البدوي، طنطا',
  address_lat: null,
  address_lng: null,
  receiver_name: null,
  receiver_phone: null,
  is_urgent: false,
  notes: 'بدون بصل — كاتشب إضافي',
  courier_id: 'cour-1',
  courier_name: 'أحمد حسن',
  eta_minutes: 25,
  created_at: new Date().toISOString(),
};

function ReceiptPreview({ order, vendorName, cfg }: { order: Order; vendorName: string; cfg: ReceiptSettings }) {
  const fontSizeCls =
    cfg.fontScale === 'sm' ? 'text-[11px]' : cfg.fontScale === 'lg' ? 'text-sm' : 'text-xs';
  const frameCls =
    cfg.themeStyle === 'boxed'
      ? 'border-2 border-slate-900 rounded-2xl p-4'
      : cfg.themeStyle === 'classic'
        ? 'border-y-2 border-dashed border-slate-600 px-2 py-4'
        : 'rounded-2xl border border-slate-200 p-4';

  return (
    <div className={`mx-auto bg-white text-slate-900 shadow-xs ${frameCls} ${fontSizeCls} ${cfg.paperWidth === '58mm' ? 'max-w-[260px]' : 'w-full'}`}>
      {cfg.showLogo && <div className="text-center text-base font-black">{vendorName || order.vendor_name || 'المطعم'}</div>}
      {cfg.headerTitle && <div className="mt-0.5 text-center text-[11px] font-semibold text-slate-500">{cfg.headerTitle}</div>}

      {cfg.showOrderBadge ? (
        <div
          className={`my-3 rounded-xl px-3 py-2 text-center ${
            cfg.themeStyle === 'minimal'
              ? 'border border-slate-900 bg-slate-50 text-slate-900'
              : 'bg-slate-900 text-white'
          }`}
        >
          <div className="text-[10px] opacity-80">رقم الأوردر (للمطابقة مع المندوب)</div>
          <div className="text-lg font-black tabular-nums">#{order.order_number}</div>
        </div>
      ) : (
        <div className="my-2 text-center text-sm font-black tabular-nums">طلب #{order.order_number}</div>
      )}

      <div className="space-y-0.5 text-[11px] text-slate-600">
        <div className="flex justify-between">
          <span>التاريخ</span>
          <span dir="ltr">{formatDate(order.created_at)}</span>
        </div>
        <div className="flex justify-between">
          <span>الدفع</span>
          <span className="font-bold text-slate-900">{order.payment_method}</span>
        </div>
        {cfg.showCourier && order.courier_name && (
          <div className="flex justify-between">
            <span>المندوب</span>
            <span className="font-bold text-slate-900">{order.courier_name}</span>
          </div>
        )}
      </div>

      {cfg.showCustomer && (
        <div className="mt-2 border-t border-dashed border-slate-300 pt-2 text-[11px]">
          <div className="flex justify-between">
            <span className="text-slate-500">العميل</span>
            <span className="font-bold">{order.user_name || 'عميل'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">الموبايل</span>
            <span dir="ltr" className="tabular-nums font-semibold">{order.user_phone}</span>
          </div>
        </div>
      )}

      {cfg.showAddress && order.address_text && (
        <div className="mt-1 text-[11px] text-slate-700">
          <span className="font-bold">العنوان: </span>
          {cleanAddressText(order.address_text) || order.address_text}
        </div>
      )}

      <div className="my-2.5 border-t border-b border-dashed border-slate-300 py-2">
        <div className="mb-1 flex justify-between border-b border-slate-200 pb-1 text-[10px] font-bold text-slate-500">
          <span>الصنف والكمية</span>
          <span>السعر</span>
        </div>
        <div className="space-y-1">
          {(order.items || []).map((it, idx) => (
            <div key={idx} className="flex justify-between gap-2 font-bold">
              <span>{it.name} × {it.quantity}</span>
              <span className="shrink-0 tabular-nums">{egp(it.price * it.quantity)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-1 text-[11px]">
        <div className="flex justify-between text-slate-600">
          <span>مجموع الأصناف</span>
          <span className="tabular-nums">{egp(order.subtotal)}</span>
        </div>
        <div className="flex justify-between text-slate-600">
          <span>التوصيل</span>
          <span className="tabular-nums">{egp(order.delivery_fee)}</span>
        </div>
        {order.discount > 0 && (
          <div className="flex justify-between text-emerald-700">
            <span>الخصم</span>
            <span className="tabular-nums">-{egp(order.discount)}</span>
          </div>
        )}
        <div className="flex justify-between border-t border-slate-900 pt-1.5 text-sm font-black">
          <span>الإجمالي</span>
          <span className="tabular-nums">{egp(order.total)}</span>
        </div>
      </div>

      {cfg.showNotes && order.notes && (
        <div className="mt-2 rounded-lg border border-amber-400 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-900">
          ملاحظة: {order.notes}
        </div>
      )}

      {cfg.footerMessage && (
        <div className="mt-3 text-center text-[10px] font-bold text-slate-500">{cfg.footerMessage}</div>
      )}
    </div>
  );
}

function ReceiptCustomizerModal({
  settings,
  vendorName,
  sampleOrder,
  onSave,
  onClose,
}: {
  settings: ReceiptSettings;
  vendorName: string;
  sampleOrder: Order;
  onSave: (next: ReceiptSettings) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<ReceiptSettings>(settings);

  const toggleOpt = (key: keyof Pick<ReceiptSettings, 'showOrderBadge' | 'showLogo' | 'showCustomer' | 'showAddress' | 'showCourier' | 'showNotes'>) => {
    setDraft((d) => ({ ...d, [key]: !d[key] }));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 py-6 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="card max-h-[92vh] w-full max-w-2xl overflow-y-auto bg-white p-5 animate-fade-up dark:bg-[#111726]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
            <SlidersHorizontal size={17} className="text-dawly-500" />
            تخصيص شكل الريسيت
          </div>
          <button type="button" onClick={onClose} className="rounded-full bg-slate-100 p-2 text-slate-500 dark:bg-slate-800">
            <X size={15} />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* Controls */}
          <div className="space-y-3 text-xs">
            <div>
              <div className="mb-1.5 font-bold text-slate-600 dark:text-slate-300">حجم ورق الطابعة</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['80mm', '58mm', 'A4'] as const).map((w) => (
                  <button
                    type="button"
                    key={w}
                    onClick={() => setDraft({ ...draft, paperWidth: w })}
                    className={`rounded-xl py-2 font-extrabold transition ${
                      draft.paperWidth === w
                        ? 'bg-dawly-600 text-white'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 font-bold text-slate-600 dark:text-slate-300">التصميم والإطار</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { k: 'boxed', label: 'محدد بإطار' },
                    { k: 'classic', label: 'كلاسيك' },
                    { k: 'minimal', label: 'بسيط' },
                  ] as const
                ).map((st) => (
                  <button
                    type="button"
                    key={st.k}
                    onClick={() => setDraft({ ...draft, themeStyle: st.k })}
                    className={`rounded-xl py-2 font-extrabold transition ${
                      draft.themeStyle === st.k
                        ? 'bg-dawly-600 text-white'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 font-bold text-slate-600 dark:text-slate-300">حجم الخط</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { k: 'sm', label: 'صغير' },
                    { k: 'md', label: 'متوسط' },
                    { k: 'lg', label: 'كبير' },
                  ] as const
                ).map((fs) => (
                  <button
                    type="button"
                    key={fs.k}
                    onClick={() => setDraft({ ...draft, fontScale: fs.k })}
                    className={`rounded-xl py-2 font-extrabold transition ${
                      draft.fontScale === fs.k
                        ? 'bg-dawly-600 text-white'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {fs.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">عبارة رأس الفاتورة</label>
              <input
                value={draft.headerTitle}
                onChange={(e) => setDraft({ ...draft, headerTitle: e.target.value })}
                placeholder="مثال: فاتورة طلب — تحضير طازج"
                className="input-field !py-2 !text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block font-bold text-slate-600 dark:text-slate-300">عبارة التذييل أسفل الفاتورة</label>
              <input
                value={draft.footerMessage}
                onChange={(e) => setDraft({ ...draft, footerMessage: e.target.value })}
                placeholder="مثال: شكراً لاختيارك مطعمنا"
                className="input-field !py-2 !text-xs"
              />
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="font-bold text-slate-600 dark:text-slate-300">العناصر الظاهرة في الريسيت</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { k: 'showLogo', label: 'اسم المطعم' },
                    { k: 'showOrderBadge', label: 'بوكس رقم الأوردر' },
                    { k: 'showCustomer', label: 'بيانات العميل' },
                    { k: 'showAddress', label: 'عنوان التوصيل' },
                    { k: 'showCourier', label: 'اسم المندوب' },
                    { k: 'showNotes', label: 'ملاحظات الطلب' },
                  ] as const
                ).map((item) => (
                  <button
                    type="button"
                    key={item.k}
                    onClick={() => toggleOpt(item.k)}
                    className={`flex items-center justify-between rounded-xl px-2.5 py-2 text-[11px] font-bold transition ${
                      draft[item.k]
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-400 dark:bg-slate-800'
                    }`}
                  >
                    <span>{item.label}</span>
                    {draft[item.k] && <Check size={13} />}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Live Preview */}
          <div className="rounded-2xl bg-slate-100 p-3 dark:bg-slate-900">
            <div className="mb-2 text-center text-[11px] font-bold text-slate-500">معاينة مباشرة لشكل الريسيت</div>
            <ReceiptPreview order={sampleOrder} vendorName={vendorName} cfg={draft} />
          </div>
        </div>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={() => onSave(draft)}
            className="btn-primary flex-1 !py-2.5 !text-xs"
          >
            حفظ شكل الريسيت
          </button>
          <button
            type="button"
            onClick={() => setDraft(DEFAULT_RECEIPT_SETTINGS)}
            className="btn-outline !rounded-xl !px-4 !py-2.5 !text-xs"
          >
            الافتراضي
          </button>
        </div>
      </div>
    </div>
  );
}
