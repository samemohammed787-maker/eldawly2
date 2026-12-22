import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { SplashScreen as CapSplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { AlertTriangle, ExternalLink } from 'lucide-react';
import TargetEntry from '@app-entry';
import { MapsProvider } from '@/components/Maps';
import { OfflineIndicator } from '@/components/PWAInstall';
import { APP_TARGET } from '@/lib/portal-nav';

function MapsQuotaBanner() {
  const [quotaError, setQuotaError] = useState(false);

  useEffect(() => {
    const handler = () => setQuotaError(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  if (!quotaError) return null;

  return (
    <div className="sticky top-0 z-[72] flex max-w-full flex-wrap items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/90 dark:text-amber-100">
      <AlertTriangle size={14} className="shrink-0 text-amber-600" />
      <span>مفتاح Google Maps التجريبي وصل للحد المجاني.</span>
      <a
        href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-extrabold underline"
      >
        تفاصيل ترقية المفتاح
        <ExternalLink size={12} />
      </a>
    </div>
  );
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'حدث خطأ غير متوقع' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[El Dawly] UI ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#F6F7F9] px-6 text-center dark:bg-[#080C14]">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400">
            <AlertTriangle size={30} />
          </div>
          <div className="mt-4 text-lg font-black text-slate-900 dark:text-white">
            حصلت مشكلة مؤقتة في تحميل الصفحة
          </div>
          <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn-primary mt-5 !text-xs"
          >
            إعادة تحميل التطبيق
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    void StatusBar.setStyle({ style: Style.Light }).catch(() => {});
    if (Capacitor.getPlatform() === 'android') {
      void StatusBar.setBackgroundColor({
        color: APP_TARGET === 'courier' ? '#111111' : '#DC1E26',
      }).catch(() => {});
    }
    void CapSplashScreen.hide().catch(() => {});
  }, []);

  return (
    <AppErrorBoundary>
      <MapsProvider>
        <OfflineIndicator />
        <MapsQuotaBanner />
        <TargetEntry />
      </MapsProvider>
    </AppErrorBoundary>
  );
}
