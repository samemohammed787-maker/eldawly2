import { useEffect, useState } from 'react';
import { ShieldAlert, Store, ShieldCheck, ArrowLeft, Sun, Moon } from 'lucide-react';
import { navigateToPortal, type PortalRole } from '@/lib/portal-nav';
import { logoCrestImg } from '@/lib/assets';

export const DARK_STORAGE_KEY = 'dawly_dark';

export const PORTAL_META: Record<
  PortalRole | 'customer' | 'portal',
  { title: string; appleTitle: string; themeColor: string }
> = {
  customer: {
    title: 'الدولي - El Dawly | توصيل طنطا',
    appleTitle: 'الدولي',
    themeColor: '#DC1E26',
  },
  courier: {
    title: 'مندوب الدولي - El Dawly Courier',
    appleTitle: 'مندوب الدولي',
    themeColor: '#111111',
  },
  restaurant: {
    title: 'الدولي - لوحة المطعم',
    appleTitle: 'مطعم الدولي',
    themeColor: '#DC1E26',
  },
  admin: {
    title: 'الدولي - لوحة الإدارة',
    appleTitle: 'إدارة الدولي',
    themeColor: '#0F172A',
  },
  portal: {
    title: 'الدولي - بوابة المطاعم والإدارة',
    appleTitle: 'بوابة الدولي',
    themeColor: '#0F172A',
  },
};

export function applyStoredTheme(): boolean {
  try {
    const isDark = localStorage.getItem(DARK_STORAGE_KEY) === '1';
    document.documentElement.classList.toggle('dark', isDark);
    return isDark;
  } catch {
    return false;
  }
}

export function applyPortalDocumentMeta(key: PortalRole | 'customer' | 'portal') {
  const meta = PORTAL_META[key];
  document.title = meta.title;
  document.querySelectorAll('link[rel="manifest"]').forEach((el) => el.remove());

  const appleTitleEl = document.querySelector<HTMLMetaElement>(
    'meta[name="apple-mobile-web-app-title"]'
  );
  if (appleTitleEl) appleTitleEl.content = meta.appleTitle;

  const themeEl = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeEl) themeEl.content = meta.themeColor;

  const ogTitleEl = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
  if (ogTitleEl) ogTitleEl.content = meta.title;
}

export function DashboardLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9] dark:bg-[#080C14]">
      <div className="h-9 w-9 animate-spin rounded-full border-4 border-slate-200 border-t-[#DC1E26] dark:border-slate-800 dark:border-t-[#DC1E26]" />
    </div>
  );
}

export function AccessDenied({ onSignOutOther }: { onSignOutOther: () => void }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F6F7F9] px-6 text-center dark:bg-[#080C14]">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400">
        <ShieldAlert size={30} />
      </div>
      <h1 className="mt-4 text-lg font-black text-slate-900 dark:text-white">
        أنت مسجّل حالياً بحساب بوابة مختلفة
      </h1>
      <p className="mt-1.5 max-w-xs text-xs leading-6 text-slate-500 dark:text-slate-400">
        اضغط على تبديل الحساب لتسجيل الخروج من الجلسة الحالية والدخول بحساب هذه البوابة.
      </p>
      <div className="mt-5 flex gap-2">
        <button type="button" onClick={onSignOutOther} className="btn-primary !text-xs">
          تبديل الحساب
        </button>
      </div>
    </div>
  );
}

