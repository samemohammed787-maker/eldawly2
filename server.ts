import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage } from 'node:http';
import net from 'node:net';
import path from 'node:path';
import type { Duplex } from 'node:stream';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const FIREBASE_PROJECT_ID = 'excellent-creek-dc43l';
const ADMIN_EMAIL = 'samemohammed787@gmail.com';
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  (process.env.npm_lifecycle_event === 'start' &&
    fs.existsSync(path.join(__dirname, 'dist', 'index.html')));

const SIGNING_SECRET =
  process.env.OTP_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const OTP_TTL_MS = 5 * 60_000;
const RESEND_COOLDOWN_MS = 60_000;
const MAX_VERIFY_ATTEMPTS = 5;
const IP_WINDOW_MS = 10 * 60_000;
const IP_MAX_SENDS = 20;
const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;

type OtpChannel = 'whatsapp' | 'sms';
type OtpPurpose = 'customer' | 'courier';

interface OtpChallenge {
  hash: string;
  salt: string;
  channel: OtpChannel;
  purpose: OtpPurpose;
  phone: string;
  e164: string;
  expiresAt: number;
  nextResendAt: number;
  attempts: number;
}

const MAX_MAP_ENTRIES = 10_000;
const API_WINDOW_MS = 60_000;
const API_READ_MAX = 300;
const API_WRITE_MAX = 120;
const MAX_WS_PER_IP = 40;
const MAX_SUPPORT_TICKETS = 500;
const MAX_SUPPORT_MESSAGES_PER_TICKET = 120;
const SUPPORT_STORE_PATH = path.join('/tmp', 'eldawly-support-v1.json');
const DISPATCH_STORE_PATH = path.join('/tmp', 'eldawly-dispatch-v1.json');
const OFFER_TIMEOUT_MS = 20_000;
const MAX_DISPATCH_ORDERS = 1000;
const STAFF_HASH_SALT = 'eldawly-staff-hash-v2';

const otpStore = new Map<string, OtpChallenge>();
const ipSendWindow = new Map<string, number[]>();
const apiRateWindow = new Map<string, { readTs: number[]; writeTs: number[] }>();

function normalizeEgyptPhone(raw: unknown): {
  valid: boolean;
  local11: string;
  e164: string;
} {
  if (typeof raw !== 'string') return { valid: false, local11: '', e164: '' };
  const digits = raw.replace(/\D/g, '');
  let trimmed = digits;
  if (trimmed.startsWith('20') && trimmed.length >= 12) {
    trimmed = trimmed.slice(2);
  }
  const local11 = trimmed.startsWith('0')
    ? trimmed.slice(0, 11)
    : trimmed.length === 10
      ? `0${trimmed}`
      : '';
  const valid = /^01[0125][0-9]{8}$/.test(local11);
  if (!valid) return { valid: false, local11: '', e164: '' };
  return { valid: true, local11, e164: `+20${local11.slice(1)}` };
}

function hashOtp(phone: string, purpose: OtpPurpose, salt: string, code: string): string {
  return crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`${purpose}:${phone}:${salt}:${code}`)
    .digest('hex');
}

function signVerifiedSessionToken(payload: {
  phone: string;
  purpose: OtpPurpose;
  channel: OtpChannel;
}): string {
  const now = Date.now();
  const body = {
    sub: `phone_${payload.phone}`,
    phone: payload.phone,
    purpose: payload.purpose,
    channel: payload.channel,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const bodyB64 = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(bodyB64)
    .digest('base64url');
  return `v1.${bodyB64}.${sig}`;
}

function verifySignedSessionToken(token: string): {
  valid: boolean;
  phone?: string;
  purpose?: OtpPurpose;
  channel?: OtpChannel;
} {
  if (!token || typeof token !== 'string') return { valid: false };
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return { valid: false };
  const [, bodyB64, sig] = parts;
  if (!bodyB64 || !sig) return { valid: false };
  const expectedSig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(bodyB64)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false };
  }
  try {
    const parsed = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')) as {
      phone?: string;
      purpose?: OtpPurpose;
      channel?: OtpChannel;
      exp?: number;
    };
    if (!parsed.exp || parsed.exp < Date.now() || !parsed.phone) {
      return { valid: false };
    }
    return {
      valid: true,
      phone: parsed.phone,
      purpose: parsed.purpose,
      channel: parsed.channel,
    };
  } catch {
    return { valid: false };
  }
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower === 'metadata.google.internal' ||
    lower === '169.254.169.254'
  ) {
    return true;
  }
  const ipType = net.isIP(lower);
  if (ipType === 4) {
    const parts = lower.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  if (ipType === 6) {
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
  }
  return false;
}

function assertSafeOutboundWebhook(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('بروتوكول رابط البوابة غير مدعوم');
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error('عنوان رابط البوابة غير مسموح');
  }
  return parsed;
}

function hasWhatsappGatewayConfigured(): boolean {
  const hasMeta =
    Boolean(process.env.WHATSAPP_ACCESS_TOKEN?.trim()) &&
    Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID?.trim());
  const hasTwilioWa =
    Boolean(process.env.TWILIO_ACCOUNT_SID?.trim()) &&
    Boolean(process.env.TWILIO_AUTH_TOKEN?.trim()) &&
    Boolean(process.env.TWILIO_WHATSAPP_FROM?.trim());
  const hasWebhook = Boolean(process.env.WHATSAPP_WEBHOOK_URL?.trim());
  return hasMeta || hasTwilioWa || hasWebhook;
}

function hasSmsGatewayConfigured(): boolean {
  const hasTwilioSms =
    Boolean(process.env.TWILIO_ACCOUNT_SID?.trim()) &&
    Boolean(process.env.TWILIO_AUTH_TOKEN?.trim()) &&
    Boolean(process.env.TWILIO_FROM_NUMBER?.trim());
  const hasWebhook = Boolean(process.env.SMS_WEBHOOK_URL?.trim());
  return hasTwilioSms || hasWebhook;
}

async function dispatchWhatsAppOtp(e164: string, local11: string, code: string, purpose: OtpPurpose): Promise<void> {
  const metaToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const metaPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();

  if (metaToken && metaPhoneId) {
    const waTo = e164.replace(/^\+/, '');
    const templateName = process.env.WHATSAPP_OTP_TEMPLATE_NAME?.trim();
    const templateLang = process.env.WHATSAPP_OTP_TEMPLATE_LANG?.trim() || 'ar';
    const messageBody = `كود الدخول الخاص بك في تطبيق الدولي هو: ${code}\nصالح لمدة 5 دقائق. لا تشارك الكود مع أي شخص.`;

    const payload = templateName
      ? {
          messaging_product: 'whatsapp',
          to: waTo,
          type: 'template',
          template: {
            name: templateName,
            language: { code: templateLang },
            components: [
              {
                type: 'body',
                parameters: [{ type: 'text', text: code }],
              },
              {
                type: 'button',
                sub_type: 'url',
                index: '0',
                parameters: [{ type: 'text', text: code }],
              },
            ],
          },
        }
      : {
          messaging_product: 'whatsapp',
          to: waTo,
          type: 'text',
          text: { body: messageBody },
        };

    const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(metaPhoneId)}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${metaToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Meta WhatsApp API error (${res.status}): ${detail.slice(0, 180)}`);
    }
    return;
  }

  const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const twilioAuth = process.env.TWILIO_AUTH_TOKEN?.trim();
  const twilioWaFrom = process.env.TWILIO_WHATSAPP_FROM?.trim();

  if (twilioSid && twilioAuth && twilioWaFrom) {
    const fromAddr = twilioWaFrom.startsWith('whatsapp:') ? twilioWaFrom : `whatsapp:${twilioWaFrom}`;
    const form = new URLSearchParams({
      From: fromAddr,
      To: `whatsapp:${e164}`,
      Body: `كود الدخول الخاص بك في تطبيق الدولي هو: ${code} (صالح لمدة 5 دقائق)`,
    });
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${twilioSid}:${twilioAuth}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      }
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Twilio WhatsApp error (${res.status}): ${detail.slice(0, 180)}`);
    }
    return;
  }

  const webhookUrl = process.env.WHATSAPP_WEBHOOK_URL?.trim();
  if (webhookUrl) {
    const safeUrl = assertSafeOutboundWebhook(webhookUrl);
    const webhookToken = process.env.WHATSAPP_WEBHOOK_TOKEN?.trim();
    const res = await fetch(safeUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(webhookToken ? { Authorization: `Bearer ${webhookToken}` } : {}),
      },
      body: JSON.stringify({
        channel: 'whatsapp',
        purpose,
        phone: local11,
        e164,
        code,
        message: `كود الدخول الخاص بك في تطبيق الدولي هو: ${code} (صالح لمدة 5 دقائق)`,
      }),
    });
    if (!res.ok) {
      throw new Error(`WhatsApp webhook error (${res.status})`);
    }
    return;
  }

  throw new Error('WhatsApp gateway not configured');
}

