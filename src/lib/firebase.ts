import { Capacitor } from '@capacitor/core';
import { initializeApp } from 'firebase/app';
import {
  deleteUser,
  getAuth,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signOut as fbSignOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  enableNetwork,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  memoryLocalCache,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  Address,
  AppAd,
  AppNotification,
  Courier,
  CourierCustody,
  CourierShift,
  CustomerRecord,
  DeliveryPricingSettings,
  DispatchHistoryEntry,
  Order,
  OrderStatus,
  OrderType,
  Pharmacy,
  Product,
  Promo,
  Restaurant,
  Store,
  SupportCategory,
  SupportMessage,
  SupportTicket,
  SupportTicketStatus,
  UserProfile,
  VendorType,
} from './types';
import { cleanAddressText, DEFAULT_DELIVERY_PRICING, normalizeDeliveryPricing, type DeliveryZone } from './geo';
import { MessageQueue, PlatformCache, WorkerPool } from './platform';
import { supabase } from './supabase';

export const ADMIN_EMAIL = 'samemohammed787@gmail.com';

const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  const dbId = firebaseConfig.firestoreDatabaseId;
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 25 },
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      },
      dbId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
          experimentalLongPollingOptions: { timeoutSeconds: 25 },
          localCache: memoryLocalCache(),
        },
        dbId
      );
    } catch {
      return getFirestore(app, dbId);
    }
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export const appleProvider = new OAuthProvider('apple.com');
appleProvider.addScope('email');
appleProvider.addScope('name');
appleProvider.setCustomParameters({ locale: 'ar' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    phoneNumber?: string | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      phoneNumber: auth.currentUser?.phoneNumber,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function isOfflineFirestoreError(error: unknown): boolean {
  const code = String((error as { code?: unknown })?.code || '').toLowerCase();
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'auth/network-request-failed' ||
    msg.includes('client is offline') ||
    msg.includes("backend didn't respond") ||
    msg.includes('could not reach') ||
    msg.includes('failed to fetch') ||
    msg.includes('unavailable') ||
    msg.includes('network')
  );
}

export function formatFirestoreErrorForUser(error: unknown, fallback = 'حدث خطأ في الاتصال بقاعدة البيانات'): string {
  const raw = error instanceof Error ? error.message : String(error || '');
  let detail = raw;
  if (raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      if (parsed?.error) detail = parsed.error;
    } catch {
      // keep raw
    }
  }
  const lower = detail.toLowerCase();
  if (
    lower.includes('client is offline') ||
    lower.includes('unavailable') ||
    lower.includes('could not reach') ||
    lower.includes('failed to fetch') ||
    lower.includes('network-request-failed') ||
    lower.includes('network') ||
    lower.includes("backend didn't respond")
  ) {
    return 'تعذر الاتصال بالسيرفر حالياً — تأكد من الإنترنت وحاول تاني';
  }
  if (lower.includes('permission') || lower.includes('insufficient permissions')) {
    return 'ليست لديك صلاحية تنفيذ هذا الإجراء — تأكد من تسجيل الدخول الصحيح';
  }
  if (lower.includes('auth/unauthorized-domain')) {
    return 'هذا النطاق غير مفعّل في إعدادات تسجيل الدخول بـ Firebase — أضفه في Authorized Domains';
  }
  if (lower.includes('auth/account-exists-with-different-credential')) {
    return 'هذا البريد مسجّل بطريقة دخول أخرى — جرّب الدخول بها';
  }
  if (raw.trim().startsWith('{')) {
    return fallback;
  }
  return detail || fallback;
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (!isOfflineFirestoreError(error)) return;
    await new Promise((r) => setTimeout(r, 800));
    await enableNetwork(db).catch(() => {});
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
    } catch (retryError) {
      const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
      if (
        online &&
        retryError instanceof Error &&
        retryError.message.includes('the client is offline')
      ) {
        console.error('Please check your Firebase configuration.');
      }
    }
  }
}

void testConnection();

export function makeSafeId(prefix = 'doc'): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}

export function normalizeSafeDocId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || makeSafeId(fallbackPrefix);
}

export function toCourierPhoneKey(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('20') && digits.length === 12) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `2${digits}`;
  if (digits.startsWith('1') && digits.length === 10) return `20${digits}`;
  return digits;
}

export function toRestaurantEmailKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 128);
}

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export async function signInWithGooglePopup(): Promise<User> {
  if (Capacitor.isNativePlatform()) {
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
    const result = await FirebaseAuthentication.signInWithGoogle();
    const idToken = result.credential?.idToken;
    const accessToken = result.credential?.accessToken;
    if (!idToken) {
      throw new Error('تعذر استلام بيانات الدخول من Google — تأكد من إعدادات التطبيق');
    }
    const credential = GoogleAuthProvider.credential(idToken, accessToken);
    const userCred = await signInWithCredential(auth, credential);
    return userCred.user;
  }
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signInWithApplePopup(): Promise<User> {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios') {
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
    const result = await FirebaseAuthentication.signInWithApple();
    const idToken = result.credential?.idToken;
    const rawNonce = result.credential?.nonce;
    if (!idToken) {
      throw new Error('تعذر استلام بيانات الدخول من Apple — تأكد من تفعيل Sign in with Apple');
    }
    const provider = new OAuthProvider('apple.com');
    const credential = provider.credential({ idToken, rawNonce });
    const userCred = await signInWithCredential(auth, credential);
    return userCred.user;
  }
  const result = await signInWithPopup(auth, appleProvider);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  const activeUid = auth.currentUser?.uid;
  if (activeUid) {
    clearCachedUserProfile(activeUid);
  }
  if (Capacitor.isNativePlatform()) {
    try {
      const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
      await FirebaseAuthentication.signOut();
    } catch {
      // continue signing out web auth session
    }
  }
  await fbSignOut(auth);
}

export async function deleteCurrentUserAccount(): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('سجل دخول أولاً لحذف الحساب');
  }
  const uid = currentUser.uid;
  clearCachedUserProfile(uid);
  const subCols = ['addresses', 'notifications', 'favorites'] as const;
  for (const sub of subCols) {
    const snap = await getDocs(
      query(collection(db, 'users', uid, sub), where('userId', '==', uid), limit(100))
    ).catch(() => null);
    if (snap && !snap.empty) {
      await Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
    }
  }
  await deleteDoc(doc(db, 'users', uid)).catch(() => {});
  try {
    await deleteUser(currentUser);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/requires-recent-login') {
      throw new Error('لأسباب أمنية، سجّل الخروج ثم أعد تسجيل الدخول ثم اضغط حذف الحساب');
    }
    throw err;
  }
}

const CACHED_USER_PROFILE_PREFIX = 'dawly_fb_profile_v1_';

function mapUserProfileDoc(uid: string, d: Record<string, unknown>): UserProfile {
  return {
    id: String(d.uid || uid),
    uid: String(d.uid || uid),
    email: typeof d.email === 'string' ? d.email : '',
    name: typeof d.name === 'string' ? d.name : 'عميل الدولي',
    phone: typeof d.phone === 'string' ? d.phone : '',
    avatar_url: typeof d.photoUrl === 'string' ? d.photoUrl : null,
    points: typeof d.points === 'number' ? d.points : 0,
    blocked: Boolean(d.blocked),
    profileCompleted: Boolean(d.profileCompleted),
    role: 'customer',
  };
}

