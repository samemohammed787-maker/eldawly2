import { useEffect, useState } from 'react';
import { Lock, Phone, Mail, ShieldCheck, Bike, Store, KeyRound, AlertCircle, MessageSquare, MessageCircle } from 'lucide-react';
import { useStaffAuth, type StaffRole } from '@/lib/staff-auth';
import {
  fetchCourierAuthByPhone,
  fetchRestaurantAuthByEmail,
  signInWithGooglePopup,
} from '@/lib/firebase';
import { sendPhoneOtp, verifyPhoneOtp, type OtpChannel } from '@/lib/otp-api';
import { getPortalVendorFromSearch } from '@/lib/portal-nav';
import { supabase } from '@/lib/supabase';
import { Logo } from '@/components/ui';
import { OtpDigitInput } from '@/components/OtpInput';

const ROLE_META: Record<StaffRole, { title: string; icon: typeof Bike; hint: string; iconLabel: string }> = {
  courier: {
    title: 'دخول المندوب',
    icon: Bike,
    hint: 'ادخل برقم التليفون وكلمة السر أو بكود واتساب / SMS',
    iconLabel: 'رقم التليفون',
  },
  restaurant: {
    title: 'دخول المطعم',
    icon: Store,
    hint: 'ادخل بالإيميل وكلمة السر المسجّلة من الإدارة أو عبر Google',
    iconLabel: 'الإيميل',
  },
  admin: {
    title: 'دخول الإدارة',
    icon: ShieldCheck,
    hint: 'الدخول للمسؤولين فقط',
    iconLabel: 'الإيميل',
  },
};