async function dispatchSmsOtp(e164: string, local11: string, code: string, purpose: OtpPurpose): Promise<void> {
  const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const twilioAuth = process.env.TWILIO_AUTH_TOKEN?.trim();
  const twilioFrom = process.env.TWILIO_FROM_NUMBER?.trim();

  if (twilioSid && twilioAuth && twilioFrom) {
    const form = new URLSearchParams({
      From: twilioFrom,
      To: e164,
      Body: `كود الدخول الخاص بك في تطبيق الدولي هو: ${code} (صالح لمدة 5 دقائق)`,
    });
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${twilioSid}:${twilioAuth}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      }
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Twilio SMS error (${res.status}): ${detail.slice(0, 180)}`);
    }
    return;
  }

  const smsWebhook = process.env.SMS_WEBHOOK_URL?.trim();
  if (smsWebhook) {
    const safeUrl = assertSafeOutboundWebhook(smsWebhook);
    const smsKey = process.env.SMS_API_KEY?.trim();
    const res = await fetch(safeUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(smsKey ? { Authorization: `Bearer ${smsKey}` } : {}),
      },
      body: JSON.stringify({
        channel: 'sms',
        purpose,
        phone: local11,
        e164,
        code,
        message: `كود الدخول الخاص بك في تطبيق الدولي هو: ${code} (صالح لمدة 5 دقائق)`,
      }),
    });
    if (!res.ok) {
      throw new Error(`SMS gateway error (${res.status})`);
    }
    return;
  }

  throw new Error('SMS gateway not configured');
}

function isAllowedOrigin(origin: string | undefined, hostHeader: string | undefined): boolean {
  if (!origin) return true;
  if (
    origin === 'capacitor://localhost' ||
    origin === 'http://localhost' ||
    origin === 'https://localhost' ||
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:')
  ) {
    return true;
  }
  try {
    const u = new URL(origin);
    if (hostHeader && u.host === hostHeader) return true;
    if (u.hostname.endsWith('.run.app')) return true;
    const appUrl = process.env.APP_URL?.trim();
    if (appUrl && origin === new URL(appUrl).origin) return true;
    const extraOrigins = (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (extraOrigins.includes(origin)) return true;
  } catch {
    return false;
  }
  return false;
}

function pruneExpiredOtp(): void {
  const now = Date.now();
  for (const [key, item] of otpStore.entries()) {
    if (item.expiresAt < now) {
      otpStore.delete(key);
    }
  }
  for (const [ip, timestamps] of ipSendWindow.entries()) {
    const valid = timestamps.filter((ts) => now - ts < IP_WINDOW_MS);
    if (valid.length === 0) {
      ipSendWindow.delete(ip);
    } else if (valid.length !== timestamps.length) {
      ipSendWindow.set(ip, valid);
    }
  }
  for (const [ip, bucket] of apiRateWindow.entries()) {
    bucket.readTs = bucket.readTs.filter((ts) => now - ts < API_WINDOW_MS);
    bucket.writeTs = bucket.writeTs.filter((ts) => now - ts < API_WINDOW_MS);
    if (bucket.readTs.length === 0 && bucket.writeTs.length === 0) {
      apiRateWindow.delete(ip);
    }
  }
  if (otpStore.size > MAX_MAP_ENTRIES) {
    const excess = otpStore.size - MAX_MAP_ENTRIES;
    let deleted = 0;
    for (const k of otpStore.keys()) {
      otpStore.delete(k);
      deleted += 1;
      if (deleted >= excess) break;
    }
  }
  if (apiRateWindow.size > MAX_MAP_ENTRIES) {
    apiRateWindow.clear();
  }
}

/* -------------------------------------------------------------------------- */
/* Firebase ID Token Verification (Google RS256 x509 Cert Cache)              */
/* -------------------------------------------------------------------------- */

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedCerts: { certs: Record<string, string>; expiresAt: number } | null = null;
let certsFetchPromise: Promise<Record<string, string>> | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }
  if (certsFetchPromise) return certsFetchPromise;

  certsFetchPromise = fetch(GOOGLE_CERTS_URL)
    .then(async (res) => {
      if (!res.ok) throw new Error(`Cert fetch failed: ${res.status}`);
      const cacheControl = res.headers.get('cache-control') || '';
      const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
      const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 300_000;
      const certs = (await res.json()) as Record<string, string>;
      cachedCerts = { certs, expiresAt: Date.now() + ttlMs };
      return certs;
    })
    .finally(() => {
      certsFetchPromise = null;
    });

  return certsFetchPromise;
}

interface VerifiedFirebasePayload {
  sub?: string;
  uid?: string;
  aud?: string;
  iss?: string;
  exp?: number;
  iat?: number;
  email?: string;
  email_verified?: boolean;
  phone_number?: string;
  name?: string;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebasePayload | null> {
  if (!idToken || typeof idToken !== 'string') return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const payload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as VerifiedFirebasePayload;

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.aud !== FIREBASE_PROJECT_ID ||
      payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
      typeof payload.sub !== 'string' ||
      payload.sub.length === 0 ||
      payload.sub.length > 128 ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec - 10 ||
      (typeof payload.iat === 'number' && payload.iat > nowSec + 300)
    ) {
      return null;
    }

    const certs = await getGooglePublicCerts();
    const pem = certs[header.kid];
    if (!pem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const sigBuf = Buffer.from(sigB64, 'base64url');
    if (!verifier.verify(pem, sigBuf)) return null;

    return payload;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* Support Tickets & Live Chat Persistent Store + Native RFC-6455 WebSocket   */
/* -------------------------------------------------------------------------- */

type SupportCategory = 'order' | 'delivery' | 'quality' | 'payment' | 'other';
type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

interface SupportTicketRecord {
  id: string;
  userId: string;
  userName: string;
  userPhone: string;
  category: SupportCategory;
  subject: string;
  orderId: string | null;
  orderNumber: number | null;
  status: SupportTicketStatus;
  lastMessage: string;
  lastSender: 'customer' | 'admin';
  customerUnreadCount: number;
  adminUnreadCount: number;
  createdAt: string;
  updatedAt: string;
}

interface SupportMessageRecord {
  id: string;
  ticketId: string;
  userId: string;
  senderRole: 'customer' | 'admin';
  senderId: string;
  senderName: string;
  body: string;
  createdAt: string;
}

interface AuthenticatedActor {
  role: 'customer' | 'admin';
  uid: string;
  name: string;
  phone: string;
}

const VALID_SUPPORT_CATEGORIES: SupportCategory[] = ['order', 'delivery', 'quality', 'payment', 'other'];
const VALID_SUPPORT_STATUSES: SupportTicketStatus[] = ['open', 'in_progress', 'resolved', 'closed'];

function sanitizeSafeId(raw: unknown, fallbackPrefix: string): string {
  if (typeof raw !== 'string') return `${fallbackPrefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `${fallbackPrefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  let out = '';
  for (let i = 0; i < raw.length && out.length < maxLen + 32; i += 1) {
    const code = raw.charCodeAt(i);
    const isUnsafeControl =
      (code >= 0 && code <= 8) ||
      code === 11 ||
      code === 12 ||
      (code >= 14 && code <= 31) ||
      code === 127;
    if (!isUnsafeControl) out += raw[i];
  }
  return out.trim().slice(0, maxLen);
}

class SupportStore {
  private tickets = new Map<string, SupportTicketRecord>();
  private messagesByTicket = new Map<string, SupportMessageRecord[]>();
  private persistTimer: NodeJS.Timeout | null = null;
  private writing = false;
  private pendingWrite = false;

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (!fs.existsSync(SUPPORT_STORE_PATH)) return;
      const raw = fs.readFileSync(SUPPORT_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as {
        tickets?: SupportTicketRecord[];
        messages?: Record<string, SupportMessageRecord[]>;
      };
      if (Array.isArray(parsed.tickets)) {
        for (const t of parsed.tickets.slice(0, MAX_SUPPORT_TICKETS)) {
          if (t && typeof t.id === 'string' && typeof t.userId === 'string') {
            this.tickets.set(t.id, t);
          }
        }
      }
      if (parsed.messages && typeof parsed.messages === 'object') {
        for (const [tid, list] of Object.entries(parsed.messages)) {
          if (this.tickets.has(tid) && Array.isArray(list)) {
            this.messagesByTicket.set(tid, list.slice(-MAX_SUPPORT_MESSAGES_PER_TICKET));
          }
        }
      }
    } catch {
      // ignore corrupted disk snapshot
    }
  }

  private schedulePersist() {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flushToDisk();
    }, 300);
    this.persistTimer.unref();
  }

  private async flushToDisk() {
    if (this.writing) {
      this.pendingWrite = true;
      return;
    }
    this.writing = true;
    try {
      const ticketsArr = Array.from(this.tickets.values())
        .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1))
        .slice(0, MAX_SUPPORT_TICKETS);
      const messagesObj: Record<string, SupportMessageRecord[]> = {};
      for (const t of ticketsArr) {
        const list = this.messagesByTicket.get(t.id);
        if (list && list.length > 0) {
          messagesObj[t.id] = list.slice(-MAX_SUPPORT_MESSAGES_PER_TICKET);
        }
      }
      const tmpPath = `${SUPPORT_STORE_PATH}.tmp`;
      await fs.promises.writeFile(
        tmpPath,
        JSON.stringify({ tickets: ticketsArr, messages: messagesObj }),
        'utf8'
      );
      await fs.promises.rename(tmpPath, SUPPORT_STORE_PATH);
    } catch {
      // non-fatal
    } finally {
      this.writing = false;
      if (this.pendingWrite) {
        this.pendingWrite = false;
        void this.flushToDisk();
      }
    }
  }

  private enforceCaps() {
    if (this.tickets.size <= MAX_SUPPORT_TICKETS) return;
    const sorted = Array.from(this.tickets.values()).sort((a, b) =>
      a.updatedAt > b.updatedAt ? 1 : -1
    );
    const excess = this.tickets.size - MAX_SUPPORT_TICKETS;
    for (let i = 0; i < excess; i += 1) {
      const oldest = sorted[i];
      if (!oldest) break;
      this.tickets.delete(oldest.id);
      this.messagesByTicket.delete(oldest.id);
    }
  }

  listTickets(actor: AuthenticatedActor, max = 80, adminScope = false): SupportTicketRecord[] {
    const cap = Math.min(100, Math.max(1, max));
    const useAdminScope = adminScope && actor.role === 'admin';
    const list: SupportTicketRecord[] = [];
    for (const t of this.tickets.values()) {
      if (useAdminScope || t.userId === actor.uid) {
        list.push(t);
      }
    }
    list.sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
    return list.slice(0, cap);
  }

  getTicket(ticketId: string): SupportTicketRecord | null {
    return this.tickets.get(ticketId) || null;
  }

  createTicket(
    actor: AuthenticatedActor,
    input: {
      id?: string;
      initialMessageId?: string;
      userName?: string;
      userPhone?: string;
      category?: string;
      subject: string;
      message: string;
      orderId?: string | null;
      orderNumber?: number | null;
    }
  ):
    | { ok: true; ticket: SupportTicketRecord; message: SupportMessageRecord; created: boolean }
    | { ok: false; status: number; message: string } {
    const id = sanitizeSafeId(input.id, 'tkt');
    const existing = this.tickets.get(id);
    if (existing) {
      if (existing.userId !== actor.uid) {
        return { ok: false, status: 409, message: 'معرف الشكوى مستخدم بالفعل — أعد المحاولة' };
      }
      const msgs = this.messagesByTicket.get(id) || [];
      return {
        ok: true,
        ticket: existing,
        message: msgs[0] || {
          id: sanitizeSafeId(input.initialMessageId, 'msg'),
          ticketId: id,
          userId: existing.userId,
          senderRole: 'customer',
          senderId: existing.userId,
          senderName: existing.userName,
          body: existing.lastMessage,
          createdAt: existing.createdAt,
        },
        created: false,
      };
    }

    const now = new Date().toISOString();
    const category: SupportCategory = VALID_SUPPORT_CATEGORIES.includes(input.category as SupportCategory)
      ? (input.category as SupportCategory)
      : 'other';
    const userName = sanitizeText(input.userName, 80) || actor.name || 'عميل الدولي';
    const userPhone = sanitizeText(input.userPhone, 20) || actor.phone || '';
    const subject = sanitizeText(input.subject, 140) || 'شكوى أو استفسار';
    const body = sanitizeText(input.message, 1200);
    const msgId = sanitizeSafeId(input.initialMessageId, 'msg');
    const orderId = input.orderId ? sanitizeSafeId(input.orderId, 'ord') : null;
    const orderNumber =
      typeof input.orderNumber === 'number' && Number.isFinite(input.orderNumber) && input.orderNumber >= 1
        ? Math.floor(input.orderNumber)
        : null;

    const ticket: SupportTicketRecord = {
      id,
      userId: actor.uid,
      userName,
      userPhone,
      category,
      subject,
      orderId,
      orderNumber,
      status: 'open',
      lastMessage: body.slice(0, 600),
      lastSender: 'customer',
      customerUnreadCount: 0,
      adminUnreadCount: 1,
      createdAt: now,
      updatedAt: now,
    };

    const message: SupportMessageRecord = {
      id: msgId,
      ticketId: id,
      userId: actor.uid,
      senderRole: 'customer',
      senderId: actor.uid,
      senderName: userName,
      body,
      createdAt: now,
    };

    this.tickets.set(id, ticket);
    this.messagesByTicket.set(id, [message]);
    this.enforceCaps();
    this.schedulePersist();
    return { ok: true, ticket, message, created: true };
  }

  getMessages(ticketId: string, max = 100): SupportMessageRecord[] {
    const list = this.messagesByTicket.get(ticketId) || [];
    const cap = Math.min(120, Math.max(1, max));
    return list.slice(-cap);
  }

  addMessage(
    actor: AuthenticatedActor,
    ticketId: string,
    input: { id?: string; body: string; senderName?: string; adminScope?: boolean }
  ): { ok: true; ticket: SupportTicketRecord; message: SupportMessageRecord; created: boolean } | { ok: false; status: number; message: string } {
    const ticket = this.tickets.get(ticketId);
    if (!ticket) {
      return { ok: false, status: 404, message: 'الشكوى غير موجودة' };
    }
    const useAdminScope = Boolean(input.adminScope) && actor.role === 'admin';
    if (!useAdminScope && ticket.userId !== actor.uid) {
      return { ok: false, status: 403, message: 'غير مصرح بالوصول لهذه المحادثة' };
    }
    if (!useAdminScope && ticket.status === 'closed') {
      return { ok: false, status: 400, message: 'تم إغلاق هذه الشكوى — يمكنك فتح شكوى جديدة' };
    }

    const body = sanitizeText(input.body, 1200);
    if (!body) {
      return { ok: false, status: 400, message: 'اكتب رسالتك أولاً' };
    }

    const msgId = sanitizeSafeId(input.id, 'msg');
    const list = this.messagesByTicket.get(ticketId) || [];
    const dup = list.find((m) => m.id === msgId);
    if (dup) {
      return { ok: true, ticket, message: dup, created: false };
    }

    const now = new Date().toISOString();
    const senderRole: 'customer' | 'admin' = useAdminScope ? 'admin' : 'customer';
    const senderName =
      senderRole === 'admin'
        ? sanitizeText(input.senderName, 80) || 'خدمة عملاء الدولي'
        : sanitizeText(input.senderName, 80) || ticket.userName || actor.name;

    const msg: SupportMessageRecord = {
      id: msgId,
      ticketId,
      userId: ticket.userId,
      senderRole,
      senderId: actor.uid,
      senderName,
      body,
      createdAt: now,
    };

    list.push(msg);
    if (list.length > MAX_SUPPORT_MESSAGES_PER_TICKET) {
      list.splice(0, list.length - MAX_SUPPORT_MESSAGES_PER_TICKET);
    }
    this.messagesByTicket.set(ticketId, list);

    ticket.lastMessage = body.slice(0, 600);
    ticket.lastSender = senderRole;
    ticket.updatedAt = now;
    if (senderRole === 'admin') {
      ticket.customerUnreadCount = Math.min(1000, ticket.customerUnreadCount + 1);
      ticket.adminUnreadCount = 0;
      if (ticket.status === 'open') ticket.status = 'in_progress';
    } else {
      ticket.adminUnreadCount = Math.min(1000, ticket.adminUnreadCount + 1);
      ticket.customerUnreadCount = 0;
      if (ticket.status === 'resolved') ticket.status = 'open';
    }

    this.schedulePersist();
    return { ok: true, ticket, message: msg, created: true };
  }

  updateTicket(
    actor: AuthenticatedActor,
    ticketId: string,
    patch: { status?: string; markRead?: boolean; adminScope?: boolean }
  ): { ok: true; ticket: SupportTicketRecord } | { ok: false; status: number; message: string } {
    const ticket = this.tickets.get(ticketId);
    if (!ticket) return { ok: false, status: 404, message: 'الشكوى غير موجودة' };
    const useAdminScope = Boolean(patch.adminScope) && actor.role === 'admin';
    if (!useAdminScope && ticket.userId !== actor.uid) {
      return { ok: false, status: 403, message: 'غير مصرح' };
    }

    let changed = false;
    if (useAdminScope && patch.status && VALID_SUPPORT_STATUSES.includes(patch.status as SupportTicketStatus)) {
      ticket.status = patch.status as SupportTicketStatus;
      changed = true;
    }
    if (patch.markRead) {
      if (useAdminScope && ticket.adminUnreadCount !== 0) {
        ticket.adminUnreadCount = 0;
        changed = true;
      } else if (!useAdminScope && ticket.customerUnreadCount !== 0) {
        ticket.customerUnreadCount = 0;
        changed = true;
      }
    }
    if (changed) {
      ticket.updatedAt = new Date().toISOString();
      this.schedulePersist();
    }
    return { ok: true, ticket };
  }
}

const supportStore = new SupportStore();

/* Native RFC-6455 WebSocket Hub (zero external npm dependencies) */
interface WsClient {
  id: string;
  ip: string;
  socket: Duplex;
  actor: AuthenticatedActor | null;
  adminScope: boolean;
  buffer: Buffer;
  isAlive: boolean;
  closed: boolean;
}

class SupportWsHub {
  private clients = new Set<WsClient>();
  private connectionsByIp = new Map<string, number>();

  encodeFrame(opcode: number, payload: Buffer): Buffer {
    const len = payload.length;
    if (len < 126) {
      const header = Buffer.allocUnsafe(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
      return Buffer.concat([header, payload]);
    }
    if (len < 65536) {
      const header = Buffer.allocUnsafe(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
      return Buffer.concat([header, payload]);
    }
    const header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
    return Buffer.concat([header, payload]);
  }

  sendJson(client: WsClient, data: unknown): void {
    if (client.closed || client.socket.destroyed) return;
    try {
      const buf = Buffer.from(JSON.stringify(data), 'utf8');
      client.socket.write(this.encodeFrame(0x1, buf));
    } catch {
      this.cleanupClient(client);
    }
  }

  broadcastTicketEvent(
    userId: string,
    event:
      | { type: 'ticket:created'; ticket: SupportTicketRecord }
      | { type: 'ticket:updated'; ticket: SupportTicketRecord }
      | { type: 'message:created'; ticket: SupportTicketRecord; message: SupportMessageRecord }
  ): void {
    const encoded = this.encodeFrame(0x1, Buffer.from(JSON.stringify(event), 'utf8'));
    for (const client of this.clients) {
      if (client.closed || !client.actor || client.socket.destroyed) continue;
      const isAuthorizedAdmin = client.adminScope && client.actor.role === 'admin';
      if (isAuthorizedAdmin || client.actor.uid === userId) {
        try {
          client.socket.write(encoded);
        } catch {
          this.cleanupClient(client);
        }
      }
    }
  }

  cleanupClient(client: WsClient): void {
    if (client.closed) return;
    client.closed = true;
    this.clients.delete(client);
    const count = this.connectionsByIp.get(client.ip) || 0;
    if (count <= 1) this.connectionsByIp.delete(client.ip);
    else this.connectionsByIp.set(client.ip, count - 1);
    try {
      if (!client.socket.destroyed) client.socket.destroy();
    } catch {
      // ignore
    }
  }

  heartbeat(): void {
    const pingFrame = this.encodeFrame(0x9, Buffer.alloc(0));
    for (const client of this.clients) {
      if (client.closed || client.socket.destroyed) {
        this.cleanupClient(client);
        continue;
      }
      if (!client.isAlive) {
        this.cleanupClient(client);
        continue;
      }
      client.isAlive = false;
      try {
        client.socket.write(pingFrame);
      } catch {
        this.cleanupClient(client);
      }
    }
  }

  handleUpgrade(
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    resolveActorFromCookie: (req: IncomingMessage) => AuthenticatedActor | null,
    resolveActorFromToken: (token: string) => Promise<AuthenticatedActor | null>
  ): void {
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
        : undefined) ||
      req.socket.remoteAddress ||
      'unknown';

    const curCount = this.connectionsByIp.get(ip) || 0;
    if (curCount >= MAX_WS_PER_IP) {
      socket.write('HTTP/1.1 429 Too Many Connections\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const host =
      (typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'] : undefined) ||
      req.headers.host;
    if (origin && !isAllowedOrigin(origin, host)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const key = req.headers['sec-websocket-key'];
    if (typeof key !== 'string' || !key) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');

    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${acceptKey}`,
        '',
        '',
      ].join('\r\n')
    );

    const cookieActor = resolveActorFromCookie(req);
    const client: WsClient = {
      id: crypto.randomBytes(6).toString('hex'),
      ip,
      socket,
      actor: cookieActor,
      adminScope: false,
      buffer: head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0),
      isAlive: true,
      closed: false,
    };

    this.clients.add(client);
    this.connectionsByIp.set(ip, curCount + 1);

    if (cookieActor) {
      this.sendJson(client, { type: 'ready', role: cookieActor.role, uid: cookieActor.uid });
    }

    const processBuffer = () => {
      while (!client.closed && client.buffer.length >= 2) {
        const b0 = client.buffer[0];
        const b1 = client.buffer[1];
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (client.buffer.length < 4) return;
          payloadLen = client.buffer.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (client.buffer.length < 10) return;
          const bigLen = client.buffer.readBigUInt64BE(2);
          if (bigLen > BigInt(16384)) {
            this.cleanupClient(client);
            return;
          }
          payloadLen = Number(bigLen);
          offset = 10;
        }

        if (payloadLen > 16384) {
          this.cleanupClient(client);
          return;
        }

        const totalLen = offset + (masked ? 4 : 0) + payloadLen;
        if (client.buffer.length < totalLen) return;

        let payload = client.buffer.subarray(offset + (masked ? 4 : 0), totalLen);
        if (masked) {
          const maskKey = client.buffer.subarray(offset, offset + 4);
          const unmasked = Buffer.allocUnsafe(payloadLen);
          for (let i = 0; i < payloadLen; i += 1) {
            unmasked[i] = payload[i] ^ maskKey[i % 4];
          }
          payload = unmasked;
        }

        client.buffer = client.buffer.subarray(totalLen);
        client.isAlive = true;

        if (opcode === 0x8) {
          try {
            socket.write(this.encodeFrame(0x8, Buffer.alloc(0)));
          } catch {
            // ignore
          }
          this.cleanupClient(client);
          return;
        }
        if (opcode === 0x9) {
          try {
            socket.write(this.encodeFrame(0xA, payload));
          } catch {
            this.cleanupClient(client);
          }
          continue;
        }
        if (opcode === 0xA) {
          continue;
        }
        if (opcode === 0x1) {
          try {
            const msg = JSON.parse(payload.toString('utf8')) as { type?: string; token?: string; scope?: string };
            if (msg.type === 'ping') {
              this.sendJson(client, { type: 'pong' });
            } else if (msg.type === 'auth' && typeof msg.token === 'string') {
              const requestedAdminScope = msg.scope === 'admin';
              void resolveActorFromToken(msg.token).then((resolved) => {
                if (client.closed) return;
                if (resolved) {
                  client.actor = resolved;
                  client.adminScope = requestedAdminScope && resolved.role === 'admin';
                  this.sendJson(client, {
                    type: 'ready',
                    role: client.adminScope ? 'admin' : 'customer',
                    uid: resolved.uid,
                  });
                } else {
                  this.sendJson(client, { type: 'auth_error' });
                }
              });
            }
          } catch {
            // ignore malformed JSON frames
          }
        }
      }
    };

    socket.on('data', (chunk: Buffer) => {
      if (client.closed) return;
      if (client.buffer.length + chunk.length > 32768) {
        this.cleanupClient(client);
        return;
      }
      client.buffer = Buffer.concat([client.buffer, chunk]);
      processBuffer();
    });
    socket.on('close', () => this.cleanupClient(client));
    socket.on('error', () => this.cleanupClient(client));

    if (client.buffer.length > 0) processBuffer();
  }
}

