import { useState } from 'react';
import {
  ShoppingCart,
  Bell,
  Sun,
  Moon,
  User as UserIcon,
} from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { logoCrestImg } from '@/lib/assets';

export function TopBar() {
  const {
    route,
    navigate,
    user,
    cartCount,
    unreadCount,
    dark,
    toggleDark,
  } = useApp();
  const [logoSrc, setLogoSrc] = useState('/logo.jpeg');

  const navItems = [
    { label: 'الرئيسية', active: route.name === 'home', onClick: () => navigate({ name: 'home' }) },
    { label: 'المطاعم', active: route.name === 'food', onClick: () => navigate({ name: 'food' }) },
    { label: 'الماركت', active: route.name === 'market', onClick: () => navigate({ name: 'market' }) },
    { label: 'ابعت حاجة', active: route.name === 'send-package', onClick: () => navigate({ name: 'send-package' }) },
    { label: 'طلباتي', active: route.name === 'orders', onClick: () => navigate({ name: 'orders' }) },
  ];

  return (
    <header className="sticky top-0 z-40 hidden border-b border-slate-200/70 bg-white/90 backdrop-blur-xl md:block dark:border-slate-800/80 dark:bg-[#080C14]/90">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 lg:gap-8 lg:px-6">
        {/* Zone 1: Single Brand Wordmark */}
        <button
          type="button"
          onClick={() => navigate({ name: 'home' })}
          className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-right transition active:scale-[0.98] lg:gap-2.5"
        >
          <img
            src={logoSrc}
            alt="الدولي"
            onError={() => {
              if (logoSrc !== logoCrestImg) setLogoSrc(logoCrestImg);
            }}
            className="h-9 w-9 rounded-xl border border-dawly-500/20 object-cover shadow-sm"
          />
          <span className="text-lg font-black tracking-tight text-dawly-600 lg:text-xl dark:text-dawly-400">
            الدولي
          </span>
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav className="flex items-center gap-3 lg:gap-7" aria-label="التنقل الرئيسي">
          {navItems.map((item) => (
            <button
              type="button"
              key={item.label}
              onClick={item.onClick}
              className={`relative shrink-0 whitespace-nowrap py-1.5 text-xs font-extrabold transition-colors lg:text-sm ${
                item.active
                  ? 'text-dawly-600 dark:text-dawly-400'
                  : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              {item.label}
              {item.active && (
                <span className="absolute inset-x-0 -bottom-3 h-0.5 rounded-full bg-dawly-600 dark:bg-dawly-400" />
              )}
            </button>
          ))}
        </nav>

        {/* Zone 3: Action Cluster */}
        <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
          <button
            type="button"
            onClick={toggleDark}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 lg:h-10 lg:w-10 dark:text-slate-300 dark:hover:bg-slate-800/80"
            aria-label="تبديل المظهر"
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          <button
            type="button"
            onClick={() => navigate({ name: 'notifications' })}
            className="relative flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 transition hover:bg-slate-100 lg:h-10 lg:w-10 dark:text-slate-300 dark:hover:bg-slate-800/80"
            aria-label="الإشعارات"
          >
            <Bell size={18} />
            {unreadCount > 0 && (
              <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-dawly-600 px-1 text-[10px] font-black text-white tabular-nums">
                {unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => navigate({ name: 'cart' })}
            className="relative flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200/90 bg-slate-50/70 px-2.5 text-xs font-extrabold text-slate-800 transition hover:border-dawly-500 hover:bg-white lg:h-10 lg:gap-2 lg:px-3.5 dark:border-slate-700 dark:bg-[#101725] dark:text-slate-100"
          >
            <ShoppingCart size={16} className="text-dawly-600 dark:text-dawly-400" />
            <span>السلة</span>
            {cartCount > 0 && (
              <span className="rounded-md bg-dawly-600 px-1.5 py-0.5 text-[10px] font-black text-white tabular-nums">
                {cartCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => navigate(user ? { name: 'account' } : { name: 'login' })}
            className="btn-primary !min-h-[36px] !rounded-xl !px-3 !py-1.5 !text-xs lg:!min-h-[40px] lg:!px-4 lg:!py-2"
          >
            <UserIcon size={15} className="shrink-0" />
            <span className="max-w-[92px] truncate lg:max-w-[140px]">
              {user ? user.name.split(' ')[0] : 'تسجيل الدخول'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
