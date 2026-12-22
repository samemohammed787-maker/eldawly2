import { Home, ClipboardList, ShoppingCart, User } from 'lucide-react';
import { useApp } from '@/lib/app-context';

const TABS = [
  { name: 'home', label: 'الرئيسية', icon: Home },
  { name: 'orders', label: 'طلباتي', icon: ClipboardList },
  { name: 'cart', label: 'السلة', icon: ShoppingCart },
  { name: 'account', label: 'حسابي', icon: User },
] as const;

export function BottomNav() {
  const { route, navigate, cartCount } = useApp();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(0.85rem,env(safe-area-inset-bottom))] md:hidden">
      <nav
        aria-label="التنقل السفلي"
        className="pointer-events-auto mx-auto flex h-16 max-w-[348px] items-center justify-between rounded-full bg-[#111111] px-2.5 shadow-[0_14px_34px_rgba(17,17,17,0.34)] ring-1 ring-white/10"
      >
        {TABS.map((t) => {
          const active = route.name === t.name;
          return (
            <button
              type="button"
              key={t.name}
              onClick={() => navigate({ name: t.name })}
              aria-label={t.label}
              aria-current={active ? 'page' : undefined}
              className={`relative flex h-12 w-12 items-center justify-center rounded-full transition-all duration-150 active:scale-95 ${
                active
                  ? 'bg-[#E1262D] text-white shadow-[0_6px_18px_rgba(225,38,45,0.45)]'
                  : 'text-[#8F8980] hover:text-white'
              }`}
            >
              <t.icon size={21} strokeWidth={active ? 2.25 : 1.9} />
              {t.name === 'cart' && cartCount > 0 && (
                <span
                  className={`absolute -top-0.5 right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-black tabular-nums shadow-xs ${
                    active ? 'bg-white text-[#111111]' : 'bg-[#E1262D] text-white'
                  }`}
                >
                  {cartCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