const supportWsHub = new SupportWsHub();

/* -------------------------------------------------------------------------- */
/* Real-Time Order Dispatch Engine + Staff Auth + /ws/dispatch WebSocket Hub  */
/* -------------------------------------------------------------------------- */

type StaffPortalRole = 'courier' | 'restaurant' | 'admin';

interface DispatchStaffAccount {
  id: string;
  role: StaffPortalRole;
  login_name: string;
  password_hash: string;
  account_id: string | null;
  must_change_password: boolean;
  is_active: boolean;
}

interface DispatchCourier {
  id: string;
  name: string;
  phone: string;
  photo_url: string;
  vehicle: string;
  rating: number;
  is_available: boolean;
  is_active: boolean;
  lat: number;
  lng: number;
  earnings_today: number;
  orders_today: number;
}

interface DispatchOrderItem {
  product_id?: string;
  name: string;
  price: number;
  quantity: number;
  image_url?: string;
}

interface DispatchHistoryEntry {
  courier_id: string;
  courier_name: string;
  status: 'offered' | 'timeout' | 'rejected' | 'accepted';
  at: string;
  distance_km?: number;
}

interface DispatchOrder {
  id: string;
  order_number: number;
  user_id: string;
  user_phone: string;
  user_name: string;
  order_type: string;
  vendor_type: string | null;
  vendor_id: string | null;
  vendor_name: string;
  items: DispatchOrderItem[];
  subtotal: number;
  delivery_fee: number;
  discount: number;
  total: number;
  promo_code: string | null;
  payment_method: string;
  status: string;
  package_details: Record<string, unknown> | null;
  address_text: string;
  address_lat: number | null;
  address_lng: number | null;
  pickup_lat: number | null;
  pickup_lng: number | null;
  receiver_name: string | null;
  receiver_phone: string | null;
  is_urgent: boolean;
  notes: string | null;
  courier_id: string | null;
  courier_name: string | null;
  offered_courier_id: string | null;
  offered_courier_name: string | null;
  offered_at: string | null;
  offer_distance_km: number | null;
  rejected_by: string[];
  dispatch_attempts: number;
  dispatch_history: DispatchHistoryEntry[];
  eta_minutes: number;
  pickup_photo_url: string | null;
  pickup_photo_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
  _stats_counted?: boolean;
}

interface VerifiedStaffToken {
  valid: boolean;
  role?: StaffPortalRole;
  login?: string;
  accountId?: string | null;
}

function hashStaffPassServer(accId: string, raw: string): string {
  return crypto.createHash('sha256').update(`${STAFF_HASH_SALT}:${accId}:${raw}`).digest('hex');
}

function signStaffToken(payload: {
  role: StaffPortalRole;
  login: string;
  accountId: string | null;
}): string {
  const now = Date.now();
  const body = {
    role: payload.role,
    login: payload.login,
    accountId: payload.accountId,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const bodyB64 = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(bodyB64).digest('base64url');
  return `s1.${bodyB64}.${sig}`;
}

function verifyStaffToken(token: string): VerifiedStaffToken {
  if (!token || typeof token !== 'string') return { valid: false };
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 's1') return { valid: false };
  const [, bodyB64, sig] = parts;
  if (!bodyB64 || !sig) return { valid: false };
  const expectedSig = crypto.createHmac('sha256', SIGNING_SECRET).update(bodyB64).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { valid: false };
  try {
    const parsed = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8')) as {
      role?: StaffPortalRole;
      login?: string;
      accountId?: string | null;
      exp?: number;
    };
    if (!parsed.exp || parsed.exp < Date.now() || !parsed.role || !parsed.login) {
      return { valid: false };
    }
    if (!['courier', 'restaurant', 'admin'].includes(parsed.role)) return { valid: false };
    return {
      valid: true,
      role: parsed.role,
      login: parsed.login,
      accountId: parsed.accountId ?? null,
    };
  } catch {
    return { valid: false };
  }
}

