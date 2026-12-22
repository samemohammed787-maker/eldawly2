import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bike,
  MapPin,
  TrendingUp,
  Package,
  Phone,
  ChevronRight,
  LogOut,
  Loader2,
  Navigation,
  Check,
  X,
  Timer,
  Store,
  Banknote,
  RefreshCw,
  Clock,
  Camera,
  ImagePlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { EmptyState, SafeImage } from '@/components/ui';
import { CourierRouteMap } from '@/components/Maps';
import {
  auth,
  fetchCourierOrdersFromFirestore,
  fetchFirestoreCourierCustodies,
  fetchFirestoreCourierPublic,
  subscribeFirestoreOffersForCourier,
  subscribeFirestoreOrdersForCourier,
  updateFirestoreOrderStatus,
  upsertFirestoreCourierPublic,
} from '@/lib/firebase';
import { compressImageFile } from '@/lib/image-utils';
import {
  connectDispatchSocket,
  fetchCourierStateFromServer,
  respondCourierOfferOnServer,
  toggleCourierAvailabilityOnServer,
  updateCourierLocationOnServer,
  updateCourierOrderStatusOnServer,
  type DispatchOfferPayload,
} from '@/lib/dispatch-api';
import { supabase } from '@/lib/supabase';
import { egp, formatDate, isSafeMediaUrl, sanitizeTelHref } from '@/lib/utils';
import { cleanAddressText, getCurrentPosition, formatDistance, TANTA_CENTER } from '@/lib/geo';
import { STATUS_LABELS } from '@/lib/types';
import { useStaffAuth } from '@/lib/staff-auth';
import { StaffLogin, ForceChangePassword } from '@/screens/StaffLogin';
import type { Courier, CourierCustody, CourierShift, Order, OrderStatus } from '@/lib/types';

const COURIER_OFFER_SECONDS = 20;
const COURIER_OFFER_TIMEOUT_MS = COURIER_OFFER_SECONDS * 1000;
const COURIER_SOUND_PREF_KEY = 'eldawly_courier_sound_v1';

let sharedCourierAudioCtx: AudioContext | null = null;

function getCourierAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedCourierAudioCtx || sharedCourierAudioCtx.state === 'closed') {
      sharedCourierAudioCtx = new AudioCtx();
    }
    return sharedCourierAudioCtx;
  } catch {
    return null;
  }
}

function unlockCourierAudio() {
  const ctx = getCourierAudioContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

function playCourierOfferTone() {
  try {
    const ctx = getCourierAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const base = ctx.currentTime;
    const notes: Array<{ freq: number; start: number; dur: number; type: OscillatorType; peak: number }> = [
      { freq: 784, start: 0.0, dur: 0.14, type: 'triangle', peak: 0.26 },
      { freq: 988, start: 0.12, dur: 0.14, type: 'triangle', peak: 0.28 },
      { freq: 1175, start: 0.24, dur: 0.18, type: 'sine', peak: 0.3 },
      { freq: 1568, start: 0.4, dur: 0.24, type: 'sine', peak: 0.26 },
      { freq: 1175, start: 0.68, dur: 0.14, type: 'triangle', peak: 0.24 },
      { freq: 1568, start: 0.82, dur: 0.28, type: 'sine', peak: 0.28 },
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type;
      osc.frequency.setValueAtTime(n.freq, base + n.start);
      gain.gain.setValueAtTime(0.0001, base + n.start);
      gain.gain.exponentialRampToValueAtTime(n.peak, base + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, base + n.start + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(base + n.start);
      osc.stop(base + n.start + n.dur + 0.02);
    }
  } catch {
    // audio unavailable
  }
}

function triggerCourierAlertFeedback(soundEnabled: boolean, title: string, body: string) {
  if (soundEnabled) {
    playCourierOfferTone();
  }
  try {
    navigator.vibrate?.([220, 100, 220, 100, 300]);
  } catch {
    // vibrate unsupported
  }
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(title, {
        body,
        icon: '/logo.jpeg',
        tag: `courier-order-${title}`,
      });
    }
  } catch {
    // Notification API blocked
  }
}

export interface CourierOffer {
  id: string;
  order_number: number;
  vendor_name: string | null;
  order_type: string;
  items: { name: string; price: number; quantity: number }[] | null;
  subtotal: number;
  delivery_fee: number;
  total: number;
  address_text: string | null;
  address_lat?: number | null;
  address_lng?: number | null;
  pickup_lat?: number | null;
  pickup_lng?: number | null;
  is_urgent: boolean | null;
  notes: string | null;
  offer_distance_km: number;
  offer_expires_at: string;
}

function normalizeServerOffer(o: DispatchOfferPayload, serverNowMs?: number): CourierOffer {
  const offset = typeof serverNowMs === 'number' ? serverNowMs - Date.now() : 0;
  const rawExp = Date.parse(o.offer_expires_at);
  const adjExp = !Number.isNaN(rawExp)
    ? new Date(rawExp - offset).toISOString()
    : new Date(Date.now() + COURIER_OFFER_TIMEOUT_MS).toISOString();
  return {
    id: o.id,
    order_number: o.order_number,
    vendor_name: o.vendor_name || 'شحن خاص',
    order_type: o.order_type,
    items: o.items || [],
    subtotal: o.subtotal,
    delivery_fee: o.delivery_fee,
    total: o.total,
    address_text: o.address_text,
    address_lat: o.address_lat,
    address_lng: o.address_lng,
    pickup_lat: o.pickup_lat,
    pickup_lng: o.pickup_lng,
    is_urgent: o.is_urgent,
    notes: o.notes,
    offer_distance_km: Number(o.offer_distance_km || 0),
    offer_expires_at: adjExp,
  };
}

