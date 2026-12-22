import {
  ChevronRight,
  Moon,
  Sun,
  Bell,
  MapPin,
  Heart,
  Headphones,
  ClipboardList,
  LogIn,
  LogOut,
  Globe,
  Pencil,
  ShieldCheck,
  FileText,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '@/lib/app-context';
import { auth, fetchUserOrders } from '@/lib/firebase';
import {
  fetchSupportTicketsFromServer,
  mergeTickets,
  subscribeCustomerSupportTickets,
} from '@/lib/support-api';
import { supabase } from '@/lib/supabase';
import { Logo, PageHeader, SafeImage } from '@/components/ui';
import { LOCATION_LABEL } from '@/lib/utils';

export function AccountScreen() {
  const {
    user,
    navigate,
    dark,
    toggleDark,
    logout,
    deleteAccount,
    unreadCount,
    favorites,
    language,
    toggleLanguage,
    updateProfileName,
    showToast,
  } = useApp();
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [ordersCount, setOrdersCount] = useState<number | null>(null);
  const [supportUnreadCount, setSupportUnreadCount] = useState(0);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    const uid = user?.uid;
    setOrdersCount(uid ? null : 0);
    setSupportUnreadCount(0);
    if (!uid) {
      return;
    }
    let alive = true;
    const loadCount = async () => {
      if (auth.currentUser) {
        const list = await fetchUserOrders(uid).catch(() => []);
        if (alive) setOrdersCount(list.length);
        return;
      }
      const { data } = await supabase
        .from('orders')
        .select('id')
        .eq('user_id', uid)
        .limit(200);
      if (alive) setOrdersCount(Array.isArray(data) ? data.length : 0);
    };
    void loadCount();

    let fbList: Awaited<ReturnType<typeof fetchSupportTicketsFromServer>> = [];
    let srvList: Awaited<ReturnType<typeof fetchSupportTicketsFromServer>> = [];
    const recomputeUnread = () => {
      if (!alive) return;
      const merged = mergeTickets([srvList, fbList]).filter((t) => t.userId === uid);
      setSupportUnreadCount(
        merged.reduce((sum, t) => sum + (t.customerUnreadCount || 0), 0)
      );
    };
    void fetchSupportTicketsFromServer(30, 'customer').then((list) => {
      srvList = list.filter((t) => t.userId === uid);
      recomputeUnread();
    });
    const unsubTickets = subscribeCustomerSupportTickets(uid, (list) => {
      fbList = list.filter((t) => t.userId === uid);
      recomputeUnread();
    });

    return () => {
      alive = false;
      unsubTickets();
    };
  }, [user?.uid]);

  const saveName = async () => {
    if (!user || !nameDraft.trim()) return;
    try {
      await updateProfileName(nameDraft.trim());
      showToast('تم حفظ الاسم');
      setEditingName(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'حصل خطأ — جرب تاني', 'error');
    }
  };

  const LINKS = [
    { icon: ClipboardList, label: 'طلباتي', route: { name: 'orders' } as const, badge: 0 },
    { icon: MapPin, label: 'عناويني', route: { name: 'addresses' } as const, badge: 0 },
    { icon: Heart, label: 'المفضلة', route: { name: 'favorites' } as const, badge: 0 },
    { icon: Bell, label: 'الإشعارات', route: { name: 'notifications' } as const, badge: unreadCount },
    { icon: Headphones, label: 'الدعم والشكاوى', route: { name: 'support' } as const, badge: supportUnreadCount },
    { icon: ShieldCheck, label: 'سياسة الخصوصية', route: { name: 'privacy' } as const, badge: 0 },
    { icon: FileText, label: 'الشروط والأحكام', route: { name: 'terms' } as const, badge: 0 },
  ];

  return (
    <div className="min-h-screen pb-28">
      <PageHeader title="حسابي" showBack={false} />
      <div className="mx-auto max-w-2xl px-4 py-4">
        {/* Profile card */}
        <div className="card overflow-hidden p-0">
          <div className="bg-gradient-to-l from-[#991B1B] via-[#DC1E26] to-[#E11D48] px-5 pb-12 pt-5 text-white">
            <div className="flex items-center gap-3.5">
              {user?.avatar_url ? (
                <SafeImage
                  src={user.avatar_url}
                  alt={user.name}
                  className="h-16 w-16 shrink-0 rounded-full object-cover ring-2 ring-white/50"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-white/20 text-2xl font-black backdrop-blur">
                  {user ? user.name.charAt(0) : '؟'}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-lg font-black">{user ? user.name : 'زائر'}</span>
                  {user && (
                    <button
                      type="button"
                      onClick={() => {
                        setNameDraft(user.name);
                        setEditingName(true);
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/20 transition active:scale-95"
                      aria-label="تعديل الاسم"
                    >
                      <Pencil size={13} />
                    </button>
                  )}
                </div>
                {editingName && (
                  <div className="mt-2 flex gap-1.5">
                    <input
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      placeholder="اكتب اسمك"
                      className="input-field !py-1.5 !text-xs text-gray-900"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={saveName}
                      className="min-h-[38px] rounded-xl bg-white px-3 text-xs font-black text-dawly-600"
                    >
                      حفظ
                    </button>
                  </div>
                )}
                <div className="mt-0.5 text-xs font-semibold opacity-95" dir="ltr">
                  {user ? user.phone || 'لم يُضف رقم موبايل' : 'سجّل دخول لطلبك القادم'}
                </div>
              </div>
            </div>
          </div>
          <div className="-mt-8 px-4 pb-4">
            <div className="card grid grid-cols-3 divide-x divide-x-reverse divide-gray-100 p-4 dark:divide-gray-800">
              <Stat label="نقاط المكافآت" value={user ? String(user.points) : '0'} />
              <Stat label="الطلبات" value={ordersCount === null ? '—' : String(ordersCount)} />
              <Stat label="المفضلة" value={String(favorites.length)} />
            </div>
          </div>
        </div>

        {!user && (
          <button type="button" onClick={() => navigate({ name: 'login' })} className="btn-primary mt-4 w-full">
            <LogIn size={16} />
            تسجيل الدخول
          </button>
        )}

        {/* Links */}
        <div className="card mt-4 divide-y divide-gray-100 overflow-hidden dark:divide-gray-800">
          {LINKS.map((l) => (
            <button
              type="button"
              key={l.label}
              onClick={() => navigate(l.route)}
              className="flex min-h-[52px] w-full items-center gap-3 px-4 py-3.5 transition active:bg-gray-50 dark:active:bg-gray-800/50"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-dawly-50 text-dawly-500 dark:bg-dawly-900/40">
                <l.icon size={17} />
              </div>
              <span className="flex-1 text-right text-sm font-bold">{l.label}</span>
              {l.badge > 0 && (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-dawly-500 px-1.5 text-[10px] font-black text-white">
                  {l.badge}
                </span>
              )}
              <ChevronRight size={16} className="rotate-180 text-gray-300" />
            </button>
          ))}
        </div>

        {/* Settings */}
        <div className="card mt-4 divide-y divide-gray-100 overflow-hidden dark:divide-gray-800">
          <button type="button" onClick={toggleDark} className="flex min-h-[52px] w-full items-center gap-3 px-4 py-3.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gray-100 text-gray-500 dark:bg-gray-800">
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </div>
            <span className="flex-1 text-right text-sm font-bold">الوضع الليلي</span>
            <div className={`flex h-6 w-11 items-center rounded-full p-0.5 transition ${dark ? 'bg-dawly-500' : 'bg-gray-300 dark:bg-gray-700'}`}>
              <div className={`h-5 w-5 rounded-full bg-white transition-transform ${dark ? '-translate-x-5' : ''}`} />
            </div>
          </button>
          <button type="button" onClick={toggleLanguage} className="flex min-h-[52px] w-full items-center gap-3 px-4 py-3.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gray-100 text-gray-500 dark:bg-gray-800">
              <Globe size={17} />
            </div>
            <span className="flex-1 text-right text-sm font-bold">اللغة</span>
            <span className="text-xs font-bold text-gray-400">{language === 'ar' ? 'العربية' : 'English'}</span>
          </button>
        </div>

        {user && (
          <div className="mt-4 space-y-2.5">
            <button
              type="button"
              onClick={() => void logout()}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-red-50 py-3.5 text-sm font-bold text-red-500 transition active:scale-[0.98] dark:bg-red-900/30"
            >
              <LogOut size={16} />
              تسجيل الخروج
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-2xl border border-red-200/80 py-2.5 text-xs font-extrabold text-red-600 transition hover:bg-red-50 active:scale-[0.98] dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/30"
            >
              <Trash2 size={14} />
              حذف الحساب نهائياً
            </button>
          </div>
        )}

        <div className="mt-6 flex flex-col items-center text-center">
          <Logo size="sm" />
          <div className="mt-2 text-[10px] text-gray-400">{LOCATION_LABEL}</div>
        </div>
      </div>

      {confirmDeleteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-5 backdrop-blur-sm"
          onClick={() => !deletingAccount && setConfirmDeleteOpen(false)}
        >
          <div
            className="card w-full max-w-sm p-5 text-center animate-fade-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/40">
              <Trash2 size={22} />
            </div>
            <div className="mt-3 text-base font-black text-slate-900 dark:text-white">
              تأكيد حذف الحساب نهائياً؟
            </div>
            <p className="mt-2 text-xs leading-6 text-slate-500 dark:text-slate-300">
              سيتم حذف ملفك الشخصي وعناوينك المحفوظة والمفضلة والإشعارات بشكل دائم ولا يمكن التراجع عن هذه الخطوة.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setConfirmDeleteOpen(false)}
                className="btn-outline flex-1 !py-2.5 !text-xs"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={async () => {
                  setDeletingAccount(true);
                  try {
                    await deleteAccount();
                    setConfirmDeleteOpen(false);
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'تعذر حذف الحساب', 'error');
                  } finally {
                    setDeletingAccount(false);
                  }
                }}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-red-600 py-2.5 text-xs font-extrabold text-white transition hover:bg-red-700 disabled:opacity-50"
              >
                {deletingAccount ? 'جاري الحذف...' : 'نعم، احذف الحساب'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-2 text-center">
      <div className="text-lg font-black text-dawly-600 dark:text-dawly-300 tabular-nums">{value}</div>
      <div className="text-[10px] text-gray-400">{label}</div>
    </div>
  );
}
