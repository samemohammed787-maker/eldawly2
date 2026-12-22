import { Bell, CheckCheck } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { PageHeader, EmptyState } from '@/components/ui';
import { timeAgo } from '@/lib/utils';

export function NotificationsScreen() {
  const { user, notifications, markNotificationRead, markAllNotificationsRead, showToast } = useApp();

  const markAll = async () => {
    if (!user) return;
    await markAllNotificationsRead();
    showToast('اتعلمت الكل مقروء', 'info');
  };

  return (
    <div className="min-h-screen pb-28">
      <PageHeader
        title="الإشعارات"
        right={
          notifications.some((n) => !n.is_read) ? (
            <button
              type="button"
              onClick={markAll}
              className="flex min-h-[40px] items-center gap-1 rounded-full bg-gray-100 px-3.5 text-xs font-bold text-gray-600 dark:bg-gray-800 dark:text-gray-300"
            >
              <CheckCheck size={14} />
              مقروء الكل
            </button>
          ) : undefined
        }
      />
      <div className="mx-auto max-w-2xl space-y-2.5 px-4 py-4">
        {notifications.length === 0 ? (
          <EmptyState icon={<Bell size={30} />} title="مفيش إشعارات" subtitle="هتلاقي هنا تحديثات طلباتك والعروض" />
        ) : (
          notifications.map((n) => (
            <button
              type="button"
              key={n.id}
              onClick={() => {
                if (!n.is_read) void markNotificationRead(n.id);
              }}
              className={`card flex w-full items-start gap-3 p-4 text-right transition active:scale-[0.99] ${
                !n.is_read ? 'border-r-4 border-flame-500 bg-dawly-50/30 dark:bg-dawly-950/20' : ''
              }`}
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-dawly-50 text-dawly-500 dark:bg-dawly-900/40">
                <Bell size={17} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-extrabold">{n.title}</div>
                  <div className="shrink-0 text-[10px] text-gray-400">{timeAgo(n.created_at)}</div>
                </div>
                <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{n.body}</div>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