function haversineKmServer(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isSafeMediaServer(raw: string): boolean {
  if (!raw || raw.length > 400_000) return false;
  if (raw.startsWith('https://') || /^\/[a-zA-Z0-9_./-]+$/.test(raw)) return true;
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(raw);
}

const DEFAULT_DISPATCH_COURIERS: DispatchCourier[] = [
  {
    id: 'cour-1',
    name: 'أحمد محمد',
    phone: '01000000001',
    photo_url: '/logo.jpeg',
    vehicle: 'موتوسيكل',
    rating: 4.9,
    is_available: true,
    is_active: true,
    lat: 30.7895,
    lng: 31.0015,
    earnings_today: 200,
    orders_today: 8,
  },
  {
    id: 'cour-2',
    name: 'محمود سعيد',
    phone: '01000000002',
    photo_url: '/logo.jpeg',
    vehicle: 'موتوسيكل',
    rating: 4.7,
    is_available: true,
    is_active: true,
    lat: 30.7925,
    lng: 30.995,
    earnings_today: 150,
    orders_today: 6,
  },
  {
    id: 'cour-3',
    name: 'كريم عادل',
    phone: '01000000003',
    photo_url: '/logo.jpeg',
    vehicle: 'دراجة',
    rating: 4.8,
    is_available: false,
    is_active: true,
    lat: 30.783,
    lng: 31.01,
    earnings_today: 90,
    orders_today: 4,
  },
];

const DEFAULT_DISPATCH_STAFF: DispatchStaffAccount[] = [
  {
    id: 'staff-admin',
    role: 'admin',
    login_name: 'admin@aldawly.com',
    password_hash: '9b704671202e1dc73e4ca2d0b5b548c3e49b53ae4f91884d765d4121b1feca2d',
    account_id: null,
    must_change_password: false,
    is_active: true,
  },
  {
    id: 'staff-courier-1',
    role: 'courier',
    login_name: '01000000001',
    password_hash: '3f2c4c8dbde49ec71cb27d3934c1f0fa70cb95f98bc6fb14f95e21122f1e006d',
    account_id: 'cour-1',
    must_change_password: false,
    is_active: true,
  },
  {
    id: 'staff-courier-2',
    role: 'courier',
    login_name: '01000000002',
    password_hash: 'da5cc0d8efcf00e0e348b85f5f064025af94bdc33277493f7b861e9f70a93034',
    account_id: 'cour-2',
    must_change_password: false,
    is_active: true,
  },
  {
    id: 'staff-courier-3',
    role: 'courier',
    login_name: '01000000003',
    password_hash: '66487e0cd3c02805269b6dc5ce27b97d00414ddb7882286386d43f236e9b0406',
    account_id: 'cour-3',
    must_change_password: false,
    is_active: true,
  },
  {
    id: 'staff-rest-1',
    role: 'restaurant',
    login_name: 'burger@aldawly.com',
    password_hash: '6bc96391522fea82c8c2c697e676dd056743729c9352bd1eba22ab8fe2400e4c',
    account_id: 'rest-1',
    must_change_password: false,
    is_active: true,
  },
];

type DispatchEvent =
  | { type: 'order:created'; order: DispatchOrder; serverNowMs: number }
  | { type: 'order:updated'; order: DispatchOrder; serverNowMs: number }
  | { type: 'order:deleted'; orderId: string; userId: string; vendorId: string | null; courierId: string | null }
  | { type: 'offer:new'; courierId: string; offer: DispatchOrder & { offer_expires_at: string }; serverNowMs: number }
  | { type: 'offer:cleared'; courierId: string; orderId: string; serverNowMs: number }
  | { type: 'courier:updated'; courier: DispatchCourier; serverNowMs: number };

class DispatchStore {
  private orders = new Map<string, DispatchOrder>();
  private couriers = new Map<string, DispatchCourier>();
  private staffAccounts: DispatchStaffAccount[] = DEFAULT_DISPATCH_STAFF.map((s) => ({ ...s }));
  private orderCounter = 1050;
  private persistTimer: NodeJS.Timeout | null = null;
  private writing = false;
  private pendingWrite = false;

  constructor() {
    for (const c of DEFAULT_DISPATCH_COURIERS) {
      this.couriers.set(c.id, { ...c });
    }
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (!fs.existsSync(DISPATCH_STORE_PATH)) return;
      const raw = fs.readFileSync(DISPATCH_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as {
        orderCounter?: number;
        orders?: DispatchOrder[];
        couriers?: DispatchCourier[];
        staffAccounts?: DispatchStaffAccount[];
      };
      if (typeof parsed.orderCounter === 'number' && parsed.orderCounter >= 1000) {
        this.orderCounter = parsed.orderCounter;
      }
      if (Array.isArray(parsed.couriers) && parsed.couriers.length > 0) {
        for (const c of parsed.couriers) {
          if (c && typeof c.id === 'string') {
            this.couriers.set(c.id, c);
          }
        }
      }
      if (Array.isArray(parsed.staffAccounts) && parsed.staffAccounts.length > 0) {
        const byKey = new Map<string, DispatchStaffAccount>();
        for (const s of this.staffAccounts) byKey.set(`${s.role}:${s.login_name.toLowerCase()}`, s);
        for (const s of parsed.staffAccounts) {
          if (s && typeof s.login_name === 'string' && typeof s.role === 'string') {
            byKey.set(`${s.role}:${s.login_name.toLowerCase()}`, s);
          }
        }
        this.staffAccounts = Array.from(byKey.values());
      }
      if (Array.isArray(parsed.orders)) {
        for (const o of parsed.orders.slice(-MAX_DISPATCH_ORDERS)) {
          if (o && typeof o.id === 'string' && typeof o.user_id === 'string') {
            this.orders.set(o.id, o);
          }
        }
      }
    } catch {
      // ignore corrupted disk snapshot
    }
  }

  private schedulePersist() {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flushToDisk();
    }, 250);
    this.persistTimer.unref();
  }

  private async flushToDisk() {
    if (this.writing) {
      this.pendingWrite = true;
      return;
    }
    this.writing = true;
    try {
      const payload = JSON.stringify({
        orderCounter: this.orderCounter,
        orders: Array.from(this.orders.values()).slice(-MAX_DISPATCH_ORDERS),
        couriers: Array.from(this.couriers.values()),
        staffAccounts: this.staffAccounts,
      });
      await fs.promises.writeFile(DISPATCH_STORE_PATH, payload, 'utf8');
    } catch {
      // ignore transient write errors
    } finally {
      this.writing = false;
      if (this.pendingWrite) {
        this.pendingWrite = false;
        void this.flushToDisk();
      }
    }
  }

  private findStaff(role: StaffPortalRole, login: string): DispatchStaffAccount | undefined {
    const clean = login.trim().toLowerCase();
    const digits = login.replace(/\D/g, '');
    return this.staffAccounts.find(
      (s) =>
        s.role === role &&
        (s.login_name.trim().toLowerCase() === clean ||
          (role === 'courier' && digits.length >= 9 && s.login_name.replace(/\D/g, '') === digits))
    );
  }

  loginStaff(
    role: StaffPortalRole,
    login: string,
    password: string
  ): { ok: true; token: string; accountId: string | null; loginName: string; mustChangePassword: boolean; courier: DispatchCourier | null } | { ok: false; message: string } {
    const acc = this.findStaff(role, login);
    if (!acc) return { ok: false, message: 'بيانات الدخول غير صحيحة' };
    if (acc.password_hash !== hashStaffPassServer(acc.id, password)) {
      return { ok: false, message: 'بيانات الدخول غير صحيحة' };
    }
    if (!acc.is_active) return { ok: false, message: 'الحساب موقوف — تواصل مع الإدارة' };
    const token = signStaffToken({ role: acc.role, login: acc.login_name, accountId: acc.account_id });
    const courier = acc.role === 'courier' && acc.account_id ? this.couriers.get(acc.account_id) || null : null;
    return {
      ok: true,
      token,
      accountId: acc.account_id,
      loginName: acc.login_name,
      mustChangePassword: acc.must_change_password,
      courier,
    };
  }

  exchangeExternalStaff(
    role: StaffPortalRole,
    login: string,
    hintAccountId?: string | null
  ): { ok: true; token: string; accountId: string | null; loginName: string; courier: DispatchCourier | null } | { ok: false; message: string } {
    if (role === 'admin') {
      if (login.trim().toLowerCase() !== ADMIN_EMAIL) {
        return { ok: false, message: 'غير مصرح بالإدارة' };
      }
      return {
        ok: true,
        token: signStaffToken({ role: 'admin', login: ADMIN_EMAIL, accountId: null }),
        accountId: null,
        loginName: ADMIN_EMAIL,
        courier: null,
      };
    }
    let acc = this.findStaff(role, login);
    if (!acc && role === 'courier') {
      const digits = login.replace(/\D/g, '');
      const matchedCourier = Array.from(this.couriers.values()).find(
        (c) => (hintAccountId && c.id === hintAccountId) || (digits.length >= 9 && c.phone.replace(/\D/g, '') === digits)
      );
      if (matchedCourier && matchedCourier.is_active) {
        acc = {
          id: `staff-${crypto.randomBytes(4).toString('hex')}`,
          role: 'courier',
          login_name: matchedCourier.phone || login,
          password_hash: hashStaffPassServer(matchedCourier.id, crypto.randomBytes(12).toString('hex')),
          account_id: matchedCourier.id,
          must_change_password: false,
          is_active: true,
        };
        this.staffAccounts.push(acc);
        this.schedulePersist();
      }
    }
    if (!acc && role === 'restaurant' && hintAccountId) {
      acc = {
        id: `staff-${crypto.randomBytes(4).toString('hex')}`,
        role: 'restaurant',
        login_name: login.trim().toLowerCase(),
        password_hash: hashStaffPassServer(hintAccountId, crypto.randomBytes(12).toString('hex')),
        account_id: hintAccountId,
        must_change_password: false,
        is_active: true,
      };
      this.staffAccounts.push(acc);
      this.schedulePersist();
    }
    if (!acc || !acc.is_active) return { ok: false, message: 'الحساب غير مسجل أو موقوف' };
    const courier = acc.role === 'courier' && acc.account_id ? this.couriers.get(acc.account_id) || null : null;
    return {
      ok: true,
      token: signStaffToken({ role: acc.role, login: acc.login_name, accountId: acc.account_id }),
      accountId: acc.account_id,
      loginName: acc.login_name,
      courier,
    };
  }

  changeStaffPassword(role: StaffPortalRole, login: string, oldPass: string, newPass: string): boolean {
    const acc = this.findStaff(role, login);
    if (!acc || newPass.length < 6) return false;
    if (acc.password_hash !== hashStaffPassServer(acc.id, oldPass)) return false;
    acc.password_hash = hashStaffPassServer(acc.id, newPass);
    acc.must_change_password = false;
    this.schedulePersist();
    return true;
  }

  adminSetPassword(login: string, newPass: string): boolean {
    if (newPass.length < 6) return false;
    const clean = login.trim().toLowerCase();
    const digits = login.replace(/\D/g, '');
    const target = this.staffAccounts.find(
      (s) =>
        s.login_name.trim().toLowerCase() === clean ||
        (s.role === 'courier' && digits.length >= 9 && s.login_name.replace(/\D/g, '') === digits)
    );
    if (!target) return false;
    target.password_hash = hashStaffPassServer(target.id, newPass);
    target.must_change_password = false;
    this.schedulePersist();
    return true;
  }

  adminUpsertCourier(input: {
    id: string;
    name: string;
    phone: string;
    vehicle?: string;
    password?: string;
    is_active?: boolean;
    is_available?: boolean;
  }): { courier: DispatchCourier; events: DispatchEvent[] } {
    const id = sanitizeSafeId(input.id, 'cour');
    const existing = this.couriers.get(id);
    const courier: DispatchCourier = {
      id,
      name: sanitizeText(input.name, 80) || existing?.name || 'مندوب الدولي',
      phone: sanitizeText(input.phone, 20) || existing?.phone || '',
      photo_url: existing?.photo_url || '/logo.jpeg',
      vehicle: sanitizeText(input.vehicle, 40) || existing?.vehicle || 'موتوسيكل',
      rating: existing?.rating ?? 5,
      is_available: typeof input.is_available === 'boolean' ? input.is_available : existing?.is_available ?? false,
      is_active: typeof input.is_active === 'boolean' ? input.is_active : existing?.is_active ?? true,
      lat: existing?.lat ?? 30.7865,
      lng: existing?.lng ?? 30.9982,
      earnings_today: existing?.earnings_today ?? 0,
      orders_today: existing?.orders_today ?? 0,
    };
    this.couriers.set(id, courier);

    if (courier.phone) {
      let acc = this.staffAccounts.find((s) => s.role === 'courier' && s.account_id === id);
      if (!acc) {
        const staffId = `staff-${crypto.randomBytes(4).toString('hex')}`;
        acc = {
          id: staffId,
          role: 'courier',
          login_name: courier.phone,
          password_hash: hashStaffPassServer(staffId, input.password && input.password.length >= 6 ? input.password : '123456'),
          account_id: id,
          must_change_password: false,
          is_active: courier.is_active,
        };
        this.staffAccounts.push(acc);
      } else {
        acc.is_active = courier.is_active;
        if (input.password && input.password.length >= 6) {
          acc.password_hash = hashStaffPassServer(acc.id, input.password);
        }
      }
    }

    const events: DispatchEvent[] = [{ type: 'courier:updated', courier, serverNowMs: Date.now() }];
    events.push(...this.runAutoDispatch(Date.now()));
    this.schedulePersist();
    return { courier, events };
  }

  adminDeleteCourier(courierId: string): DispatchEvent[] {
    const c = this.couriers.get(courierId);
    if (c) {
      c.is_active = false;
      c.is_available = false;
      this.couriers.delete(courierId);
    }
    this.staffAccounts = this.staffAccounts.filter((s) => !(s.role === 'courier' && s.account_id === courierId));
    const events = this.runAutoDispatch(Date.now());
    this.schedulePersist();
    return events;
  }

  adminUpsertRestaurantStaff(input: { vendorId: string; email: string; password?: string; isActive?: boolean }) {
    const vendorId = sanitizeSafeId(input.vendorId, 'rest');
    const email = sanitizeText(input.email, 160).toLowerCase();
    if (!email) return;
    let acc = this.staffAccounts.find((s) => s.role === 'restaurant' && (s.account_id === vendorId || s.login_name.toLowerCase() === email));
    if (!acc) {
      const staffId = `staff-${crypto.randomBytes(4).toString('hex')}`;
      acc = {
        id: staffId,
        role: 'restaurant',
        login_name: email,
        password_hash: hashStaffPassServer(staffId, input.password && input.password.length >= 6 ? input.password : '123456'),
        account_id: vendorId,
        must_change_password: false,
        is_active: input.isActive ?? true,
      };
      this.staffAccounts.push(acc);
    } else {
      acc.login_name = email;
      acc.account_id = vendorId;
      if (typeof input.isActive === 'boolean') acc.is_active = input.isActive;
      if (input.password && input.password.length >= 6) {
        acc.password_hash = hashStaffPassServer(acc.id, input.password);
      }
    }
    this.schedulePersist();
  }

  createOrder(
    actor: AuthenticatedActor,
    raw: Record<string, unknown>
  ): { order: DispatchOrder; created: boolean; events: DispatchEvent[] } {
    const id = sanitizeSafeId(raw.id, 'ord');
    const existing = this.orders.get(id);
    if (existing && existing.user_id === actor.uid) {
      return { order: existing, created: false, events: [] };
    }
    const now = new Date().toISOString();
    const nowMs = Date.now();
    this.orderCounter = Math.max(this.orderCounter + 1, Number(raw.order_number || 0) || this.orderCounter + 1);
    const orderNumber =
      typeof raw.order_number === 'number' && Number.isFinite(raw.order_number) && raw.order_number >= 1
        ? Math.floor(raw.order_number)
        : this.orderCounter;

    const rawItems = Array.isArray(raw.items) ? raw.items.slice(0, 50) : [];
    const items: DispatchOrderItem[] = rawItems.map((it) => {
      const obj = (it || {}) as Record<string, unknown>;
      return {
        product_id: typeof obj.product_id === 'string' ? obj.product_id.slice(0, 128) : undefined,
        name: sanitizeText(obj.name, 140) || 'صنف',
        price: Math.max(0, Number(obj.price || 0)),
        quantity: Math.max(1, Math.round(Number(obj.quantity || 1))),
        image_url: typeof obj.image_url === 'string' && isSafeMediaServer(obj.image_url) ? obj.image_url : undefined,
      };
    });

    const pickupLat = typeof raw.pickup_lat === 'number' && Number.isFinite(raw.pickup_lat) ? raw.pickup_lat : null;
    const pickupLng = typeof raw.pickup_lng === 'number' && Number.isFinite(raw.pickup_lng) ? raw.pickup_lng : null;
    const addressLat = typeof raw.address_lat === 'number' && Number.isFinite(raw.address_lat) ? raw.address_lat : null;
    const addressLng = typeof raw.address_lng === 'number' && Number.isFinite(raw.address_lng) ? raw.address_lng : null;

    const order: DispatchOrder = {
      id,
      order_number: orderNumber,
      user_id: actor.uid,
      user_phone: sanitizeText(raw.user_phone, 20) || actor.phone || '',
      user_name: sanitizeText(raw.user_name, 80) || actor.name || 'عميل الدولي',
      order_type: sanitizeText(raw.order_type, 24) || 'food',
      vendor_type: typeof raw.vendor_type === 'string' ? raw.vendor_type.slice(0, 24) : null,
      vendor_id: typeof raw.vendor_id === 'string' ? raw.vendor_id.slice(0, 128) : null,
      vendor_name: sanitizeText(raw.vendor_name, 120) || 'الدولي',
      items,
      subtotal: Math.max(0, Number(raw.subtotal || 0)),
      delivery_fee: Math.max(0, Number(raw.delivery_fee || 0)),
      discount: Math.max(0, Number(raw.discount || 0)),
      total: Math.max(0, Number(raw.total || 0)),
      promo_code: typeof raw.promo_code === 'string' ? raw.promo_code.slice(0, 40) : null,
      payment_method: sanitizeText(raw.payment_method, 60) || 'كاش عند الاستلام',
      status: 'pending',
      package_details:
        raw.package_details && typeof raw.package_details === 'object'
          ? (raw.package_details as Record<string, unknown>)
          : null,
      address_text: sanitizeText(raw.address_text, 350) || 'طنطا',
      address_lat: addressLat,
      address_lng: addressLng,
      pickup_lat: pickupLat,
      pickup_lng: pickupLng,
      receiver_name: raw.receiver_name ? sanitizeText(raw.receiver_name, 80) : null,
      receiver_phone: raw.receiver_phone ? sanitizeText(raw.receiver_phone, 20) : null,
      is_urgent: Boolean(raw.is_urgent),
      notes: raw.notes ? sanitizeText(raw.notes, 400) : null,
      courier_id: null,
      courier_name: null,
      offered_courier_id: null,
      offered_courier_name: null,
      offered_at: null,
      offer_distance_km: null,
      rejected_by: [],
      dispatch_attempts: 0,
      dispatch_history: [],
      eta_minutes: Math.max(5, Math.min(300, Math.round(Number(raw.eta_minutes || 30)))),
      pickup_photo_url: null,
      pickup_photo_at: null,
      delivered_at: null,
      created_at: now,
      updated_at: now,
    };

    this.orders.set(id, order);
    if (this.orders.size > MAX_DISPATCH_ORDERS) {
      const oldest = this.orders.keys().next().value;
      if (oldest) this.orders.delete(oldest);
    }

    const dispatchEvents = this.runAutoDispatch(nowMs);
    const events: DispatchEvent[] = [
      { type: 'order:created', order: { ...order }, serverNowMs: nowMs },
      ...dispatchEvents,
    ];
    this.schedulePersist();
    return { order: { ...order }, created: true, events };
  }

  hasActiveOrder(courierId: string): boolean {
    for (const o of this.orders.values()) {
      if (
        o.courier_id === courierId &&
        !['delivered', 'rejected', 'cancelled'].includes(o.status)
      ) {
        return true;
      }
    }
    return false;
  }

  runAutoDispatch(nowMs = Date.now()): DispatchEvent[] {
    const events: DispatchEvent[] = [];
    const onlineCouriers = Array.from(this.couriers.values()).filter(
      (c) => c.is_active !== false && c.is_available === true && !this.hasActiveOrder(c.id)
    );
    const onlineMap = new Map(onlineCouriers.map((c) => [c.id, c]));

    let changedAny = false;
    for (const ord of this.orders.values()) {
      if (ord.courier_id != null) continue;
      if (!['pending', 'accepted', 'preparing'].includes(ord.status)) continue;

      let orderChanged = false;

      if (ord.offered_courier_id) {
        const offeredId = ord.offered_courier_id;
        const offeredAtMs = ord.offered_at ? Date.parse(ord.offered_at) : 0;
        const expired = !offeredAtMs || nowMs - offeredAtMs >= OFFER_TIMEOUT_MS;
        const wentOffline = !onlineMap.has(offeredId);

        if (expired || wentOffline) {
          if (!ord.rejected_by.includes(offeredId)) {
            ord.rejected_by.push(offeredId);
          }
          ord.dispatch_history.push({
            courier_id: offeredId,
            courier_name: ord.offered_courier_name || '',
            status: 'timeout',
            at: new Date(expired && offeredAtMs ? offeredAtMs + OFFER_TIMEOUT_MS : nowMs).toISOString(),
          });
          ord.offered_courier_id = null;
          ord.offered_courier_name = null;
          ord.offered_at = null;
          ord.offer_distance_km = null;
          ord.updated_at = new Date(nowMs).toISOString();
          events.push({ type: 'offer:cleared', courierId: offeredId, orderId: ord.id, serverNowMs: nowMs });
          orderChanged = true;
        }
      }

      if (ord.courier_id == null && ord.offered_courier_id == null && onlineCouriers.length > 0) {
        let candidates = onlineCouriers.filter((c) => !ord.rejected_by.includes(c.id));
        if (candidates.length === 0) {
          ord.rejected_by = [];
          candidates = [...onlineCouriers];
        }
        const pickupLat = ord.pickup_lat ?? ord.address_lat ?? 30.7865;
        const pickupLng = ord.pickup_lng ?? ord.address_lng ?? 30.9982;
        const sorted = candidates
          .map((c) => ({
            courier: c,
            dist: haversineKmServer(pickupLat, pickupLng, c.lat || 30.7865, c.lng || 30.9982),
          }))
          .sort((a, b) => a.dist - b.dist);

        const nearest = sorted[0];
        if (nearest) {
          const offeredAt = new Date(nowMs).toISOString();
          const distRounded = Number(nearest.dist.toFixed(2));
          ord.offered_courier_id = nearest.courier.id;
          ord.offered_courier_name = nearest.courier.name;
          ord.offered_at = offeredAt;
          ord.offer_distance_km = distRounded;
          ord.dispatch_attempts += 1;
          ord.dispatch_history.push({
            courier_id: nearest.courier.id,
            courier_name: nearest.courier.name,
            status: 'offered',
            at: offeredAt,
            distance_km: distRounded,
          });
          ord.updated_at = offeredAt;
          events.push({
            type: 'offer:new',
            courierId: nearest.courier.id,
            offer: {
              ...ord,
              offer_expires_at: new Date(nowMs + OFFER_TIMEOUT_MS).toISOString(),
            },
            serverNowMs: nowMs,
          });
          orderChanged = true;
        }
      }

      if (orderChanged) {
        changedAny = true;
        events.push({ type: 'order:updated', order: { ...ord }, serverNowMs: nowMs });
      }
    }

    if (changedAny) {
      this.schedulePersist();
    }
    return events;
  }

  getActiveOfferForCourier(courierId: string, nowMs = Date.now()): (DispatchOrder & { offer_expires_at: string }) | null {
    const c = this.couriers.get(courierId);
    if (!c || !c.is_available || c.is_active === false || this.hasActiveOrder(courierId)) return null;
    for (const ord of this.orders.values()) {
      if (
        ord.offered_courier_id === courierId &&
        ord.courier_id == null &&
        ord.offered_at &&
        nowMs - Date.parse(ord.offered_at) < OFFER_TIMEOUT_MS
      ) {
        return {
          ...ord,
          offer_expires_at: new Date(Date.parse(ord.offered_at) + OFFER_TIMEOUT_MS).toISOString(),
        };
      }
    }
    return null;
  }

  getCourierState(courierId: string) {
    const nowMs = Date.now();
    const courier = this.couriers.get(courierId) || null;
    const orders = Array.from(this.orders.values())
      .filter((o) => o.courier_id === courierId)
      .sort((a, b) => (b.created_at > a.created_at ? 1 : -1))
      .slice(0, 40);
    const offer = this.getActiveOfferForCourier(courierId, nowMs);
    return { courier, orders, offer, serverNowMs: nowMs };
  }

  courierToggleAvailability(courierId: string, forceValue?: boolean): { ok: boolean; courier: DispatchCourier | null; events: DispatchEvent[] } {
    const c = this.couriers.get(courierId);
    if (!c) return { ok: false, courier: null, events: [] };
    c.is_available = typeof forceValue === 'boolean' ? forceValue : !c.is_available;
    const nowMs = Date.now();
    const events: DispatchEvent[] = [{ type: 'courier:updated', courier: { ...c }, serverNowMs: nowMs }];
    events.push(...this.runAutoDispatch(nowMs));
    this.schedulePersist();
    return { ok: true, courier: { ...c }, events };
  }

  courierUpdateLocation(courierId: string, lat: number, lng: number): { ok: boolean; courier: DispatchCourier | null; events: DispatchEvent[] } {
    const c = this.couriers.get(courierId);
    if (!c || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return { ok: false, courier: null, events: [] };
    }
    c.lat = lat;
    c.lng = lng;
    this.schedulePersist();
    return {
      ok: true,
      courier: { ...c },
      events: [{ type: 'courier:updated', courier: { ...c }, serverNowMs: Date.now() }],
    };
  }

  courierRespondOffer(courierId: string, orderId: string, accept: boolean): { ok: boolean; order?: DispatchOrder; events: DispatchEvent[] } {
    const c = this.couriers.get(courierId);
    const ord = this.orders.get(orderId);
    if (!c || !ord || ord.offered_courier_id !== courierId || ord.courier_id != null) {
      return { ok: false, events: [] };
    }
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const events: DispatchEvent[] = [{ type: 'offer:cleared', courierId, orderId, serverNowMs: nowMs }];

    if (accept) {
      ord.courier_id = courierId;
      ord.courier_name = c.name;
      ord.status = 'accepted_for_delivery';
      ord.offered_courier_id = null;
      ord.offered_courier_name = null;
      ord.offered_at = null;
      ord.offer_distance_km = null;
      ord.updated_at = nowIso;
      ord.dispatch_history.push({
        courier_id: courierId,
        courier_name: c.name,
        status: 'accepted',
        at: nowIso,
      });
      events.push({ type: 'order:updated', order: { ...ord }, serverNowMs: nowMs });
    } else {
      if (!ord.rejected_by.includes(courierId)) ord.rejected_by.push(courierId);
      ord.offered_courier_id = null;
      ord.offered_courier_name = null;
      ord.offered_at = null;
      ord.offer_distance_km = null;
      ord.updated_at = nowIso;
      ord.dispatch_history.push({
        courier_id: courierId,
        courier_name: c.name,
        status: 'rejected',
        at: nowIso,
      });
      events.push({ type: 'order:updated', order: { ...ord }, serverNowMs: nowMs });
      events.push(...this.runAutoDispatch(nowMs));
    }

    this.schedulePersist();
    return { ok: true, order: { ...ord }, events };
  }

  updateOrderStatus(
    role: StaffPortalRole | 'customer',
    actorId: string,
    orderId: string,
    nextStatus: string,
    pickupPhotoUrl?: string | null
  ): { ok: true; order: DispatchOrder; events: DispatchEvent[] } | { ok: false; status: number; message: string } {
    const ord = this.orders.get(orderId);
    if (!ord) return { ok: false, status: 404, message: 'الطلب غير موجود' };

    const curStatus = ord.status;
    if (role === 'customer') {
      if (ord.user_id !== actorId) return { ok: false, status: 403, message: 'غير مصرح' };
      if (curStatus !== 'pending' || nextStatus !== 'cancelled') {
        return { ok: false, status: 400, message: 'لا يمكن إلغاء الطلب في هذه المرحلة' };
      }
    } else if (role === 'courier') {
      if (ord.courier_id !== actorId) return { ok: false, status: 403, message: 'غير مصرح' };
      const allowed: Record<string, string[]> = {
        accepted_for_delivery: ['on_the_way_to_vendor', 'picked_up'],
        accepted: ['on_the_way_to_vendor', 'picked_up'],
        preparing: ['on_the_way_to_vendor', 'picked_up'],
        on_the_way_to_vendor: ['picked_up'],
        picked_up: ['on_the_way_to_customer', 'courier_arrived', 'delivered'],
        on_the_way_to_customer: ['courier_arrived', 'delivered'],
        courier_arrived: ['delivered'],
      };
      if (!(allowed[curStatus] || []).includes(nextStatus)) {
        return { ok: false, status: 400, message: 'انتقال حالة غير صالح' };
      }
    } else if (role === 'restaurant') {
      if (ord.vendor_id !== actorId) return { ok: false, status: 403, message: 'غير مصرح' };
      if (!['pending', 'accepted', 'accepted_for_delivery', 'preparing'].includes(curStatus) || !['accepted', 'preparing', 'rejected'].includes(nextStatus)) {
        return { ok: false, status: 400, message: 'انتقال حالة غير صالح' };
      }
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const prevOfferedCourierId = ord.offered_courier_id;
    ord.status = nextStatus;
    ord.updated_at = nowIso;

    if (pickupPhotoUrl && isSafeMediaServer(pickupPhotoUrl)) {
      ord.pickup_photo_url = pickupPhotoUrl;
      ord.pickup_photo_at = nowIso;
    }

    const events: DispatchEvent[] = [];
    if (nextStatus === 'delivered') {
      ord.delivered_at = nowIso;
      if (!ord._stats_counted && ord.courier_id) {
        ord._stats_counted = true;
        const c = this.couriers.get(ord.courier_id);
        if (c) {
          c.orders_today += 1;
          c.earnings_today = Number((c.earnings_today + ord.delivery_fee).toFixed(2));
          events.push({ type: 'courier:updated', courier: { ...c }, serverNowMs: nowMs });
        }
      }
    }

    if (nextStatus === 'rejected' || nextStatus === 'cancelled') {
      ord.offered_courier_id = null;
      ord.offered_courier_name = null;
      ord.offered_at = null;
      ord.offer_distance_km = null;
      if (prevOfferedCourierId) {
        events.push({ type: 'offer:cleared', courierId: prevOfferedCourierId, orderId: ord.id, serverNowMs: nowMs });
      }
    }

    events.push({ type: 'order:updated', order: { ...ord }, serverNowMs: nowMs });
    this.schedulePersist();
    return { ok: true, order: { ...ord }, events };
  }

  adminDeleteOrder(orderId: string): DispatchEvent[] {
    const ord = this.orders.get(orderId);
    if (!ord) return [];
    this.orders.delete(orderId);
    const events: DispatchEvent[] = [
      {
        type: 'order:deleted',
        orderId: ord.id,
        userId: ord.user_id,
        vendorId: ord.vendor_id,
        courierId: ord.courier_id,
      },
    ];
    if (ord.offered_courier_id) {
      events.push({
        type: 'offer:cleared',
        courierId: ord.offered_courier_id,
        orderId: ord.id,
        serverNowMs: Date.now(),
      });
    }
    this.schedulePersist();
    return events;
  }

  getOrdersForCustomer(uid: string): DispatchOrder[] {
    return Array.from(this.orders.values())
      .filter((o) => o.user_id === uid)
      .sort((a, b) => (b.created_at > a.created_at ? 1 : -1))
      .slice(0, 60);
  }

  getOrderForCustomer(uid: string, orderId: string): { order: DispatchOrder; courier: DispatchCourier | null } | null {
    const ord = this.orders.get(orderId);
    if (!ord || ord.user_id !== uid) return null;
    const courier = ord.courier_id ? this.couriers.get(ord.courier_id) || null : null;
    return { order: { ...ord }, courier: courier ? { ...courier, phone: courier.phone } : null };
  }

  getOrdersForRestaurant(vendorId: string): DispatchOrder[] {
    return Array.from(this.orders.values())
      .filter((o) => o.vendor_id === vendorId)
      .sort((a, b) => (b.created_at > a.created_at ? 1 : -1))
      .slice(0, 60);
  }

  getAdminState() {
    return {
      orders: Array.from(this.orders.values())
        .sort((a, b) => (b.created_at > a.created_at ? 1 : -1))
        .slice(0, 120),
      couriers: Array.from(this.couriers.values()),
      serverNowMs: Date.now(),
    };
  }

  hasActiveOrderWithCourier(customerUid: string, courierId: string): boolean {
    for (const o of this.orders.values()) {
      if (
        o.user_id === customerUid &&
        o.courier_id === courierId &&
        !['delivered', 'rejected', 'cancelled'].includes(o.status)
      ) {
        return true;
      }
    }
    return false;
  }
}

