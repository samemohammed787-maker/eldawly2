import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  createUserAddress,
  createUserNotification,
  deleteCurrentUserAccount,
  deleteUserAddress,
  ensureUserProfileFromAuth,
  fetchUserAddresses,
  fetchUserFavorites,
  fetchUserNotifications,
  formatFirestoreErrorForUser,
  makeSafeId,
  markUserNotificationRead,
  saveUserProfileCompletion,
  setUserFavorite,
  signInWithApplePopup,
  signInWithGooglePopup,
  signOutFirebase,
  subscribeFirestoreDeliveryPricing,
  subscribeFirestoreZones,
  syncCustomerRecordToReplica,
  updateUserDisplayName,
} from './firebase';
import {
  cleanAddressText,
  getSavedDeliveryPricing,
  getSavedDeliveryZones,
  saveDeliveryPricing,
  saveDeliveryZones,
  type DeliveryZone,
} from './geo';
import {
  logoutOtpSession,
  setMemoryOtpSessionToken,
  validateExistingOtpSession,
} from './otp-api';
import { Idempotency, MessageQueue, PlatformCache } from './platform';
import { supabase } from './supabase';
import type { Address, AppNotification, CartItem, DeliveryPricingSettings, UserProfile } from './types';

export type Route =
  | { name: 'splash' }
  | { name: 'onboarding' }
  | { name: 'login' }
  | { name: 'complete-profile' }
  | { name: 'home' }
  | { name: 'search' }
  | { name: 'send-package' }
  | { name: 'order-anywhere' }
  | { name: 'food' }
  | { name: 'market' }
  | { name: 'pharmacy' }
  | { name: 'veggies' }
  | {
      name: 'vendor';
      vendorType: 'restaurant' | 'store' | 'pharmacy';
      vendorId: string;
      highlightProductId?: string;
      highlightItem?: string;
    }
  | { name: 'checkout' }
  | { name: 'tracking'; orderId: string }
  | { name: 'orders' }
  | { name: 'cart' }
  | { name: 'account' }
  | { name: 'addresses' }
  | { name: 'favorites' }
  | { name: 'notifications' }
  | { name: 'support' }
  | { name: 'privacy' }
  | { name: 'terms' };

export const PUBLIC_UNAUTH_ROUTES = new Set<Route['name']>([
  'splash',
  'onboarding',
  'login',
  'privacy',
  'terms',
]);

interface Toast {
  id: number;
  message: string;
  kind: 'success' | 'error' | 'info';
}

interface PendingSwitch {
  item: CartItem;
  vendor: { type: string; id: string; name: string };
}

