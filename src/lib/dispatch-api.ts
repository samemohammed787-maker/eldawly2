import { auth } from './firebase';
import { getApiUrl, getMemoryOtpSessionToken } from './otp-api';
import { resolveSupportAuthToken } from './support-api';
import type { Courier, Order, OrderStatus } from './types';

export type DispatchScope = 'customer' | 'courier' | 'restaurant' | 'admin';

export interface DispatchOfferPayload extends Order {
  offer_distance_km: number;
  offer_expires_at: string;
}

export type DispatchWsEvent =
  | { type: 'ready'; role: DispatchScope; uid: string; accountId?: string | null; serverNowMs: number }
  | { type: 'courier:sync'; courier: Courier | null; orders: Order[]; offer: DispatchOfferPayload | null; serverNowMs: number }
  | { type: 'restaurant:sync'; orders: Order[]; serverNowMs: number }
  | { type: 'admin:sync'; orders: Order[]; couriers: Courier[]; serverNowMs: number }
  | { type: 'customer:sync'; orders: Order[]; serverNowMs: number }
  | { type: 'order:created'; order: Order; serverNowMs: number }
  | { type: 'order:updated'; order: Order; serverNowMs: number }
  | { type: 'order:deleted'; orderId: string; userId: string; vendorId: string | null; courierId: string | null }
  | { type: 'offer:new'; courierId: string; offer: DispatchOfferPayload; serverNowMs: number }
  | { type: 'offer:cleared'; courierId: string; orderId: string; serverNowMs: number }
  | { type: 'courier:updated'; courier: Courier; serverNowMs: number };

function getDispatchWsUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const httpUrl = getApiUrl('/ws/dispatch');
  if (httpUrl.startsWith('https://')) return `wss://${httpUrl.slice(8)}`;
  if (httpUrl.startsWith('http://')) return `ws://${httpUrl.slice(7)}`;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${httpUrl.startsWith('/') ? httpUrl : `/${httpUrl}`}`;
}

async function resolveAdminOrToken(explicitToken?: string | null): Promise<string | null> {
  if (explicitToken && explicitToken.trim()) return explicitToken.trim();
  if (auth.currentUser) {
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      // ignore
    }
  }
  return null;
}

async function dispatchFetch(
  path: string,
  init: RequestInit = {},
  explicitToken?: string | null,
  allowCustomerCookieFallback = false
): Promise<Response> {
  const token =
    explicitToken && explicitToken.trim()
      ? explicitToken.trim()
      : allowCustomerCookieFallback
        ? await resolveSupportAuthToken()
        : await resolveAdminOrToken(explicitToken);

  const headers = new Headers(init.headers || {});
  headers.set('X-Requested-With', 'ElDawly');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(getApiUrl(path), {
    ...init,
    credentials: 'include',
    headers,
  });
}

/* ----------------------------- Staff Auth API ----------------------------- */

export async function dispatchStaffLogin(
  role: 'courier' | 'restaurant' | 'admin',
  login: string,
  password: string
): Promise<{
  ok: boolean;
  token?: string;
  accountId?: string | null;
  loginName?: string;
  mustChangePassword?: boolean;
  courier?: Courier | null;
  message?: string;
}> {
  try {
    const res = await dispatchFetch('/api/dispatch/staff/login', {
      method: 'POST',
      body: JSON.stringify({ role, login, password }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      token?: string;
      accountId?: string | null;
      loginName?: string;
      mustChangePassword?: boolean;
      courier?: Courier | null;
      message?: string;
    } | null;
    if (!res.ok || !data?.ok || !data.token) {
      return { ok: false, message: data?.message };
    }
    return {
      ok: true,
      token: data.token,
      accountId: data.accountId ?? null,
      loginName: data.loginName,
      mustChangePassword: Boolean(data.mustChangePassword),
      courier: data.courier ?? null,
    };
  } catch {
    return { ok: false };
  }
}

export async function dispatchStaffExchange(params: {
  role: 'courier' | 'restaurant' | 'admin';
  accountId?: string | null;
}): Promise<{
  ok: boolean;
  token?: string;
  accountId?: string | null;
  loginName?: string;
  courier?: Courier | null;
  message?: string;
}> {
  try {
    const otpToken = params.role === 'courier' ? getMemoryOtpSessionToken() || undefined : undefined;
    const firebaseToken =
      params.role !== 'courier' && auth.currentUser
        ? await auth.currentUser.getIdToken().catch(() => undefined)
        : undefined;

    const res = await dispatchFetch('/api/dispatch/staff/exchange', {
      method: 'POST',
      body: JSON.stringify({
        role: params.role,
        accountId: params.accountId ?? null,
        otpToken,
        firebaseToken,
      }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      token?: string;
      accountId?: string | null;
      loginName?: string;
      courier?: Courier | null;
      message?: string;
    } | null;
    if (!res.ok || !data?.ok || !data.token) {
      return { ok: false, message: data?.message };
    }
    return {
      ok: true,
      token: data.token,
      accountId: data.accountId ?? null,
      loginName: data.loginName,
      courier: data.courier ?? null,
    };
  } catch {
    return { ok: false };
  }
}

export async function dispatchStaffChangePassword(
  serverToken: string,
  oldPass: string,
  newPass: string
): Promise<boolean> {
  try {
    const res = await dispatchFetch(
      '/api/dispatch/staff/change-password',
      {
        method: 'POST',
        body: JSON.stringify({ oldPass, newPass }),
      },
      serverToken
    );
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    return Boolean(data?.ok);
  } catch {
    return false;
  }
}

/* ----------------------------- Customer API ------------------------------- */

export async function publishOrderToDispatchServer(
  orderPayload: Record<string, unknown>
): Promise<{ ok: boolean; order?: Order; serverNowMs?: number }> {
  try {
    const res = await dispatchFetch(
      '/api/dispatch/orders',
      {
        method: 'POST',
        body: JSON.stringify(orderPayload),
      },
      null,
      true
    );
    if (!res.ok) return { ok: false };
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      order?: Order;
      serverNowMs?: number;
    } | null;
    return {
      ok: Boolean(data?.ok && data.order),
      order: data?.order,
      serverNowMs: data?.serverNowMs,
    };
  } catch {
    return { ok: false };
  }
}

export async function fetchCustomerOrdersFromDispatchServer(): Promise<Order[]> {
  try {
    const res = await dispatchFetch('/api/dispatch/orders', {}, null, true);
    if (!res.ok) return [];
    const data = (await res.json().catch(() => null)) as { ok?: boolean; orders?: Order[] } | null;
    return Array.isArray(data?.orders) ? data.orders : [];
  } catch {
    return [];
  }
}

export async function fetchCustomerOrderByIdFromDispatchServer(
  orderId: string
): Promise<{ order: Order; courier: Courier | null; serverNowMs?: number } | null> {
  try {
    const res = await dispatchFetch(`/api/dispatch/orders/${encodeURIComponent(orderId)}`, {}, null, true);
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      order?: Order;
      courier?: Courier | null;
      serverNowMs?: number;
    } | null;
    if (!data?.ok || !data.order) return null;
    return { order: data.order, courier: data.courier ?? null, serverNowMs: data.serverNowMs };
  } catch {
    return null;
  }
}

export async function cancelOrderOnDispatchServer(orderId: string): Promise<Order | null> {
  try {
    const res = await dispatchFetch(
      `/api/dispatch/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: 'POST', body: JSON.stringify({}) },
      null,
      true
    );
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { ok?: boolean; order?: Order } | null;
    return data?.ok && data.order ? data.order : null;
  } catch {
    return null;
  }
}

/* ------------------------------ Courier API ------------------------------- */

export async function fetchCourierStateFromServer(serverToken: string): Promise<{
  courier: Courier | null;
  orders: Order[];
  offer: DispatchOfferPayload | null;
  serverNowMs?: number;
} | null> {
  try {
    const res = await dispatchFetch('/api/dispatch/courier/state', {}, serverToken);
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      courier?: Courier | null;
      orders?: Order[];
      offer?: DispatchOfferPayload | null;
      serverNowMs?: number;
    } | null;
    if (!data?.ok) return null;
    return {
      courier: data.courier ?? null,
      orders: Array.isArray(data.orders) ? data.orders : [],
      offer: data.offer ?? null,
      serverNowMs: data.serverNowMs,
    };
  } catch {
    return null;
  }
}

export async function toggleCourierAvailabilityOnServer(
  serverToken: string,
  isAvailable?: boolean
): Promise<{ ok: boolean; courier?: Courier | null }> {
  try {
    const res = await dispatchFetch(
      '/api/dispatch/courier/availability',
      {
        method: 'POST',
        body: JSON.stringify(typeof isAvailable === 'boolean' ? { is_available: isAvailable } : {}),
      },
      serverToken
    );
    if (!res.ok) return { ok: false };
    const data = (await res.json().catch(() => null)) as { ok?: boolean; courier?: Courier | null } | null;
    return { ok: Boolean(data?.ok), courier: data?.courier ?? null };
  } catch {
    return { ok: false };
  }
}