export function StaffLogin({ role }: { role: StaffRole }) {
  const { signIn, issueExternalSession } = useStaffAuth();
  const meta = ROLE_META[role];
  const Icon = meta.icon;
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [targetVendorName, setTargetVendorName] = useState<string | null>(null);

  // WhatsApp / SMS OTP mode for courier
  const [smsMode, setSmsMode] = useState(false);
  const [otpChannel, setOtpChannel] = useState<OtpChannel>('whatsapp');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');

  useEffect(() => {
    if (role !== 'restaurant') {
      setTargetVendorName(null);
      return;
    }
    const vendorId = getPortalVendorFromSearch();
    if (!vendorId) {
      setTargetVendorName(null);
      return;
    }
    let alive = true;
    supabase
      .from('restaurants')
      .select('id, name')
      .eq('id', vendorId)
      .single()
      .then(({ data }) => {
        if (alive && data && typeof (data as { name?: string }).name === 'string') {
          setTargetVendorName((data as { name: string }).name);
        }
      });
    return () => {
      alive = false;
    };
  }, [role]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!login.trim() || !password) {
      setError('اكتب كل البيانات');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await signIn(role, login.trim(), password);
    if (!res.ok) {
      setError(res.message || 'بيانات الدخول غير صحيحة');
      setPassword('');
    }
    setBusy(false);
  };

  const sendCourierOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = login.replace(/\D/g, '');
    if (!/^01[0125][0-9]{8}$/.test(cleaned)) {
      setError('اكتب رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01)');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await sendPhoneOtp({
      phone: cleaned,
      channel: otpChannel,
      purpose: 'courier',
    });
    setBusy(false);

    if (!res.ok) {
      setError(res.message || 'تعذر إرسال كود التحقق — جرب الدخول بكلمة السر');
      return;
    }

    setOtpCode('');
    setOtpSent(true);
  };

  const verifyCourierOtpCode = async (codeOverride?: string) => {
    const cleanCode = (codeOverride ?? otpCode).replace(/\D/g, '').slice(0, 6);
    const cleaned = login.replace(/\D/g, '');
    if (!otpSent || cleanCode.length < 6) {
      setError('اكتب كود التأكيد المكوّن من 6 أرقام');
      return;
    }
    if (busy) return;
    setBusy(true);
    setError(null);

    const res = await verifyPhoneOtp({
      phone: cleaned,
      code: cleanCode,
      purpose: 'courier',
    });

    if (!res.ok || !res.phone) {
      setError(res.message || 'الكود غير صحيح أو انتهت صلاحيته');
      setBusy(false);
      return;
    }

    try {
      const phone = res.phone;
      const cloudAuth = await fetchCourierAuthByPhone(phone).catch(() => null);
      if (cloudAuth?.isActive === false) {
        setError('الرقم ده موقوف — تواصل مع الإدارة');
        setBusy(false);
        return;
      }
      const issued = await issueExternalSession(
        { role: 'courier', login: phone, accountId: cloudAuth?.courierId || null },
        `otp_${phone}`
      );
      if (!issued) {
        setError('الرقم ده غير مسجل كمندوب نشط — تواصل مع الإدارة');
        setBusy(false);
        return;
      }
    } catch {
      setError('تعذر تسجيل دخول المندوب — حاول تاني');
    } finally {
      setBusy(false);
    }
  };

  const verifyCourierOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await verifyCourierOtpCode();
  };

  const loginRestaurantGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      const fbUser = await signInWithGooglePopup();
      const email = (fbUser.email || '').trim().toLowerCase();
      if (!email) {
        setError('حساب Google لا يحتوي على بريد إلكتروني');
        setBusy(false);
        return;
      }
      const cloudAuth = await fetchRestaurantAuthByEmail(email);
      if (cloudAuth?.isActive === false) {
        setError(`الإيميل ${email} موقوف حالياً — تواصل مع الإدارة`);
        setBusy(false);
        return;
      }
      const issued = await issueExternalSession(
        { role: 'restaurant', login: email, accountId: cloudAuth?.vendorId || null },
        fbUser.uid
      );
      if (!issued) {
        setError(`الإيميل ${email} غير مربوط بمطعم نشط في الإدارة`);
        setBusy(false);
        return;
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code !== 'auth/popup-closed-by-user') {
        setError('تعذر تسجيل الدخول بحساب Google — تأكد من البريد الإلكتروني');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-8 dark:bg-[#090D16]">
      <div className="w-full max-w-sm space-y-4">
        <div className="flex justify-center">
          <Logo size="sm" />
        </div>
        <div className="card p-6 shadow-lift">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-dawly-500 text-white">
              <Icon size={22} />
            </div>
            <div>
              <div className="text-base font-black">
                {targetVendorName ? `${meta.title} — ${targetVendorName}` : meta.title}
              </div>
              <div className="text-[11px] text-gray-400">{meta.hint}</div>
            </div>
          </div>

          {role === 'courier' && smsMode ? (
            otpSent ? (
              <form onSubmit={verifyCourierOtp} className="mt-5 space-y-3">
                <p className="text-center text-xs font-bold text-slate-500 dark:text-slate-400">
                  أدخل الكود المرسل عبر {otpChannel === 'whatsapp' ? 'واتساب' : 'SMS'}
                </p>
                <OtpDigitInput
                  value={otpCode}
                  onChange={setOtpCode}
                  onComplete={(code) => void verifyCourierOtpCode(code)}
                  disabled={busy}
                />
                {error && (
                  <div className="flex items-center gap-2 rounded-2xl bg-red-50 px-3.5 py-2.5 text-xs font-bold text-red-500 dark:bg-red-900/30 dark:text-red-400">
                    <AlertCircle size={15} className="shrink-0" />
                    {error}
                  </div>
                )}
                <button type="submit" disabled={busy || otpCode.length < 6} className="btn-primary w-full !py-3">
                  {busy ? 'جاري التأكيد...' : 'تأكيد ودخول المندوب'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setOtpCode('');
                    setError(null);
                  }}
                  className="w-full py-1.5 text-xs font-bold text-slate-400"
                >
                  تغيير رقم التليفون
                </button>
              </form>
            ) : (
              <form onSubmit={sendCourierOtp} className="mt-5 space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setOtpChannel('whatsapp');
                      setError(null);
                    }}
                    className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border-2 text-xs font-black transition ${
                      otpChannel === 'whatsapp'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <MessageCircle size={14} />
                    واتساب
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOtpChannel('sms');
                      setError(null);
                    }}
                    className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border-2 text-xs font-black transition ${
                      otpChannel === 'sms'
                        ? 'border-dawly-600 bg-dawly-50 text-dawly-700 dark:bg-dawly-950/40 dark:text-dawly-300'
                        : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <MessageSquare size={14} />
                    رسالة SMS
                  </button>
                </div>
                <div className="relative">
                  <Phone size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    value={login}
                    onChange={(e) => setLogin(e.target.value.replace(/\D/g, '').slice(0, 11))}
                    placeholder="01012345678"
                    className="input-field !pr-10"
                    inputMode="numeric"
                    dir="ltr"
                  />
                </div>
                {error && (
                  <div className="flex items-center gap-2 rounded-2xl bg-red-50 px-3.5 py-2.5 text-xs font-bold text-red-500 dark:bg-red-900/30 dark:text-red-400">
                    <AlertCircle size={15} className="shrink-0" />
                    {error}
                  </div>
                )}
                <button type="submit" disabled={busy} className="btn-primary w-full !py-3">
                  {busy
                    ? 'جاري الإرسال...'
                    : otpChannel === 'whatsapp'
                      ? 'إرسال كود واتساب'
                      : 'إرسال كود SMS'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSmsMode(false);
                    setError(null);
                  }}
                  className="btn-outline w-full !py-2.5 !text-xs"
                >
                  العودة للدخول بكلمة السر
                </button>
              </form>
            )
          ) : (
            <form onSubmit={submit} className="mt-5 space-y-3">
              <div className="relative">
                {role === 'courier' ? (
                  <Phone size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                ) : (
                  <Mail size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                )}
                <input
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  placeholder={meta.iconLabel}
                  className="input-field !pr-10"
                  dir={role === 'courier' ? 'ltr' : 'auto'}
                  autoComplete="username"
                />
              </div>
              <div className="relative">
                <Lock size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="كلمة السر"
                  className="input-field !pr-10"
                  dir="ltr"
                  autoComplete="current-password"
                />
              </div>

              {error && (
                <div className="flex items-center gap-2 rounded-2xl bg-red-50 px-3.5 py-2.5 text-xs font-bold text-red-500 dark:bg-red-900/30 dark:text-red-400">
                  <AlertCircle size={15} className="shrink-0" />
                  {error}
                </div>
              )}

              <button type="submit" disabled={busy} className="btn-primary w-full !py-3">
                {busy ? 'جاري الدخول...' : 'دخول'}
              </button>

              {role === 'courier' && (
                <button
                  type="button"
                  onClick={() => {
                    setSmsMode(true);
                    setError(null);
                  }}
                  className="btn-outline w-full !py-2.5 !text-xs"
                >
                  <MessageSquare size={14} className="text-dawly-500" />
                  دخول بكود واتساب أو SMS
                </button>
              )}

              {role === 'restaurant' && (
                <button
                  type="button"
                  onClick={() => void loginRestaurantGoogle()}
                  disabled={busy}
                  className="btn-outline w-full !py-2.5 !text-xs"
                >
                  <ShieldCheck size={14} className="text-dawly-500" />
                  الدخول بحساب Google المربوط بالمطعم
                </button>
              )}
            </form>
          )}

          <div className="mt-4 flex items-center gap-1.5 text-center text-[10px] text-gray-400">
            <Lock size={11} className="shrink-0" />
            لإنشاء حساب جديد، تواصل مع الإدارة — لا يوجد تسجيل مباشر من هنا
          </div>
        </div>
      </div>
    </div>
  );
}

