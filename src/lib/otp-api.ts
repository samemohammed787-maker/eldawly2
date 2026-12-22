import { Capacitor } from '@capacitor/core';

export type OtpChannel = 'whatsapp' | 'sms';
export type OtpPurpose = 'customer' | 'courier';

const CONFIGURED_API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/+$/, '') || '';

let memoryOtpSessionToken: string | null = null;

export function setMemoryOtpSessionToken(token: string | null): void {
  memoryOtpSessionToken = token;
}

export function getMemoryOtpSessionToken(): string | null {
  return memoryOtpSessionToken;
}

export function getApiUrl(endpointPath: string): string {
  const normalized = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  if (CONFIGURED_API_BASE) {
    return `${CONFIGURED_API_BASE}${normalized}`;
  }
  if (Capacitor.isNativePlatform()) {
    // When running inside Capacitor without VITE_API_BASE_URL, relative /api won't reach a hosted server unless configured
    return normalized;
  }
  return normalized;
}

export interface OtpGatewayStatus {
  whatsappConfigured: boolean;
  smsConfigured: boolean;
}

export async function fetchOtpGatewayStatus(): Promise<OtpGatewayStatus | null> {
  try {
    const res = await fetch(getApiUrl('/api/otp/status'), {
      credentials: 'include',
      headers: { 'X-Requested-With': 'ElDawly' },
    });
    if (!res.ok) return null;
    return (await res.json()) as OtpGatewayStatus;
  } catch {
    return null;
  }
}

export async function sendPhoneOtp(params: {
  phone: string;
  channel: OtpChannel;
  purpose: OtpPurpose;
}): Promise<{
  ok: boolean;
  channel?: OtpChannel;
  phone?: string;
  e164?: string;
  cooldownSeconds?: number;
  code?: string;
  message?: string;
}> {
  try {
    const res = await fetch(getApiUrl('/api/otp/send'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ElDawly',
      },
      body: JSON.stringify(params),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      channel?: OtpChannel;
      phone?: string;
      e164?: string;
      cooldownSeconds?: number;
      code?: string;
      message?: string;
    } | null;

    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        code: data?.code || 'request_failed',
        message:
          data?.message ||
          (Capacitor.isNativePlatform() && !CONFIGURED_API_BASE
            ? 'يرجى ضبط عنوان سيرفر الإرسال (VITE_API_BASE_URL) لإرسال رسائل واتساب وSMS من تطبيق الموبايل.'
            : 'تعذر إرسال كود التحقق — حاول مرة أخرى'),
      };
    }

    return {
      ok: true,
      channel: data.channel,
      phone: data.phone,
      e164: data.e164,
      cooldownSeconds: data.cooldownSeconds ?? 60,
    };
  } catch {
    return {
      ok: false,
      code: 'network_error',
      message: 'تعذر الاتصال بسيرفر الإرسال — تأكد من الإنترنت وحاول تاني',
    };
  }
}

export async function verifyPhoneOtp(params: {
  phone: string;
  code: string;
  purpose: OtpPurpose;
}): Promise<{
  ok: boolean;
  phone?: string;
  e164?: string;
  channel?: OtpChannel;
  sessionToken?: string;
  code?: string;
  message?: string;
}> {
  try {
    const res = await fetch(getApiUrl('/api/otp/verify'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ElDawly',
      },
      body: JSON.stringify(params),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      phone?: string;
      e164?: string;
      channel?: OtpChannel;
      sessionToken?: string;
      code?: string;
      message?: string;
    } | null;

    if (!res.ok || !data?.ok || !data.phone || !data.sessionToken) {
      return {
        ok: false,
        code: data?.code || 'invalid_code',
        message: data?.message || 'الكود غير صحيح — تأكد من الأرقام وجرّب تاني',
      };
    }

    memoryOtpSessionToken = data.sessionToken;
    return {
      ok: true,
      phone: data.phone,
      e164: data.e164,
      channel: data.channel,
      sessionToken: data.sessionToken,
    };
  } catch {
    return {
      ok: false,
      code: 'network_error',
      message: 'تعذر الاتصال بالسيرفر لتأكيد الكود — حاول تاني',
    };
  }
}

export async function validateExistingOtpSession(): Promise<{
  ok: boolean;
  phone?: string;
  purpose?: OtpPurpose;
  channel?: OtpChannel;
  sessionToken?: string;
}> {
  try {
    const res = await fetch(getApiUrl('/api/otp/session/validate'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ElDawly',
        ...(memoryOtpSessionToken ? { Authorization: `Bearer ${memoryOtpSessionToken}` } : {}),
      },
      body: JSON.stringify({}),
    });
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as {
      ok?: boolean;
      phone?: string;
      purpose?: OtpPurpose;
      channel?: OtpChannel;
      sessionToken?: string;
    };
    if (!data?.ok || !data.phone) return { ok: false };
    if (data.sessionToken) memoryOtpSessionToken = data.sessionToken;
    return {
      ok: true,
      phone: data.phone,
      purpose: data.purpose,
      channel: data.channel,
      sessionToken: data.sessionToken,
    };
  } catch {
    return { ok: false };
  }
}

export async function logoutOtpSession(): Promise<void> {
  memoryOtpSessionToken = null;
  try {
    await fetch(getApiUrl('/api/otp/logout'), {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'ElDawly' },
    });
  } catch {
    // ignore network failure on logout
  }
}
