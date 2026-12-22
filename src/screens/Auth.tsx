import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Loader2,
  MessageCircle,
  MessageSquare,
  Phone,
  RefreshCw,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { Logo } from '@/components/ui';
import { OtpDigitInput } from '@/components/OtpInput';
import {
  bannerDeliveryImg,
  heroGrillImg,
  logoCrestImg,
  marketFreshImg,
} from '@/lib/assets';
import {
  fetchOtpGatewayStatus,
  sendPhoneOtp,
  verifyPhoneOtp,
  type OtpChannel,
  type OtpGatewayStatus,
} from '@/lib/otp-api';
import { formatFirestoreErrorForUser } from '@/lib/firebase';
import { isValidEgyptianPhone } from '@/lib/utils';

const PREFILL_PHONE_KEY = 'dawly_prefill_phone';

function normalizeEgyptDigits(raw: string): { local11: string; short10: string; e164: string; valid: boolean } {
  const digits = raw.replace(/\D/g, '');
  let trimmed = digits;
  if (trimmed.startsWith('20') && trimmed.length >= 12) {
    trimmed = trimmed.slice(2);
  }
  if (trimmed.startsWith('0')) {
    const local11 = trimmed.slice(0, 11);
    const short10 = local11.slice(1);
    const valid = /^01[0125][0-9]{8}$/.test(local11);
    return { local11, short10, e164: `+20${short10}`, valid };
  }
  const short10 = trimmed.slice(0, 10);
  const local11 = short10 ? `0${short10}` : '';
  const valid = /^1[0125][0-9]{8}$/.test(short10);
  return { local11, short10, e164: `+20${short10}`, valid };
}

function formatShort10(short10: string): string {
  if (short10.length <= 3) return short10;
  if (short10.length <= 6) return `${short10.slice(0, 3)} ${short10.slice(3)}`;
  return `${short10.slice(0, 3)} ${short10.slice(3, 6)} ${short10.slice(6, 10)}`;
}

export function SplashScreen() {
  const { navigate, onboarded, user, restoringSession } = useApp();
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setProgress((p) => Math.min(100, p + 6)), 45);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (progress >= 100 && !restoringSession) {
      if (!onboarded) {
        navigate({ name: 'onboarding' });
      } else if (!user) {
        navigate({ name: 'login' });
      } else if (!user.profileCompleted) {
        navigate({ name: 'complete-profile' });
      } else {
        navigate({ name: 'home' });
      }
    }
  }, [progress, restoringSession, onboarded, user, navigate]);

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-dawly-600 via-dawly-500 to-dawly-800 px-6 text-white">
      <div className="animate-fade-up">
        <div className="h-28 w-28 overflow-hidden rounded-[32px] border-4 border-flame-400 bg-dawly-500 shadow-lift">
          <img src={logoCrestImg} alt="شعار الدولي" className="h-full w-full object-cover" />
        </div>
      </div>
      <h1 className="mt-6 text-4xl font-black tracking-tight animate-fade-up">الدولي</h1>
      <p className="mt-1.5 text-sm font-bold text-flame-300 animate-fade-up">
        كل حاجة بتوصل ليك — طنطا
      </p>
      <div className="mt-10 h-1.5 w-48 overflow-hidden rounded-full bg-white/20">
        <div
          className="h-full rounded-full bg-flame-400 transition-all duration-100"
          style={{ width: `${progress}%` }}
        />
      </div>
      <div className="absolute bottom-8 text-[11px] font-bold tracking-widest text-white/70">
        EL DAWLY FOR SHIPPING SERVICE
      </div>
    </div>
  );
}

const SLIDES = [
  {
    image: bannerDeliveryImg,
    badge: 'أسرع توصيل في طنطا',
    title: 'كل طلباتك بتوصلك لحد الباب',
    body: 'من أشهر مطاعم طنطا والسوبر ماركت والصيدليات بنفس سعر المكان وبأسرع دليفري في المدينة.',
  },
  {
    image: marketFreshImg,
    badge: 'تحديد دقيق بالخريطة',
    title: 'حدد عنوانك بدقة وسعر تلقائي',
    body: 'اختر موقعك مباشرة على الخريطة، وسعر التوصيل هيتحسب أوتوماتيك على حسب المسافة بدون أي مفاجآت.',
  },
  {
    image: heroGrillImg,
    badge: 'حسابك محفوظ دايماً',
    title: 'أمان كامل وتتبع لحظة بلحظة',
    body: 'سجّل بحسابك عشان عناوينك وطلباتك تفضل محفوظة وتابع حركة المندوب على الخريطة مباشرة.',
  },
];

