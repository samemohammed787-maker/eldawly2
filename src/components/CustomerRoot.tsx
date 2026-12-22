import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { CheckCircle2, AlertCircle, Info } from 'lucide-react';
import { AppProvider, PUBLIC_UNAUTH_ROUTES, useApp } from '@/lib/app-context';
import { applyPortalDocumentMeta } from '@/components/PortalShared';
import { TopBar } from '@/components/TopBar';
import { BottomNav } from '@/components/BottomNav';
import { OnboardingScreen, SplashScreen, LoginScreen, CompleteProfileScreen } from '@/screens/Auth';
import { HomeScreen } from '@/screens/Home';
import { VendorsScreen } from '@/screens/Vendors';
import { VendorScreen } from '@/screens/Vendor';
import { CartScreen } from '@/screens/Cart';
import { CheckoutScreen } from '@/screens/Checkout';
import { TrackingScreen } from '@/screens/Tracking';
import { OrdersScreen } from '@/screens/Orders';
import { OrderAnywhereScreen } from '@/screens/OrderAnywhere';
import { SendPackageScreen } from '@/screens/SendPackage';
import { AccountScreen } from '@/screens/Account';
import { AddressesScreen } from '@/screens/Addresses';
import { FavoritesScreen } from '@/screens/Favorites';
import { NotificationsScreen } from '@/screens/Notifications';
import { SupportScreen } from '@/screens/Support';
import { PrivacyPolicyScreen, TermsScreen } from '@/screens/Legal';

function ToastHost() {
  const { toasts } = useApp();
  const style = {
    success: 'bg-emerald-600',
    error: 'bg-red-600',
    info: 'bg-dawly-600',
  };
  const icon = {
    success: <CheckCircle2 size={16} />,
    error: <AlertCircle size={16} />,
    info: <Info size={16} />,
  };
  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-[70] flex flex-col items-center gap-2 px-4">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex max-w-sm items-center gap-2 rounded-2xl px-4 py-3 text-xs font-bold text-white shadow-lift animate-fade-up ${style[t.kind]}`}
        >
          {icon[t.kind]}
          {t.message}
        </div>
      ))}
    </div>
  );
}

function VendorSwitchModal() {
  const { pendingSwitch, cartVendor, confirmSwitchVendor, cancelSwitchVendor } = useApp();
  if (!pendingSwitch) return null;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/50 px-5 backdrop-blur-sm"
      onClick={cancelSwitchVendor}
    >
      <div
        className="card w-full max-w-sm p-5 text-center animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-base font-black text-slate-900 dark:text-white">بدء سلة جديدة؟</div>
        <p className="mt-2 text-xs leading-6 text-slate-500 dark:text-slate-300">
          سلتك فيها حالياً منتجات من{' '}
          <span className="font-extrabold text-slate-800 dark:text-white">
            {cartVendor?.name || 'متجر آخر'}
          </span>
          . هل عايز تفضيها وتضيف من{' '}
          <span className="font-extrabold text-dawly-600 dark:text-dawly-300">
            {pendingSwitch.vendor.name}
          </span>
          ؟
        </p>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={cancelSwitchVendor}
            className="btn-outline flex-1 !py-2.5 !text-xs"
          >
            خلي السلة الحالية
          </button>
          <button
            type="button"
            onClick={confirmSwitchVendor}
            className="btn-accent flex-1 !py-2.5 !text-xs"
          >
            ابدأ سلة جديدة
          </button>
        </div>
      </div>
    </div>
  );
}

function DawlyToastBridge() {
  const { showToast } = useApp();
  useEffect(() => {
    const handler = (e: Event) =>
      showToast((e as CustomEvent<string>).detail || 'تم', 'info');
    window.addEventListener('dawly-toast', handler);
    return () => window.removeEventListener('dawly-toast', handler);
  }, [showToast]);
  return null;
}

const AUTH_ROUTES = new Set(['splash', 'onboarding', 'login', 'complete-profile']);