interface AppContextValue {
  route: Route;
  navigate: (r: Route) => void;
  goBack: () => void;
  canGoBack: boolean;
  user: UserProfile | null;
  setUser: (u: UserProfile | null) => void;
  signInWithGoogle: () => Promise<UserProfile>;
  signInWithApple: () => Promise<UserProfile>;
  signInWithVerifiedPhone: (phone: string, sessionToken: string) => Promise<UserProfile>;
  completeProfile: (name: string, phone: string) => Promise<UserProfile>;
  updateProfileName: (name: string) => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  cart: CartItem[];
  cartVendor: { type: string; id: string; name: string } | null;
  addToCart: (
    item: CartItem,
    vendor: { type: string; id: string; name: string }
  ) => { ok: boolean; message?: string };
  pendingSwitch: PendingSwitch | null;
  confirmSwitchVendor: () => void;
  cancelSwitchVendor: () => void;
  updateQuantity: (productId: string, delta: number) => void;
  clearCart: () => void;
  cartTotal: number;
  cartCount: number;
  pendingNote: string;
  setPendingNote: (n: string) => void;
  favorites: string[];
  toggleFavorite: (id: string) => void;
  isFavorite: (id: string) => boolean;
  addresses: Address[];
  selectedAddressId: string | null;
  setSelectedAddressId: (id: string | null) => void;
  addAddress: (input: {
    label: string;
    details: string;
    area?: string;
    building?: string;
    floor?: string;
    apartment?: string;
    lat: number;
    lng: number;
    isDefault?: boolean;
  }) => Promise<Address>;
  removeAddress: (id: string) => Promise<void>;
  reloadAddresses: () => Promise<void>;
  notifications: AppNotification[];
  unreadCount: number;
  reloadNotifications: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  pushNotification: (title: string, body: string) => Promise<void>;
  dark: boolean;
  toggleDark: () => void;
  language: 'ar' | 'en';
  toggleLanguage: () => void;
  toasts: Toast[];
  showToast: (message: string, kind?: Toast['kind']) => void;
  deliveryPrice: number;
  setDeliveryPrice: (v: number) => void;
  deliveryZones: DeliveryZone[];
  deliveryPricing: DeliveryPricingSettings;
  updateDeliveryPricing: (next: DeliveryPricingSettings) => void;
  onboarded: boolean;
  completeOnboarding: () => void;
  restoringSession: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

const FAVORITES_KEY = 'dawly_favorites';
const ONBOARD_KEY = 'dawly_onboarded';
const DARK_KEY = 'dawly_dark';
const CART_KEY = 'dawly_cart_items';
const CART_VENDOR_KEY = 'dawly_cart_vendor';
const SELECTED_ADDR_KEY = 'dawly_selected_addr';
const PREFILL_PHONE_KEY = 'dawly_prefill_phone';

const cartKeyFor = (uid: string) => `${CART_KEY}:${uid}`;
const cartVendorKeyFor = (uid: string) => `${CART_VENDOR_KEY}:${uid}`;
const favoritesKeyFor = (uid: string) => `${FAVORITES_KEY}:${uid}`;
const selectedAddrKeyFor = (uid: string) => `${SELECTED_ADDR_KEY}:${uid}`;

function clearLegacyUnscopedUserStorage(): void {
  try {
    localStorage.removeItem(FAVORITES_KEY);
    localStorage.removeItem(CART_KEY);
    localStorage.removeItem(CART_VENDOR_KEY);
    localStorage.removeItem(SELECTED_ADDR_KEY);
  } catch {
    // ignore storage errors
  }
}

function clearPrefillPhone(): void {
  try {
    sessionStorage.removeItem(PREFILL_PHONE_KEY);
  } catch {
    // ignore storage errors
  }
}

function readUserScopedLocalCart(uid: string): {
  cart: CartItem[];
  cartVendor: AppContextValue['cartVendor'];
  favorites: string[];
  selectedAddressId: string | null;
} {
  try {
    const rawCart = localStorage.getItem(cartKeyFor(uid));
    const parsedCart = rawCart ? (JSON.parse(rawCart) as CartItem[]) : [];
    const cart = Array.isArray(parsedCart) ? parsedCart : [];
    const rawVendor = localStorage.getItem(cartVendorKeyFor(uid));
    const cartVendor = rawVendor ? (JSON.parse(rawVendor) as AppContextValue['cartVendor']) : null;
    const rawFavs = localStorage.getItem(favoritesKeyFor(uid));
    const parsedFavs = rawFavs ? (JSON.parse(rawFavs) as string[]) : [];
    const favorites = Array.isArray(parsedFavs) ? parsedFavs : [];
    const selectedAddressId = localStorage.getItem(selectedAddrKeyFor(uid));
    return {
      cart,
      cartVendor: cart.length > 0 ? cartVendor : null,
      favorites,
      selectedAddressId,
    };
  } catch {
    return { cart: [], cartVendor: null, favorites: [], selectedAddressId: null };
  }
}

function removeAllUserScopedStorage(uid: string): void {
  try {
    localStorage.removeItem(cartKeyFor(uid));
    localStorage.removeItem(cartVendorKeyFor(uid));
    localStorage.removeItem(favoritesKeyFor(uid));
    localStorage.removeItem(selectedAddrKeyFor(uid));
  } catch {
    // ignore storage errors
  }
}

async function loadOrCreateLocalPhoneProfile(phone: string): Promise<UserProfile> {
  const uid = `phone_${phone}`;
  const { data } = await supabase
    .from('users')
    .select('*')
    .eq('id', uid)
    .maybeSingle();

  const row = data as Record<string, unknown> | null;
  if (row) {
    const existingName = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : 'عميل الدولي';
    const completed =
      Boolean(row.profileCompleted ?? row.profile_completed) ||
      (existingName !== 'عميل الدولي' && existingName.length >= 2);
    const profile: UserProfile = {
      id: String(row.id || uid),
      uid: String(row.uid || row.id || uid),
      email: typeof row.email === 'string' ? row.email : '',
      name: existingName,
      phone: typeof row.phone === 'string' && row.phone ? row.phone : phone,
      avatar_url: null,
      points: typeof row.points === 'number' ? row.points : 0,
      blocked: Boolean(row.blocked),
      profileCompleted: completed,
      role: 'customer',
    };
    if (profile.blocked) {
      throw new Error('هذا الحساب محظور. تواصل مع الدعم.');
    }
    return profile;
  }

  await supabase.rpc('upsert_customer_replica', {
    p_id: uid,
    p_uid: uid,
    p_name: 'عميل الدولي',
    p_phone: phone,
    p_email: '',
    p_points: 0,
    p_blocked: false,
    p_profile_completed: false,
  });

  return {
    id: uid,
    uid,
    email: '',
    name: 'عميل الدولي',
    phone,
    avatar_url: null,
    points: 0,
    blocked: false,
    profileCompleted: false,
    role: 'customer',
  };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>({ name: 'splash' });
  const routeRef = useRef<Route>(route);
  routeRef.current = route;

  const [history, setHistory] = useState<Route[]>([]);
  const [user, setUser] = useState<UserProfile | null>(null);
  const userRef = useRef<UserProfile | null>(user);
  userRef.current = user;
  const activeUidRef = useRef<string | null>(null);
  const [restoring, setRestoring] = useState(true);
  const restoringRef = useRef(true);
  restoringRef.current = restoring;

  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartVendor, setCartVendor] = useState<AppContextValue['cartVendor']>(null);
  const [pendingSwitch, setPendingSwitch] = useState<PendingSwitch | null>(null);
  const [pendingNote, setPendingNote] = useState('');