export async function updateCourierLocationOnServer(
  serverToken: string,
  lat: number,
  lng: number
): Promise<boolean> {
  try {
    const res = await dispatchFetch(
      '/api/dispatch/courier/location',
      {
        method: 'POST',
        body: JSON.stringify({ lat, lng }),
      },
      serverToken
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function respondCourierOfferOnServer(
  serverToken: string,
  orderId: string,
  accept: boolean
): Promise<{ ok: boolean; order?: Order | null }> {
  try {
    const res = await dispatchFetch(
      `/api/dispatch/courier/offers/${encodeURIComponent(orderId)}/respond`,
      {
        method: 'POST',
        body: JSON.stringify({ accept }),
      },
      serverToken
    );
    if (!res.ok) return { ok: false };
    const data = (await res.json().catch(() => null)) as { ok?: boolean; order?: Order | null } | null;
    return { ok: Boolean(data?.ok), order: data?.order ?? null };
  } catch {
    return { ok: false };
  }
}

export async function updateCourierOrderStatusOnServer(
  serverToken: string,
  orderId: string,
  status: OrderStatus,
  pickupPhotoUrl?: string | null
): Promise<{ ok: boolean; order?: Order }> {
  try {
    const res = await dispatchFetch(
      `/api/dispatch/courier/orders/${encodeURIComponent(orderId)}/status`,
      {
        method: 'POST',
        body: JSON.stringify({
          status,
          ...(pickupPhotoUrl ? { pickup_photo_url: pickupPhotoUrl } : {}),
        }),
      },
      serverToken
    );
    if (!res.ok) return { ok: false };
    const data = (await res.json().catch(() => null)) as { ok?: boolean; order?: Order } | null;
    return { ok: Boolean(data?.ok), order: data?.order };
  } catch {
    return { ok: false };
  }
}

/* ----------------------------- Restaurant API ----------------------------- */

export async function fetchRestaurantStateFromServer(serverToken: string): Promise<{
  orders: Order[];
  serverNowMs?: number;
} | null> {
  try {
    const res = await dispatchFetch('/api/dispatch/restaurant/state', {}, serverToken);
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      orders?: Order[];
      serverNowMs?: number;
    } | null;
    if (!data?.ok) return null;
    return {
      orders: Array.isArray(data.orders) ? data.orders : [],
      serverNowMs: data.serverNowMs,
    };
  } catch {
    return null;
  }
}

export async function updateRestaurantOrderStatusOnServer(
  serverToken: string,
  orderId: string,
  status: OrderStatus
): Promise<{ ok: boolean; order?: Order }> {
  try {
    const res = await dispatchFetch(
      `/api/dispatch/restaurant/orders/${encodeURIComponent(orderId)}/status`,
      {
        method: 'POST',
        body: JSON.stringify({ status }),
      },
      serverToken
    );
    if (!res.ok) return { ok: false };
    const data = (await res.json().catch(() => null)) as { ok?: boolean; order?: Order } | null;
    return { ok: Boolean(data?.ok), order: data?.order };
  } catch {
    return { ok: false };
  }
}

/* ------------------------------- Admin API -------------------------------- */

export async function fetchAdminDispatchStateFromServer(adminServerToken?: string | null): Promise<{
  orders: Order[];
  couriers: Courier[];
  serverNowMs?: number;
} | null> {
  try {
    const res = await dispatchFetch('/api/dispatch/admin/state', {}, adminServerToken);
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      orders?: Order[];
      couriers?: Courier[];
      serverNowMs?: number;
    } | null;
    if (!data?.ok) return null;
    return {
      orders: Array.isArray(data.orders) ? data.orders : [],
      couriers: Array.isArray(data.couriers) ? data.couriers : [],
      serverNowMs: data.serverNowMs,
    };
  } catch {
    return null;
  }
}

export async function syncCourierToDispatchServer(
  adminServerToken: string | undefined,
  courier: {
    id: string;
    name: string;
    phone: string;
    vehicle?: string;
    password?: string;
    is_active?: boolean;
    is_available?: boolean;
  }
): Promise<boolean> {
  try {
    const res = await dispatchFetch(
      '/api/dispatch/admin/couriers',
      { method: 'POST', body: JSON.stringify(courier) },
      adminServerToken
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteCourierFromDispatchServer(
  adminServerToken: string | undefined,
  courierId: string
): Promise<boolean> {
  try {
    const res = await dispatchFetch(
      `/api/dispatch/admin/couriers/${encodeURIComponent(courierId)}/delete`,
      { method: 'POST', body: JSON.stringify({}) },
      adminServerToken
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function syncRestaurantStaffToDispatchServer(
  adminServerToken: string | undefined,
  payload: { vendorId: string; email: string; password?: string; isActive?: boolean }
): Promise<boolean> {
  try {
    const res = await dispatchFetch(
      '/api/dispatch/admin/restaurants',
      { method: 'POST', body: JSON.stringify(payload) },
      adminServerToken
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function setStaffPasswordOnDispatchServer(
  adminServerToken: string | undefined,
  login: string,
  newPass: string
): Promise<boolean> {
  try {
    const res = await dispatchFetch(
      '/api/dispatch/admin/staff/password',
      { method: 'POST', body: JSON.stringify({ login, newPass }) },
      adminServerToken
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function cancelOrderAdminOnDispatchServer(
  adminServerToken: string | undefined,
  orderId: string
): Promise<boolean> {
  try {
    const res = await dispatchFetch(
      `/api/dispatch/admin/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: 'POST', body: JSON.stringify({}) },
      adminServerToken
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteOrderAdminOnDispatchServer(
  adminServerToken: string | undefined,
  orderId: string
): Promise<boolean> {
  try {
    const res = await dispatchFetch(
      `/api/dispatch/admin/orders/${encodeURIComponent(orderId)}/delete`,
      { method: 'POST', body: JSON.stringify({}) },
      adminServerToken
    );
    return res.ok;
  } catch {
    return false;
  }
}

/* ----------------------------- WebSocket Hub ------------------------------ */

export function connectDispatchSocket(opts: {
  scope: DispatchScope;
  token?: string | null;
  onEvent: (event: DispatchWsEvent) => void;
  onReconnectSync?: () => void;
}): () => void {
  const wsUrl = getDispatchWsUrl();
  if (!wsUrl || typeof WebSocket === 'undefined') {
    return () => {};
  }

  let closed = false;
  let ws: WebSocket | null = null;
  let reconnectTimer: number | null = null;
  let pingTimer: number | null = null;
  let attempt = 0;
  let hasConnectedOnce = false;

  const clearTimers = () => {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pingTimer !== null) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
  };

  const resolveSocketToken = async (): Promise<string | null> => {
    if (opts.token && opts.token.trim()) return opts.token.trim();
    if (opts.scope === 'admin') {
      return resolveAdminOrToken(null);
    }
    if (opts.scope === 'customer') {
      return resolveSupportAuthToken();
    }
    return null;
  };

  const open = () => {
    if (closed) return;
    clearTimers();
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      scheduleReconnect();
      return;
    }

    ws.onopen = async () => {
      if (closed || !ws) return;
      attempt = 0;
      const token = await resolveSocketToken();
      if (closed || !ws || ws.readyState !== WebSocket.OPEN) return;
      if (token) {
        ws.send(JSON.stringify({ type: 'auth', token, scope: opts.scope }));
      }
      if (hasConnectedOnce && opts.onReconnectSync) {
        opts.onReconnectSync();
      }
      hasConnectedOnce = true;

      pingTimer = window.setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 20_000);
    };

    ws.onmessage = (ev) => {
      if (closed || typeof ev.data !== 'string') return;
      try {
        const parsed = JSON.parse(ev.data) as DispatchWsEvent | { type?: string };
        if (
          parsed &&
          typeof parsed.type === 'string' &&
          parsed.type !== 'pong' &&
          parsed.type !== 'auth_error'
        ) {
          opts.onEvent(parsed as DispatchWsEvent);
        }
      } catch {
        // ignore invalid frames
      }
    };

    ws.onclose = () => {
      clearTimers();
      if (!closed) scheduleReconnect();
    };

    ws.onerror = () => {
      // cleanup handled by onclose
    };
  };

  const scheduleReconnect = () => {
    if (closed) return;
    attempt += 1;
    const delay = Math.min(12_000, 600 * Math.pow(2, Math.min(4, attempt - 1)));
    reconnectTimer = window.setTimeout(open, delay);
  };

  open();

  return () => {
    closed = true;
    clearTimers();
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
      ws = null;
    }
  };
}