function CustomerApp() {
  const { route, user, restoringSession, canGoBack, goBack } = useApp();

  const resolvedRoute = (() => {
    if (!restoringSession && !user && !PUBLIC_UNAUTH_ROUTES.has(route.name)) {
      return { name: 'login' } as const;
    }
    if (
      user &&
      !user.profileCompleted &&
      !PUBLIC_UNAUTH_ROUTES.has(route.name) &&
      route.name !== 'complete-profile'
    ) {
      return { name: 'complete-profile' } as const;
    }
    return route;
  })();

  const effectiveRouteName = resolvedRoute.name;
  const isAuthScreen = AUTH_ROUTES.has(effectiveRouteName);
  const showBottomNav =
    Boolean(user?.profileCompleted) &&
    ['home', 'search', 'orders', 'cart', 'account'].includes(effectiveRouteName);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapApp.addListener('backButton', ({ canGoBack: webviewCanGoBack }) => {
      if (canGoBack) {
        goBack();
      } else if (['home', 'login', 'onboarding', 'splash'].includes(effectiveRouteName)) {
        void CapApp.exitApp();
      } else if (webviewCanGoBack) {
        window.history.back();
      } else {
        goBack();
      }
    }).then((listener) => {
      handle = listener;
    });
    return () => {
      void handle?.remove();
    };
  }, [canGoBack, goBack, effectiveRouteName]);

  let screen: React.ReactNode;
  switch (resolvedRoute.name) {
    case 'splash':
      screen = <SplashScreen />;
      break;
    case 'onboarding':
      screen = <OnboardingScreen />;
      break;
    case 'login':
      screen = <LoginScreen />;
      break;
    case 'complete-profile':
      screen = <CompleteProfileScreen />;
      break;
    case 'home':
    case 'search':
      screen = <HomeScreen />;
      break;
    case 'food':
    case 'market':
    case 'pharmacy':
      screen = <VendorsScreen kind={resolvedRoute.name} />;
      break;
    case 'send-package':
      screen = <SendPackageScreen />;
      break;
    case 'veggies':
      screen = <HomeScreen />;
      break;
    case 'order-anywhere':
      screen = <OrderAnywhereScreen />;
      break;
    case 'vendor':
      screen = (
        <VendorScreen
          vendorType={resolvedRoute.vendorType}
          vendorId={resolvedRoute.vendorId}
          highlightProductId={resolvedRoute.highlightProductId}
          highlightItem={resolvedRoute.highlightItem}
        />
      );
      break;
    case 'cart':
      screen = <CartScreen />;
      break;
    case 'checkout':
      screen = <CheckoutScreen />;
      break;
    case 'tracking':
      screen = <TrackingScreen orderId={resolvedRoute.orderId} />;
      break;
    case 'orders':
      screen = <OrdersScreen />;
      break;
    case 'account':
      screen = <AccountScreen />;
      break;
    case 'addresses':
      screen = <AddressesScreen />;
      break;
    case 'favorites':
      screen = <FavoritesScreen />;
      break;
    case 'notifications':
      screen = <NotificationsScreen />;
      break;
    case 'support':
      screen = <SupportScreen />;
      break;
    case 'privacy':
      screen = <PrivacyPolicyScreen />;
      break;
    case 'terms':
      screen = <TermsScreen />;
      break;
    default:
      screen = <HomeScreen />;
  }

  return (
    <div className="min-h-screen">
      {!isAuthScreen && Boolean(user?.profileCompleted) && <TopBar />}
      <div className={isAuthScreen ? 'min-h-screen' : 'mx-auto min-h-screen max-w-6xl'}>
        {screen}
      </div>
      {showBottomNav && <BottomNav />}
    </div>
  );
}

export function CustomerRoot() {
  useEffect(() => {
    applyPortalDocumentMeta('customer');
  }, []);

  return (
    <AppProvider>
      <ToastHost />
      <VendorSwitchModal />
      <DawlyToastBridge />
      <CustomerApp />
    </AppProvider>
  );
}
