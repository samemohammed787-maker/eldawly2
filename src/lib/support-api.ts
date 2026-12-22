import {
  adminNotifyCustomerFirestore,
  auth,
  createSupportTicketInFirestore,
  makeSafeId,
  markSupportTicketReadInFirestore,
  sendSupportMessageInFirestore,
  subscribeAdminSupportTickets,
  subscribeCustomerSupportTickets,
  subscribeSupportMessagesInFirestore,
  updateSupportTicketStatusInFirestore,
} from './firebase';
import { getApiUrl, getMemoryOtpSessionToken } from './otp-api';
import { Idempotency, RateLimiter } from './platform';
import type {
  SupportCategory,
  SupportMessage,
  SupportTicket,
  SupportTicketStatus,
} from './types';

export type SupportWsEvent =
  | { type: 'ready'; role: 'customer' | 'admin'; uid: string }
  | { type: 'ticket:created'; ticket: SupportTicket }
  | { type: 'ticket:updated'; ticket: SupportTicket }
  | { type: 'message:created'; ticket: SupportTicket; message: SupportMessage };

export async function resolveSupportAuthToken(): Promise<string | null> {
  if (auth.currentUser) {
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      // fall through
    }
  }
  const otpToken = getMemoryOtpSessionToken();
  return otpToken || null;
}

async function supportFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await resolveSupportAuthToken();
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

function getSupportWsUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const httpUrl = getApiUrl('/ws/support');
  if (httpUrl.startsWith('https://')) return `wss://${httpUrl.slice(8)}`;
  if (httpUrl.startsWith('http://')) return `ws://${httpUrl.slice(7)}`;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${httpUrl.startsWith('/') ? httpUrl : `/${httpUrl}`}`;
}

export function mergeTickets(lists: SupportTicket[][]): SupportTicket[] {
  const byId = new Map<string, SupportTicket>();
  for (const list of lists) {
    for (const t of list) {
      const existing = byId.get(t.id);
      if (!existing || t.updatedAt >= existing.updatedAt) {
        byId.set(t.id, t);
      }
    }
  }
  return Array.from(byId.values()).sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
}

export function mergeMessages(lists: SupportMessage[][]): SupportMessage[] {
  const byId = new Map<string, SupportMessage>();
  for (const list of lists) {
    for (const m of list) {
      if (!byId.has(m.id)) {
        byId.set(m.id, m);
      }
    }
  }
  return Array.from(byId.values()).sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));
}

export async function fetchSupportTicketsFromServer(
  limit = 80,
  scope: 'customer' | 'admin' = 'customer'
): Promise<SupportTicket[]> {
  try {
    const scopeParam = scope === 'admin' ? '&scope=admin' : '';
    const res = await supportFetch(`/api/support/tickets?limit=${limit}${scopeParam}`);
    if (!res.ok) return [];
    const data = (await res.json()) as { ok?: boolean; tickets?: SupportTicket[] };
    return Array.isArray(data.tickets) ? data.tickets : [];
  } catch {
    return [];
  }
}

export async function fetchTicketMessagesFromServer(
  ticketId: string,
  scope: 'customer' | 'admin' = 'customer'
): Promise<{ ticket: SupportTicket | null; messages: SupportMessage[] }> {
  try {
    const scopeParam = scope === 'admin' ? '?scope=admin' : '';
    const res = await supportFetch(`/api/support/tickets/${encodeURIComponent(ticketId)}/messages${scopeParam}`);
    if (!res.ok) return { ticket: null, messages: [] };
    const data = (await res.json()) as {
      ok?: boolean;
      ticket?: SupportTicket;
      messages?: SupportMessage[];
    };
    return {
      ticket: data.ticket || null,
      messages: Array.isArray(data.messages) ? data.messages : [],
    };
  } catch {
    return { ticket: null, messages: [] };
  }
}

export async function createSupportTicketUnified(input: {
  userId: string;
  userName: string;
  userPhone: string;
  category: SupportCategory;
  subject: string;
  message: string;
  orderId?: string | null;
  orderNumber?: number | null;
  idempotencyNonce?: string;
}): Promise<{ ok: boolean; ticket?: SupportTicket; initialMessage?: SupportMessage; message?: string }> {
  const rl = RateLimiter.consume(`support_create:${input.userId}`, {
    capacity: 4,
    refillPerSec: 0.05,
  });
  if (!rl.allowed) {
    return {
      ok: false,
      message: `تم إرسال شكاوى كثيرة متتالية — انتظر ${Math.max(5, Math.ceil(rl.retryAfterMs / 1000))} ثانية`,
    };
  }

  const cleanMsg = input.message.trim();
  const cleanSub = input.subject.trim() || cleanMsg.slice(0, 60);
  if (cleanMsg.length < 3) {
    return { ok: false, message: 'اكتب تفاصيل الشكوى أو الاستفسار بشكل أوضح' };
  }

  const idKey = `support_ticket:${input.userId}:${input.idempotencyNonce || cleanSub}:${cleanMsg.slice(0, 24)}`;
  return Idempotency.runOnce(
    idKey,
    async () => {
      const ticketId = makeSafeId('tkt');
      const initialMessageId = makeSafeId('msg');
      const now = new Date().toISOString();

      let serverTicket: SupportTicket | undefined;
      let serverMessage: SupportMessage | undefined;

      const [serverRes, fbOk] = await Promise.all([
        supportFetch('/api/support/tickets', {
          method: 'POST',
          body: JSON.stringify({
            id: ticketId,
            initialMessageId,
            userName: input.userName,
            userPhone: input.userPhone,
            category: input.category,
            subject: cleanSub,
            message: cleanMsg,
            orderId: input.orderId || null,
            orderNumber: input.orderNumber || null,
          }),
        })
          .then(async (r) => {
            const json = (await r.json().catch(() => null)) as {
              ok?: boolean;
              ticket?: SupportTicket;
              message?: SupportMessage | string;
            } | null;
            return { ok: r.ok && Boolean(json?.ok), json };
          })
          .catch(() => ({ ok: false, json: null })),
        auth.currentUser
          ? createSupportTicketInFirestore({
              id: ticketId,
              initialMessageId,
              userId: input.userId,
              userName: input.userName,
              userPhone: input.userPhone,
              category: input.category,
              subject: cleanSub,
              message: cleanMsg,
              orderId: input.orderId || null,
              orderNumber: input.orderNumber || null,
            })
          : Promise.resolve(false),
      ]);

      if (serverRes.ok && serverRes.json?.ticket) {
        serverTicket = serverRes.json.ticket;
        if (typeof serverRes.json.message === 'object' && serverRes.json.message) {
          serverMessage = serverRes.json.message;
        }
      }

      if (!serverTicket && !fbOk) {
        const errMsg =
          serverRes.json && typeof serverRes.json.message === 'string'
            ? serverRes.json.message
            : 'تعذر إرسال الشكوى حالياً — تأكد من الاتصال وحاول تاني';
        return { ok: false, message: errMsg };
      }

      const fallbackTicket: SupportTicket = serverTicket || {
        id: ticketId,
        userId: input.userId,
        userName: input.userName.trim() || 'عميل الدولي',
        userPhone: input.userPhone.trim(),
        category: input.category,
        subject: cleanSub,
        orderId: input.orderId || null,
        orderNumber: input.orderNumber || null,
        status: 'open',
        lastMessage: cleanMsg.slice(0, 600),
        lastSender: 'customer',
        customerUnreadCount: 0,
        adminUnreadCount: 1,
        createdAt: now,
        updatedAt: now,
      };
      const fallbackMsg: SupportMessage = serverMessage || {
        id: initialMessageId,
        ticketId: fallbackTicket.id,
        userId: input.userId,
        senderRole: 'customer',
        senderId: input.userId,
        senderName: fallbackTicket.userName,
        body: cleanMsg,
        createdAt: now,
      };

      return { ok: true, ticket: fallbackTicket, initialMessage: fallbackMsg };
    },
    10_000
  );
}

export async function sendSupportMessageUnified(input: {
  ticket: SupportTicket;
  senderRole: 'customer' | 'admin';
  senderId: string;
  senderName: string;
  body: string;
  clientMsgId?: string;
}): Promise<{ ok: boolean; ticket?: SupportTicket; sentMessage?: SupportMessage; error?: string }> {
  const rl = RateLimiter.consume(`support_msg:${input.senderId}`, {
    capacity: 10,
    refillPerSec: 0.7,
  });
  if (!rl.allowed) {
    return {
      ok: false,
      error: `أنت ترسل رسائل بسرعة كبيرة — انتظر ${Math.max(2, Math.ceil(rl.retryAfterMs / 1000))} ثانية`,
    };
  }

  const body = input.body.trim().slice(0, 1200);
  if (!body) {
    return { ok: false, error: 'اكتب رسالتك أولاً' };
  }

  const msgId = input.clientMsgId || makeSafeId('msg');
  return Idempotency.runOnce(
    `support_msg:${input.ticket.id}:${msgId}`,
    async () => {
      const now = new Date().toISOString();
      const [serverRes, fbOk] = await Promise.all([
        supportFetch(`/api/support/tickets/${encodeURIComponent(input.ticket.id)}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            id: msgId,
            body,
            senderName: input.senderName,
            adminScope: input.senderRole === 'admin',
          }),
        })
          .then(async (r) => {
            const json = (await r.json().catch(() => null)) as {
              ok?: boolean;
              ticket?: SupportTicket;
              message?: SupportMessage | string;
            } | null;
            return { ok: r.ok && Boolean(json?.ok), json };
          })
          .catch(() => ({ ok: false, json: null })),
        auth.currentUser
          ? sendSupportMessageInFirestore({
              id: msgId,
              ticket: input.ticket,
              senderRole: input.senderRole,
              senderName: input.senderName,
              body,
            })
          : Promise.resolve(false),
      ]);

      if (input.senderRole === 'admin' && auth.currentUser) {
        void adminNotifyCustomerFirestore(
          input.ticket.userId,
          `رد جديد على شكواك: ${input.ticket.subject}`,
          body.slice(0, 220)
        );
      }

      if (!serverRes.ok && !fbOk) {
        const errText =
          serverRes.json && typeof serverRes.json.message === 'string'
            ? serverRes.json.message
            : 'تعذر إرسال الرسالة — حاول تاني';
        return { ok: false, error: errText };
      }

      const srvMsg =
        serverRes.json && typeof serverRes.json.message === 'object' && serverRes.json.message
          ? serverRes.json.message
          : undefined;

      const sentMessage: SupportMessage = srvMsg || {
        id: msgId,
        ticketId: input.ticket.id,
        userId: input.ticket.userId,
        senderRole: input.senderRole,
        senderId: input.senderId,
        senderName: input.senderName,
        body,
        createdAt: now,
      };

      return {
        ok: true,
        ticket: serverRes.json?.ticket,
        sentMessage,
      };
    },
    30_000
  );
}