const dispatchStore = new DispatchStore();

interface DispatchWsClient {
  id: string;
  ip: string;
  socket: Duplex;
  role: 'customer' | StaffPortalRole | null;
  uid: string | null;
  accountId: string | null;
  buffer: Buffer;
  isAlive: boolean;
  closed: boolean;
}

class DispatchWsHub {
  private clients = new Set<DispatchWsClient>();
  private connectionsByIp = new Map<string, number>();

  sendJson(client: DispatchWsClient, data: unknown): void {
    if (client.closed || client.socket.destroyed) return;
    try {
      const frame = supportWsHub.encodeFrame(0x1, Buffer.from(JSON.stringify(data), 'utf8'));
      client.socket.write(frame);
    } catch {
      this.cleanupClient(client);
    }
  }

  broadcastEvents(events: DispatchEvent[]): void {
    if (events.length === 0 || this.clients.size === 0) return;
    for (const evt of events) {
      let frame: Buffer | null = null;
      const getFrame = () => {
        if (!frame) {
          frame = supportWsHub.encodeFrame(0x1, Buffer.from(JSON.stringify(evt), 'utf8'));
        }
        return frame;
      };

      for (const client of this.clients) {
        if (client.closed || !client.role || client.socket.destroyed) continue;
        let shouldSend = false;

        if (evt.type === 'offer:new' || evt.type === 'offer:cleared') {
          shouldSend = client.role === 'courier' && client.accountId === evt.courierId;
        } else if (evt.type === 'courier:updated') {
          if (client.role === 'admin') shouldSend = true;
          else if (client.role === 'courier' && client.accountId === evt.courier.id) shouldSend = true;
          else if (
            client.role === 'customer' &&
            client.uid &&
            dispatchStore.hasActiveOrderWithCourier(client.uid, evt.courier.id)
          ) {
            shouldSend = true;
          }
        } else if (evt.type === 'order:deleted') {
          if (client.role === 'admin') shouldSend = true;
          else if (client.role === 'customer' && client.uid === evt.userId) shouldSend = true;
          else if (client.role === 'restaurant' && evt.vendorId && client.accountId === evt.vendorId) shouldSend = true;
          else if (client.role === 'courier' && evt.courierId && client.accountId === evt.courierId) shouldSend = true;
        } else {
          // order:created / order:updated
          const ord = evt.order;
          if (client.role === 'admin') shouldSend = true;
          else if (client.role === 'customer' && client.uid === ord.user_id) shouldSend = true;
          else if (client.role === 'restaurant' && ord.vendor_id && client.accountId === ord.vendor_id) shouldSend = true;
          else if (client.role === 'courier' && ord.courier_id && client.accountId === ord.courier_id) shouldSend = true;
        }

        if (shouldSend) {
          try {
            client.socket.write(getFrame());
          } catch {
            this.cleanupClient(client);
          }
        }
      }
    }
  }