export function OnboardingScreen() {
  const { completeOnboarding } = useApp();
  const [step, setStep] = useState(0);
  const slide = SLIDES[step];

  return (
    <div className="flex min-h-screen flex-col bg-white dark:bg-[#090D16]">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
        <div className="relative h-[48vh] min-h-[300px] w-full overflow-hidden">
          <img
            src={slide.image}
            alt={slide.title}
            className="h-full w-full object-cover transition-all duration-500"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-black/30" />
          <div className="absolute top-5 left-5 right-5 flex items-center justify-between">
            <span className="rounded-full bg-white/90 px-3.5 py-1.5 text-xs font-extrabold text-dawly-700 shadow-soft">
              {slide.badge}
            </span>
            <button
              type="button"
              onClick={completeOnboarding}
              className="rounded-full bg-black/45 px-3.5 py-1.5 text-xs font-bold text-white backdrop-blur transition hover:bg-black/60"
            >
              تسجيل الدخول
            </button>
          </div>
          <svg
            viewBox="0 0 1440 120"
            preserveAspectRatio="none"
            className="pointer-events-none absolute -bottom-px left-0 right-0 h-10 w-full text-white dark:text-[#090D16]"
            aria-hidden="true"
          >
            <path
              fill="currentColor"
              d="M0,36 C320,115 1120,115 1440,36 L1440,120 L0,120 Z"
            />
          </svg>
        </div>

        <div className="flex flex-1 flex-col justify-between px-7 pb-10 pt-4 text-center">
          <div>
            <h2 className="text-2xl font-black leading-snug text-slate-900 dark:text-white">
              {slide.title}
            </h2>
            <p className="mt-3 text-sm leading-7 text-slate-500 dark:text-slate-400">
              {slide.body}
            </p>
          </div>

          <div className="mt-8">
            <div className="mb-6 flex items-center justify-center gap-2">
              {SLIDES.map((_, i) => (
                <button
                  type="button"
                  key={i}
                  onClick={() => setStep(i)}
                  aria-label={`الشريحة ${i + 1}`}
                  className={`h-2 rounded-full transition-all ${
                    i === step ? 'w-8 bg-dawly-600' : 'w-2 bg-slate-200 dark:bg-slate-700'
                  }`}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={() => (step < SLIDES.length - 1 ? setStep(step + 1) : completeOnboarding())}
              className="btn-primary w-full !rounded-full !py-4 shadow-lift"
            >
              {step < SLIDES.length - 1 ? 'التالي' : 'يلا نبدأ'}
              <ArrowLeft size={18} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
      />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 fill-current" aria-hidden="true">
      <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
    </svg>
  );
}

function EgyptFlagBadge() {
  return (
    <span
      className="inline-flex h-6 w-8 shrink-0 flex-col overflow-hidden rounded-md border border-slate-200 shadow-xs"
      aria-hidden="true"
    >
      <span className="h-1/3 w-full bg-[#CE1126]" />
      <span className="flex h-1/3 w-full items-center justify-center bg-white">
        <span className="h-1.5 w-1.5 rounded-full bg-[#C09300]" />
      </span>
      <span className="h-1/3 w-full bg-black" />
    </span>
  );
}

export function LoginScreen() {
  const { signInWithGoogle, signInWithApple, signInWithVerifiedPhone, navigate, showToast } = useApp();
  const [view, setView] = useState<'welcome' | 'phone' | 'otp'>('welcome');
  const [channel, setChannel] = useState<OtpChannel>('whatsapp');
  const [otpStatus, setOtpStatus] = useState<OtpGatewayStatus | null>(null);
  const [rawPhone, setRawPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [loadingApple, setLoadingApple] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendLeft, setResendLeft] = useState(0);
  const [error, setError] = useState('');
  const [otpDispatched, setOtpDispatched] = useState(false);

  const phoneInfo = normalizeEgyptDigits(rawPhone);

  useEffect(() => {
    let alive = true;
    void fetchOtpGatewayStatus().then((status) => {
      if (!alive || !status) return;
      setOtpStatus(status);
      if (!status.whatsappConfigured && status.smsConfigured) {
        setChannel('sms');
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (resendLeft <= 0) return;
    const t = window.setTimeout(() => setResendLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendLeft]);

  const handleGoogleLogin = async (preserveTypedPhone = false) => {
    setError('');
    setLoadingGoogle(true);
    try {
      if (preserveTypedPhone && phoneInfo.valid) {
        sessionStorage.setItem(PREFILL_PHONE_KEY, phoneInfo.local11);
      } else {
        sessionStorage.removeItem(PREFILL_PHONE_KEY);
      }
    } catch {
      // ignore storage errors
    }
    try {
      const profile = await signInWithGoogle();
      showToast(
        profile.profileCompleted
          ? `أهلاً بعودتك يا ${profile.name}!`
          : 'أهلاً بيك في الدولي — كمّل بياناتك في ثانية'
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'تعذر تسجيل الدخول بجوجل';
      if (msg.includes('popup-closed-by-user') || msg.includes('cancelled-popup-request')) {
        setError('اتقفل شباك Google قبل إكمال الدخول — جرّب تاني');
      } else if (msg.includes('popup-blocked')) {
        setError('المتصفح منع النافذة المنبثقة — اسمح بالـ Popups وجرّب تاني');
      } else {
        setError(formatFirestoreErrorForUser(e, 'تعذر تسجيل الدخول بجوجل'));
      }
    } finally {
      setLoadingGoogle(false);
    }
  };

  const handleAppleLogin = async (preserveTypedPhone = false) => {
    setError('');
    setLoadingApple(true);
    try {
      if (preserveTypedPhone && phoneInfo.valid) {
        sessionStorage.setItem(PREFILL_PHONE_KEY, phoneInfo.local11);
      } else {
        sessionStorage.removeItem(PREFILL_PHONE_KEY);
      }
    } catch {
      // ignore storage errors
    }
    try {
      const profile = await signInWithApple();
      showToast(
        profile.profileCompleted
          ? `أهلاً بعودتك يا ${profile.name}!`
          : 'أهلاً بيك في الدولي — كمّل بياناتك في ثانية'
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'تعذر تسجيل الدخول بحساب Apple';
      if (msg.includes('popup-closed-by-user') || msg.includes('cancelled-popup-request')) {
        setError('اتقفل شباك Apple قبل إكمال الدخول — جرّب تاني');
      } else if (msg.includes('operation-not-allowed')) {
        setError('خدمة Apple Sign-In تحتاج التفعيل من إعدادات Firebase Console → Authentication');
      } else if (msg.includes('popup-blocked')) {
        setError('المتصفح منع النافذة المنبثقة — اسمح بالـ Popups وجرّب تاني');
      } else {
        setError(formatFirestoreErrorForUser(e, 'تعذر تسجيل الدخول بحساب Apple'));
      }
    } finally {
      setLoadingApple(false);
    }
  };

  const requestPhoneOtp = async (chosenChannel: OtpChannel = channel) => {
    if (!phoneInfo.valid) {
      setError('اكتب رقم موبايل مصري صحيح (مثال: 01001234567)');
      return;
    }
    setError('');
    sessionStorage.setItem(PREFILL_PHONE_KEY, phoneInfo.local11);
    setSendingCode(true);

    const res = await sendPhoneOtp({
      phone: phoneInfo.local11,
      channel: chosenChannel,
      purpose: 'customer',
    });

    setSendingCode(false);

    if (!res.ok) {
      setOtpDispatched(false);
      setError(res.message || 'تعذر إرسال كود التحقق — حاول مرة أخرى');
      return;
    }

    setOtpDispatched(true);
    setOtpCode('');
    setResendLeft(res.cooldownSeconds ?? 60);
    setView('otp');
    showToast(
      chosenChannel === 'whatsapp'
        ? 'تم إرسال كود التحقق على واتساب'
        : 'تم إرسال كود التحقق في رسالة SMS'
    );
  };

  const handleSubmitPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    await requestPhoneOtp();
  };

  const verifyOtpCode = async (codeOverride?: string) => {
    const code = (codeOverride ?? otpCode).replace(/\D/g, '').slice(0, 6);
    setError('');
    if (!otpDispatched) {
      setError('اطلب إرسال الكود أولاً لتأكيد رقمك');
      return;
    }
    if (code.length < 6) {
      setError('اكتب الكود المكون من 6 أرقام');
      return;
    }
    if (verifyingOtp) return;
    setVerifyingOtp(true);

    const res = await verifyPhoneOtp({
      phone: phoneInfo.local11,
      code,
      purpose: 'customer',
    });

    if (!res.ok || !res.phone || !res.sessionToken) {
      setError(res.message || 'الكود غير صحيح — لازم تكتب الكود اللي وصلك في الرسالة');
      setVerifyingOtp(false);
      return;
    }

    try {
      const profile = await signInWithVerifiedPhone(res.phone, res.sessionToken);
      showToast(
        profile.profileCompleted
          ? `أهلاً بعودتك يا ${profile.name}!`
          : 'تم التحقق من رقمك بنجاح — كمّل اسمك'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إكمال تسجيل الدخول');
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await verifyOtpCode();
  };

  return (
    <div className="min-h-screen bg-white dark:bg-[#090D16]">
      {view === 'welcome' && (
        <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-between pb-6">
          <div>
            <div className="relative h-[46vh] min-h-[320px] max-h-[430px] w-full overflow-hidden">
              <img
                src={heroGrillImg}
                alt="أشهى المأكولات مع الدولي"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/15 to-black/75" />

              {/* Location Badge Only — No Skip */}
              <div className="absolute top-5 left-5 right-5 flex items-center justify-between">
                <div className="flex items-center gap-2 rounded-2xl bg-white/95 px-3 py-1.5 text-xs font-extrabold text-slate-900 shadow-soft">
                  <EgyptFlagBadge />
                  <span>مصر · طنطا</span>
                </div>
              </div>

              {/* Welcome Title Overlay */}
              <div className="absolute inset-x-0 bottom-12 flex flex-col items-center px-6 text-center">
                <h1 className="text-3xl font-black tracking-tight text-white drop-shadow-md">
                  أهلاً بك في
                </h1>
                <div className="mt-1.5 -rotate-2 rounded-2xl bg-dawly-600 px-6 py-1.5 text-3xl font-black text-white shadow-lift ring-2 ring-flame-400/70">
                  الدولي
                </div>
              </div>

              {/* Scalloped White Bottom Arch */}
              <svg
                viewBox="0 0 1440 120"
                preserveAspectRatio="none"
                className="pointer-events-none absolute -bottom-px left-0 right-0 h-11 w-full text-white dark:text-[#090D16]"
                aria-hidden="true"
              >
                <path
                  fill="currentColor"
                  d="M0,25 Q720,125 1440,25 L1440,120 L0,120 Z"
                />
              </svg>
            </div>

            {/* Tagline & Auth Actions */}
            <div className="px-6 pt-4 text-center">
              <p className="mx-auto max-w-xs text-sm font-semibold leading-6 text-slate-600 dark:text-slate-300">
                سجّل دخولك للطلب الفوري، متابعة المندوب على الخريطة، وحفظ عناوينك
              </p>

              <div className="mt-6 space-y-3">
                <button
                  type="button"
                  onClick={() => void handleAppleLogin(false)}
                  disabled={loadingApple || loadingGoogle}
                  className="flex min-h-[54px] w-full items-center justify-center gap-3 rounded-full bg-black px-5 py-3.5 text-sm font-black text-white shadow-xs transition hover:bg-neutral-900 active:scale-[0.98] disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-slate-100"
                >
                  {loadingApple ? (
                    <Loader2 size={18} className="animate-spin" />
                  ) : (
                    <AppleIcon />
                  )}
                  <span>{loadingApple ? 'جاري فتح حساب Apple...' : 'المتابعة باستخدام Apple'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleGoogleLogin(false)}
                  disabled={loadingGoogle || loadingApple}
                  className="flex min-h-[54px] w-full items-center justify-center gap-3 rounded-full border border-slate-300 bg-white px-5 py-3.5 text-sm font-black text-slate-900 shadow-xs transition hover:border-dawly-500 hover:bg-dawly-50/40 active:scale-[0.98] disabled:opacity-50 dark:border-slate-700 dark:bg-[#111726] dark:text-white dark:hover:border-dawly-400"
                >
                  {loadingGoogle ? (
                    <Loader2 size={18} className="animate-spin text-dawly-500" />
                  ) : (
                    <GoogleIcon />
                  )}
                  <span>{loadingGoogle ? 'جاري فتح حساب Google...' : 'المتابعة باستخدام Google'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setView('phone');
                  }}
                  className="flex min-h-[54px] w-full items-center justify-center gap-3 rounded-full border border-slate-300 bg-white px-5 py-3.5 text-sm font-black text-slate-900 shadow-xs transition hover:border-dawly-500 hover:bg-dawly-50/40 active:scale-[0.98] dark:border-slate-700 dark:bg-[#111726] dark:text-white dark:hover:border-dawly-400"
                >
                  <Phone size={18} className="text-dawly-600 dark:text-dawly-300" />
                  <span>
                    {otpStatus && !otpStatus.whatsappConfigured && otpStatus.smsConfigured
                      ? 'تسجيل الدخول برقم الموبايل (SMS)'
                      : otpStatus && otpStatus.whatsappConfigured && !otpStatus.smsConfigured
                        ? 'تسجيل الدخول برقم الموبايل (واتساب)'
                        : 'تسجيل الدخول برقم الموبايل (واتساب / SMS)'}
                  </span>
                </button>
              </div>

              {error && (
                <div className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-xs font-bold text-red-600 dark:bg-red-900/30 dark:text-red-300">
                  {error}
                </div>
              )}
            </div>
          </div>

          <div className="px-6 pt-6 text-center text-[11px] font-medium text-slate-400">
            حسابك محمي بالكامل — بالمتابعة أنت توافق على{' '}
            <button
              type="button"
              onClick={() => navigate({ name: 'terms' })}
              className="font-bold text-dawly-600 underline underline-offset-2 dark:text-dawly-400"
            >
              الشروط والأحكام
            </button>{' '}
            و{' '}
            <button
              type="button"
              onClick={() => navigate({ name: 'privacy' })}
              className="font-bold text-dawly-600 underline underline-offset-2 dark:text-dawly-400"
            >
              سياسة الخصوصية
            </button>
          </div>
        </div>
      )}

      {view === 'phone' && (
        <div className="mx-auto flex min-h-screen w-full max-w-md flex-col px-5 pb-8 pt-6">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setError('');
                setRawPhone('');
                setOtpCode('');
                setOtpDispatched(false);
                try {
                  sessionStorage.removeItem(PREFILL_PHONE_KEY);
                } catch {
                  // ignore
                }
                setView('welcome');
              }}
              className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-800 shadow-xs transition active:scale-90 dark:border-slate-700 dark:bg-[#111726] dark:text-white"
              aria-label="رجوع"
            >
              <ChevronRight size={20} />
            </button>
            <Logo size="sm" />
          </div>

          <form onSubmit={handleSubmitPhone} className="mt-8 flex flex-1 flex-col">
            <h2 className="text-2xl font-black text-slate-900 dark:text-white">
              اكتب رقم موبايلك
            </h2>
            <p className="mt-1.5 text-sm font-medium text-slate-500 dark:text-slate-400">
              اختر طريقة استلام كود التحقق — لازم تكتب الكود اللي يوصلك في الرسالة بالظبط
            </p>

            {/* Channel selector: WhatsApp or SMS */}
            <div className="mt-6 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setChannel('whatsapp');
                  setError('');
                }}
                className={`flex min-h-[50px] items-center justify-center gap-2 rounded-2xl border-2 px-3 text-xs font-black transition ${
                  channel === 'whatsapp'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-[#111726] dark:text-slate-300'
                }`}
              >
                <MessageCircle size={16} />
                كود على واتساب
              </button>
              <button
                type="button"
                onClick={() => {
                  setChannel('sms');
                  setError('');
                }}
                className={`flex min-h-[50px] items-center justify-center gap-2 rounded-2xl border-2 px-3 text-xs font-black transition ${
                  channel === 'sms'
                    ? 'border-dawly-600 bg-dawly-50 text-dawly-700 dark:bg-dawly-950/40 dark:text-dawly-300'
                    : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-[#111726] dark:text-slate-300'
                }`}
              >
                <MessageSquare size={16} />
                رسالة SMS
              </button>
            </div>

            {/* Egypt +20 Input */}
            <div
              dir="ltr"
              className="mt-5 flex items-center gap-3 rounded-2xl border-2 border-slate-300 bg-white px-4 py-3 transition focus-within:border-dawly-600 dark:border-slate-700 dark:bg-[#111726] dark:focus-within:border-dawly-400"
            >
              <div className="flex items-center gap-2 border-r border-slate-200 pr-3 dark:border-slate-700">
                <EgyptFlagBadge />
                <span className="text-sm font-extrabold text-slate-700 dark:text-slate-200">
                  +20
                </span>
              </div>
              <div className="flex-1">
                <div className="text-[10px] font-bold text-slate-400">رقم الموبايل</div>
                <input
                  type="tel"
                  inputMode="numeric"
                  autoFocus
                  value={formatShort10(phoneInfo.short10)}
                  onChange={(e) => setRawPhone(e.target.value)}
                  placeholder="100 123 4567"
                  className="w-full bg-transparent text-base font-extrabold tracking-wide text-slate-900 outline-none placeholder:text-slate-300 tabular-nums dark:text-white dark:placeholder:text-slate-600"
                />
              </div>
            </div>

            {error && (
              <div className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-xs font-bold leading-5 text-red-600 dark:bg-red-900/30 dark:text-red-300">
                {error}
              </div>
            )}

            <div className="mt-6 space-y-3">
              <button
                type="submit"
                disabled={!phoneInfo.valid || sendingCode}
                className={`flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full text-sm font-black transition active:scale-[0.98] ${
                  phoneInfo.valid && !sendingCode
                    ? 'bg-dawly-600 text-white shadow-lift hover:bg-dawly-700'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed dark:bg-slate-800 dark:text-slate-500'
                }`}
              >
                {sendingCode ? (
                  <>
                    <Loader2 size={17} className="animate-spin" />
                    {channel === 'whatsapp' ? 'جاري إرسال واتساب...' : 'جاري إرسال SMS...'}
                  </>
                ) : channel === 'whatsapp' ? (
                  'إرسال كود التحقق على واتساب'
                ) : (
                  'إرسال كود التحقق (SMS)'
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleGoogleLogin(true)}
                disabled={loadingGoogle}
                className="flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-full border border-slate-200 bg-white px-4 text-xs font-extrabold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-[#111726] dark:text-slate-200"
              >
                <GoogleIcon />
                <span>أو سجّل دخول بـ Google مباشرة</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {view === 'otp' && (
        <div className="mx-auto flex min-h-screen w-full max-w-md flex-col px-5 pb-8 pt-6">
          <button
            type="button"
            onClick={() => {
              setError('');
              setOtpCode('');
              setView('phone');
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-800 shadow-xs transition active:scale-90 dark:border-slate-700 dark:bg-[#111726] dark:text-white"
            aria-label="رجوع"
          >
            <ChevronRight size={20} />
          </button>

          <div className="mt-8">
            <h2 className="text-2xl font-black text-slate-900 dark:text-white">
              أدخل كود التحقق
            </h2>
            <p className="mt-1.5 text-sm font-medium text-slate-500 dark:text-slate-400">
              تم إرسال الكود عبر {channel === 'whatsapp' ? 'واتساب' : 'رسالة SMS'} إلى:{' '}
              <span className="font-black text-slate-800 dark:text-white tabular-nums" dir="ltr">
                {phoneInfo.e164}
              </span>
            </p>

            <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
              <div>
                <label className="mb-2.5 block text-xs font-extrabold text-slate-600 dark:text-slate-300">
                  الكود المرسل في الرسالة (6 أرقام)
                </label>
                <OtpDigitInput
                  value={otpCode}
                  onChange={setOtpCode}
                  onComplete={(code) => void verifyOtpCode(code)}
                  disabled={verifyingOtp}
                />
              </div>
              <button
                type="submit"
                disabled={verifyingOtp || otpCode.length < 6}
                className="btn-primary w-full !rounded-full !py-4"
              >
                {verifyingOtp ? 'جاري التحقق...' : 'تأكيد ودخول'}
              </button>
              <div className="flex items-center justify-center gap-4 pt-1">
                <button
                  type="button"
                  disabled={resendLeft > 0 || sendingCode}
                  onClick={() => void requestPhoneOtp(channel)}
                  className="inline-flex items-center gap-1.5 text-xs font-extrabold text-dawly-600 disabled:text-slate-400 dark:text-dawly-300"
                >
                  <RefreshCw size={13} className={sendingCode ? 'animate-spin' : ''} />
                  {resendLeft > 0
                    ? `إعادة الإرسال بعد ${resendLeft} ثانية`
                    : `إعادة إرسال (${channel === 'whatsapp' ? 'واتساب' : 'SMS'})`}
                </button>
              </div>
            </form>

            {error && (
              <div className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-xs font-bold text-red-600 dark:bg-red-900/30 dark:text-red-300">
                {error}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function CompleteProfileScreen() {
  const { user, completeProfile, logout, showToast } = useApp();
  const [name, setName] = useState(user?.name && user.name !== 'عميل الدولي' ? user.name : '');
  const [phone, setPhone] = useState(() => {
    if (user?.phone) return user.phone;
    try {
      return sessionStorage.getItem(PREFILL_PHONE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    setName(user?.name && user.name !== 'عميل الدولي' ? user.name : '');
    if (user?.phone) {
      setPhone(user.phone);
      return;
    }
    try {
      const savedPrefill = sessionStorage.getItem(PREFILL_PHONE_KEY) || '';
      setPhone(savedPrefill);
    } catch {
      setPhone('');
    }
  }, [user?.uid, user?.name, user?.phone]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (name.trim().length < 2) {
      setError('اكتب اسمك الكامل (حرفين على الأقل)');
      return;
    }
    if (!isValidEgyptianPhone(phone)) {
      setError('اكتب رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01)');
      return;
    }
    setSaving(true);
    try {
      await completeProfile(name.trim(), phone.trim());
      sessionStorage.removeItem(PREFILL_PHONE_KEY);
      showToast(`تم حفظ بياناتك يا ${name.trim()} — أهلاً بيك!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حصل خطأ — حاول تاني');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 dark:bg-[#090D16]">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 py-8">
        <div className="mb-6 flex justify-center">
          <Logo size="md" />
        </div>

        <form onSubmit={submit} className="card space-y-4 p-6 shadow-lift">
          <div className="flex items-center gap-3">
            {user?.avatar_url ? (
              <img
                src={user.avatar_url}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="h-14 w-14 shrink-0 rounded-full border-2 border-dawly-500 object-cover"
              />
            ) : (
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-dawly-50 text-dawly-600 dark:bg-dawly-950/50">
                <User size={24} />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-lg font-black text-slate-900 dark:text-white">أكمل بياناتك</div>
              {user?.phone && (
                <div className="truncate text-xs text-slate-500 dark:text-slate-400" dir="ltr">
                  {user.phone}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-2xl bg-emerald-50 px-3.5 py-2.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
            <ShieldCheck size={15} className="shrink-0" />
            <span>خطوة واحدة عشان المندوب يعرف يكلمك أول ما يوصل</span>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-extrabold text-slate-700 dark:text-slate-200">
              الاسم بالكامل
            </label>
            <div className="relative">
              <User size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-dawly-500" />
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                placeholder="مثال: أحمد محمد"
                className="input-field pr-10"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                رقم الموبايل (للتواصل مع المندوب)
              </label>
              {user?.phone && isValidEgyptianPhone(user.phone) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <CheckCircle2 size={11} />
                  تم التحقق
                </span>
              )}
            </div>
            <div className="relative">
              <Phone size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-dawly-500" />
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))}
                inputMode="numeric"
                dir="ltr"
                maxLength={11}
                placeholder="01000000000"
                className="input-field pr-10 text-left tracking-wider tabular-nums"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-2xl bg-red-50 px-4 py-3 text-xs font-bold text-red-600 dark:bg-red-900/30 dark:text-red-300">
              {error}
            </div>
          )}

          <button type="submit" disabled={saving} className="btn-primary w-full !rounded-full !py-4 shadow-lift">
            <CheckCircle2 size={18} />
            {saving ? 'جاري الحفظ...' : 'حفظ والدخول للتطبيق'}
          </button>

          <button
            type="button"
            onClick={() => void logout()}
            className="w-full text-center text-xs font-bold text-slate-400 hover:text-dawly-600"
          >
            استخدام حساب تاني
          </button>
        </form>
      </div>
    </div>
  );
}