export async function markSupportTicketReadUnified(
  ticketId: string,
  role: 'customer' | 'admin'
): Promise<void> {
  await Promise.all([
    supportFetch(`/api/support/tickets/${encodeURIComponent(ticketId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ markRead: true, adminScope: role === 'admin' }),
    }).catch(() => {}),
    markSupportTicketReadInFirestore(ticketId, role),
  ]);
}

export async function updateSupportTicketStatusUnified(
  ticketId: string,
  status: SupportTicketStatus
): Promise<SupportTicket | null> {
  const [serverTicket] = await Promise.all([
    supportFetch(`/api/support/tickets/${encodeURIComponent(ticketId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, adminScope: true }),
    })
      .then(async (r) => {
        if (!r.ok) return null;
        const json = (await r.json().catch(() => null)) as { ok?: boolean; ticket?: SupportTicket } | null;
        return json?.ticket || null;
      })
      .catch(() => null),
    updateSupportTicketStatusInFirestore(ticketId, status),
  ]);
  return serverTicket;
}

export function connectSupportSocket(opts: {
  scope?: 'customer' | 'admin';
  onEvent: (event: SupportWsEvent) => void;
  onReconnectSync?: () => void;
}): () => void {
  const wsUrl = getSupportWsUrl();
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
      const token = await resolveSupportAuthToken();
      if (closed || !ws || ws.readyState !== WebSocket.OPEN) return;
      if (token) {
        ws.send(JSON.stringify({ type: 'auth', token, scope: opts.scope || 'customer' }));
      }
      if (hasConnectedOnce && opts.onReconnectSync) {
        opts.onReconnectSync();
      }
      hasConnectedOnce = true;

      pingTimer = window.setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 25_000);
    };

    ws.onmessage = (ev) => {
      if (closed || typeof ev.data !== 'string') return;
      try {
        const parsed = JSON.parse(ev.data) as SupportWsEvent | { type?: string };
        if (
          parsed.type === 'ready' ||
          parsed.type === 'ticket:created' ||
          parsed.type === 'ticket:updated' ||
          parsed.type === 'message:created'
        ) {
          opts.onEvent(parsed as SupportWsEvent);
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
      // handled cleanly on close
    };
  };

  const scheduleReconnect = () => {
    if (closed) return;
    attempt += 1;
    const delay = Math.min(15_000, 1000 * Math.pow(2, Math.min(4, attempt - 1)));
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

export {
  subscribeAdminSupportTickets,
  subscribeCustomerSupportTickets,
  subscribeSupportMessagesInFirestore,
};
