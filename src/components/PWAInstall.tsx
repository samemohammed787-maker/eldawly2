import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

export function OfflineIndicator() {
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-[75] flex items-center justify-center gap-2 bg-amber-500 px-4 py-2 text-xs font-extrabold text-white shadow-soft"
    >
      <WifiOff size={14} />
      <span>أنت غير متصل بالإنترنت — يتم عرض البيانات المحفوظة</span>
    </div>
  );
}