  cleanupClient(client: DispatchWsClient): void {
    if (client.closed) return;
    client.closed = true;
    this.clients.delete(client);
    const count = this.connectionsByIp.get(client.ip) || 0;
    if (count <= 1) this.connectionsByIp.delete(client.ip);
    else this.connectionsByIp.set(client.ip, count - 1);
    try {
      if (!client.socket.destroyed) client.socket.destroy();
    } catch {
      // ignore
    }
  }

  heartbeat(): void {
    const pingFrame = supportWsHub.encodeFrame(0x9, Buffer.alloc(0));
    for (const client of this.clients) {
      if (client.closed || client.socket.destroyed || !client.isAlive) {
        this.cleanupClient(client);
        continue;
      }
      client.isAlive = false;
      try {
        client.socket.write(pingFrame);
      } catch {
        this.cleanupClient(client);
      }
    }
  }

  private pushInitialSync(client: DispatchWsClient): void {
    if (client.role === 'courier' && client.accountId) {
      this.sendJson(client, {
        type: 'courier:sync',
        ...dispatchStore.getCourierState(client.accountId),
      });
    } else if (client.role === 'restaurant' && client.accountId) {
      this.sendJson(client, {
        type: 'restaurant:sync',
        orders: dispatchStore.getOrdersForRestaurant(client.accountId),
        serverNowMs: Date.now(),
      });
    } else if (client.role === 'admin') {
      this.sendJson(client, {
        type: 'admin:sync',
        ...dispatchStore.getAdminState(),
      });
    } else if (client.role === 'customer' && client.uid) {
      this.sendJson(client, {
        type: 'customer:sync',
        orders: dispatchStore.getOrdersForCustomer(client.uid),
        serverNowMs: Date.now(),
      });
    }
  }

  handleUpgrade(
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    resolveCookieActor: (req: IncomingMessage) => AuthenticatedActor | null,
    resolveTokenActor: (token: string) => Promise<AuthenticatedActor | null>
  ): void {
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
        : undefined) ||
      req.socket.remoteAddress ||
      'unknown';