function readCachedUserProfile(uid: string): UserProfile | null {
  try {
    const raw = localStorage.getItem(`${CACHED_USER_PROFILE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfile;
    if (!parsed || parsed.uid !== uid) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedUserProfile(profile: UserProfile): void {
  try {
    localStorage.setItem(`${CACHED_USER_PROFILE_PREFIX}${profile.uid}`, JSON.stringify(profile));
  } catch {
    // ignore storage errors
  }
}

function clearCachedUserProfile(uid: string): void {
  try {
    localStorage.removeItem(`${CACHED_USER_PROFILE_PREFIX}${uid}`);
  } catch {
    // ignore storage errors
  }
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  const docRef = doc(db, 'users', uid);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    const profile = mapUserProfileDoc(uid, snap.data() as Record<string, unknown>);
    writeCachedUserProfile(profile);
    return profile;
  } catch (error) {
    if (!isOfflineFirestoreError(error)) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    try {
      const cachedSnap = await getDocFromCache(docRef);
      if (cachedSnap.exists()) {
        const profile = mapUserProfileDoc(uid, cachedSnap.data() as Record<string, unknown>);
        writeCachedUserProfile(profile);
        return profile;
      }
    } catch {
      // cache miss
    }

    await enableNetwork(db).catch(() => {});
    await new Promise((r) => setTimeout(r, 450));

    try {
      const retrySnap = await getDoc(docRef);
      if (!retrySnap.exists()) return null;
      const profile = mapUserProfileDoc(uid, retrySnap.data() as Record<string, unknown>);
      writeCachedUserProfile(profile);
      return profile;
    } catch (retryError) {
      if (isOfflineFirestoreError(retryError)) {
        const localCached = readCachedUserProfile(uid);
        if (localCached) return localCached;
      }
      handleFirestoreError(retryError, OperationType.GET, path);
    }
  }
}

export function normalizePhoneFromAuth(rawPhone: string | null | undefined): string {
  if (!rawPhone) return '';
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.startsWith('20') && digits.length === 12) return `0${digits.slice(2)}`;
  if (digits.startsWith('01') && digits.length === 11) return digits;
  return '';
}

MessageQueue.registerHandler('customer.replica_upsert', async (payload) => {
  const p = payload as {
    id: string;
    uid?: string;
    name: string;
    phone: string;
    email?: string;
    points?: number;
    blocked?: boolean;
    profileCompleted?: boolean;
  };
  if (!p?.id) return;
  await supabase.rpc('upsert_customer_replica', {
    p_id: p.id,
    p_uid: p.uid || p.id,
    p_name: p.name,
    p_phone: p.phone,
    p_email: p.email || '',
    p_points: p.points || 0,
    p_blocked: Boolean(p.blocked),
    p_profile_completed: Boolean(p.profileCompleted),
  });
});

export function syncCustomerRecordToReplica(profile: Partial<UserProfile> & { id: string }): void {
  MessageQueue.enqueue(
    'customer.replica_upsert',
    {
      id: profile.id,
      uid: profile.uid || profile.id,
      name: profile.name || 'عميل الدولي',
      phone: profile.phone || '',
      email: profile.email || '',
      points: profile.points || 0,
      blocked: Boolean(profile.blocked),
      profileCompleted: Boolean(profile.profileCompleted),
    },
    'normal'
  );
}

const inFlightEnsureProfile = new Map<string, Promise<UserProfile>>();

export async function ensureUserProfileFromAuth(fbUser: User): Promise<UserProfile> {
  const uid = fbUser.uid;
  const activePromise = inFlightEnsureProfile.get(uid);
  if (activePromise) return activePromise;

  const task = (async (): Promise<UserProfile> => {
    const path = `users/${uid}`;
    const existing = await fetchUserProfile(uid);
    if (existing) {
      if (existing.blocked) {
        throw new Error('هذا الحساب محظور. تواصل مع الدعم.');
      }
      syncCustomerRecordToReplica(existing);
      return existing;
    }

    const rawName = (fbUser.displayName || '').trim();
    const safeName = (rawName.length >= 2 ? rawName : 'عميل الدولي').slice(0, 80);
    const safeEmail = (fbUser.email || '').trim().slice(0, 200);
    const safePhone = normalizePhoneFromAuth(fbUser.phoneNumber);
    const safePhoto = fbUser.photoURL ? fbUser.photoURL.slice(0, 500) : null;

    try {
      await setDoc(doc(db, 'users', uid), {
        uid,
        email: safeEmail,
        name: safeName,
        phone: safePhone,
        photoUrl: safePhoto,
        points: 0,
        role: 'customer',
        profileCompleted: false,
        blocked: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      // Another tab/device may have created the doc concurrently (making setDoc hit update rules)
      const raceExisting = await fetchUserProfile(uid).catch(() => null);
      if (raceExisting) {
        if (raceExisting.blocked) {
          throw new Error('هذا الحساب محظور. تواصل مع الدعم.');
        }
        syncCustomerRecordToReplica(raceExisting);
        return raceExisting;
      }
      handleFirestoreError(error, OperationType.CREATE, path);
    }

    const profile: UserProfile = {
      id: uid,
      uid,
      email: safeEmail,
      name: safeName,
      phone: safePhone,
      avatar_url: safePhoto,
      points: 0,
      blocked: false,
      profileCompleted: false,
      role: 'customer',
    };
    writeCachedUserProfile(profile);
    syncCustomerRecordToReplica(profile);
    return profile;
  })();

  inFlightEnsureProfile.set(uid, task);
  try {
    return await task;
  } finally {
    if (inFlightEnsureProfile.get(uid) === task) {
      inFlightEnsureProfile.delete(uid);
    }
  }
}

export async function saveUserProfileCompletion(
  uid: string,
  name: string,
  phone: string,
  photoUrl?: string | null
): Promise<UserProfile> {
  const safeName = name.trim().slice(0, 80);
  const safePhone = phone.trim().slice(0, 20);
  if (safeName.length < 2) throw new Error('اكتب اسمك الكامل (حرفين على الأقل)');
  if (!/^01[0-9]{9}$/.test(safePhone)) throw new Error('اكتب رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01)');

  const path = `users/${uid}`;
  try {
    const patch: Record<string, unknown> = {
      name: safeName,
      phone: safePhone,
      profileCompleted: true,
      updatedAt: serverTimestamp(),
    };
    if (photoUrl !== undefined) {
      patch.photoUrl = photoUrl ? photoUrl.slice(0, 500) : null;
    }
    await updateDoc(doc(db, 'users', uid), patch);
    const refreshed = await fetchUserProfile(uid);
    if (!refreshed) throw new Error('تعذر تحديث البيانات');
    syncCustomerRecordToReplica(refreshed);
    return refreshed;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserDisplayName(uid: string, name: string): Promise<void> {
  const safeName = name.trim().slice(0, 80);
  if (safeName.length < 2) throw new Error('الاسم قصير جداً');
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      name: safeName,
      updatedAt: serverTimestamp(),
    });
    syncCustomerRecordToReplica({ id: uid, uid, name: safeName });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminFetchAllUsers(forceRefresh = false): Promise<CustomerRecord[]> {
  const path = 'users';
  if (forceRefresh) {
    PlatformCache.delete('admin:users_list');
  }
  return PlatformCache.getOrLoad(
    'admin:users_list',
    async () => {
      try {
        const q = query(collection(db, 'users'), limit(250));
        const snap = await getDocs(q);
        return snap.docs.map((docSnap) => {
          const d = docSnap.data();
          const uid = String(d.uid || docSnap.id);
          return {
            id: uid,
            uid,
            name: String(d.name || 'عميل الدولي'),
            phone: String(d.phone || ''),
            email: typeof d.email === 'string' ? d.email : '',
            points: typeof d.points === 'number' ? d.points : 0,
            blocked: Boolean(d.blocked),
            profileCompleted: Boolean(d.profileCompleted),
            orders_count: 0,
            total_spent: 0,
            last_order_at: null,
            created_at: toIso(d.createdAt),
            source: 'cloud',
          };
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    },
    { ttlMs: 25_000, swrGraceMs: 120_000, l1Only: true }
  );
}

export async function fetchUserAddresses(uid: string, userPhone = ''): Promise<Address[]> {
  const path = `users/${uid}/addresses`;
  try {
    const q = query(
      collection(db, 'users', uid, 'addresses'),
      where('userId', '==', uid),
      limit(25)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        user_id: uid,
        user_phone: userPhone,
        label: String(d.label || 'بيت'),
        details: cleanAddressText(String(d.details || '')) || String(d.details || ''),
        area: typeof d.area === 'string' ? d.area : undefined,
        building: typeof d.building === 'string' ? d.building : undefined,
        floor: typeof d.floor === 'string' ? d.floor : undefined,
        apartment: typeof d.apartment === 'string' ? d.apartment : undefined,
        lat: typeof d.lat === 'number' ? d.lat : null,
        lng: typeof d.lng === 'number' ? d.lng : null,
        is_default: Boolean(d.isDefault),
        _ts: toIso(d.createdAt),
      };
    });
    items.sort((a, b) => (b._ts > a._ts ? 1 : -1));
    return items.map(({ _ts: _unused, ...rest }) => {
      void _unused;
      return rest;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createUserAddress(
  uid: string,
  userPhone: string,
  input: {
    label: string;
    details: string;
    area?: string;
    building?: string;
    floor?: string;
    apartment?: string;
    lat: number;
    lng: number;
    isDefault?: boolean;
  }
): Promise<Address> {
  const id = makeSafeId('addr');
  const path = `users/${uid}/addresses/${id}`;
  const label = input.label.trim().slice(0, 40) || 'بيت';
  const details = (cleanAddressText(input.details) || input.details.trim()).slice(0, 300);
  if (details.length < 3) throw new Error('اكتب تفاصيل العنوان');

  const payload: Record<string, unknown> = {
    id,
    userId: uid,
    label,
    details,
    lat: input.lat,
    lng: input.lng,
    isDefault: Boolean(input.isDefault),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.area?.trim()) payload.area = input.area.trim().slice(0, 80);
  if (input.building?.trim()) payload.building = input.building.trim().slice(0, 40);
  if (input.floor?.trim()) payload.floor = input.floor.trim().slice(0, 20);
  if (input.apartment?.trim()) payload.apartment = input.apartment.trim().slice(0, 20);

  try {
    await setDoc(doc(db, 'users', uid, 'addresses', id), payload);
    return {
      id,
      user_id: uid,
      user_phone: userPhone,
      label,
      details,
      area: typeof payload.area === 'string' ? payload.area : undefined,
      building: typeof payload.building === 'string' ? payload.building : undefined,
      floor: typeof payload.floor === 'string' ? payload.floor : undefined,
      apartment: typeof payload.apartment === 'string' ? payload.apartment : undefined,
      lat: input.lat,
      lng: input.lng,
      is_default: Boolean(input.isDefault),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteUserAddress(uid: string, addressId: string): Promise<void> {
  const path = `users/${uid}/addresses/${addressId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'addresses', addressId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserFavorites(uid: string): Promise<string[]> {
  const path = `users/${uid}/favorites`;
  try {
    const q = query(
      collection(db, 'users', uid, 'favorites'),
      where('userId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => String(d.data().itemId || d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function setUserFavorite(uid: string, itemId: string, add: boolean): Promise<void> {
  const safeId = itemId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!safeId) return;
  const path = `users/${uid}/favorites/${safeId}`;
  try {
    if (add) {
      await setDoc(doc(db, 'users', uid, 'favorites', safeId), {
        itemId: safeId,
        userId: uid,
        createdAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(doc(db, 'users', uid, 'favorites', safeId));
    }
  } catch (error) {
    handleFirestoreError(error, add ? OperationType.CREATE : OperationType.DELETE, path);
  }
}

export async function fetchUserNotifications(uid: string, userPhone = ''): Promise<AppNotification[]> {
  const path = `users/${uid}/notifications`;
  try {
    const q = query(
      collection(db, 'users', uid, 'notifications'),
      where('userId', '==', uid),
      limit(30)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        user_id: uid,
        user_phone: userPhone,
        title: String(d.title || ''),
        body: String(d.body || ''),
        is_read: Boolean(d.isRead),
        created_at: toIso(d.createdAt),
      };
    });
    items.sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createUserNotification(
  uid: string,
  userPhone: string,
  title: string,
  body: string
): Promise<AppNotification> {
  const id = makeSafeId('notif');
  const path = `users/${uid}/notifications/${id}`;
  const safeTitle = title.trim().slice(0, 120) || 'إشعار';
  const safeBody = body.trim().slice(0, 500) || '—';
  try {
    await setDoc(doc(db, 'users', uid, 'notifications', id), {
      id,
      userId: uid,
      title: safeTitle,
      body: safeBody,
      isRead: false,
      createdAt: serverTimestamp(),
    });
    return {
      id,
      user_id: uid,
      user_phone: userPhone,
      title: safeTitle,
      body: safeBody,
      is_read: false,
      created_at: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markUserNotificationRead(uid: string, notificationId: string): Promise<void> {
  const path = `users/${uid}/notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', notificationId), {
      isRead: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createFirestoreOrder(
  uid: string,
  input: {
    id?: string;
    orderNumber: number;
    userPhone: string;
    userName: string;
    orderType: OrderType;
    vendorType?: VendorType | null;
    vendorId?: string | null;
    vendorName: string;
    items: { name: string; price: number; quantity: number }[];
    subtotal: number;
    deliveryFee: number;
    discount: number;
    total: number;
    promoCode?: string | null;
    paymentMethod: string;
    addressText: string;
    addressLat: number;
    addressLng: number;
    pickupLat?: number | null;
    pickupLng?: number | null;
    receiverName?: string | null;
    receiverPhone?: string | null;
    isUrgent: boolean;
    notes?: string | null;
    etaMinutes: number;
  }
): Promise<string> {
  const id = (input.id || makeSafeId('ord')).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  const path = `orders/${id}`;
  const safeItems = input.items.slice(0, 50).map((it) => ({
    name: String(it.name || 'صنف').slice(0, 120),
    price: Math.max(0, Number(it.price || 0)),
    quantity: Math.max(1, Math.round(Number(it.quantity || 1))),
  }));
  const payload: Record<string, unknown> = {
    id,
    orderNumber: Math.max(1, Math.round(input.orderNumber)),
    userId: uid,
    userPhone: input.userPhone.trim().slice(0, 20),
    userName: input.userName.trim().slice(0, 80) || 'عميل الدولي',
    orderType: input.orderType,
    vendorName: input.vendorName.trim().slice(0, 120) || 'الدولي',
    items: safeItems,
    subtotal: Math.max(0, Number(input.subtotal)),
    deliveryFee: Math.min(500, Math.max(0, Number(input.deliveryFee))),
    discount: Math.max(0, Number(input.discount)),
    total: Math.max(0, Number(input.total)),
    paymentMethod: input.paymentMethod.trim().slice(0, 60) || 'كاش عند الاستلام',
    addressText: (cleanAddressText(input.addressText) || input.addressText.trim()).slice(0, 350),
    addressLat: input.addressLat,
    addressLng: input.addressLng,
    isUrgent: Boolean(input.isUrgent),
    status: 'pending',
    etaMinutes: Math.min(300, Math.max(1, Math.round(input.etaMinutes || 30))),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.vendorType) payload.vendorType = input.vendorType;
  if (input.vendorId) payload.vendorId = input.vendorId.slice(0, 128);
  if (typeof input.pickupLat === 'number') payload.pickupLat = input.pickupLat;
  if (typeof input.pickupLng === 'number') payload.pickupLng = input.pickupLng;
  if (input.receiverName?.trim()) payload.receiverName = input.receiverName.trim().slice(0, 80);
  if (input.receiverPhone?.trim()) payload.receiverPhone = input.receiverPhone.trim().slice(0, 20);
  if (input.promoCode) payload.promoCode = input.promoCode.slice(0, 40);
  if (input.notes?.trim()) payload.notes = input.notes.trim().slice(0, 400);

  try {
    await setDoc(doc(db, 'orders', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function mapFirestoreOrder(docSnapId: string, d: Record<string, unknown>): Order {
  const orderType = String(d.orderType || 'food') as OrderType;
  const vendorType: VendorType | null =
    typeof d.vendorType === 'string' && ['restaurant', 'store', 'pharmacy'].includes(d.vendorType)
      ? (d.vendorType as VendorType)
      : orderType === 'food'
        ? 'restaurant'
        : orderType === 'market'
          ? 'store'
          : orderType === 'pharmacy'
            ? 'pharmacy'
            : null;
  return {
    id: String(d.id || docSnapId),
    order_number: Number(d.orderNumber || 1000),
    user_id: typeof d.userId === 'string' ? d.userId : undefined,
    user_phone: String(d.userPhone || ''),
    user_name: String(d.userName || ''),
    order_type: orderType,
    vendor_type: vendorType,
    vendor_id: typeof d.vendorId === 'string' ? d.vendorId : null,
    vendor_name: String(d.vendorName || ''),
    items: Array.isArray(d.items) ? (d.items as Order['items']) : [],
    subtotal: Number(d.subtotal || 0),
    delivery_fee: Number(d.deliveryFee || 0),
    discount: Number(d.discount || 0),
    total: Number(d.total || 0),
    promo_code: typeof d.promoCode === 'string' ? d.promoCode : null,
    payment_method: String(d.paymentMethod || 'كاش عند الاستلام'),
    status: String(d.status || 'pending') as OrderStatus,
    package_details: null,
    address_text: cleanAddressText(String(d.addressText || '')) || String(d.addressText || ''),
    address_lat: typeof d.addressLat === 'number' ? d.addressLat : null,
    address_lng: typeof d.addressLng === 'number' ? d.addressLng : null,
    pickup_lat: typeof d.pickupLat === 'number' ? d.pickupLat : null,
    pickup_lng: typeof d.pickupLng === 'number' ? d.pickupLng : null,
    receiver_name: typeof d.receiverName === 'string' ? d.receiverName : null,
    receiver_phone: typeof d.receiverPhone === 'string' ? d.receiverPhone : null,
    is_urgent: Boolean(d.isUrgent),
    notes: typeof d.notes === 'string' ? d.notes : null,
    courier_id: typeof d.courierId === 'string' ? d.courierId : null,
    courier_name: typeof d.courierName === 'string' ? d.courierName : null,
    offered_courier_id: typeof d.offeredCourierId === 'string' ? d.offeredCourierId : null,
    offered_courier_name: typeof d.offeredCourierName === 'string' ? d.offeredCourierName : null,
    offered_at: typeof d.offeredAt === 'string' ? d.offeredAt : null,
    offer_distance_km: typeof d.offerDistanceKm === 'number' ? d.offerDistanceKm : null,
    rejected_by: Array.isArray(d.rejectedBy) ? (d.rejectedBy as string[]) : [],
    dispatch_attempts: typeof d.dispatchAttempts === 'number' ? d.dispatchAttempts : 0,
    dispatch_history: Array.isArray(d.dispatchHistory) ? (d.dispatchHistory as DispatchHistoryEntry[]) : [],
    eta_minutes: typeof d.etaMinutes === 'number' ? d.etaMinutes : 30,
    rating: typeof d.rating === 'number' ? d.rating : undefined,
    rating_comment: typeof d.ratingComment === 'string' ? d.ratingComment : undefined,
    pickup_photo_url: typeof d.pickupPhotoUrl === 'string' ? d.pickupPhotoUrl : null,
    pickup_photo_at: typeof d.pickupPhotoAt === 'string' ? d.pickupPhotoAt : null,
    delivered_at: typeof d.deliveredAt === 'string' ? d.deliveredAt : null,
    created_at: toIso(d.createdAt),
  };
}

export async function fetchUserOrders(uid: string): Promise<Order[]> {
  const path = 'orders';
  try {
    const q = query(
      collection(db, 'orders'),
      where('userId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((docSnap) => mapFirestoreOrder(docSnap.id, docSnap.data()));
    items.sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchFirestoreOrderById(orderId: string): Promise<Order | null> {
  const path = `orders/${orderId}`;
  try {
    const snap = await getDoc(doc(db, 'orders', orderId));
    if (!snap.exists()) return null;
    return mapFirestoreOrder(snap.id, snap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeFirestoreOrder(
  orderId: string,
  onOrder: (order: Order | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'orders', orderId),
    (snap) => {
      if (!snap.exists()) {
        onOrder(null);
        return;
      }
      onOrder(mapFirestoreOrder(snap.id, snap.data()));
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function updateFirestoreOrderStatus(
  orderId: string,
  status: OrderStatus,
  extra?: {
    pickupPhotoUrl?: string | null;
    pickupPhotoAt?: string | null;
    deliveredAt?: string | null;
    courierId?: string | null;
    courierName?: string | null;
    offeredCourierId?: string | null;
    offeredCourierName?: string | null;
    offeredAt?: string | null;
    offerDistanceKm?: number | null;
    rejectedBy?: string[];
    dispatchAttempts?: number;
    dispatchHistory?: DispatchHistoryEntry[];
  }
): Promise<void> {
  const path = `orders/${orderId}`;
  const patch: Record<string, unknown> = {
    status,
    updatedAt: serverTimestamp(),
  };
  if (extra) {
    if (extra.pickupPhotoUrl !== undefined) patch.pickupPhotoUrl = extra.pickupPhotoUrl;
    if (extra.pickupPhotoAt !== undefined) patch.pickupPhotoAt = extra.pickupPhotoAt;
    if (extra.deliveredAt !== undefined) patch.deliveredAt = extra.deliveredAt;
    if (extra.courierId !== undefined) patch.courierId = extra.courierId;
    if (extra.courierName !== undefined) patch.courierName = extra.courierName;
    if (extra.offeredCourierId !== undefined) patch.offeredCourierId = extra.offeredCourierId;
    if (extra.offeredCourierName !== undefined) patch.offeredCourierName = extra.offeredCourierName;
    if (extra.offeredAt !== undefined) patch.offeredAt = extra.offeredAt;
    if (extra.offerDistanceKm !== undefined) patch.offerDistanceKm = extra.offerDistanceKm;
    if (extra.rejectedBy !== undefined) patch.rejectedBy = extra.rejectedBy;
    if (extra.dispatchAttempts !== undefined) patch.dispatchAttempts = extra.dispatchAttempts;
    if (extra.dispatchHistory !== undefined) patch.dispatchHistory = extra.dispatchHistory;
  }
  try {
    await updateDoc(doc(db, 'orders', orderId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rateFirestoreOrder(orderId: string, rating: number, comment?: string): Promise<void> {
  const path = `orders/${orderId}`;
  const safeRating = Math.min(5, Math.max(1, Math.round(rating)));
  const patch: Record<string, unknown> = {
    rating: safeRating,
    updatedAt: serverTimestamp(),
  };
  if (comment?.trim()) {
    patch.ratingComment = comment.trim().slice(0, 300);
  }
  try {
    await updateDoc(doc(db, 'orders', orderId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminFetchAllOrders(): Promise<Order[]> {
  const path = 'orders';
  try {
    const q = query(collection(db, 'orders'), limit(100));
    const snap = await getDocs(q);
    const items = snap.docs.map((docSnap) => mapFirestoreOrder(docSnap.id, docSnap.data()));
    items.sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ---------- Live Courier Public Tracking & Cloud Catalog / Zones ----------

export async function fetchFirestoreCourierPublic(courierId: string): Promise<Courier | null> {
  try {
    const snap = await getDoc(doc(db, 'couriers_public', courierId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      id: String(d.id || snap.id),
      name: String(d.name || 'مندوب الدولي'),
      phone: '',
      photo_url: String(d.photoUrl || ''),
      vehicle: String(d.vehicle || 'موتوسيكل'),
      rating: Number(d.rating ?? 5),
      is_available: Boolean(d.isAvailable),
      lat: Number(d.lat ?? 30.7865),
      lng: Number(d.lng ?? 30.9982),
      earnings_today: 0,
      orders_today: 0,
    };
  } catch {
    return null;
  }
}

export function subscribeFirestoreCourierPublic(
  courierId: string,
  onCourier: (courier: Courier | null) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'couriers_public', courierId),
    (snap) => {
      if (!snap.exists()) {
        onCourier(null);
        return;
      }
      const d = snap.data();
      onCourier({
        id: String(d.id || snap.id),
        name: String(d.name || 'مندوب الدولي'),
        phone: '',
        photo_url: String(d.photoUrl || ''),
        vehicle: String(d.vehicle || 'موتوسيكل'),
        rating: Number(d.rating ?? 5),
        is_available: Boolean(d.isAvailable),
        lat: Number(d.lat ?? 30.7865),
        lng: Number(d.lng ?? 30.9982),
        earnings_today: 0,
        orders_today: 0,
      });
    },
    () => {
      // ignore permission/offline errors softly so fallback still works
    }
  );
}

export async function upsertFirestoreCourierPublic(input: {
  id: string;
  name?: string;
  photoUrl?: string;
  vehicle?: string;
  rating?: number;
  isAvailable?: boolean;
  lat: number;
  lng: number;
}): Promise<void> {
  if (!auth.currentUser) return;
  const safeId = normalizeSafeDocId(input.id, 'cour');
  try {
    const ref = doc(db, 'couriers_public', safeId);
    const existing = await getDoc(ref).catch(() => null);
    if (existing?.exists()) {
      const patch: Record<string, unknown> = {
        lat: input.lat,
        lng: input.lng,
        updatedAt: serverTimestamp(),
      };
      if (input.isAvailable !== undefined) patch.isAvailable = input.isAvailable;
      if (input.name !== undefined) patch.name = input.name.slice(0, 80);
      if (input.vehicle !== undefined) patch.vehicle = input.vehicle.slice(0, 40);
      if (input.rating !== undefined) patch.rating = input.rating;
      await updateDoc(ref, patch);
    } else {
      await setDoc(ref, {
        id: safeId,
        name: (input.name || 'مندوب الدولي').slice(0, 80),
        photoUrl: (input.photoUrl || '').slice(0, 500),
        vehicle: (input.vehicle || 'موتوسيكل').slice(0, 40),
        rating: Number(input.rating ?? 5),
        isAvailable: Boolean(input.isAvailable),
        lat: input.lat,
        lng: input.lng,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Soft fail when caller is not yet Firebase-authenticated (local demo fallback)
  }
}

export async function fetchFirestoreCatalogList<T>(colName: string, mapper: (id: string, d: Record<string, unknown>) => T): Promise<T[]> {
  try {
    const snap = await getDocs(query(collection(db, colName), limit(200)));
    return snap.docs.map((docSnap) => mapper(docSnap.id, docSnap.data()));
  } catch {
    return [];
  }
}

export function mapFirestoreRestaurant(id: string, d: Record<string, unknown>): Restaurant {
  return {
    id: String(d.id || id),
    name: String(d.name || ''),
    image_url: String(d.imageUrl || ''),
    rating: Number(d.rating ?? 4.7),
    delivery_min: Number(d.deliveryMin ?? 20),
    delivery_max: Number(d.deliveryMax ?? 30),
    is_open: d.isOpen !== false,
    category: String(d.category || 'متنوع'),
    address: typeof d.address === 'string' ? d.address : undefined,
    lat: typeof d.lat === 'number' ? d.lat : undefined,
    lng: typeof d.lng === 'number' ? d.lng : undefined,
    updated_at: d.updatedAt ? toIso(d.updatedAt) : undefined,
  };
}

export function mapFirestoreStore(id: string, d: Record<string, unknown>): Store {
  return {
    id: String(d.id || id),
    name: String(d.name || ''),
    image_url: String(d.imageUrl || ''),
    rating: Number(d.rating ?? 4.6),
    delivery_min: Number(d.deliveryMin ?? 25),
    delivery_max: Number(d.deliveryMax ?? 35),
    is_open: d.isOpen !== false,
    store_type: String(d.storeType || 'سوبر ماركت'),
    address: typeof d.address === 'string' ? d.address : undefined,
    lat: typeof d.lat === 'number' ? d.lat : undefined,
    lng: typeof d.lng === 'number' ? d.lng : undefined,
    updated_at: d.updatedAt ? toIso(d.updatedAt) : undefined,
  };
}

export function mapFirestorePharmacy(id: string, d: Record<string, unknown>): Pharmacy {
  return {
    id: String(d.id || id),
    name: String(d.name || ''),
    image_url: String(d.imageUrl || ''),
    rating: Number(d.rating ?? 4.7),
    delivery_min: Number(d.deliveryMin ?? 20),
    delivery_max: Number(d.deliveryMax ?? 30),
    is_open: d.isOpen !== false,
    address: typeof d.address === 'string' ? d.address : undefined,
    lat: typeof d.lat === 'number' ? d.lat : undefined,
    lng: typeof d.lng === 'number' ? d.lng : undefined,
    updated_at: d.updatedAt ? toIso(d.updatedAt) : undefined,
  };
}

export function mapFirestoreProduct(id: string, d: Record<string, unknown>): Product {
  return {
    id: String(d.id || id),
    vendor_type: (d.vendorType as VendorType) || 'restaurant',
    vendor_id: String(d.vendorId || ''),
    name: String(d.name || ''),
    description: String(d.description || ''),
    price: Number(d.price ?? 0),
    image_url: String(d.imageUrl || ''),
    category: String(d.category || 'عام'),
    is_available: d.isAvailable !== false,
    updated_at: d.updatedAt ? toIso(d.updatedAt) : undefined,
  };
}

export function mapFirestoreAd(id: string, d: Record<string, unknown>): AppAd {
  return {
    id: String(d.id || id),
    title: String(d.title || ''),
    subtitle: typeof d.subtitle === 'string' ? d.subtitle : undefined,
    image_url: String(d.imageUrl || ''),
    vendor_type: (d.vendorType as VendorType) || 'restaurant',
    vendor_id: String(d.vendorId || ''),
    vendor_name: String(d.vendorName || ''),
    is_active: d.isActive !== false,
    sort_order: Number(d.sortOrder ?? 1),
    created_at: toIso(d.createdAt),
  };
}

export function mapFirestoreZone(id: string, d: Record<string, unknown>): DeliveryZone {
  return {
    id: String(d.id || id),
    name: String(d.name || ''),
    lat: Number(d.lat ?? 30.7865),
    lng: Number(d.lng ?? 30.9982),
    radiusKm: Number(d.radiusKm ?? 3.5),
    isActive: d.isActive !== false,
  };
}

export function mapFirestorePromo(id: string, d: Record<string, unknown>): Promo {
  return {
    id: String(d.id || id),
    code: String(d.code || '').toUpperCase(),
    discount_percent: Number(d.discountPercent ?? 0),
    is_active: d.isActive !== false,
  };
}

export function subscribeFirestoreZones(onZones: (zones: DeliveryZone[]) => void): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'zones'), limit(50)),
    (snap) => {
      if (snap.empty) return;
      const list = snap.docs.map((docSnap) => mapFirestoreZone(docSnap.id, docSnap.data()));
      onZones(list);
    },
    () => {
      // ignore offline/unconfigured errors
    }
  );
}

export function subscribeFirestoreAds(onAds: (ads: AppAd[]) => void): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'ads'), limit(50)),
    (snap) => {
      if (snap.empty) return;
      const list = snap.docs
        .map((docSnap) => mapFirestoreAd(docSnap.id, docSnap.data()))
        .filter((a) => a.is_active)
        .sort((a, b) => a.sort_order - b.sort_order);
      onAds(list);
    },
    () => {}
  );
}

export function subscribeFirestoreCatalogCollection(colName: string, onChange: () => void): Unsubscribe {
  let initialized = false;
  return onSnapshot(
    query(collection(db, colName), limit(200)),
    (snap) => {
      if (!initialized) {
        initialized = true;
        if (!snap.empty) onChange();
        return;
      }
      onChange();
    },
    () => {}
  );
}

export function subscribeFirestoreProductsForVendor(vendorId: string, onChange: () => void): Unsubscribe {
  let initialized = false;
  return onSnapshot(
    query(collection(db, 'products'), where('vendorId', '==', vendorId), limit(200)),
    () => {
      if (!initialized) {
        initialized = true;
        return;
      }
      onChange();
    },
    () => {}
  );
}

export function subscribeFirestoreVendorDoc(
  vendorType: VendorType,
  vendorId: string,
  onChange: () => void
): Unsubscribe {
  const col = vendorType === 'restaurant' ? 'restaurants' : vendorType === 'store' ? 'stores' : 'pharmacies';
  let initialized = false;
  return onSnapshot(
    doc(db, col, vendorId),
    () => {
      if (!initialized) {
        initialized = true;
        return;
      }
      onChange();
    },
    () => {}
  );
}

export async function adminSaveZoneToFirestore(z: DeliveryZone): Promise<void> {
  const safeId = normalizeSafeDocId(z.id, 'zone');
  await setDoc(doc(db, 'zones', safeId), {
    id: safeId,
    name: z.name.trim().slice(0, 80) || 'نطاق توصيل',
    lat: z.lat,
    lng: z.lng,
    radiusKm: z.radiusKm,
    isActive: Boolean(z.isActive),
    updatedAt: serverTimestamp(),
  });
}

export async function adminDeleteZoneFromFirestore(zoneId: string): Promise<void> {
  const safeId = normalizeSafeDocId(zoneId, 'zone');
  await deleteDoc(doc(db, 'zones', safeId));
}

export async function adminSaveAdToFirestore(ad: AppAd): Promise<void> {
  const safeId = normalizeSafeDocId(ad.id, 'ad');
  await setDoc(doc(db, 'ads', safeId), {
    id: safeId,
    title: ad.title.trim().slice(0, 120) || ad.vendor_name,
    subtitle: (ad.subtitle || '').trim().slice(0, 240),
    imageUrl: ad.image_url.slice(0, 350000),
    vendorType: ad.vendor_type,
    vendorId: ad.vendor_id.slice(0, 128),
    vendorName: ad.vendor_name.trim().slice(0, 120),
    isActive: Boolean(ad.is_active),
    sortOrder: Number(ad.sort_order || 1),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function adminDeleteAdFromFirestore(adId: string): Promise<void> {
  const safeId = normalizeSafeDocId(adId, 'ad');
  await deleteDoc(doc(db, 'ads', safeId));
}

export async function adminSaveRestaurantToFirestore(
  r: Restaurant,
  loginEmail?: string
): Promise<void> {
  const safeId = normalizeSafeDocId(r.id, 'rest');
  await setDoc(doc(db, 'restaurants', safeId), {
    id: safeId,
    name: r.name.trim().slice(0, 100),
    imageUrl: (r.image_url || '').slice(0, 350000),
    rating: Number(r.rating ?? 4.8),
    deliveryMin: Number(r.delivery_min ?? 20),
    deliveryMax: Number(r.delivery_max ?? 30),
    isOpen: r.is_open !== false,
    category: (r.category || 'متنوع').slice(0, 60),
    address: (r.address || 'طنطا').slice(0, 200),
    lat: Number(r.lat ?? 30.7865),
    lng: Number(r.lng ?? 30.9982),
    updatedAt: serverTimestamp(),
  });
  if (loginEmail?.trim()) {
    const emailLower = loginEmail.trim().toLowerCase();
    const emailKey = toRestaurantEmailKey(emailLower);
    await Promise.all([
      setDoc(doc(db, 'restaurant_auth', emailKey), {
        id: emailKey,
        vendorId: safeId,
        email: emailLower,
        isActive: r.is_open !== false,
        updatedAt: serverTimestamp(),
      }),
      setDoc(doc(db, 'restaurant_owners', safeId), {
        id: safeId,
        vendorId: safeId,
        ownerEmail: emailLower,
        isActive: r.is_open !== false,
        updatedAt: serverTimestamp(),
      }),
    ]);
  }
}

export async function adminSaveCourierToFirestore(c: Courier): Promise<void> {
  const safeId = normalizeSafeDocId(c.id, 'cour');
  await setDoc(doc(db, 'couriers_public', safeId), {
    id: safeId,
    name: c.name.trim().slice(0, 80),
    photoUrl: (c.photo_url || '').slice(0, 500),
    vehicle: (c.vehicle || 'موتوسيكل').slice(0, 40),
    rating: Number(c.rating ?? 5),
    isAvailable: Boolean(c.is_available),
    lat: Number(c.lat ?? 30.7865),
    lng: Number(c.lng ?? 30.9982),
    updatedAt: serverTimestamp(),
  });
  const phoneKey = toCourierPhoneKey(c.phone);
  const authPhone = phoneKey ? `+${phoneKey}` : '';
  await setDoc(doc(db, 'couriers', safeId), {
    id: safeId,
    name: c.name.trim().slice(0, 80),
    phone: c.phone.trim().slice(0, 20),
    authPhone,
    photoUrl: (c.photo_url || '').slice(0, 500),
    vehicle: (c.vehicle || 'موتوسيكل').slice(0, 40),
    rating: Number(c.rating ?? 5),
    isAvailable: Boolean(c.is_available),
    isActive: c.is_active !== false,
    lat: Number(c.lat ?? 30.7865),
    lng: Number(c.lng ?? 30.9982),
    earningsToday: Number(c.earnings_today ?? 0),
    ordersToday: Number(c.orders_today ?? 0),
    updatedAt: serverTimestamp(),
  });
  if (phoneKey) {
    await setDoc(doc(db, 'courier_auth', phoneKey), {
      id: phoneKey,
      courierId: safeId,
      isActive: c.is_active !== false,
      updatedAt: serverTimestamp(),
    });
  }
}

export async function fetchCourierAuthByPhone(
  phone: string
): Promise<{ courierId: string; isActive: boolean } | null> {
  const phoneKey = toCourierPhoneKey(phone);
  if (!phoneKey) return null;
  try {
    const snap = await getDoc(doc(db, 'courier_auth', phoneKey));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      courierId: String(d.courierId || ''),
      isActive: d.isActive !== false,
    };
  } catch {
    return null;
  }
}

export async function fetchRestaurantAuthByEmail(
  email: string
): Promise<{ vendorId: string; isActive: boolean } | null> {
  const emailKey = toRestaurantEmailKey(email);
  if (!emailKey) return null;
  try {
    const snap = await getDoc(doc(db, 'restaurant_auth', emailKey));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      vendorId: String(d.vendorId || ''),
      isActive: d.isActive !== false,
    };
  } catch {
    return null;
  }
}

export async function adminUpdateCourierActiveInFirestore(
  courierId: string,
  phone: string,
  isActive: boolean
): Promise<void> {
  const safeId = normalizeSafeDocId(courierId, 'cour');
  const phoneKey = toCourierPhoneKey(phone);
  await Promise.all([
    updateDoc(doc(db, 'couriers', safeId), {
      isActive,
      ...(isActive ? {} : { isAvailable: false }),
      updatedAt: serverTimestamp(),
    }).catch(() => {}),
    ...(isActive
      ? []
      : [
          updateDoc(doc(db, 'couriers_public', safeId), {
            isAvailable: false,
            updatedAt: serverTimestamp(),
          }).catch(() => {}),
        ]),
    ...(phoneKey
      ? [
          updateDoc(doc(db, 'courier_auth', phoneKey), {
            isActive,
            updatedAt: serverTimestamp(),
          }).catch(() => {}),
        ]
      : []),
  ]);
}

export async function adminUpdateRestaurantOpenInFirestore(
  restId: string,
  loginEmail: string | null | undefined,
  isOpen: boolean
): Promise<void> {
  const safeId = normalizeSafeDocId(restId, 'rest');
  const ops: Promise<unknown>[] = [
    updateDoc(doc(db, 'restaurants', safeId), {
      isOpen,
      updatedAt: serverTimestamp(),
    }).catch(() => {}),
    updateDoc(doc(db, 'restaurant_owners', safeId), {
      isActive: isOpen,
      updatedAt: serverTimestamp(),
    }).catch(() => {}),
  ];
  if (loginEmail?.trim()) {
    const emailKey = toRestaurantEmailKey(loginEmail);
    ops.push(
      updateDoc(doc(db, 'restaurant_auth', emailKey), {
        isActive: isOpen,
        updatedAt: serverTimestamp(),
      }).catch(() => {})
    );
  }
  await Promise.all(ops);
}

export async function adminSaveStoreToFirestore(s: Store): Promise<void> {
  const safeId = normalizeSafeDocId(s.id, 'store');
  await setDoc(doc(db, 'stores', safeId), {
    id: safeId,
    name: s.name.trim().slice(0, 100),
    imageUrl: (s.image_url || '').slice(0, 350000),
    rating: Number(s.rating ?? 4.6),
    deliveryMin: Number(s.delivery_min ?? 25),
    deliveryMax: Number(s.delivery_max ?? 35),
    isOpen: s.is_open !== false,
    storeType: (s.store_type || 'سوبر ماركت').slice(0, 60),
    address: (s.address || 'طنطا').slice(0, 200),
    lat: Number(s.lat ?? 30.7865),
    lng: Number(s.lng ?? 30.9982),
    updatedAt: serverTimestamp(),
  });
}

export async function adminSavePharmacyToFirestore(p: Pharmacy): Promise<void> {
  const safeId = normalizeSafeDocId(p.id, 'pharm');
  await setDoc(doc(db, 'pharmacies', safeId), {
    id: safeId,
    name: p.name.trim().slice(0, 100),
    imageUrl: (p.image_url || '').slice(0, 350000),
    rating: Number(p.rating ?? 4.7),
    deliveryMin: Number(p.delivery_min ?? 20),
    deliveryMax: Number(p.delivery_max ?? 30),
    isOpen: p.is_open !== false,
    address: (p.address || 'طنطا').slice(0, 200),
    lat: Number(p.lat ?? 30.7865),
    lng: Number(p.lng ?? 30.9982),
    updatedAt: serverTimestamp(),
  });
}

export async function adminSavePromoToFirestore(pr: Promo): Promise<void> {
  const code = pr.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!code) return;
  const promoDocId = normalizeSafeDocId(code || pr.id, 'promo');
  await setDoc(doc(db, 'promos', promoDocId), {
    id: promoDocId,
    code,
    discountPercent: Number(pr.discount_percent ?? 0),
    isActive: pr.is_active !== false,
    updatedAt: serverTimestamp(),
  });
}

async function deleteVendorRelatedFirestoreDocs(vendorId: string): Promise<void> {
  const safeId = normalizeSafeDocId(vendorId, 'vend');
  const [prodSnap, adSnap] = await Promise.all([
    getDocs(query(collection(db, 'products'), where('vendorId', '==', safeId), limit(200))).catch(() => null),
    getDocs(query(collection(db, 'ads'), where('vendorId', '==', safeId), limit(50))).catch(() => null),
  ]);
  const ops: Promise<unknown>[] = [];
  if (prodSnap) {
    for (const d of prodSnap.docs) ops.push(deleteDoc(d.ref).catch(() => {}));
  }
  if (adSnap) {
    for (const d of adSnap.docs) ops.push(deleteDoc(d.ref).catch(() => {}));
  }
  await Promise.all(ops);
}

export async function adminDeleteRestaurantFromFirestore(
  restId: string,
  loginEmail?: string | null
): Promise<void> {
  const safeId = normalizeSafeDocId(restId, 'rest');
  const ops: Promise<unknown>[] = [
    deleteDoc(doc(db, 'restaurants', safeId)).catch(() => {}),
    deleteDoc(doc(db, 'restaurant_owners', safeId)).catch(() => {}),
    deleteVendorRelatedFirestoreDocs(safeId),
  ];
  if (loginEmail?.trim()) {
    ops.push(deleteDoc(doc(db, 'restaurant_auth', toRestaurantEmailKey(loginEmail))).catch(() => {}));
  }
  const authSnap = await getDocs(query(collection(db, 'restaurant_auth'), where('vendorId', '==', safeId), limit(10))).catch(() => null);
  if (authSnap) {
    for (const d of authSnap.docs) ops.push(deleteDoc(d.ref).catch(() => {}));
  }
  await Promise.all(ops);
}

export async function adminDeleteStoreFromFirestore(storeId: string): Promise<void> {
  const safeId = normalizeSafeDocId(storeId, 'store');
  await Promise.all([
    deleteDoc(doc(db, 'stores', safeId)).catch(() => {}),
    deleteVendorRelatedFirestoreDocs(safeId),
  ]);
}

export async function adminDeletePharmacyFromFirestore(pharmId: string): Promise<void> {
  const safeId = normalizeSafeDocId(pharmId, 'pharm');
  await Promise.all([
    deleteDoc(doc(db, 'pharmacies', safeId)).catch(() => {}),
    deleteVendorRelatedFirestoreDocs(safeId),
  ]);
}

export async function adminDeleteProductFromFirestore(prodId: string): Promise<void> {
  const safeId = normalizeSafeDocId(prodId, 'prod');
  await deleteDoc(doc(db, 'products', safeId)).catch(() => {});
}

export async function adminDeleteCourierFromFirestore(
  courierId: string,
  phone?: string | null
): Promise<void> {
  const safeId = normalizeSafeDocId(courierId, 'cour');
  const phoneKey = phone ? toCourierPhoneKey(phone) : '';
  const ops: Promise<unknown>[] = [
    deleteDoc(doc(db, 'couriers', safeId)).catch(() => {}),
    deleteDoc(doc(db, 'couriers_public', safeId)).catch(() => {}),
  ];
  if (phoneKey) {
    ops.push(deleteDoc(doc(db, 'courier_auth', phoneKey)).catch(() => {}));
  }
  const authSnap = await getDocs(query(collection(db, 'courier_auth'), where('courierId', '==', safeId), limit(10))).catch(() => null);
  if (authSnap) {
    for (const d of authSnap.docs) ops.push(deleteDoc(d.ref).catch(() => {}));
  }
  await Promise.all(ops);
}

export async function adminDeletePromoFromFirestore(codeOrId: string): Promise<void> {
  const normalized = codeOrId.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const safeId = normalizeSafeDocId(codeOrId, 'promo');
  await Promise.all([
    ...(normalized ? [deleteDoc(doc(db, 'promos', normalized)).catch(() => {})] : []),
    deleteDoc(doc(db, 'promos', safeId)).catch(() => {}),
  ]);
}

export async function adminDeleteOrderFromFirestore(orderId: string): Promise<void> {
  const safeId = normalizeSafeDocId(orderId, 'ord');
  await deleteDoc(doc(db, 'orders', safeId)).catch(() => {});
}

export async function adminSyncAllToFirestore(payload: {
  restaurants: Restaurant[];
  stores: Store[];
  pharmacies: Pharmacy[];
  products: Product[];
  ads: AppAd[];
  zones: DeliveryZone[];
  promos: Promo[];
  couriers: Courier[];
  staffRestaurants: { accountId: string | null; login: string; isActive: boolean }[];
}): Promise<void> {
  const emailByRestId = new Map<string, string>();
  for (const s of payload.staffRestaurants) {
    if (s.accountId) emailByRestId.set(s.accountId, s.login);
  }

  const pruneStale = async (colName: string, keepIds: Set<string>) => {
    const snap = await getDocs(query(collection(db, colName), limit(250))).catch(() => null);
    if (!snap) return;
    await Promise.all(
      snap.docs
        .filter((d) => !keepIds.has(d.id))
        .map((d) => deleteDoc(d.ref).catch(() => {}))
    );
  };

  await WorkerPool.mapParallel(
    [
      { col: 'restaurants', keep: new Set(payload.restaurants.map((r) => normalizeSafeDocId(r.id, 'rest'))) },
      { col: 'stores', keep: new Set(payload.stores.map((s) => normalizeSafeDocId(s.id, 'store'))) },
      { col: 'pharmacies', keep: new Set(payload.pharmacies.map((p) => normalizeSafeDocId(p.id, 'pharm'))) },
      { col: 'products', keep: new Set(payload.products.map((pr) => normalizeSafeDocId(pr.id, 'prod'))) },
      { col: 'ads', keep: new Set(payload.ads.map((ad) => normalizeSafeDocId(ad.id, 'ad'))) },
      { col: 'zones', keep: new Set(payload.zones.map((z) => normalizeSafeDocId(z.id, 'zone'))) },
      { col: 'couriers', keep: new Set(payload.couriers.map((c) => normalizeSafeDocId(c.id, 'cour'))) },
      { col: 'couriers_public', keep: new Set(payload.couriers.map((c) => normalizeSafeDocId(c.id, 'cour'))) },
      {
        col: 'promos',
        keep: new Set(payload.promos.map((pr) => normalizeSafeDocId(pr.code.trim().toUpperCase() || pr.id, 'promo'))),
      },
    ],
    (entry) => pruneStale(entry.col, entry.keep)
  );

  const tasks: (() => Promise<unknown>)[] = [
    ...payload.restaurants.map((r) => () => adminSaveRestaurantToFirestore(r, emailByRestId.get(r.id))),
    ...payload.stores.map((s) => () => adminSaveStoreToFirestore(s)),
    ...payload.pharmacies.map((p) => () => adminSavePharmacyToFirestore(p)),
    ...payload.products.map((prod) => () =>
      setDoc(doc(db, 'products', normalizeSafeDocId(prod.id, 'prod')), {
        id: normalizeSafeDocId(prod.id, 'prod'),
        vendorType: prod.vendor_type,
        vendorId: prod.vendor_id,
        name: prod.name.slice(0, 120),
        description: (prod.description || '').slice(0, 300),
        price: Number(prod.price ?? 0),
        imageUrl: (prod.image_url || '').slice(0, 350000),
        category: (prod.category || 'عام').slice(0, 60),
        isAvailable: prod.is_available !== false,
        updatedAt: serverTimestamp(),
      })
    ),
    ...payload.ads.map((ad) => () => adminSaveAdToFirestore(ad)),
    ...payload.zones.map((z) => () => adminSaveZoneToFirestore(z)),
    ...payload.promos.map((pr) => () => adminSavePromoToFirestore(pr)),
    ...payload.couriers.map((c) => () => adminSaveCourierToFirestore(c)),
  ];

  await WorkerPool.mapParallel(tasks, (runTask) => runTask());
}

export async function saveProductToFirestore(prod: Product): Promise<boolean> {
  if (!auth.currentUser) return false;
  const safeId = normalizeSafeDocId(prod.id, 'prod');
  try {
    await setDoc(doc(db, 'products', safeId), {
      id: safeId,
      vendorType: prod.vendor_type,
      vendorId: prod.vendor_id,
      name: prod.name.slice(0, 120),
      description: (prod.description || '').slice(0, 300),
      price: Number(prod.price ?? 0),
      imageUrl: (prod.image_url || '').slice(0, 390000),
      category: (prod.category || 'عام').slice(0, 60),
      isAvailable: prod.is_available !== false,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function deleteProductFromFirestore(prodId: string): Promise<boolean> {
  if (!auth.currentUser) return false;
  const safeId = normalizeSafeDocId(prodId, 'prod');
  try {
    await deleteDoc(doc(db, 'products', safeId));
    return true;
  } catch {
    return false;
  }
}

export async function fetchCourierOrdersFromFirestore(courierId: string): Promise<Order[]> {
  try {
    const [assignedSnap, offeredSnap] = await Promise.all([
      getDocs(query(collection(db, 'orders'), where('courierId', '==', courierId), limit(40))),
      getDocs(query(collection(db, 'orders'), where('offeredCourierId', '==', courierId), limit(10))),
    ]);
    const map = new Map<string, Order>();
    for (const s of [assignedSnap, offeredSnap]) {
      for (const d of s.docs) {
        map.set(d.id, mapFirestoreOrder(d.id, d.data()));
      }
    }
    return Array.from(map.values()).sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
  } catch {
    return [];
  }
}

export async function fetchRestaurantOrdersFromFirestore(vendorId: string): Promise<Order[]> {
  try {
    const snap = await getDocs(query(collection(db, 'orders'), where('vendorId', '==', vendorId), limit(60)));
    return snap.docs
      .map((d) => mapFirestoreOrder(d.id, d.data()))
      .sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
  } catch {
    return [];
  }
}

export function subscribeFirestoreOrdersForCourier(
  courierId: string,
  onOrders: (orders: Order[]) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'orders'), where('courierId', '==', courierId), limit(40)),
    (snap) => {
      const list = snap.docs
        .map((d) => mapFirestoreOrder(d.id, d.data()))
        .sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
      onOrders(list);
    },
    () => {}
  );
}

export function subscribeFirestoreOrdersForVendor(
  vendorId: string,
  onOrders: (orders: Order[]) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'orders'), where('vendorId', '==', vendorId), limit(60)),
    (snap) => {
      const list = snap.docs
        .map((d) => mapFirestoreOrder(d.id, d.data()))
        .sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
      onOrders(list);
    },
    () => {}
  );
}

export async function fetchFirestoreCourierShifts(courierId?: string): Promise<CourierShift[]> {
  try {
    const q = courierId
      ? query(collection(db, 'courier_shifts'), where('courierId', '==', courierId), limit(50))
      : query(collection(db, 'courier_shifts'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        courier_id: String(d.courierId || ''),
        courier_name: String(d.courierName || ''),
        courier_phone: String(d.courierPhone || ''),
        opened_at: toIso(d.openedAt),
        closed_at: d.closedAt ? toIso(d.closedAt) : null,
        is_open: Boolean(d.isOpen),
        orders_count: Number(d.ordersCount ?? 0),
        earnings: Number(d.earnings ?? 0),
      };
    });
  } catch {
    return [];
  }
}

export async function fetchFirestoreCourierCustodies(courierId?: string): Promise<CourierCustody[]> {
  const path = 'courier_custodies';
  try {
    const q = courierId
      ? query(collection(db, 'courier_custodies'), where('courierId', '==', courierId), limit(100))
      : query(collection(db, 'courier_custodies'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        courier_id: String(d.courierId || ''),
        courier_name: String(d.courierName || ''),
        courier_phone: String(d.courierPhone || ''),
        date: String(d.date || ''),
        amount: Number(d.amount ?? 0),
        notes: typeof d.notes === 'string' ? d.notes : undefined,
        updated_at: toIso(d.updatedAt),
        updated_by: typeof d.updatedBy === 'string' ? d.updatedBy : undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminSaveCourierCustodyToFirestore(custody: CourierCustody): Promise<void> {
  const safeId = normalizeSafeDocId(custody.id, 'custody');
  const safeCourierId = normalizeSafeDocId(custody.courier_id, 'cour');
  const path = `courier_custodies/${safeId}`;
  const payload: Record<string, unknown> = {
    id: safeId,
    courierId: safeCourierId,
    courierName: custody.courier_name.trim().slice(0, 80) || 'مندوب',
    courierPhone: custody.courier_phone.trim().slice(0, 20),
    date: custody.date.trim().slice(0, 10),
    amount: Math.min(500000, Math.max(0, Number(custody.amount || 0))),
    updatedAt: serverTimestamp(),
  };
  if (custody.notes?.trim()) {
    payload.notes = custody.notes.trim().slice(0, 300);
  }
  if (custody.updated_by?.trim()) {
    payload.updatedBy = custody.updated_by.trim().slice(0, 200);
  }
  try {
    await setDoc(doc(db, 'courier_custodies', safeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function adminDeleteCourierCustodyFromFirestore(custodyId: string): Promise<void> {
  const safeId = normalizeSafeDocId(custodyId, 'custody');
  const path = `courier_custodies/${safeId}`;
  try {
    await deleteDoc(doc(db, 'courier_custodies', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchFirestoreVendorById(
  vendorType: VendorType,
  vendorId: string
): Promise<(Restaurant | Store | Pharmacy) | null> {
  const col = vendorType === 'restaurant' ? 'restaurants' : vendorType === 'store' ? 'stores' : 'pharmacies';
  try {
    const snap = await getDoc(doc(db, col, vendorId));
    if (!snap.exists()) return null;
    const d = snap.data();
    if (vendorType === 'restaurant') return mapFirestoreRestaurant(snap.id, d);
    if (vendorType === 'store') return mapFirestoreStore(snap.id, d);
    return mapFirestorePharmacy(snap.id, d);
  } catch {
    return null;
  }
}

export async function fetchFirestorePromoByCode(code: string): Promise<Promo | null> {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!normalized) return null;
  try {
    const snap = await getDoc(doc(db, 'promos', normalized));
    if (!snap.exists()) return null;
    const promo = mapFirestorePromo(snap.id, snap.data());
    return promo.is_active ? promo : null;
  } catch {
    return null;
  }
}

export async function fetchFirestoreDeliveryPricing(): Promise<DeliveryPricingSettings | null> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'delivery_pricing'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return normalizeDeliveryPricing({
      basePrice: Number(d.basePrice ?? DEFAULT_DELIVERY_PRICING.basePrice),
      pricePerKm: Number(d.pricePerKm ?? DEFAULT_DELIVERY_PRICING.pricePerKm),
      minFee: Number(d.minFee ?? DEFAULT_DELIVERY_PRICING.minFee),
      updatedAt: toIso(d.updatedAt),
    });
  } catch {
    return null;
  }
}

export function subscribeFirestoreDeliveryPricing(
  onPricing: (pricing: DeliveryPricingSettings) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'settings', 'delivery_pricing'),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      onPricing(
        normalizeDeliveryPricing({
          basePrice: Number(d.basePrice ?? DEFAULT_DELIVERY_PRICING.basePrice),
          pricePerKm: Number(d.pricePerKm ?? DEFAULT_DELIVERY_PRICING.pricePerKm),
          minFee: Number(d.minFee ?? DEFAULT_DELIVERY_PRICING.minFee),
          updatedAt: toIso(d.updatedAt),
        })
      );
    },
    () => {}
  );
}

export async function adminSaveDeliveryPricingToFirestore(
  pricing: DeliveryPricingSettings
): Promise<void> {
  const path = 'settings/delivery_pricing';
  const normalized = normalizeDeliveryPricing(pricing);
  try {
    await setDoc(doc(db, 'settings', 'delivery_pricing'), {
      id: 'delivery_pricing',
      basePrice: normalized.basePrice,
      pricePerKm: normalized.pricePerKm,
      minFee: normalized.minFee,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeFirestoreOffersForCourier(
  courierId: string,
  onOffers: (offers: Order[]) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'orders'), where('offeredCourierId', '==', courierId), limit(5)),
    (snap) => {
      const list = snap.docs
        .map((d) => mapFirestoreOrder(d.id, d.data()))
        .sort((a, b) => (b.created_at > a.created_at ? 1 : -1));
      onOffers(list);
    },
    () => {}
  );
}

/* -------------------------------------------------------------------------- */
/* Support Tickets & Live Chat (Firestore Real-Time Sync)                     */
/* -------------------------------------------------------------------------- */

function mapFirestoreSupportTicket(id: string, d: Record<string, unknown>): SupportTicket {
  return {
    id: String(d.id || id),
    userId: String(d.userId || ''),
    userName: String(d.userName || 'عميل الدولي'),
    userPhone: String(d.userPhone || ''),
    category: (d.category as SupportCategory) || 'other',
    subject: String(d.subject || 'شكوى أو استفسار'),
    orderId: typeof d.orderId === 'string' && d.orderId ? d.orderId : null,
    orderNumber: typeof d.orderNumber === 'number' ? d.orderNumber : null,
    status: (d.status as SupportTicketStatus) || 'open',
    lastMessage: String(d.lastMessage || ''),
    lastSender: d.lastSender === 'admin' ? 'admin' : 'customer',
    customerUnreadCount: Number(d.customerUnreadCount ?? 0),
    adminUnreadCount: Number(d.adminUnreadCount ?? 0),
    createdAt: toIso(d.createdAt),
    updatedAt: toIso(d.updatedAt),
  };
}

function mapFirestoreSupportMessage(id: string, d: Record<string, unknown>): SupportMessage {
  return {
    id: String(d.id || id),
    ticketId: String(d.ticketId || ''),
    userId: String(d.userId || ''),
    senderRole: d.senderRole === 'admin' ? 'admin' : 'customer',
    senderId: String(d.senderId || ''),
    senderName: String(d.senderName || 'خدمة عملاء الدولي'),
    body: String(d.body || ''),
    createdAt: toIso(d.createdAt),
  };
}

export async function createSupportTicketInFirestore(input: {
  id: string;
  initialMessageId: string;
  userId: string;
  userName: string;
  userPhone: string;
  category: SupportCategory;
  subject: string;
  message: string;
  orderId?: string | null;
  orderNumber?: number | null;
}): Promise<boolean> {
  if (!auth.currentUser || auth.currentUser.uid !== input.userId) return false;
  const ticketId = normalizeSafeDocId(input.id, 'tkt');
  const msgId = normalizeSafeDocId(input.initialMessageId, 'msg');
  const userName = input.userName.trim().slice(0, 80) || 'عميل الدولي';
  const body = input.message.trim().slice(0, 1200);
  const subject = input.subject.trim().slice(0, 140) || body.slice(0, 60);

  const ticketRef = doc(db, 'support_tickets', ticketId);
  const msgRef = doc(db, 'support_tickets', ticketId, 'messages', msgId);
  const batch = writeBatch(db);

  batch.set(ticketRef, {
    id: ticketId,
    userId: input.userId,
    userName,
    userPhone: input.userPhone.trim().slice(0, 20),
    category: input.category,
    subject,
    orderId: input.orderId ? input.orderId.slice(0, 128) : null,
    orderNumber: typeof input.orderNumber === 'number' && input.orderNumber >= 1 ? input.orderNumber : null,
    status: 'open',
    lastMessage: body.slice(0, 600),
    lastSender: 'customer',
    customerUnreadCount: 0,
    adminUnreadCount: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(msgRef, {
    id: msgId,
    ticketId,
    userId: input.userId,
    senderRole: 'customer',
    senderId: input.userId,
    senderName: userName,
    body,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return true;
  } catch (error) {
    console.warn('[Firestore] Support ticket create fallback:', error);
    return false;
  }
}

export async function sendSupportMessageInFirestore(input: {
  id: string;
  ticket: SupportTicket;
  senderRole: 'customer' | 'admin';
  senderName: string;
  body: string;
}): Promise<boolean> {
  const fbUser = auth.currentUser;
  if (!fbUser) return false;
  const ticketId = normalizeSafeDocId(input.ticket.id, 'tkt');
  const msgId = normalizeSafeDocId(input.id, 'msg');
  const body = input.body.trim().slice(0, 1200);
  if (!body) return false;

  const ticketRef = doc(db, 'support_tickets', ticketId);
  const msgRef = doc(db, 'support_tickets', ticketId, 'messages', msgId);

  const nextStatus: SupportTicketStatus =
    input.senderRole === 'admin'
      ? input.ticket.status === 'open'
        ? 'in_progress'
        : input.ticket.status
      : input.ticket.status === 'resolved'
        ? 'open'
        : input.ticket.status;

  const nextCustomerUnread =
    input.senderRole === 'admin' ? Math.min(1000, (input.ticket.customerUnreadCount || 0) + 1) : 0;
  const nextAdminUnread =
    input.senderRole === 'customer' ? Math.min(1000, (input.ticket.adminUnreadCount || 0) + 1) : 0;

  const batch = writeBatch(db);
  batch.set(msgRef, {
    id: msgId,
    ticketId,
    userId: input.ticket.userId,
    senderRole: input.senderRole,
    senderId: fbUser.uid,
    senderName: input.senderName.trim().slice(0, 80) || (input.senderRole === 'admin' ? 'خدمة عملاء الدولي' : 'عميل الدولي'),
    body,
    createdAt: serverTimestamp(),
  });
  batch.update(ticketRef, {
    lastMessage: body.slice(0, 600),
    lastSender: input.senderRole,
    customerUnreadCount: nextCustomerUnread,
    adminUnreadCount: nextAdminUnread,
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return true;
  } catch (error) {
    console.warn('[Firestore] Support message send fallback:', error);
    return false;
  }
}

export async function markSupportTicketReadInFirestore(
  ticketId: string,
  role: 'customer' | 'admin'
): Promise<void> {
  if (!auth.currentUser) return;
  const safeId = normalizeSafeDocId(ticketId, 'tkt');
  try {
    await updateDoc(
      doc(db, 'support_tickets', safeId),
      role === 'admin'
        ? { adminUnreadCount: 0, updatedAt: serverTimestamp() }
        : { customerUnreadCount: 0, updatedAt: serverTimestamp() }
    );
  } catch {
    // non-fatal
  }
}

export async function updateSupportTicketStatusInFirestore(
  ticketId: string,
  status: SupportTicketStatus
): Promise<boolean> {
  if (!auth.currentUser) return false;
  const safeId = normalizeSafeDocId(ticketId, 'tkt');
  try {
    await updateDoc(doc(db, 'support_tickets', safeId), {
      status,
      adminUnreadCount: 0,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function adminNotifyCustomerFirestore(
  userId: string,
  title: string,
  body: string
): Promise<void> {
  if (!auth.currentUser || !userId || userId.startsWith('phone_')) return;
  const safeUid = normalizeSafeDocId(userId, 'usr');
  const id = makeSafeId('notif');
  try {
    await setDoc(doc(db, 'users', safeUid, 'notifications', id), {
      id,
      userId: safeUid,
      title: title.trim().slice(0, 120),
      body: body.trim().slice(0, 500),
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Ignore if user doc does not exist or offline
  }
}

export function subscribeCustomerSupportTickets(
  uid: string,
  onTickets: (tickets: SupportTicket[]) => void
): Unsubscribe {
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return () => {};
  }
  const q = query(collection(db, 'support_tickets'), where('userId', '==', uid), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapFirestoreSupportTicket(d.id, d.data()))
        .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
      onTickets(list);
    },
    () => {}
  );
}

export function subscribeAdminSupportTickets(
  onTickets: (tickets: SupportTicket[]) => void
): Unsubscribe {
  if (!auth.currentUser) {
    return () => {};
  }
  const q = query(
    collection(db, 'support_tickets'),
    orderBy('updatedAt', 'desc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => mapFirestoreSupportTicket(d.id, d.data()));
      onTickets(list);
    },
    () => {}
  );
}

export function subscribeSupportMessagesInFirestore(
  ticketId: string,
  onMessages: (messages: SupportMessage[]) => void
): Unsubscribe {
  if (!auth.currentUser || !ticketId) {
    return () => {};
  }
  const safeId = normalizeSafeDocId(ticketId, 'tkt');
  const q = query(
    collection(db, 'support_tickets', safeId, 'messages'),
    where('ticketId', '==', safeId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapFirestoreSupportMessage(d.id, d.data()))
        .sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));
      onMessages(list);
    },
    () => {}
  );
}