export function PortalHub() {
  const [dark, setDark] = useState<boolean>(() => applyStoredTheme());
  const [logoSrc, setLogoSrc] = useState('/logo.jpeg');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem(DARK_STORAGE_KEY, dark ? '1' : '0');
    } catch {
      // ignore storage failure
    }
  }, [dark]);

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F7F9] text-slate-900 dark:bg-[#080C14] dark:text-slate-100">
      <header className="border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-white/[0.08] dark:bg-[#080C14]/90">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-8 px-5 py-3.5 sm:px-6">
          <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
            <img
              src={logoSrc}
              alt="شعار الدولي"
              referrerPolicy="no-referrer"
              onError={() => {
                if (logoSrc !== logoCrestImg) setLogoSrc(logoCrestImg);
              }}
              className="h-9 w-9 rounded-xl border border-slate-200 object-cover dark:border-white/10"
            />
            <span className="text-lg font-black tracking-tight text-[#DC1E26] dark:text-[#FF5A60]">
              الدولي
            </span>
          </div>

          <button
            type="button"
            onClick={() => setDark((prev) => !prev)}
            aria-label={dark ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع الداكن'}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC1E26] dark:border-white/10 dark:bg-[#101725] dark:text-slate-200 dark:hover:border-white/20"
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-5 py-12 sm:px-6">
        <div className="w-full max-w-3xl">
          <div className="mx-auto max-w-xl text-center">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
              بوابة الشركاء والإدارة · طنطا
            </p>
            <h1 className="mt-2.5 text-balance text-2xl font-black tracking-tight text-slate-900 sm:text-4xl dark:text-white">
              اختر لوحة التحكم للمتابعة
            </h1>
            <p className="mt-3 text-sm leading-7 text-slate-600 dark:text-slate-400">
              دخول مخصص ومباشر لأصحاب المطاعم وفريق الإدارة لمتابعة الطلبات والمنيو والتشغيل اليومي.
            </p>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => navigateToPortal('restaurant')}
              className="group flex min-h-[196px] flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-6 text-right shadow-sm transition-all duration-150 hover:border-[#DC1E26]/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC1E26] active:scale-[0.99] dark:border-white/[0.08] dark:bg-[#101725] dark:hover:border-[#DC1E26]/60"
            >
              <div>
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#DC1E26]/10 text-[#DC1E26] dark:bg-[#DC1E26]/15 dark:text-[#FF6B70]">
                  <Store size={24} />
                </div>
                <h2 className="mt-5 text-lg font-black text-slate-900 dark:text-white">
                  لوحة المطعم
                </h2>
                <p className="mt-1.5 text-sm leading-6 text-slate-600 dark:text-slate-400">
                  استقبال الطلبات الجديدة، تحديث حالة التجهيز، وإدارة المنيو والأسعار.
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-xs font-extrabold text-[#DC1E26] dark:border-white/[0.06] dark:text-[#FF6B70]">
                <span className="whitespace-nowrap">دخول لوحة المطعم</span>
                <ArrowLeft
                  size={16}
                  className="transition-transform duration-150 group-hover:-translate-x-1"
                />
              </div>
            </button>

            <button
              type="button"
              onClick={() => navigateToPortal('admin')}
              className="group flex min-h-[196px] flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-6 text-right shadow-sm transition-all duration-150 hover:border-slate-900/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC1E26] active:scale-[0.99] dark:border-white/[0.08] dark:bg-[#101725] dark:hover:border-white/30"
            >
              <div>
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900/5 text-slate-800 dark:bg-white/10 dark:text-white">
                  <ShieldCheck size={24} />
                </div>
                <h2 className="mt-5 text-lg font-black text-slate-900 dark:text-white">
                  لوحة الإدارة
                </h2>
                <p className="mt-1.5 text-sm leading-6 text-slate-600 dark:text-slate-400">
                  متابعة العمليات اللحظية، إدارة المناديب والمطاعم، الدعم الفني والتقارير.
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-xs font-extrabold text-slate-900 dark:border-white/[0.06] dark:text-white">
                <span className="whitespace-nowrap">دخول لوحة الإدارة</span>
                <ArrowLeft
                  size={16}
                  className="transition-transform duration-150 group-hover:-translate-x-1"
                />
              </div>
            </button>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200/70 px-5 py-5 text-center text-xs text-slate-500 dark:border-white/[0.06] dark:text-slate-400">
        الدولي · إصدار الويب المخصص للشركاء والإدارة
      </footer>
    </div>
  );
}