    if ((this.connectionsByIp.get(ip) || 0) >= MAX_WS_PER_IP) {
      socket.write('HTTP/1.1 429 Too Many Connections\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const host =
      (typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'] : undefined) ||
      req.headers.host;
    if (origin && !isAllowedOrigin(origin, host)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const key = req.headers['sec-websocket-key'];
    if (typeof key !== 'string' || !key) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');

    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${acceptKey}`,
        '',
        '',
      ].join('\r\n')
    );

    const cookieActor = resolveCookieActor(req);
    const client: DispatchWsClient = {
      id: crypto.randomBytes(6).toString('hex'),
      ip,
      socket,
      role: cookieActor ? 'customer' : null,
      uid: cookieActor ? cookieActor.uid : null,
      accountId: null,
      buffer: head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0),
      isAlive: true,
      closed: false,
    };

    this.clients.add(client);
    this.connectionsByIp.set(ip, (this.connectionsByIp.get(ip) || 0) + 1);

    if (client.role && client.uid) {
      this.sendJson(client, { type: 'ready', role: client.role, uid: client.uid, serverNowMs: Date.now() });
      this.pushInitialSync(client);
    }

    const processBuffer = () => {
      while (!client.closed && client.buffer.length >= 2) {
        const b1 = client.buffer[0];
        const b2 = client.buffer[1];
        const opcode = b1 & 0x0f;
        const masked = (b2 & 0x80) !== 0;
        let payloadLen = b2 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (client.buffer.length < 4) return;
          payloadLen = client.buffer.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (client.buffer.length < 10) return;
          payloadLen = Number(client.buffer.readBigUInt64BE(2));
          offset = 10;
        }

        if (payloadLen > 16384 || !masked) {
          this.cleanupClient(client);
          return;
        }

        const totalLen = offset + 4 + payloadLen;
        if (client.buffer.length < totalLen) return;

        const mask = client.buffer.subarray(offset, offset + 4);
        const rawPayload = Buffer.from(client.buffer.subarray(offset + 4, totalLen));
        client.buffer = client.buffer.subarray(totalLen);

        for (let i = 0; i < rawPayload.length; i += 1) {
          rawPayload[i] ^= mask[i & 3];
        }

        client.isAlive = true;

        if (opcode === 0x8) {
          this.cleanupClient(client);
          return;
        }
        if (opcode === 0x9) {
          try {
            client.socket.write(supportWsHub.encodeFrame(0xa, rawPayload));
          } catch {
            this.cleanupClient(client);
          }
          continue;
        }
        if (opcode === 0xa) continue;

        if (opcode === 0x1) {
          try {
            const msg = JSON.parse(rawPayload.toString('utf8')) as {
              type?: string;
              token?: string;
              scope?: string;
            };
            if (msg.type === 'ping') {
              this.sendJson(client, { type: 'pong', ts: Date.now() });
            } else if (msg.type === 'auth' && typeof msg.token === 'string') {
              const token = msg.token.trim();
              const scope = msg.scope;
              if (token.startsWith('s1.')) {
                const st = verifyStaffToken(token);
                if (st.valid && st.role) {
                  client.role = st.role;
                  client.uid = st.login || st.accountId || 'staff';
                  client.accountId = st.accountId ?? null;
                  this.sendJson(client, {
                    type: 'ready',
                    role: client.role,
                    uid: client.uid,
                    accountId: client.accountId,
                    serverNowMs: Date.now(),
                  });
                  this.pushInitialSync(client);
                } else {
                  this.sendJson(client, { type: 'auth_error' });
                }
              } else {
                void resolveTokenActor(token).then((actor) => {
                  if (client.closed) return;
                  if (actor) {
                    const useAdmin = scope === 'admin' && actor.role === 'admin';
                    client.role = useAdmin ? 'admin' : 'customer';
                    client.uid = actor.uid;
                    client.accountId = null;
                    this.sendJson(client, {
                      type: 'ready',
                      role: client.role,
                      uid: client.uid,
                      accountId: null,
                      serverNowMs: Date.now(),
                    });
                    this.pushInitialSync(client);
                  } else {
                    this.sendJson(client, { type: 'auth_error' });
                  }
                });
              }
            }
          } catch {
            // ignore malformed frames
          }
        }
      }
    };

    socket.on('data', (chunk: Buffer) => {
      if (client.closed) return;
      if (client.buffer.length + chunk.length > 32768) {
        this.cleanupClient(client);
        return;
      }
      client.buffer = Buffer.concat([client.buffer, chunk]);
      processBuffer();
    });
    socket.on('close', () => this.cleanupClient(client));
    socket.on('error', () => this.cleanupClient(client));

    if (client.buffer.length > 0) processBuffer();
  }
}

const dispatchWsHub = new DispatchWsHub();

async function createServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  const sweepTimer = setInterval(() => {
    pruneExpiredOtp();
    supportWsHub.heartbeat();
    dispatchWsHub.heartbeat();
  }, 30_000);
  sweepTimer.unref();

  const dispatchTickTimer = setInterval(() => {
    const events = dispatchStore.runAutoDispatch(Date.now());
    if (events.length > 0) {
      dispatchWsHub.broadcastEvents(events);
    }
  }, 1000);
  dispatchTickTimer.unref();

  app.use('/api', (req: Request, res: Response, next) => {
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
    if (origin && isAllowedOrigin(origin, host)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Requested-With');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    // Global high-load IP rate limiter
    const ip = req.ip || 'unknown';
    const now = Date.now();
    let bucket = apiRateWindow.get(ip);
    if (!bucket) {
      bucket = { readTs: [], writeTs: [] };
      apiRateWindow.set(ip, bucket);
    }
    const isRead = req.method === 'GET' || req.method === 'HEAD';
    if (isRead) {
      bucket.readTs = bucket.readTs.filter((ts) => now - ts < API_WINDOW_MS);
      if (bucket.readTs.length >= API_READ_MAX) {
        res.setHeader('Retry-After', '15');
        res.status(429).json({ ok: false, code: 'rate_limited', message: 'الطلبات كثيرة حالياً — انتظر ثواني وحاول تاني' });
        return;
      }
      bucket.readTs.push(now);
    } else {
      bucket.writeTs = bucket.writeTs.filter((ts) => now - ts < API_WINDOW_MS);
      if (bucket.writeTs.length >= API_WRITE_MAX) {
        res.setHeader('Retry-After', '15');
        res.status(429).json({ ok: false, code: 'rate_limited', message: 'طلبات كثيرة في وقت قصير — انتظر ثواني' });
        return;
      }
      bucket.writeTs.push(now);
    }

    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, ts: Date.now() });
  });

  app.get('/api/otp/status', (_req: Request, res: Response) => {
    res.json({
      whatsappConfigured: hasWhatsappGatewayConfigured(),
      smsConfigured: hasSmsGatewayConfigured(),
    });
  });

  app.post('/api/otp/send', async (req: Request, res: Response) => {
    pruneExpiredOtp();

    const rawPhone = (req.body as { phone?: unknown })?.phone;
    const rawChannel = (req.body as { channel?: unknown })?.channel;
    const rawPurpose = (req.body as { purpose?: unknown })?.purpose;

    const channel: OtpChannel = rawChannel === 'sms' ? 'sms' : 'whatsapp';
    const purpose: OtpPurpose = rawPurpose === 'courier' ? 'courier' : 'customer';

    const phone = normalizeEgyptPhone(rawPhone);
    if (!phone.valid) {
      res.status(400).json({
        ok: false,
        code: 'invalid_phone',
        message: 'اكتب رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01)',
      });
      return;
    }

    const clientIp = req.ip || 'unknown';
    const now = Date.now();
    const ipTimestamps = (ipSendWindow.get(clientIp) || []).filter((ts) => now - ts < IP_WINDOW_MS);
    if (ipTimestamps.length >= IP_MAX_SENDS) {
      res.status(429).json({
        ok: false,
        code: 'rate_limited',
        message: 'تم طلب أكواد كثيرة من هذا الجهاز — انتظر عدة دقائق وحاول تاني',
      });
      return;
    }

    const storeKey = `${purpose}:${phone.local11}`;
    const existing = otpStore.get(storeKey);
    if (existing && existing.nextResendAt > now) {
      const waitSec = Math.max(1, Math.ceil((existing.nextResendAt - now) / 1000));
      res.status(429).json({
        ok: false,
        code: 'cooldown',
        retryAfterSeconds: waitSec,
        message: `انتظر ${waitSec} ثانية قبل إعادة إرسال الكود`,
      });
      return;
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashOtp(phone.local11, purpose, salt, code);

    otpStore.set(storeKey, {
      hash,
      salt,
      channel,
      purpose,
      phone: phone.local11,
      e164: phone.e164,
      expiresAt: now + OTP_TTL_MS,
      nextResendAt: now + RESEND_COOLDOWN_MS,
      attempts: 0,
    });

    const configured =
      channel === 'whatsapp' ? hasWhatsappGatewayConfigured() : hasSmsGatewayConfigured();
    let simulated = false;

    try {
      if (channel === 'whatsapp') {
        await dispatchWhatsAppOtp(phone.e164, phone.local11, code, purpose);
      } else {
        await dispatchSmsOtp(phone.e164, phone.local11, code, purpose);
      }
    } catch (err) {
      if (!configured) {
        simulated = true;
        console.log('\n========================================');
        console.log(`[El Dawly OTP Simulator] Channel: ${channel.toUpperCase()} | Purpose: ${purpose}`);
        console.log(`Phone (01x): ${phone.local11} (${phone.e164})`);
        console.log(`VERIFICATION CODE: ${code}`);
        console.log('========================================\n');
      } else {
        otpStore.delete(storeKey);
        console.error('[El Dawly OTP] Delivery error:', err instanceof Error ? err.message : err);
        res.status(502).json({
          ok: false,
          code: 'delivery_failed',
          channel,
          message:
            channel === 'whatsapp'
              ? 'تعذر إرسال رسالة واتساب حالياً — تأكد من الرقم أو جرّب SMS'
              : 'تعذر إرسال رسالة SMS حالياً — تأكد من الرقم أو جرّب واتساب',
        });
        return;
      }
    }

    ipTimestamps.push(now);
    ipSendWindow.set(clientIp, ipTimestamps);
    res.json({
      ok: true,
      simulated,
      channel,
      phone: phone.local11,
      e164: phone.e164,
      cooldownSeconds: Math.round(RESEND_COOLDOWN_MS / 1000),
      message: simulated
        ? `وضع التجربة المحلي (بدون بوابة رسائل مسجلة): تم توليد كود التحقّق وظهره في سرفر التطبيق (Console). الكود هو: ${code}`
        : undefined,
    });
  });

  app.post('/api/otp/verify', (req: Request, res: Response) => {
    pruneExpiredOtp();

    const rawPhone = (req.body as { phone?: unknown })?.phone;
    const rawCode = (req.body as { code?: unknown })?.code;
    const rawPurpose = (req.body as { purpose?: unknown })?.purpose;

    const purpose: OtpPurpose = rawPurpose === 'courier' ? 'courier' : 'customer';
    const phone = normalizeEgyptPhone(rawPhone);
    const code = typeof rawCode === 'string' ? rawCode.replace(/\D/g, '').slice(0, 6) : '';

    if (!phone.valid || !/^\d{6}$/.test(code)) {
      res.status(400).json({
        ok: false,
        code: 'invalid_input',
        message: 'اكتب رقم الموبايل وكود التحقق المكوّن من 6 أرقام',
      });
      return;
    }

    const storeKey = `${purpose}:${phone.local11}`;
    const record = otpStore.get(storeKey);
    if (!record) {
      res.status(400).json({
        ok: false,
        code: 'code_expired_or_missing',
        message: 'الكود منتهي الصلاحية أو لم يتم إرساله — اطلب كود جديد',
      });
      return;
    }

    if (record.expiresAt < Date.now()) {
      otpStore.delete(storeKey);
      res.status(400).json({
        ok: false,
        code: 'code_expired',
        message: 'انتهت صلاحية الكود — اطلب كود جديد',
      });
      return;
    }

    const candidateHash = hashOtp(record.phone, record.purpose, record.salt, code);
    const a = Buffer.from(candidateHash, 'utf8');
    const b = Buffer.from(record.hash, 'utf8');
    const matched = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!matched) {
      record.attempts += 1;
      if (record.attempts >= MAX_VERIFY_ATTEMPTS) {
        otpStore.delete(storeKey);
        res.status(429).json({
          ok: false,
          code: 'too_many_attempts',
          message: 'تم استنفاد محاولات الكود — اطلب كود تحقق جديد',
        });
        return;
      }
      res.status(400).json({
        ok: false,
        code: 'invalid_code',
        remainingAttempts: MAX_VERIFY_ATTEMPTS - record.attempts,
        message: 'الكود غير صحيح — لازم تكتب الكود اللي وصلك بالظبط',
      });
      return;
    }

    otpStore.delete(storeKey);

    const sessionToken = signVerifiedSessionToken({
      phone: record.phone,
      purpose: record.purpose,
      channel: record.channel,
    });

    const isSecureReq =
      req.secure ||
      String(req.headers['x-forwarded-proto'] || '').includes('https') ||
      req.hostname === 'localhost';

    res.setHeader(
      'Set-Cookie',
      `eldawly_otp_session=${encodeURIComponent(sessionToken)}; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}; HttpOnly${isSecureReq ? '; Secure; SameSite=None; Partitioned' : '; SameSite=Lax'}`
    );

    res.json({
      ok: true,
      phone: record.phone,
      e164: record.e164,
      channel: record.channel,
      sessionToken,
    });
  });

  const readCookie = (req: Request, name: string): string => {
    const raw = req.headers.cookie;
    if (!raw) return '';
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      if (part.slice(0, idx).trim() === name) {
        try {
          return decodeURIComponent(part.slice(idx + 1).trim());
        } catch {
          return '';
        }
      }
    }
    return '';
  };

  const hasTrustedCsrf = (req: Request): boolean => {
    if (req.headers['x-requested-with'] === 'ElDawly') return true;
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
    return Boolean(origin && isAllowedOrigin(origin, host));
  };

  app.post('/api/otp/session/validate', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookieToken = readCookie(req, 'eldawly_otp_session');
    if (!bearer && cookieToken && !hasTrustedCsrf(req)) {
      res.status(403).json({ ok: false });
      return;
    }
    const token = bearer || cookieToken;
    const result = verifySignedSessionToken(token);
    if (!result.valid) {
      res.status(401).json({ ok: false });
      return;
    }
    res.json({
      ok: true,
      phone: result.phone,
      purpose: result.purpose,
      channel: result.channel,
      sessionToken: token,
    });
  });

  app.post('/api/otp/logout', (req: Request, res: Response) => {
    if (!hasTrustedCsrf(req)) {
      res.status(403).json({ ok: false });
      return;
    }
    const isSecureReq =
      req.secure ||
      String(req.headers['x-forwarded-proto'] || '').includes('https') ||
      req.hostname === 'localhost';
    res.setHeader(
      'Set-Cookie',
      `eldawly_otp_session=; Path=/; Max-Age=0; HttpOnly${isSecureReq ? '; Secure; SameSite=None; Partitioned' : '; SameSite=Lax'}`
    );
    res.json({ ok: true });
  });

  const resolveActorFromToken = async (token: string): Promise<AuthenticatedActor | null> => {
    if (!token) return null;
    if (token.startsWith('v1.')) {
      const otp = verifySignedSessionToken(token);
      if (otp.valid && otp.phone) {
        return {
          role: 'customer',
          uid: `phone_${otp.phone}`,
          name: 'عميل الدولي',
          phone: otp.phone,
        };
      }
      return null;
    }
    const fb = await verifyFirebaseIdToken(token);
    if (!fb || !fb.sub) return null;
    const email = (fb.email || '').trim().toLowerCase();
    const isVerifiedAdmin = Boolean(fb.email_verified && email === ADMIN_EMAIL);
    const isVerifiedCustomer = Boolean(fb.email_verified || (typeof fb.phone_number === 'string' && fb.phone_number.length >= 8));
    if (!isVerifiedAdmin && !isVerifiedCustomer) return null;
    return {
      role: isVerifiedAdmin ? 'admin' : 'customer',
      uid: fb.sub,
      name: fb.name?.trim().slice(0, 80) || (isVerifiedAdmin ? 'إدارة الدولي' : 'عميل الدولي'),
      phone: fb.phone_number?.trim().slice(0, 20) || '',
    };
  };

  const resolveActorFromCookieOnly = (rawCookieHeader: string | undefined): AuthenticatedActor | null => {
    if (!rawCookieHeader) return null;
    for (const part of rawCookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      if (part.slice(0, idx).trim() === 'eldawly_otp_session') {
        try {
          const token = decodeURIComponent(part.slice(idx + 1).trim());
          const otp = verifySignedSessionToken(token);
          if (otp.valid && otp.phone) {
            return {
              role: 'customer',
              uid: `phone_${otp.phone}`,
              name: 'عميل الدولي',
              phone: otp.phone,
            };
          }
        } catch {
          return null;
        }
      }
    }
    return null;
  };

  const authenticateSupportRequest = async (req: Request): Promise<AuthenticatedActor | null> => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (bearer) {
      return resolveActorFromToken(bearer);
    }
    const cookieToken = readCookie(req, 'eldawly_otp_session');
    if (cookieToken) {
      if (req.method !== 'GET' && req.method !== 'HEAD' && !hasTrustedCsrf(req)) {
        return null;
      }
      return resolveActorFromToken(cookieToken);
    }
    return null;
  };

  app.get('/api/support/tickets', async (req: Request, res: Response) => {
    const actor = await authenticateSupportRequest(req);
    if (!actor) {
      res.status(401).json({ ok: false, message: 'سجل دخول أولاً' });
      return;
    }
    const adminScope = actor.role === 'admin' && req.query.scope === 'admin';
    const limitParam = Number(req.query.limit || 80);
    const tickets = supportStore.listTickets(
      actor,
      Number.isFinite(limitParam) ? limitParam : 80,
      adminScope
    );
    res.json({ ok: true, tickets });
  });

  app.post('/api/support/tickets', async (req: Request, res: Response) => {
    const actor = await authenticateSupportRequest(req);
    if (!actor) {
      res.status(401).json({ ok: false, message: 'سجل دخول أولاً لإرسال الشكوى' });
      return;
    }
    const body = (req.body || {}) as {
      id?: string;
      initialMessageId?: string;
      userName?: string;
      userPhone?: string;
      category?: string;
      subject?: string;
      message?: string;
      orderId?: string | null;
      orderNumber?: number | null;
    };
    const subject = sanitizeText(body.subject, 140);
    const message = sanitizeText(body.message, 1200);
    if (message.length < 3) {
      res.status(400).json({ ok: false, message: 'اكتب تفاصيل الشكوى أو الاستفسار بشكل أوضح' });
      return;
    }
    const result = supportStore.createTicket(actor, {
      id: body.id,
      initialMessageId: body.initialMessageId,
      userName: body.userName,
      userPhone: body.userPhone,
      category: body.category,
      subject: subject.length >= 2 ? subject : message.slice(0, 60),
      message,
      orderId: body.orderId,
      orderNumber: body.orderNumber,
    });
    if (!result.ok) {
      res.status(result.status).json({ ok: false, message: result.message });
      return;
    }
    if (result.created) {
      supportWsHub.broadcastTicketEvent(result.ticket.userId, {
        type: 'ticket:created',
        ticket: result.ticket,
      });
    }
    res.status(result.created ? 201 : 200).json({
      ok: true,
      ticket: result.ticket,
      message: result.message,
    });
  });

  app.get('/api/support/tickets/:ticketId/messages', async (req: Request, res: Response) => {
    const actor = await authenticateSupportRequest(req);
    if (!actor) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const ticketId = sanitizeSafeId(req.params.ticketId, 'tkt');
    const ticket = supportStore.getTicket(ticketId);
    if (!ticket) {
      res.status(404).json({ ok: false, message: 'الشكوى غير موجودة' });
      return;
    }
    const adminScope = actor.role === 'admin' && req.query.scope === 'admin';
    if (!adminScope && ticket.userId !== actor.uid) {
      res.status(403).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const messages = supportStore.getMessages(ticketId, 120);
    res.json({ ok: true, ticket, messages });
  });

  app.post('/api/support/tickets/:ticketId/messages', async (req: Request, res: Response) => {
    const actor = await authenticateSupportRequest(req);
    if (!actor) {
      res.status(401).json({ ok: false, message: 'سجل دخول أولاً' });
      return;
    }
    const ticketId = sanitizeSafeId(req.params.ticketId, 'tkt');
    const body = (req.body || {}) as {
      id?: string;
      body?: string;
      senderName?: string;
      adminScope?: boolean;
    };
    const adminScope = actor.role === 'admin' && (req.query.scope === 'admin' || body.adminScope === true);
    const result = supportStore.addMessage(actor, ticketId, {
      id: body.id,
      body: String(body.body || ''),
      senderName: body.senderName,
      adminScope,
    });
    if (!result.ok) {
      res.status(result.status).json({ ok: false, message: result.message });
      return;
    }
    if (result.created) {
      supportWsHub.broadcastTicketEvent(result.ticket.userId, {
        type: 'message:created',
        ticket: result.ticket,
        message: result.message,
      });
    }
    res.status(result.created ? 201 : 200).json({
      ok: true,
      ticket: result.ticket,
      message: result.message,
    });
  });

  app.patch('/api/support/tickets/:ticketId', async (req: Request, res: Response) => {
    const actor = await authenticateSupportRequest(req);
    if (!actor) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const ticketId = sanitizeSafeId(req.params.ticketId, 'tkt');
    const body = (req.body || {}) as {
      status?: string;
      markRead?: boolean;
      adminScope?: boolean;
    };
    const adminScope = actor.role === 'admin' && (req.query.scope === 'admin' || body.adminScope === true);
    const result = supportStore.updateTicket(actor, ticketId, {
      status: body.status,
      markRead: Boolean(body.markRead),
      adminScope,
    });
    if (!result.ok) {
      res.status(result.status).json({ ok: false, message: result.message });
      return;
    }
    supportWsHub.broadcastTicketEvent(result.ticket.userId, {
      type: 'ticket:updated',
      ticket: result.ticket,
    });
    res.json({ ok: true, ticket: result.ticket });
  });

  /* ------------------- Real-Time Order Dispatch HTTP API ------------------ */

  const authenticateStaffOrAdmin = async (
    req: Request,
    requiredRole?: StaffPortalRole
  ): Promise<{ role: StaffPortalRole; login: string; accountId: string | null } | null> => {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!bearer) return null;
    if (bearer.startsWith('s1.')) {
      const st = verifyStaffToken(bearer);
      if (!st.valid || !st.role || !st.login) return null;
      if (requiredRole && st.role !== requiredRole) return null;
      return { role: st.role, login: st.login, accountId: st.accountId ?? null };
    }
    if (!requiredRole || requiredRole === 'admin') {
      const actor = await resolveActorFromToken(bearer);
      if (actor && actor.role === 'admin') {
        return { role: 'admin', login: ADMIN_EMAIL, accountId: null };
      }
    }
    return null;
  };

  app.post('/api/dispatch/staff/login', (req: Request, res: Response) => {
    const body = (req.body || {}) as { role?: string; login?: string; password?: string };
    const role = body.role as StaffPortalRole;
    if (!['courier', 'restaurant', 'admin'].includes(role) || !body.login || !body.password) {
      res.status(400).json({ ok: false, message: 'اكتب كل البيانات' });
      return;
    }
    const result = dispatchStore.loginStaff(role, String(body.login), String(body.password));
    if (!result.ok) {
      res.status(401).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/dispatch/staff/exchange', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      role?: string;
      otpToken?: string;
      firebaseToken?: string;
      accountId?: string | null;
    };
    const role = body.role as StaffPortalRole;
    if (!['courier', 'restaurant', 'admin'].includes(role)) {
      res.status(400).json({ ok: false, message: 'نوع الحساب غير صحيح' });
      return;
    }

    if (role === 'courier') {
      const cookieOtp = readCookie(req, 'eldawly_otp_session');
      const token = (body.otpToken || cookieOtp || '').trim();
      const verified = verifySignedSessionToken(token);
      if (!verified.valid || !verified.phone || (verified.purpose && verified.purpose !== 'courier')) {
        res.status(401).json({ ok: false, message: 'انتهت جلسة التحقق' });
        return;
      }
      const out = dispatchStore.exchangeExternalStaff('courier', verified.phone, body.accountId);
      if (!out.ok) {
        res.status(403).json(out);
        return;
      }
      res.json(out);
      return;
    }

    const fbTok = (body.firebaseToken || '').trim();
    const fb = await verifyFirebaseIdToken(fbTok);
    const email = (fb?.email || '').trim().toLowerCase();
    if (!fb || !fb.email_verified || !email) {
      res.status(401).json({ ok: false, message: 'فشل التحقق من حساب Google' });
      return;
    }
    const out = dispatchStore.exchangeExternalStaff(role, email, body.accountId);
    if (!out.ok) {
      res.status(403).json(out);
      return;
    }
    res.json(out);
  });

  app.post('/api/dispatch/staff/change-password', async (req: Request, res: Response) => {
    const staff = await authenticateStaffOrAdmin(req);
    if (!staff) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const body = (req.body || {}) as { oldPass?: string; newPass?: string };
    const ok = dispatchStore.changeStaffPassword(
      staff.role,
      staff.login,
      String(body.oldPass || ''),
      String(body.newPass || '')
    );
    res.json({ ok });
  });

  // Customer order placement, listing, detail & pending cancel
  app.post('/api/dispatch/orders', async (req: Request, res: Response) => {
    const actor = await authenticateSupportRequest(req);
    if (!actor) {
      res.status(401).json({ ok: false, message: 'سجل دخول أولاً' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const result = dispatchStore.createOrder(actor, body);
    dispatchWsHub.broadcastEvents(result.events);
    res.status(result.created ? 201 : 200).json({
      ok: true,
      order: result.order,
      serverNowMs: Date.now(),
    });
  });

  app.get('/api/dispatch/orders', async (req: Request, res: Response) => {
    const actor = await authenticateSupportRequest(req);
    if (!actor) {
      res.status(401).json({ ok: false, message: 'سجل دخول أولاً' });
      return;
    }
    res.json({
      ok: true,
      orders: dispatchStore.getOrdersForCustomer(actor.uid),
      serverNowMs: Date.now(),
    });
  });

  app.get('/api/dispatch/orders/:orderId', async (req: Request, res: Response) => {
    const actor = await authenticateSupportRequest(req);
    if (!actor) {
      res.status(401).json({ ok: false, message: 'سجل دخول أولاً' });
      return;
    }
    const orderId = sanitizeSafeId(req.params.orderId, 'ord');
    const data = dispatchStore.getOrderForCustomer(actor.uid, orderId);
    if (!data) {
      res.status(404).json({ ok: false, message: 'الطلب غير موجود' });
      return;
    }
    res.json({ ok: true, ...data, serverNowMs: Date.now() });
  });

  app.post('/api/dispatch/orders/:orderId/cancel', async (req: Request, res: Response) => {
    const actor = await authenticateSupportRequest(req);
    if (!actor) {
      res.status(401).json({ ok: false, message: 'سجل دخول أولاً' });
      return;
    }
    const orderId = sanitizeSafeId(req.params.orderId, 'ord');
    const result = dispatchStore.updateOrderStatus('customer', actor.uid, orderId, 'cancelled');
    if (!result.ok) {
      res.status(result.status).json({ ok: false, message: result.message });
      return;
    }
    dispatchWsHub.broadcastEvents(result.events);
    res.json({ ok: true, order: result.order });
  });

  // Courier real-time endpoints
  app.get('/api/dispatch/courier/state', async (req: Request, res: Response) => {
    const staff = await authenticateStaffOrAdmin(req, 'courier');
    if (!staff || !staff.accountId) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const events = dispatchStore.runAutoDispatch(Date.now());
    if (events.length > 0) dispatchWsHub.broadcastEvents(events);
    res.json({ ok: true, ...dispatchStore.getCourierState(staff.accountId) });
  });

  app.post('/api/dispatch/courier/availability', async (req: Request, res: Response) => {
    const staff = await authenticateStaffOrAdmin(req, 'courier');
    if (!staff || !staff.accountId) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const body = (req.body || {}) as { is_available?: boolean };
    const result = dispatchStore.courierToggleAvailability(
      staff.accountId,
      typeof body.is_available === 'boolean' ? body.is_available : undefined
    );
    dispatchWsHub.broadcastEvents(result.events);
    res.json({ ok: result.ok, courier: result.courier });
  });

  app.post('/api/dispatch/courier/location', async (req: Request, res: Response) => {
    const staff = await authenticateStaffOrAdmin(req, 'courier');
    if (!staff || !staff.accountId) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const body = (req.body || {}) as { lat?: number; lng?: number };
    const result = dispatchStore.courierUpdateLocation(
      staff.accountId,
      Number(body.lat),
      Number(body.lng)
    );
    dispatchWsHub.broadcastEvents(result.events);
    res.json({ ok: result.ok });
  });

  app.post('/api/dispatch/courier/offers/:orderId/respond', async (req: Request, res: Response) => {
    const staff = await authenticateStaffOrAdmin(req, 'courier');
    if (!staff || !staff.accountId) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const orderId = sanitizeSafeId(req.params.orderId, 'ord');
    const accept = Boolean((req.body as { accept?: boolean })?.accept);
    const result = dispatchStore.courierRespondOffer(staff.accountId, orderId, accept);
    dispatchWsHub.broadcastEvents(result.events);
    res.json({ ok: result.ok, order: result.order || null });
  });

  app.post('/api/dispatch/courier/orders/:orderId/status', async (req: Request, res: Response) => {
    const staff = await authenticateStaffOrAdmin(req, 'courier');
    if (!staff || !staff.accountId) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const orderId = sanitizeSafeId(req.params.orderId, 'ord');
    const body = (req.body || {}) as { status?: string; pickup_photo_url?: string | null };
    const result = dispatchStore.updateOrderStatus(
      'courier',
      staff.accountId,
      orderId,
      String(body.status || ''),
      body.pickup_photo_url ?? null
    );
    if (!result.ok) {
      res.status(result.status).json({ ok: false, message: result.message });
      return;
    }
    dispatchWsHub.broadcastEvents(result.events);
    res.json({ ok: true, order: result.order });
  });

  // Restaurant real-time endpoints
  app.get('/api/dispatch/restaurant/state', async (req: Request, res: Response) => {
    const staff = await authenticateStaffOrAdmin(req, 'restaurant');
    if (!staff || !staff.accountId) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    res.json({
      ok: true,
      orders: dispatchStore.getOrdersForRestaurant(staff.accountId),
      serverNowMs: Date.now(),
    });
  });

  app.post('/api/dispatch/restaurant/orders/:orderId/status', async (req: Request, res: Response) => {
    const staff = await authenticateStaffOrAdmin(req, 'restaurant');
    if (!staff || !staff.accountId) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const orderId = sanitizeSafeId(req.params.orderId, 'ord');
    const body = (req.body || {}) as { status?: string };
    const result = dispatchStore.updateOrderStatus(
      'restaurant',
      staff.accountId,
      orderId,
      String(body.status || '')
    );
    if (!result.ok) {
      res.status(result.status).json({ ok: false, message: result.message });
      return;
    }
    dispatchWsHub.broadcastEvents(result.events);
    res.json({ ok: true, order: result.order });
  });

  // Admin real-time endpoints
  app.get('/api/dispatch/admin/state', async (req: Request, res: Response) => {
    const admin = await authenticateStaffOrAdmin(req, 'admin');
    if (!admin) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    res.json({ ok: true, ...dispatchStore.getAdminState() });
  });

  app.post('/api/dispatch/admin/couriers', async (req: Request, res: Response) => {
    const admin = await authenticateStaffOrAdmin(req, 'admin');
    if (!admin) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const body = (req.body || {}) as {
      id?: string;
      name?: string;
      phone?: string;
      vehicle?: string;
      password?: string;
      is_active?: boolean;
      is_available?: boolean;
    };
    if (!body.id || !body.name) {
      res.status(400).json({ ok: false, message: 'بيانات ناقصة' });
      return;
    }
    const out = dispatchStore.adminUpsertCourier({
      id: body.id,
      name: body.name,
      phone: body.phone || '',
      vehicle: body.vehicle,
      password: body.password,
      is_active: body.is_active,
      is_available: body.is_available,
    });
    dispatchWsHub.broadcastEvents(out.events);
    res.json({ ok: true, courier: out.courier });
  });

  app.post('/api/dispatch/admin/couriers/:courierId/delete', async (req: Request, res: Response) => {
    const admin = await authenticateStaffOrAdmin(req, 'admin');
    if (!admin) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const courierId = sanitizeSafeId(req.params.courierId, 'cour');
    const events = dispatchStore.adminDeleteCourier(courierId);
    dispatchWsHub.broadcastEvents(events);
    res.json({ ok: true });
  });

  app.post('/api/dispatch/admin/restaurants', async (req: Request, res: Response) => {
    const admin = await authenticateStaffOrAdmin(req, 'admin');
    if (!admin) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const body = (req.body || {}) as {
      vendorId?: string;
      email?: string;
      password?: string;
      isActive?: boolean;
    };
    if (!body.vendorId || !body.email) {
      res.status(400).json({ ok: false, message: 'بيانات ناقصة' });
      return;
    }
    dispatchStore.adminUpsertRestaurantStaff({
      vendorId: body.vendorId,
      email: body.email,
      password: body.password,
      isActive: body.isActive,
    });
    res.json({ ok: true });
  });

  app.post('/api/dispatch/admin/staff/password', async (req: Request, res: Response) => {
    const admin = await authenticateStaffOrAdmin(req, 'admin');
    if (!admin) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const body = (req.body || {}) as { login?: string; newPass?: string };
    const ok = dispatchStore.adminSetPassword(String(body.login || ''), String(body.newPass || ''));
    res.json({ ok });
  });

  app.post('/api/dispatch/admin/orders/:orderId/cancel', async (req: Request, res: Response) => {
    const admin = await authenticateStaffOrAdmin(req, 'admin');
    if (!admin) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const orderId = sanitizeSafeId(req.params.orderId, 'ord');
    const result = dispatchStore.updateOrderStatus('admin', admin.login, orderId, 'cancelled');
    if (!result.ok) {
      res.status(result.status).json({ ok: false, message: result.message });
      return;
    }
    dispatchWsHub.broadcastEvents(result.events);
    res.json({ ok: true, order: result.order });
  });

  app.post('/api/dispatch/admin/orders/:orderId/delete', async (req: Request, res: Response) => {
    const admin = await authenticateStaffOrAdmin(req, 'admin');
    if (!admin) {
      res.status(401).json({ ok: false, message: 'غير مصرح' });
      return;
    }
    const orderId = sanitizeSafeId(req.params.orderId, 'ord');
    const events = dispatchStore.adminDeleteOrder(orderId);
    dispatchWsHub.broadcastEvents(events);
    res.json({ ok: true });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '365d',
        immutable: true,
      })
    );
    app.use(express.static(distDir, { index: false, maxAge: '1h' }));
    app.use((req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ ok: false, message: 'Not found' });
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.status(404).end();
        return;
      }
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  const httpServer = http.createServer(app);
  httpServer.keepAliveTimeout = 61_000;
  httpServer.headersTimeout = 65_000;
  httpServer.maxRequestsPerSocket = 1000;

  httpServer.on('upgrade', (req, socket, head) => {
    const urlPath = (req.url || '').split('?')[0];
    if (urlPath === '/ws/support') {
      supportWsHub.handleUpgrade(
        req,
        socket,
        head,
        (upgradeReq) => resolveActorFromCookieOnly(upgradeReq.headers.cookie),
        resolveActorFromToken
      );
      return;
    }
    if (urlPath === '/ws/dispatch') {
      dispatchWsHub.handleUpgrade(
        req,
        socket,
        head,
        (upgradeReq) => resolveActorFromCookieOnly(upgradeReq.headers.cookie),
        resolveActorFromToken
      );
      return;
    }
    if (!IS_PROD) {
      // Leave Vite HMR/other dev sockets alone
      return;
    }
    socket.destroy();
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[El Dawly] Server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('[El Dawly] Failed starting server:', err);
  process.exit(1);
});