export function CourierDashboard() {
  const { session, mustChangePassword, signOut } = useStaffAuth();
  const [courier, setCourier] = useState<Courier | null>(null);
  const [shifts, setShifts] = useState<CourierShift[]>([]);
  const [custodies, setCustodies] = useState<CourierCustody[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [sharingLocation, setSharingLocation] = useState(false);
  const [offer, setOffer] = useState<CourierOffer | null>(null);
  const [responding, setResponding] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pickupOrder, setPickupOrder] = useState<Order | null>(null);
  const [pickupPhoto, setPickupPhoto] = useState<string | null>(null);
  const [pickupBusy, setPickupBusy] = useState(false);
  const [pickupErr, setPickupErr] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COURIER_SOUND_PREF_KEY) !== '0';
    } catch {
      return true;
    }
  });

  const serverToken =
    session?.role === 'courier'
      ? session.serverToken || (session.sessionToken?.startsWith('s1.') ? session.sessionToken : undefined)
      : undefined;

  const isDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

  const lastPushRef = useRef<number>(0);
  const lastOfferIdRef = useRef<string | null>(null);
  const serverOfferIdRef = useRef<string | null>(null);
  const knownActiveOrderIdsRef = useRef<Set<string> | null>(null);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const profileFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSelectProfilePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !courier) return;
    try {
      const dataUrl = await compressImageFile(file, 600, 0.78);
      setCourier((c) => (c ? { ...c, photo_url: dataUrl } : c));
      await upsertFirestoreCourierPublic({
        id: courier.id,
        name: courier.name,
        photoUrl: dataUrl,
        vehicle: courier.vehicle,
        rating: courier.rating,
        isAvailable: courier.is_available,
        lat: courier.lat || TANTA_CENTER.lat,
        lng: courier.lng || TANTA_CENTER.lng,
      });
      await supabase.from('couriers_public').update({ photo_url: dataUrl }).eq('id', courier.id);
    } catch {
      // ignore
    } finally {
      e.target.value = '';
    }
  };

  // Unlock browser AudioContext on first user interaction so incoming order sounds always play reliably
  useEffect(() => {
    const onInteract = () => unlockCourierAudio();
    window.addEventListener('pointerdown', onInteract, { passive: true });
    window.addEventListener('keydown', onInteract, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onInteract);
      window.removeEventListener('keydown', onInteract);
    };
  }, []);

  const toggleSound = () => {
    unlockCourierAudio();
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COURIER_SOUND_PREF_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      if (next) {
        playCourierOfferTone();
        if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
          void Notification.requestPermission().catch(() => {});
        }
      }
      return next;
    });
  };

  const load = useCallback(async () => {
    if (!session || session.role !== 'courier' || mustChangePassword || (!session.sessionToken && !serverToken)) {
      return;
    }
    const tok = session.sessionToken || serverToken || '';
    const isLocalTok = !tok.startsWith('s1.');
    const [srvState, selfRes, myRes, shiftsRes, custodiesRes] = await Promise.all([
      serverToken ? fetchCourierStateFromServer(serverToken) : Promise.resolve(null),
      isLocalTok
        ? supabase.rpc('courier_read_self', { p_login: session.login, p_session_token: tok })
        : Promise.resolve({ data: null }),
      isLocalTok
        ? supabase.rpc('courier_read_orders', { p_login: session.login, p_session_token: tok })
        : Promise.resolve({ data: [] }),
      isLocalTok
        ? supabase.rpc('courier_read_shifts', { p_login: session.login, p_session_token: tok })
        : Promise.resolve({ data: [] }),
      isLocalTok
        ? supabase.rpc('courier_read_custodies', { p_login: session.login, p_session_token: tok })
        : Promise.resolve({ data: [] }),
    ]);

    let selfRow: Courier | null = srvState?.courier || (selfRes.data as unknown as Courier) || null;
    if (!selfRow && session.accountId) {
      selfRow = await fetchFirestoreCourierPublic(session.accountId).catch(() => null);
    }
    setCourier(selfRow);

    const localOrders = (myRes.data as unknown as Order[]) || [];
    const srvOrders = srvState?.orders || [];
    const [fbOrders, fbCustodies] =
      selfRow?.id && auth.currentUser
        ? await Promise.all([
            fetchCourierOrdersFromFirestore(selfRow.id).catch(() => [] as Order[]),
            fetchFirestoreCourierCustodies(selfRow.id).catch(() => [] as CourierCustody[]),
          ])
        : [[] as Order[], [] as CourierCustody[]];
    const mergedMap = new Map<string, Order>();
    for (const o of fbOrders) mergedMap.set(o.id, o);
    for (const o of localOrders) mergedMap.set(o.id, o);
    for (const o of srvOrders) mergedMap.set(o.id, o);
    const merged = Array.from(mergedMap.values()).sort((a, b) =>
      b.created_at > a.created_at ? 1 : -1
    );
    setOrders(merged);
    setShifts((shiftsRes.data as unknown as CourierShift[]) || []);

    if (srvState?.offer) {
      const normalized = normalizeServerOffer(srvState.offer, srvState.serverNowMs);
      serverOfferIdRef.current = normalized.id;
      if (lastOfferIdRef.current !== normalized.id) {
        lastOfferIdRef.current = normalized.id;
        triggerCourierAlertFeedback(
          soundEnabledRef.current,
          `طلب جديد #${normalized.order_number}`,
          `${normalized.vendor_name || 'طلب توصيل'} — اقبل خلال ${COURIER_OFFER_SECONDS} ثانية`
        );
      }
      setOffer(normalized);
    } else if (srvState && !srvState.offer && serverOfferIdRef.current) {
      serverOfferIdRef.current = null;
      lastOfferIdRef.current = null;
      setOffer(null);
    }

    const custMap = new Map<string, CourierCustody>();
    for (const row of fbCustodies) custMap.set(`${row.courier_id}__${row.date}`, row);
    for (const row of ((custodiesRes.data as CourierCustody[]) || [])) {
      custMap.set(`${row.courier_id}__${row.date}`, row);
    }
    setCustodies(Array.from(custMap.values()));
    setLoading(false);
  }, [session, mustChangePassword, serverToken]);

  // Real-time WebSocket stream for instant offers, assigned orders, and courier state
  useEffect(() => {
    if (!session || session.role !== 'courier' || mustChangePassword || !serverToken) return;
    const unsubWs = connectDispatchSocket({
      scope: 'courier',
      token: serverToken,
      onEvent: (evt) => {
        if (evt.type === 'courier:sync') {
          if (evt.courier) {
            setCourier((prev) => ({ ...(prev || {}), ...evt.courier! }));
          }
          setOrders((prev) => {
            const map = new Map(prev.map((o) => [o.id, o]));
            for (const o of evt.orders) map.set(o.id, o);
            return Array.from(map.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
          });
          if (evt.offer) {
            const norm = normalizeServerOffer(evt.offer, evt.serverNowMs);
            serverOfferIdRef.current = norm.id;
            if (lastOfferIdRef.current !== norm.id) {
              lastOfferIdRef.current = norm.id;
              triggerCourierAlertFeedback(
                soundEnabledRef.current,
                `طلب جديد #${norm.order_number}`,
                `${norm.vendor_name || 'طلب توصيل'} — اقبل خلال ${COURIER_OFFER_SECONDS} ثانية`
              );
            }
            setOffer(norm);
          } else {
            serverOfferIdRef.current = null;
            lastOfferIdRef.current = null;
            setOffer(null);
          }
          setNowMs(Date.now());
          setLoading(false);
        } else if (evt.type === 'offer:new') {
          const norm = normalizeServerOffer(evt.offer, evt.serverNowMs);
          serverOfferIdRef.current = norm.id;
          if (lastOfferIdRef.current !== norm.id) {
            lastOfferIdRef.current = norm.id;
            triggerCourierAlertFeedback(
              soundEnabledRef.current,
              `طلب جديد #${norm.order_number}`,
              `${norm.vendor_name || 'طلب توصيل'} — اقبل خلال ${COURIER_OFFER_SECONDS} ثانية`
            );
          }
          setOffer(norm);
          setNowMs(Date.now());
        } else if (evt.type === 'offer:cleared') {
          if (serverOfferIdRef.current === evt.orderId) serverOfferIdRef.current = null;
          if (lastOfferIdRef.current === evt.orderId) lastOfferIdRef.current = null;
          setOffer((cur) => (cur?.id === evt.orderId ? null : cur));
        } else if (evt.type === 'order:created' || evt.type === 'order:updated') {
          setOrders((prev) => {
            const map = new Map(prev.map((o) => [o.id, o]));
            map.set(evt.order.id, evt.order);
            return Array.from(map.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
          });
        } else if (evt.type === 'order:deleted') {
          setOrders((prev) => prev.filter((o) => o.id !== evt.orderId));
          if (serverOfferIdRef.current === evt.orderId) serverOfferIdRef.current = null;
          setOffer((cur) => (cur?.id === evt.orderId ? null : cur));
        } else if (evt.type === 'courier:updated') {
          setCourier((prev) => ({ ...(prev || {}), ...evt.courier }));
        }
      },
      onReconnectSync: () => {
        void load();
      },
    });
    return unsubWs;
  }, [session, mustChangePassword, serverToken, load]);

  // Poll incoming offers every 1s & listen to real-time Firestore offers for instant dispatch
  useEffect(() => {
    if (!session || session.role !== 'courier' || mustChangePassword || !session.sessionToken || session.sessionToken.startsWith('s1.')) return;
    let alive = true;
    let polling = false;
    const tok = session.sessionToken;
    const poll = async () => {
      if (polling) return;
      polling = true;
      try {
        const { data } = await supabase.rpc('order_offer_for_courier', {
          p_login: session.login,
          p_session_token: tok,
        });
        if (!alive) return;
        const rows = (data as unknown as CourierOffer[]) || [];
        if (rows.length > 0) {
          if (lastOfferIdRef.current !== rows[0].id) {
            lastOfferIdRef.current = rows[0].id;
            triggerCourierAlertFeedback(
              soundEnabledRef.current,
              `طلب جديد #${rows[0].order_number}`,
              `${rows[0].vendor_name || 'طلب توصيل'} — اقبل خلال ${COURIER_OFFER_SECONDS} ثانية`
            );
          }
          setOffer(rows[0]);
        } else if (!serverOfferIdRef.current) {
          setOffer(null);
          lastOfferIdRef.current = null;
        }
        setNowMs(Date.now());
      } finally {
        polling = false;
      }
    };
    void poll();
    const id = window.setInterval(poll, 1000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [session, mustChangePassword]);

  // Smooth 250ms countdown tick & periodic reminder chime while an offer card is visible
  const activeOfferId = offer?.id ?? null;
  const activeOfferExpiresAt = offer?.offer_expires_at ?? null;
  useEffect(() => {
    if (!activeOfferId) return;
    const expiresAtMs = activeOfferExpiresAt ? Date.parse(activeOfferExpiresAt) : NaN;
    let expiredHandled = false;
    const tick = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (!expiredHandled && !Number.isNaN(expiresAtMs) && now > expiresAtMs + 1500) {
        expiredHandled = true;
        if (serverOfferIdRef.current === activeOfferId) serverOfferIdRef.current = null;
        if (lastOfferIdRef.current === activeOfferId) lastOfferIdRef.current = null;
        setOffer((cur) => (cur?.id === activeOfferId ? null : cur));
        void load();
      }
    }, 250);
    const repeatChime = soundEnabled
      ? window.setInterval(() => {
          playCourierOfferTone();
        }, 4500)
      : null;
    return () => {
      window.clearInterval(tick);
      if (repeatChime !== null) window.clearInterval(repeatChime);
    };
  }, [activeOfferId, activeOfferExpiresAt, soundEnabled, load]);

  // Play notification sound if an active order is newly assigned to this courier directly
  useEffect(() => {
    if (loading) return;
    const activeIds = orders
      .filter((o) => !['delivered', 'rejected', 'cancelled'].includes(o.status))
      .map((o) => o.id);
    if (knownActiveOrderIdsRef.current === null) {
      knownActiveOrderIdsRef.current = new Set(activeIds);
      return;
    }
    let hasNew = false;
    let newestOrder: Order | undefined;
    for (const o of orders) {
      if (['delivered', 'rejected', 'cancelled'].includes(o.status)) continue;
      if (!knownActiveOrderIdsRef.current.has(o.id)) {
        knownActiveOrderIdsRef.current.add(o.id);
        hasNew = true;
        if (!newestOrder) newestOrder = o;
      }
    }
    if (hasNew && newestOrder && lastOfferIdRef.current !== newestOrder.id) {
      triggerCourierAlertFeedback(
        soundEnabledRef.current,
        `تم تعيين أوردر #${newestOrder.order_number}`,
        newestOrder.vendor_name || 'طلب توصيل جديد'
      );
    }
  }, [orders, loading]);

  const respond = async (accept: boolean) => {
    if (!offer || (!session?.sessionToken && !serverToken) || responding) return;
    const targetOrderId = offer.id;
    setResponding(true);
    const localTok = session?.sessionToken && !session.sessionToken.startsWith('s1.') ? session.sessionToken : null;
    const [srvRes] = await Promise.all([
      serverToken
        ? respondCourierOfferOnServer(serverToken, targetOrderId, accept)
        : Promise.resolve({ ok: false, order: null }),
      localTok
        ? supabase.rpc('courier_respond_offer', {
            p_login: session!.login,
            p_session_token: localTok,
            p_order_id: targetOrderId,
            p_accept: accept,
          })
        : Promise.resolve({ data: null }),
    ]);
    if (auth.currentUser && courier) {
      if (accept) {
        void updateFirestoreOrderStatus(targetOrderId, 'accepted_for_delivery', {
          courierId: courier.id,
          courierName: courier.name,
          offeredCourierId: null,
          offeredCourierName: null,
          offeredAt: null,
          offerDistanceKm: null,
        }).catch(() => {});
      } else {
        void updateFirestoreOrderStatus(targetOrderId, 'pending', {
          offeredCourierId: null,
          offeredCourierName: null,
          offeredAt: null,
        }).catch(() => {});
      }
    }
    if (accept && srvRes.order) {
      const acceptedOrder = srvRes.order;
      setOrders((prev) => {
        const map = new Map(prev.map((o) => [o.id, o]));
        map.set(acceptedOrder.id, acceptedOrder);
        return Array.from(map.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
      });
    }
    serverOfferIdRef.current = null;
    lastOfferIdRef.current = null;
    setOffer(null);
    setResponding(false);
    void load();
  };

  useEffect(() => {
    if (!session || session.role !== 'courier' || mustChangePassword) return;
    void load();
    let timer: number | null = null;
    const scheduleLoad = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        void load();
      }, 350);
    };
    const channel = supabase
      .channel('courier-orders')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleLoad)
      .subscribe();
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [session, mustChangePassword, load]);

  const courierId = courier?.id;
  useEffect(() => {
    if (!courierId || !auth.currentUser) return;
    const unsubOrders = subscribeFirestoreOrdersForCourier(courierId, (fbOrders) => {
      if (fbOrders.length === 0) return;
      setOrders((prev) => {
        const map = new Map<string, Order>();
        for (const o of prev) map.set(o.id, o);
        for (const o of fbOrders) map.set(o.id, o);
        return Array.from(map.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
      });
    });
    const unsubOffers = subscribeFirestoreOffersForCourier(courierId, (fbOffers) => {
      const now = Date.now();
      const freshOffers = fbOffers.filter((o) => {
        if (!o.offered_at) return true;
        const offeredAtMs = Date.parse(o.offered_at);
        return Number.isNaN(offeredAtMs) || now - offeredAtMs < COURIER_OFFER_TIMEOUT_MS;
      });
      if (freshOffers.length === 0) return;
      const first = freshOffers[0];
      const baseOfferedMs = first.offered_at ? Date.parse(first.offered_at) : NaN;
      const expiresMs = !Number.isNaN(baseOfferedMs)
        ? baseOfferedMs + COURIER_OFFER_TIMEOUT_MS
        : now + COURIER_OFFER_TIMEOUT_MS;
      setOffer((prev) => {
        if (prev && prev.id === first.id) return prev;
        if (lastOfferIdRef.current !== first.id) {
          lastOfferIdRef.current = first.id;
          triggerCourierAlertFeedback(
            soundEnabledRef.current,
            `طلب جديد #${first.order_number}`,
            `${first.vendor_name || 'طلب توصيل'} — اقبل خلال ${COURIER_OFFER_SECONDS} ثانية`
          );
        }
        return {
          id: first.id,
          order_number: first.order_number,
          vendor_name: first.vendor_name,
          order_type: first.order_type,
          items: first.items || [],
          subtotal: first.subtotal,
          delivery_fee: first.delivery_fee,
          total: first.total,
          address_text: first.address_text,
          address_lat: first.address_lat,
          address_lng: first.address_lng,
          pickup_lat: first.pickup_lat,
          pickup_lng: first.pickup_lng,
          is_urgent: first.is_urgent,
          notes: first.notes,
          offer_distance_km: Number(first.offer_distance_km || 0),
          offer_expires_at: new Date(expiresMs).toISOString(),
        };
      });
    });
    return () => {
      unsubOrders();
      unsubOffers();
    };
  }, [courierId]);

  useEffect(() => {
    if (!session || session.role !== 'courier' || mustChangePassword || !courierId || (!session.sessionToken && !serverToken)) return;
    if (!('geolocation' in navigator)) return;
    let alive = true;
    const tok = session.sessionToken && !session.sessionToken.startsWith('s1.') ? session.sessionToken : null;

    const sendCoords = async (lat: number, lng: number) => {
      if (!alive) return;
      const now = Date.now();
      if (now - lastPushRef.current < 5000) return;
      lastPushRef.current = now;
      await Promise.all([
        serverToken ? updateCourierLocationOnServer(serverToken, lat, lng) : Promise.resolve(false),
        tok
          ? supabase.rpc('courier_update_location', {
              p_login: session.login,
              p_session_token: tok,
              p_lat: lat,
              p_lng: lng,
            })
          : Promise.resolve(),
      ]);
      void upsertFirestoreCourierPublic({
        id: courierId,
        name: courier?.name,
        photoUrl: courier?.photo_url,
        vehicle: courier?.vehicle,
        rating: courier?.rating,
        isAvailable: courier?.is_available,
        lat,
        lng,
      });
      setSharingLocation(true);
      setCourier((c) => (c ? { ...c, lat, lng } : c));
    };

    const push = async () => {
      try {
        const pos = await getCurrentPosition();
        await sendCoords(pos.lat, pos.lng);
      } catch {
        if (alive) setSharingLocation(false);
      }
    };
    void push();

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        void sendCoords(pos.coords.latitude, pos.coords.longitude);
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
    const intervalId = window.setInterval(push, 10000);
    return () => {
      alive = false;
      navigator.geolocation.clearWatch(watchId);
      window.clearInterval(intervalId);
    };
  }, [session, mustChangePassword, courierId, serverToken, courier?.name, courier?.photo_url, courier?.vehicle, courier?.rating, courier?.is_available]);

  if (!session || session.role !== 'courier') return <StaffLogin role="courier" />;
  if (mustChangePassword) return <ForceChangePassword />;

  const toggleAvailability = async () => {
    if (!courier || (!session?.sessionToken && !serverToken)) return;
    const nextAvail = !courier.is_available;
    const localTok = session?.sessionToken && !session.sessionToken.startsWith('s1.') ? session.sessionToken : null;
    const [srvRes, localRes] = await Promise.all([
      serverToken ? toggleCourierAvailabilityOnServer(serverToken, nextAvail) : Promise.resolve({ ok: false, courier: null }),
      localTok
        ? supabase.rpc('courier_toggle_availability', {
            p_login: session!.login,
            p_session_token: localTok,
          })
        : Promise.resolve({ data: null }),
    ]);
    if (srvRes.ok || localRes.data) {
      if (srvRes.courier) {
        setCourier(srvRes.courier);
      } else {
        setCourier((c) => (c ? { ...c, is_available: nextAvail } : c));
      }
      void upsertFirestoreCourierPublic({
        id: courier.id,
        name: courier.name,
        photoUrl: courier.photo_url,
        vehicle: courier.vehicle,
        rating: courier.rating,
        isAvailable: nextAvail,
        lat: courier.lat || TANTA_CENTER.lat,
        lng: courier.lng || TANTA_CENTER.lng,
      });
      void load();
    }
  };

  const handleSelectPickupPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPickupErr(null);
    setPickupBusy(true);
    try {
      const dataUrl = await compressImageFile(file, 900, 0.72);
      setPickupPhoto(dataUrl);
    } catch {
      setPickupErr('تعذر قراءة الصورة — جرب صورة تانية');
    } finally {
      setPickupBusy(false);
      e.target.value = '';
    }
  };

  const confirmPickupWithPhoto = async () => {
    if (!pickupOrder || !pickupPhoto || (!session?.sessionToken && !serverToken) || pickupBusy) return;
    setPickupBusy(true);
    setPickupErr(null);
    const localTok = session?.sessionToken && !session.sessionToken.startsWith('s1.') ? session.sessionToken : null;
    const [srvRes, localRes] = await Promise.all([
      serverToken
        ? updateCourierOrderStatusOnServer(serverToken, pickupOrder.id, 'picked_up', pickupPhoto)
        : Promise.resolve({ ok: false }),
      localTok
        ? supabase.rpc('staff_update_order_status', {
            p_order_id: pickupOrder.id,
            p_status: 'picked_up',
            p_role: 'courier',
            p_login: session!.login,
            p_session_token: localTok,
            p_pickup_photo_url: pickupPhoto,
          })
        : Promise.resolve({ data: null }),
    ]);
    if (srvRes.ok || localRes.data) {
      const photoAt = new Date().toISOString();
      void updateFirestoreOrderStatus(pickupOrder.id, 'picked_up', {
        pickupPhotoUrl: pickupPhoto,
        pickupPhotoAt: photoAt,
      }).catch(() => {});
      setOrders((os) =>
        os.map((x) =>
          x.id === pickupOrder.id
            ? { ...x, status: 'picked_up', pickup_photo_url: pickupPhoto, pickup_photo_at: photoAt }
            : x
        )
      );
      if (pickupOrder.user_id || pickupOrder.user_phone) {
        await supabase.from('notifications').insert({
          user_id: pickupOrder.user_id || `phone_${pickupOrder.user_phone}`,
          user_phone: pickupOrder.user_phone,
          title: 'تم استلام طلبك',
          body: `المندوب ${courier?.name || ''} استلم طلب #${pickupOrder.order_number} وفي طريقه إليك`,
        });
      }
      setPickupOrder(null);
      setPickupPhoto(null);
    } else {
      setPickupErr('حصل خطأ أثناء إرسال الصورة — حاول تاني');
    }
    setPickupBusy(false);
  };

  const advance = async (o: Order, target?: OrderStatus) => {
    const flow: OrderStatus[] = [
      'pending',
      'accepted_for_delivery',
      'accepted',
      'preparing',
      'on_the_way_to_vendor',
      'picked_up',
      'on_the_way_to_customer',
      'courier_arrived',
      'delivered',
    ];
    const idx = flow.indexOf(o.status);
    const next = target || (idx >= 0 && idx < flow.length - 1 ? flow[idx + 1] : null);
    if (!next || (!session?.sessionToken && !serverToken)) return;
    if (next === 'picked_up') {
      setPickupOrder(o);
      setPickupPhoto(o.pickup_photo_url || null);
      setPickupErr(null);
      return;
    }
    const localTok = session?.sessionToken && !session.sessionToken.startsWith('s1.') ? session.sessionToken : null;
    const [srvRes, localRes] = await Promise.all([
      serverToken ? updateCourierOrderStatusOnServer(serverToken, o.id, next) : Promise.resolve({ ok: false }),
      localTok
        ? supabase.rpc('staff_update_order_status', {
            p_order_id: o.id,
            p_status: next,
            p_role: 'courier',
            p_login: session!.login,
            p_session_token: localTok,
          })
        : Promise.resolve({ data: null }),
    ]);
    if (srvRes.ok || localRes.data) {
      void updateFirestoreOrderStatus(o.id, next, {
        ...(next === 'delivered' ? { deliveredAt: new Date().toISOString() } : {}),
      }).catch(() => {});
      setOrders((os) => os.map((x) => (x.id === o.id ? { ...x, status: next } : x)));
      if (next === 'delivered') {
        void load();
      }
      if (next === 'courier_arrived' && (o.user_id || o.user_phone)) {
        await supabase.from('notifications').insert({
          user_id: o.user_id || `phone_${o.user_phone}`,
          user_phone: o.user_phone,
          title: 'المندوب وصل عندك',
          body: `المندوب ${courier?.name || ''} وصل لعنوانك — استلم طلبك`,
        });
      }
      if (next === 'on_the_way_to_vendor' && o.vendor_name && (o.user_id || o.user_phone)) {
        await supabase.from('notifications').insert({
          user_id: o.user_id || `phone_${o.user_phone}`,
          user_phone: o.user_phone,
          title: 'المندوب في الطريق',
          body: `المندوب ${courier?.name || ''} ماشي لـ ${o.vendor_name} يستلم طلبك`,
        });
      }
    }
  };

  const active = orders.filter((o) => !['delivered', 'rejected', 'cancelled'].includes(o.status));
  const doneToday = orders.filter((o) => o.status === 'delivered');
  const openShift = shifts.find((s) => s.is_open) || null;
  const todayDateKey = (() => {
    const d = new Date(nowMs);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  const todayCustody = custodies.find((item) => item.date === todayDateKey) || null;

  const offerSecondsLeft = offer
    ? Math.max(0, Math.min(COURIER_OFFER_SECONDS, Math.ceil((new Date(offer.offer_expires_at).getTime() - nowMs) / 1000)))
    : 0;
  const offerProgressPct = Math.max(0, Math.min(100, (offerSecondsLeft / COURIER_OFFER_SECONDS) * 100));

  if (loading)
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="animate-spin text-dawly-500" size={28} />
      </div>
    );
  if (!courier)
    return (
      <div className="min-h-screen pb-28">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-[#0D121F]">
          <span className="text-sm font-black">تطبيق المندوب</span>
          <button
            type="button"
            onClick={signOut}
            className="flex h-9 items-center gap-1.5 rounded-full bg-red-50 px-3 text-xs font-extrabold text-red-600 dark:bg-red-900/30 dark:text-red-300"
          >
            <LogOut size={14} className="rotate-180" />
            خروج
          </button>
        </header>
        <EmptyState icon={<Bike size={30} />} title="مفيش مندوب مربوط بالحساب ده" subtitle="تواصل مع الإدارة لربط الحساب" />
      </div>
    );

  const courierPos = {
    lat: courier.lat || TANTA_CENTER.lat,
    lng: courier.lng || TANTA_CENTER.lng,
  };
  const firstActive = active[0];
  const activePickupPos =
    offer?.pickup_lat && offer?.pickup_lng
      ? { lat: offer.pickup_lat, lng: offer.pickup_lng }
      : firstActive?.pickup_lat && firstActive?.pickup_lng
        ? { lat: firstActive.pickup_lat, lng: firstActive.pickup_lng }
        : null;
  const activeCustomerPos =
    offer?.address_lat && offer?.address_lng
      ? { lat: offer.address_lat, lng: offer.address_lng }
      : firstActive?.address_lat && firstActive?.address_lng
        ? { lat: firstActive.address_lat, lng: firstActive.address_lng }
        : null;
  const routeStage: 'idle' | 'to_pickup' | 'to_customer' = offer
    ? activePickupPos
      ? 'to_pickup'
      : 'to_customer'
    : firstActive
      ? ['picked_up', 'on_the_way_to_customer', 'courier_arrived'].includes(firstActive.status)
        ? 'to_customer'
        : activePickupPos
          ? 'to_pickup'
          : 'to_customer'
      : 'idle';

  return (
    <div className="min-h-screen pb-28">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-4 py-3.5 backdrop-blur dark:border-slate-800 dark:bg-[#0D121F]/95">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-dawly-50 text-dawly-600 dark:bg-dawly-950/60 dark:text-dawly-300">
              <Bike size={18} />
            </div>
            <div>
              <div className="text-sm font-black text-slate-900 dark:text-white">تطبيق المندوب</div>
              <div className="text-[11px] font-semibold text-slate-400">{courier.name}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleSound}
              className={`flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-extrabold transition ${
                soundEnabled
                  ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400'
              }`}
              aria-label={soundEnabled ? 'كتم صوت التنبيهات' : 'تفعيل صوت التنبيهات'}
              title={soundEnabled ? 'صوت التنبيهات مفعل — اضغط للاختبار أو الكتم' : 'تفعيل صوت التنبيهات'}
            >
              {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
              <span className="hidden sm:inline">{soundEnabled ? 'الصوت شغال' : 'الصوت مكتوم'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                unlockCourierAudio();
                void load();
              }}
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
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        {/* New 20-second order offer */}
        {offer && (
          <div className="card space-y-3 border-2 border-flame-500 p-4 animate-fade-up">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-black text-flame-500">
                <Timer size={17} />
                أقرب طلب ليك — اقبل خلال {COURIER_OFFER_SECONDS} ثانية!
              </div>
              <span className="rounded-lg bg-flame-50 px-2.5 py-1 text-xs font-black text-flame-600 tabular-nums dark:bg-flame-900/30">
                {offerSecondsLeft} ث
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
              <div
                className="h-full bg-flame-500 transition-all duration-200"
                style={{ width: `${offerProgressPct}%` }}
              />
            </div>
            <div className="space-y-1 rounded-2xl bg-gray-50 p-3 text-xs dark:bg-gray-800/60">
              <div className="flex items-center justify-between gap-2 font-black text-slate-900 dark:text-white">
                <span className="rounded-lg bg-dawly-600 px-2.5 py-1 text-xs font-black text-white tabular-nums">
                  رقم الأوردر #{offer.order_number}
                </span>
                <span className="truncate text-sm">{offer.vendor_name || 'شحن خاص'}</span>
              </div>
              <div className="flex items-center gap-1.5 text-gray-500">
                <MapPin size={12} className="shrink-0 text-flame-500" />
                {cleanAddressText(offer.address_text) || '—'}
              </div>
              <div className="font-black text-dawly-600 dark:text-dawly-300 tabular-nums">
                بعد نقطة الاستلام عنك: {formatDistance(offer.offer_distance_km)} · حساب التوصيل: {egp(offer.delivery_fee)} · الإجمالي: {egp(offer.total)}
              </div>
              {(offer.items || []).length > 0 && (
                <div className="font-bold text-slate-700 dark:text-slate-200">
                  {(offer.items || []).slice(0, 3).map((it) => `${it.name} × ${it.quantity}`).join('، ')}
                  {(offer.items || []).length > 3 && ' ...'}
                </div>
              )}
              {offer.notes && (
                <div className="rounded-xl bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  {offer.notes}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => respond(false)}
                disabled={responding}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-2xl bg-red-50 py-3 text-sm font-black text-red-500 transition active:scale-95 dark:bg-red-900/30"
              >
                <X size={16} />
                {responding ? '...' : 'ارفض'}
              </button>
              <button
                type="button"
                onClick={() => respond(true)}
                disabled={responding}
                className="btn-accent flex min-h-[44px] flex-1 items-center justify-center gap-1.5 !py-3 !text-sm"
              >
                <Check size={16} />
                {responding ? 'جاري القبول...' : 'اقبل الطلب'}
              </button>
            </div>
          </div>
        )}

        {/* Profile + Shift status + Google MiniLocationMap */}
        <div className="card p-4">
          <div className="flex items-center gap-3">
            <div
              className="relative group cursor-pointer"
              onClick={() => profileFileInputRef.current?.click()}
              title="اضغط لتغيير صورة البروفايل"
            >
              <SafeImage
                src={courier.photo_url || ''}
                alt={courier.name}
                className="h-14 w-14 shrink-0 rounded-full object-cover"
              />
              <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 opacity-0 group-hover:opacity-100 transition text-white">
                <Camera size={18} />
              </div>
              <input
                ref={profileFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleSelectProfilePhoto}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-base font-black">{courier.name}</div>
              <div className="text-xs text-gray-400">
                {courier.vehicle} · تقييم {courier.rating}
              </div>
              {courier.is_available && openShift && (
                <div className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                  <Clock size={11} />
                  الشفت مفتوح منذ {formatDate(openShift.opened_at)}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={toggleAvailability}
              className={`min-h-[44px] whitespace-nowrap rounded-2xl px-4 py-2.5 text-xs font-black transition active:scale-95 ${
                courier.is_available ? 'bg-emerald-500 text-white' : 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-200'
              }`}
            >
              {courier.is_available ? 'في الشفت (متاح) — قفل' : 'خارج الشفت — افتح الشفت'}
            </button>
          </div>

          <div className="relative mt-4">
            <CourierRouteMap
              courierPos={courierPos}
              pickupPos={activePickupPos}
              customerPos={activeCustomerPos}
              stage={routeStage}
              vendorName={offer?.vendor_name || firstActive?.vendor_name}
              customerLabel={cleanAddressText(offer?.address_text || firstActive?.address_text) || undefined}
              dark={isDark}
              heightClass="h-[240px] sm:h-64 md:h-72 lg:h-80"
            />
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-dawly-50 px-3 py-1.5 text-[11px] font-bold text-dawly-600 dark:bg-dawly-900/40 dark:text-dawly-300">
              <Navigation size={12} />
              {sharingLocation ? 'موقعك الحقيقي بيتشارك مع العميل لحظة بلحظة' : 'موقعك الحالي — طنطا'}
            </span>
          </div>
        </div>

        {/* Earnings & Daily Custody */}
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <div className="card p-3.5 sm:p-4">
            <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-gray-400">
              <TrendingUp size={13} className="text-emerald-500 shrink-0" />
              أرباح النهاردة
            </div>
            <div className="mt-1 text-lg sm:text-2xl font-black text-emerald-500 tabular-nums">{egp(courier.earnings_today)}</div>
          </div>
          <div className="card p-3.5 sm:p-4">
            <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-gray-400">
              <Package size={13} className="text-flame-500 shrink-0" />
              طلبات النهاردة
            </div>
            <div className="mt-1 text-lg sm:text-2xl font-black text-flame-500 tabular-nums">{courier.orders_today}</div>
          </div>
          <div className="card p-3.5 sm:p-4">
            <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-gray-400">
              <Banknote size={13} className="text-amber-500 shrink-0" />
              عهدة اليوم
            </div>
            <div className="mt-1 text-lg sm:text-2xl font-black text-amber-500 tabular-nums">
              {egp(todayCustody?.amount || 0)}
            </div>
          </div>
        </div>

        {/* Active orders */}
        <div>
          <div className="mb-2 text-sm font-extrabold">الطلبات الحالية ({active.length})</div>
          {active.length === 0 ? (
            <EmptyState
              icon={<Bike size={26} />}
              title="مفيش طلبات شغالة"
              subtitle={courier.is_available ? 'هيوصلك أقرب طلب أول ما يتبعت' : 'افتح الشفت عشان توصلك الطلبات القريبة منك'}
            />
          ) : (
            <div className="space-y-3">
              {active.map((o) => (
                <div key={o.id} className="card p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-dawly-600 px-2.5 py-1 text-xs font-black text-white tabular-nums">
                        أوردر #{o.order_number}
                      </span>
                      <span className="text-sm font-extrabold">{o.vendor_name || 'شحن خاص'}</span>
                    </div>
                    <span className="text-xs font-extrabold text-dawly-600 dark:text-dawly-300">
                      {STATUS_LABELS[o.status]}
                    </span>
                  </div>
                  <div className="mt-2 space-y-1 text-xs text-gray-500">
                    {o.vendor_name && (
                      <div className="flex items-start gap-1.5">
                        <Store size={12} className="mt-0.5 shrink-0 text-dawly-500" />
                        <span>استلام من: {o.vendor_name}</span>
                      </div>
                    )}
                    <div className="flex items-start gap-1.5">
                      <MapPin size={12} className="mt-0.5 shrink-0 text-flame-500" />
                      <span>توصيل إلى: {cleanAddressText(o.address_text) || '—'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                      <Banknote size={12} className="shrink-0" />
                      سعر التوصيل (لك): {egp(o.delivery_fee)} — كاش من العميل
                    </div>
                    {(o.items || []).length > 0 && (
                      <div className="font-bold text-slate-700 dark:text-slate-200">
                        المطلوب: {(o.items || []).slice(0, 4).map((it) => `${it.name}${it.quantity > 1 ? ` × ${it.quantity}` : ''}`).join('، ')}
                        {(o.items || []).length > 4 && ' ...'}
                      </div>
                    )}
                    {o.notes && (
                      <div className="rounded-xl bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                        {o.notes}
                      </div>
                    )}
                    {(o.receiver_name || o.receiver_phone) && (
                      <div>المستلم: {o.receiver_name} — {o.receiver_phone}</div>
                    )}
                    {o.pickup_photo_url && isSafeMediaUrl(o.pickup_photo_url) && (
                      <div className="mt-2 flex items-center gap-2 rounded-xl bg-emerald-50 p-2 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300">
                        <img src={o.pickup_photo_url} alt="صورة الاستلام" className="h-10 w-10 rounded-lg object-cover" />
                        <span className="text-[11px] font-bold">تم تصوير الأوردر وإرساله للداشبورد</span>
                      </div>
                    )}
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-sm font-black text-flame-500 tabular-nums">{egp(o.total)}</span>
                    <div className="flex gap-2">
                      <a
                        href={sanitizeTelHref(o.receiver_phone || o.user_phone)}
                        className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-500 dark:bg-emerald-900/30"
                        aria-label="اتصل"
                      >
                        <Phone size={16} />
                      </a>
                      {(o.status === 'accepted_for_delivery' || o.status === 'accepted' || o.status === 'preparing') && (
                        <button type="button" onClick={() => advance(o, 'on_the_way_to_vendor')} className="btn-primary min-h-[44px] !rounded-xl !px-4 !py-2 !text-xs">
                          ماشي للاستلام
                          <ChevronRight size={14} className="rotate-180" />
                        </button>
                      )}
                      {o.status === 'on_the_way_to_vendor' && (
                        <button type="button" onClick={() => advance(o, 'picked_up')} className="btn-primary min-h-[44px] !rounded-xl !px-4 !py-2 !text-xs">
                          <Camera size={14} />
                          استلمت الطلب وصورته
                        </button>
                      )}
                      {o.status === 'picked_up' && (
                        <button type="button" onClick={() => advance(o, 'on_the_way_to_customer')} className="btn-primary min-h-[44px] !rounded-xl !px-4 !py-2 !text-xs">
                          ماشي للعميل
                          <ChevronRight size={14} className="rotate-180" />
                        </button>
                      )}
                      {o.status === 'on_the_way_to_customer' && (
                        <button type="button" onClick={() => advance(o, 'courier_arrived')} className="btn-primary min-h-[44px] !rounded-xl !px-4 !py-2 !text-xs">
                          أنا وصلت للعميل
                          <ChevronRight size={14} className="rotate-180" />
                        </button>
                      )}
                      {o.status === 'courier_arrived' && (
                        <button type="button" onClick={() => advance(o, 'delivered')} className="btn-accent min-h-[44px] !rounded-xl !px-4 !py-2 !text-xs">
                          تم التوصيل
                          <ChevronRight size={14} className="rotate-180" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Delivered today */}
        {doneToday.length > 0 && (
          <div>
            <div className="mb-2 text-sm font-extrabold">تم تسليمهم النهاردة ({doneToday.length})</div>
            <div className="card divide-y divide-gray-100 dark:divide-gray-800">
              {doneToday.slice(0, 6).map((o) => (
                <div key={o.id} className="flex items-center justify-between px-4 py-2.5 text-xs">
                  <span className="font-bold">#{o.order_number} — {o.vendor_name || 'شحن'}</span>
                  <span className="font-black text-emerald-500 tabular-nums">{egp(o.total)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Pickup Photo Modal */}
      {pickupOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm"
          onClick={() => {
            if (!pickupBusy) setPickupOrder(null);
          }}
        >
          <div
            className="card w-full max-w-md space-y-4 bg-white p-5 animate-fade-up dark:bg-[#111726]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-base font-black">
                <Camera size={19} className="text-dawly-500" />
                تصوير الأوردر عند الاستلام #{pickupOrder.order_number}
              </div>
              <button
                type="button"
                disabled={pickupBusy}
                onClick={() => setPickupOrder(null)}
                className="rounded-full bg-gray-100 p-2 text-gray-500 dark:bg-gray-800"
              >
                <X size={16} />
              </button>
            </div>

            <div className="text-xs font-semibold text-gray-500 dark:text-gray-300">
              صوّر الأوردر من {pickupOrder.vendor_name || 'مكان الاستلام'} قبل ما تتحرك للعميل عشان الصورة تتبعت للداشبورد.
            </div>

            {pickupPhoto && isSafeMediaUrl(pickupPhoto) ? (
              <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
                <img src={pickupPhoto} alt="صورة الأوردر" className="max-h-64 w-full object-cover" />
              </div>
            ) : (
              <div className="flex h-44 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-700 dark:bg-slate-900/40">
                <Camera size={28} />
                <span className="text-xs font-bold">مفيش صورة مختارة لسه</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <label className="btn-outline flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 !rounded-xl !py-2.5 !text-xs">
                <Camera size={15} />
                <span>افتح الكاميرا</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleSelectPickupPhoto}
                  className="hidden"
                />
              </label>
              <label className="btn-outline flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 !rounded-xl !py-2.5 !text-xs">
                <ImagePlus size={15} />
                <span>من المعرض</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleSelectPickupPhoto}
                  className="hidden"
                />
              </label>
            </div>

            {pickupErr && (
              <div className="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-500 dark:bg-red-900/30">
                {pickupErr}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={pickupBusy}
                onClick={() => setPickupOrder(null)}
                className="btn-outline flex-1 !py-2.5 !text-xs"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={!pickupPhoto || pickupBusy}
                onClick={confirmPickupWithPhoto}
                className="btn-accent flex-1 !py-2.5 !text-xs disabled:opacity-50"
              >
                {pickupBusy ? 'جاري الإرسال...' : 'تأكيد الاستلام وإرسال الصورة'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