export function ForceChangePassword() {
  const { changePassword, signOut } = useStaffAuth();
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPass !== confirm) {
      setError('كلمة السر الجديدة غير متطابقة');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await changePassword(oldPass, newPass);
    if (!res.ok) setError(res.message || 'حصل خطأ');
    setBusy(false);
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-gray-50 to-gray-100 px-4 dark:from-[#0a0f1c] dark:to-[#0d1626]">
      <div className="w-full max-w-sm">
        <div className="card p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-flame-500 text-white">
              <KeyRound size={22} />
            </div>
            <div>
              <div className="text-base font-black">غيّر كلمة السر</div>
              <div className="text-[11px] text-gray-400">
                لازم تغير كلمة السر المؤقتة قبل ما تكمل
              </div>
            </div>
          </div>

          <form onSubmit={submit} className="mt-5 space-y-3">
            <input
              type="password"
              value={oldPass}
              onChange={(e) => setOldPass(e.target.value)}
              placeholder="كلمة السر الحالية"
              className="input-field"
              dir="ltr"
            />
            <input
              type="password"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="كلمة السر الجديدة (6 حروف على الأقل)"
              className="input-field"
              dir="ltr"
            />
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="أعد كتابة كلمة السر الجديدة"
              className="input-field"
              dir="ltr"
            />
            {error && (
              <div className="flex items-center gap-2 rounded-2xl bg-red-50 px-3.5 py-2.5 text-xs font-bold text-red-500 dark:bg-red-900/30 dark:text-red-400">
                <AlertCircle size={15} className="shrink-0" />
                {error}
              </div>
            )}
            <button type="submit" disabled={busy} className="btn-primary w-full !py-3">
              {busy ? 'جاري الحفظ...' : 'حفظ كلمة السر الجديدة'}
            </button>
            <div className="flex items-center justify-end pt-1">
              <button type="button" onClick={signOut} className="py-2 text-xs font-bold text-slate-400 hover:text-red-500">
                خروج
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

/** Hook: guards a dashboard route. Returns 'loading' | 'login' | 'ok'. */
export function useStaffGuard(role: StaffRole): 'loading' | 'login' | 'ok' {
  const { session, mustChangePassword } = useStaffAuth();
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setBooted(true), 0);
    return () => clearTimeout(t);
  }, []);

  if (!booted) return 'loading';
  if (!session || session.role !== role) return 'login';
  if (mustChangePassword) return 'loading';
  return 'ok';
}