  const [favorites, setFavorites] = useState<string[]>([]);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selectedAddressId, setSelectedAddressIdState] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [dark, setDark] = useState(() => localStorage.getItem(DARK_KEY) === '1');
  const [language] = useState<'ar' | 'en'>('ar');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [deliveryPrice, setDeliveryPrice] = useState(20);
  const [deliveryZones, setDeliveryZones] = useState<DeliveryZone[]>(() => getSavedDeliveryZones());
  const [deliveryPricing, setDeliveryPricing] = useState<DeliveryPricingSettings>(() => getSavedDeliveryPricing());
  const [onboarded, setOnboarded] = useState(() => localStorage.getItem(ONBOARD_KEY) === '1');

  useEffect(() => {
    clearLegacyUnscopedUserStorage();
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem(DARK_KEY, dark ? '1' : '0');
  }, [dark]);

  useEffect(() => {
    document.documentElement.dir = 'rtl';
    document.documentElement.lang = 'ar';
  }, []);

  useEffect(() => {
    const uid = user?.uid;
    if (!uid) return;
    try {
      localStorage.setItem(cartKeyFor(uid), JSON.stringify(cart));
      if (cartVendor && cart.length > 0) {
        localStorage.setItem(cartVendorKeyFor(uid), JSON.stringify(cartVendor));
      } else if (cart.length === 0) {
        localStorage.removeItem(cartVendorKeyFor(uid));
      }
    } catch {
      // ignore storage errors
    }
  }, [cart, cartVendor, user?.uid]);

  const setSelectedAddressId = useCallback((id: string | null) => {
    setSelectedAddressIdState(id);
    const uid = userRef.current?.uid;
    if (!uid) return;
    try {
      if (id) localStorage.setItem(selectedAddrKeyFor(uid), id);
      else localStorage.removeItem(selectedAddrKeyFor(uid));
    } catch {
      // ignore
    }
  }, []);

  const navigate = useCallback((r: Route) => {
    const activeUser = userRef.current;
    let target = r;
    if (!restoringRef.current && !activeUser && !PUBLIC_UNAUTH_ROUTES.has(r.name)) {
      target = { name: 'login' };
    } else if (
      activeUser &&
      !activeUser.profileCompleted &&
      !PUBLIC_UNAUTH_ROUTES.has(r.name) &&
      r.name !== 'complete-profile'
    ) {
      target = { name: 'complete-profile' };
    }
    setHistory((h) => [...h.slice(-20), target]);
    setRoute(target);
    window.scrollTo({ top: 0 });
  }, []);

  const goBack = useCallback(() => {
    const fallbackRoute: Route = userRef.current ? { name: 'home' } : { name: 'login' };
    setHistory((h) => {
      if (h.length < 2) {
        setRoute(fallbackRoute);
        return [];
      }
      const prev = h[h.length - 2];
      if (!userRef.current && !PUBLIC_UNAUTH_ROUTES.has(prev.name)) {
        setRoute({ name: 'login' });
        return [];
      }
      setRoute(prev);
      return h.slice(0, -1);
    });
  }, []);

  const canGoBack = history.length >= 2;

  const showToast = useCallback((message: string, kind: Toast['kind'] = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2800);
  }, []);

  const resetInMemorySessionState = useCallback(() => {
    setAddresses([]);
    setNotifications([]);
    setFavorites([]);
    setCart([]);
    setCartVendor(null);
    setPendingSwitch(null);
    setPendingNote('');
    setSelectedAddressIdState(null);
    PlatformCache.invalidatePrefix('admin:');
    PlatformCache.invalidatePrefix('orders:');
  }, []);

  const hydrateUserLocalBucket = useCallback(
    (uid: string) => {
      if (activeUidRef.current !== uid) {
        Idempotency.clear();
        PlatformCache.invalidatePrefix('admin:');
        PlatformCache.invalidatePrefix('orders:');
        activeUidRef.current = uid;
      }
      const scoped = readUserScopedLocalCart(uid);
      setCart(scoped.cart);
      setCartVendor(scoped.cartVendor);
      setFavorites(scoped.favorites);
      setPendingSwitch(null);
      setPendingNote('');
      setSelectedAddressIdState(scoped.selectedAddressId);
      return scoped;
    },
    []
  );

  const loadLocalPhoneCollections = useCallback(
    async (profile: UserProfile) => {
      const uid = profile.uid || profile.id;
      const scoped = hydrateUserLocalBucket(uid);
      const [{ data: addrRows }, { data: notifRows }] = await Promise.all([
        supabase.from('addresses').select('*').eq('user_id', uid),
        supabase
          .from('notifications')
          .select('*')
          .eq('user_id', uid)
          .order('created_at', { ascending: false })
          .limit(30),
      ]);
      const addrs = (addrRows as Address[]) || [];
      setAddresses(addrs);
      if (addrs.length > 0) {
        const preferred =
          scoped.selectedAddressId && addrs.some((a) => a.id === scoped.selectedAddressId)
            ? scoped.selectedAddressId
            : addrs[0].id;
        setSelectedAddressIdState(preferred);
        try {
          localStorage.setItem(selectedAddrKeyFor(uid), preferred);
        } catch {
          // ignore
        }
      } else {
        setSelectedAddressIdState(null);
        try {
          localStorage.removeItem(selectedAddrKeyFor(uid));
        } catch {
          // ignore
        }
      }
      setNotifications((notifRows as AppNotification[]) || []);
    },
    [hydrateUserLocalBucket]
  );

  const loadUserScopedCollections = useCallback(
    async (profile: UserProfile) => {
      const uid = profile.uid || profile.id;
      if (!uid) return;
      try {
        if (!auth.currentUser) {
          await loadLocalPhoneCollections(profile);
          return;
        }
        const scoped = hydrateUserLocalBucket(uid);
        const [addrs, favs, notifs] = await Promise.all([
          fetchUserAddresses(uid, profile.phone),
          fetchUserFavorites(uid),
          fetchUserNotifications(uid, profile.phone),
        ]);
        setAddresses(addrs);
        if (addrs.length > 0) {
          const preferred =
            scoped.selectedAddressId && addrs.some((a) => a.id === scoped.selectedAddressId)
              ? scoped.selectedAddressId
              : addrs[0].id;
          setSelectedAddressIdState(preferred);
          try {
            localStorage.setItem(selectedAddrKeyFor(uid), preferred);
          } catch {
            // ignore
          }
        } else {
          setSelectedAddressIdState(null);
          try {
            localStorage.removeItem(selectedAddrKeyFor(uid));
          } catch {
            // ignore
          }
        }
        setFavorites(favs);
        try {
          localStorage.setItem(favoritesKeyFor(uid), JSON.stringify(favs));
        } catch {
          // ignore
        }
        setNotifications(notifs);
      } catch (err) {
        console.error('[El Dawly] Failed loading user collections:', err);
      }
    },
    [hydrateUserLocalBucket, loadLocalPhoneCollections]
  );

  useEffect(() => {
    let alive = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!alive) return;
      if (!fbUser) {
        // Check for an active server-verified WhatsApp/SMS OTP session cookie / token
        const otpSess = await validateExistingOtpSession();
        if (!alive) return;
        if (otpSess.ok && otpSess.phone && otpSess.purpose === 'customer') {
          try {
            const phoneProfile = await loadOrCreateLocalPhoneProfile(otpSess.phone);
            if (!alive) return;
            if (phoneProfile.profileCompleted) clearPrefillPhone();
            setUser(phoneProfile);
            await loadLocalPhoneCollections(phoneProfile);
            if (!alive) return;
            if (!phoneProfile.profileCompleted && !['splash', 'onboarding'].includes(routeRef.current.name)) {
              setRoute({ name: 'complete-profile' });
            } else if (phoneProfile.profileCompleted && routeRef.current.name === 'login') {
              setRoute({ name: 'home' });
            }
          } catch (err) {
            if (alive) {
              showToast(formatFirestoreErrorForUser(err, 'تعذر استرجاع الحساب'), 'error');
              activeUidRef.current = null;
              setUser(null);
              resetInMemorySessionState();
            }
          } finally {
            if (alive) setRestoring(false);
          }
          return;
        }

        activeUidRef.current = null;
        setUser(null);
        setMemoryOtpSessionToken(null);
        resetInMemorySessionState();
        clearLegacyUnscopedUserStorage();
        clearPrefillPhone();
        setRestoring(false);
        return;
      }

      try {
        const profile = await ensureUserProfileFromAuth(fbUser);
        if (!alive) return;
        if (profile.profileCompleted) clearPrefillPhone();
        setUser(profile);
        await loadUserScopedCollections(profile);
        if (!alive) return;
        if (!profile.profileCompleted && !['splash', 'onboarding'].includes(routeRef.current.name)) {
          setRoute({ name: 'complete-profile' });
        } else if (profile.profileCompleted && routeRef.current.name === 'login') {
          setRoute({ name: 'home' });
        }
      } catch (err) {
        if (alive) {
          showToast(formatFirestoreErrorForUser(err, 'تعذر استرجاع الحساب'), 'error');
          activeUidRef.current = null;
          setUser(null);
          resetInMemorySessionState();
        }
      } finally {
        if (alive) setRestoring(false);
      }
    });

    return () => {
      alive = false;
      unsubscribe();
    };
  }, [loadLocalPhoneCollections, loadUserScopedCollections, resetInMemorySessionState, showToast]);

  useEffect(() => {
    const unsubZones = subscribeFirestoreZones((cloudZones) => {
      if (cloudZones.length > 0) {
        saveDeliveryZones(cloudZones);
        setDeliveryZones(cloudZones);
      }
    });
    const unsubPricing = subscribeFirestoreDeliveryPricing((cloudPricing) => {
      const saved = saveDeliveryPricing(cloudPricing);
      setDeliveryPricing(saved);
    });
    return () => {
      unsubZones();
      unsubPricing();
    };
  }, []);

  const updateDeliveryPricing = useCallback((next: DeliveryPricingSettings) => {
    const saved = saveDeliveryPricing(next);
    setDeliveryPricing(saved);
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<UserProfile> => {
    const fbUser = await signInWithGooglePopup();
    setMemoryOtpSessionToken(null);
    void logoutOtpSession().catch(() => {});
    const profile = await ensureUserProfileFromAuth(fbUser);
    if (profile.profileCompleted) clearPrefillPhone();
    setUser(profile);
    await loadUserScopedCollections(profile);
    if (!profile.profileCompleted) {
      navigate({ name: 'complete-profile' });
    } else {
      navigate({ name: 'home' });
    }
    return profile;
  }, [loadUserScopedCollections, navigate]);

  const signInWithApple = useCallback(async (): Promise<UserProfile> => {
    const fbUser = await signInWithApplePopup();
    setMemoryOtpSessionToken(null);
    void logoutOtpSession().catch(() => {});
    const profile = await ensureUserProfileFromAuth(fbUser);
    if (profile.profileCompleted) clearPrefillPhone();
    setUser(profile);
    await loadUserScopedCollections(profile);
    if (!profile.profileCompleted) {
      navigate({ name: 'complete-profile' });
    } else {
      navigate({ name: 'home' });
    }
    return profile;
  }, [loadUserScopedCollections, navigate]);

  const signInWithVerifiedPhone = useCallback(
    async (phone: string, sessionToken: string): Promise<UserProfile> => {
      if (auth.currentUser) {
        await signOutFirebase().catch(() => {});
      }
      setMemoryOtpSessionToken(sessionToken);
      const profile = await loadOrCreateLocalPhoneProfile(phone);
      if (profile.profileCompleted) clearPrefillPhone();
      setUser(profile);
      await loadLocalPhoneCollections(profile);
      if (!profile.profileCompleted) {
        setRoute({ name: 'complete-profile' });
      } else {
        setRoute({ name: 'home' });
      }
      return profile;
    },
    [loadLocalPhoneCollections]
  );

  const completeProfile = useCallback(
    async (name: string, phone: string): Promise<UserProfile> => {
      const currentUser = user;
      const fbUid = auth.currentUser?.uid;
      if (fbUid) {
        const updated = await saveUserProfileCompletion(
          fbUid,
          name,
          phone,
          auth.currentUser?.photoURL ?? currentUser?.avatar_url ?? null
        );
        clearPrefillPhone();
        setUser(updated);
        navigate({ name: 'home' });
        return updated;
      }

      if (!currentUser?.uid) throw new Error('سجل دخول الأول');
      const safeName = name.trim().slice(0, 80);
      const safePhone = phone.trim().slice(0, 20);
      const updated: UserProfile = {
        ...currentUser,
        name: safeName,
        phone: safePhone,
        profileCompleted: true,
      };
      await supabase.rpc('upsert_customer_replica', {
        p_id: updated.id,
        p_uid: updated.uid || updated.id,
        p_name: safeName,
        p_phone: safePhone,
        p_email: updated.email || '',
        p_points: updated.points || 0,
        p_blocked: Boolean(updated.blocked),
        p_profile_completed: true,
      });
      syncCustomerRecordToReplica(updated);
      clearPrefillPhone();
      setUser(updated);
      setRoute({ name: 'home' });
      return updated;
    },
    [user, navigate]
  );

  const updateProfileName = useCallback(
    async (name: string): Promise<void> => {
      const safeName = name.trim().slice(0, 80);
      if (safeName.length < 2) throw new Error('الاسم قصير جداً');
      const fbUid = auth.currentUser?.uid;
      if (fbUid) {
        await updateUserDisplayName(fbUid, safeName);
      } else if (user?.uid) {
        await supabase.rpc('upsert_customer_replica', {
          p_id: user.id,
          p_uid: user.uid,
          p_name: safeName,
          p_phone: user.phone,
          p_email: user.email || '',
          p_points: user.points || 0,
          p_blocked: Boolean(user.blocked),
          p_profile_completed: Boolean(user.profileCompleted),
        });
      } else {
        throw new Error('سجل دخول الأول');
      }
      setUser((prev) => (prev ? { ...prev, name: safeName } : prev));
    },
    [user]
  );

  const logout = useCallback(async () => {
    const prevUid = userRef.current?.uid || activeUidRef.current;
    setMemoryOtpSessionToken(null);
    await Promise.allSettled([signOutFirebase(), logoutOtpSession()]);
    activeUidRef.current = null;
    setUser(null);
    resetInMemorySessionState();
    clearLegacyUnscopedUserStorage();
    clearPrefillPhone();
    Idempotency.clear();
    MessageQueue.clearTopic('customer.replica_upsert');
    if (prevUid) {
      try {
        localStorage.removeItem(selectedAddrKeyFor(prevUid));
      } catch {
        // ignore
      }
    }
    setHistory([{ name: 'login' }]);
    setRoute({ name: 'login' });
  }, [resetInMemorySessionState]);

  const deleteAccount = useCallback(async () => {
    const targetUid = user?.uid || activeUidRef.current;
    setMemoryOtpSessionToken(null);
    if (auth.currentUser) {
      await deleteCurrentUserAccount();
    } else if (user?.uid) {
      await Promise.allSettled([
        supabase.from('addresses').delete().eq('user_id', user.uid),
        supabase.from('notifications').delete().eq('user_id', user.uid),
        supabase.from('users').delete().eq('id', user.id),
        logoutOtpSession(),
      ]);
    }
    activeUidRef.current = null;
    setUser(null);
    resetInMemorySessionState();
    clearLegacyUnscopedUserStorage();
    clearPrefillPhone();
    Idempotency.clear();
    MessageQueue.clear();
    if (targetUid) {
      removeAllUserScopedStorage(targetUid);
    }
    showToast('تم حذف حسابك وبياناتك نهائياً');
    setHistory([{ name: 'login' }]);
    setRoute({ name: 'login' });
  }, [user, resetInMemorySessionState, showToast]);

  const addToCart = useCallback(
    (item: CartItem, vendor: { type: string; id: string; name: string }) => {
      const safeVendor = { ...vendor, name: vendor.name || 'المتجر' };
      if (cartVendor && cart.length > 0 && cartVendor.id !== safeVendor.id) {
        setPendingSwitch({ item, vendor: safeVendor });
        return {
          ok: false,
          message: `سلتك فيها منتجات من ${cartVendor.name}. عايز تبدأ سلة جديدة من ${safeVendor.name}؟`,
        };
      }
      setCartVendor(safeVendor);
      setCart((c) => {
        const found = c.find((x) => x.product_id === item.product_id);
        if (found) {
          return c.map((x) =>
            x.product_id === item.product_id ? { ...x, quantity: x.quantity + item.quantity } : x
          );
        }
        return [...c, item];
      });
      return { ok: true };
    },
    [cartVendor, cart.length]
  );

  const confirmSwitchVendor = useCallback(() => {
    if (!pendingSwitch) return;
    setCartVendor(pendingSwitch.vendor);
    setCart([pendingSwitch.item]);
    setPendingNote('');
    showToast(`بدأت سلة جديدة من ${pendingSwitch.vendor.name}`);
    setPendingSwitch(null);
  }, [pendingSwitch, showToast]);

  const cancelSwitchVendor = useCallback(() => {
    setPendingSwitch(null);
  }, []);

  const updateQuantity = useCallback((productId: string, delta: number) => {
    setCart((c) => {
      const next = c
        .map((x) => (x.product_id === productId ? { ...x, quantity: x.quantity + delta } : x))
        .filter((x) => x.quantity > 0);
      if (next.length === 0) setCartVendor(null);
      return next;
    });
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    setCartVendor(null);
    setPendingNote('');
  }, []);

  const cartTotal = useMemo(() => cart.reduce((s, x) => s + x.price * x.quantity, 0), [cart]);
  const cartCount = useMemo(() => cart.reduce((s, x) => s + x.quantity, 0), [cart]);

  const toggleFavorite = useCallback(
    (id: string) => {
      if (!user?.uid) return;
      const uid = user.uid;
      setFavorites((prev) => {
        const exists = prev.includes(id);
        const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
        try {
          localStorage.setItem(favoritesKeyFor(uid), JSON.stringify(next));
        } catch {
          // ignore
        }
        if (auth.currentUser) {
          void setUserFavorite(uid, id, !exists).catch((err) => {
            console.error('[El Dawly] Failed syncing favorite:', err);
          });
        }
        return next;
      });
    },
    [user?.uid]
  );

  const isFavorite = useCallback((id: string) => favorites.includes(id), [favorites]);

  const reloadAddresses = useCallback(async () => {
    if (!user?.uid) return;
    if (!auth.currentUser) {
      const { data } = await supabase.from('addresses').select('*').eq('user_id', user.uid);
      const list = (data as Address[]) || [];
      setAddresses(list);
      if (list.length > 0) {
        setSelectedAddressIdState((prev) => (prev && list.some((a) => a.id === prev) ? prev : list[0].id));
      }
      return;
    }
    const list = await fetchUserAddresses(user.uid, user.phone);
    setAddresses(list);
    if (list.length > 0) {
      setSelectedAddressIdState((prev) => (prev && list.some((a) => a.id === prev) ? prev : list[0].id));
    }
  }, [user?.uid, user?.phone]);

  const addAddress = useCallback(
    async (input: {
      label: string;
      details: string;
      area?: string;
      building?: string;
      floor?: string;
      apartment?: string;
      lat: number;
      lng: number;
      isDefault?: boolean;
    }): Promise<Address> => {
      if (!user?.uid) throw new Error('سجل دخول الأول');
      if (auth.currentUser) {
        const created = await createUserAddress(user.uid, user.phone, input);
        setAddresses((prev) => [created, ...prev]);
        setSelectedAddressId(created.id);
        return created;
      }

      const id = makeSafeId('addr');
      const details = (cleanAddressText(input.details) || input.details.trim()).slice(0, 300);
      if (details.length < 3) throw new Error('اكتب تفاصيل العنوان');
      const created: Address = {
        id,
        user_id: user.uid,
        user_phone: user.phone,
        label: input.label.trim().slice(0, 40) || 'بيت',
        details,
        area: input.area?.trim(),
        building: input.building?.trim(),
        floor: input.floor?.trim(),
        apartment: input.apartment?.trim(),
        lat: input.lat,
        lng: input.lng,
        is_default: Boolean(input.isDefault),
      };
      await supabase.from('addresses').insert(created);
      setAddresses((prev) => [created, ...prev]);
      setSelectedAddressId(created.id);
      return created;
    },
    [user?.uid, user?.phone, setSelectedAddressId]
  );

  const removeAddress = useCallback(
    async (id: string) => {
      if (!user?.uid) return;
      if (auth.currentUser) {
        await deleteUserAddress(user.uid, id);
      } else {
        await supabase.from('addresses').delete().eq('id', id).eq('user_id', user.uid);
      }
      setAddresses((prev) => prev.filter((a) => a.id !== id));
      if (selectedAddressId === id) {
        setSelectedAddressId(null);
      }
    },
    [user?.uid, selectedAddressId, setSelectedAddressId]
  );

  const reloadNotifications = useCallback(async () => {
    if (!user?.uid) return;
    if (!auth.currentUser) {
      const { data } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', user.uid)
        .order('created_at', { ascending: false })
        .limit(30);
      setNotifications((data as AppNotification[]) || []);
      return;
    }
    const list = await fetchUserNotifications(user.uid, user.phone);
    setNotifications(list);
  }, [user?.uid, user?.phone]);

  const markNotificationRead = useCallback(
    async (id: string) => {
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
      if (user?.uid && auth.currentUser) {
        await markUserNotificationRead(user.uid, id);
      } else if (user?.uid) {
        await supabase.from('notifications').update({ is_read: true }).eq('id', id).eq('user_id', user.uid);
      }
    },
    [user?.uid]
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (!user?.uid) return;
    const unreadIds = notifications.filter((n) => !n.is_read).map((n) => n.id);
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    if (auth.currentUser) {
      await Promise.all(unreadIds.map((id) => markUserNotificationRead(user.uid!, id)));
    } else {
      await Promise.all(
        unreadIds.map((id) =>
          supabase.from('notifications').update({ is_read: true }).eq('id', id).eq('user_id', user.uid!)
        )
      );
    }
  }, [user?.uid, notifications]);

  const pushNotification = useCallback(
    async (title: string, body: string) => {
      if (user?.uid) {
        try {
          if (auth.currentUser) {
            const created = await createUserNotification(user.uid, user.phone, title, body);
            setNotifications((prev) => [created, ...prev]);
          } else {
            const created: AppNotification = {
              id: makeSafeId('notif'),
              user_id: user.uid,
              user_phone: user.phone,
              title: title.trim().slice(0, 120) || 'إشعار',
              body: body.trim().slice(0, 500) || '—',
              is_read: false,
              created_at: new Date().toISOString(),
            };
            await supabase.from('notifications').insert(created);
            setNotifications((prev) => [created, ...prev]);
          }
        } catch (err) {
          console.error('[El Dawly] Failed creating notification:', err);
        }
      }
      showToast(`${title} — ${body}`, 'info');
    },
    [user?.uid, user?.phone, showToast]
  );

  const unreadCount = useMemo(() => notifications.filter((n) => !n.is_read).length, [notifications]);

  const value: AppContextValue = {
    route,
    navigate,
    goBack,
    canGoBack,
    user,
    setUser,
    signInWithGoogle,
    signInWithApple,
    signInWithVerifiedPhone,
    completeProfile,
    updateProfileName,
    logout,
    deleteAccount,
    cart,
    cartVendor,
    addToCart,
    pendingSwitch,
    confirmSwitchVendor,
    cancelSwitchVendor,
    updateQuantity,
    clearCart,
    cartTotal,
    cartCount,
    pendingNote,
    setPendingNote,
    favorites,
    toggleFavorite,
    isFavorite,
    addresses,
    selectedAddressId,
    setSelectedAddressId,
    addAddress,
    removeAddress,
    reloadAddresses,
    notifications,
    unreadCount,
    reloadNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    pushNotification,
    dark,
    toggleDark: () => setDark((d) => !d),
    language,
    toggleLanguage: () => showToast('التطبيق متاح حالياً باللغة العربية فقط', 'info'),
    toasts,
    showToast,
    deliveryPrice,
    setDeliveryPrice,
    deliveryZones,
    deliveryPricing,
    updateDeliveryPricing,
    onboarded,
    completeOnboarding: () => {
      localStorage.setItem(ONBOARD_KEY, '1');
      setOnboarded(true);
      if (user) {
        setRoute(user.profileCompleted ? { name: 'home' } : { name: 'complete-profile' });
      } else {
        setRoute({ name: 'login' });
      }
    },
    restoringSession: restoring,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
