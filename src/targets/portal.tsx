import { Suspense, lazy, useEffect, useState } from 'react';
import { StaffAuthProvider, useStaffAuth } from '@/lib/staff-auth';
import { getPortalRoleFromPath, PORTAL_CHANGE_EVENT, type PortalRole } from '@/lib/portal-nav';
import {
  AccessDenied,
  applyPortalDocumentMeta,
  applyStoredTheme,
  DashboardLoader,
  PortalHub,
} from '@/components/PortalShared';

const RestaurantDashboard = lazy(() =>
  import('@/screens/RestaurantDashboard').then((m) => ({ default: m.RestaurantDashboard }))
);
const AdminDashboard = lazy(() =>
  import('@/screens/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);

function PortalRoot() {
  const { session, loading, signOut } = useStaffAuth();
  const [portalRole, setPortalRole] = useState<PortalRole | null>(() => getPortalRoleFromPath());

  useEffect(() => {
    applyStoredTheme();
  }, []);

  useEffect(() => {
    const syncPath = () => setPortalRole(getPortalRoleFromPath());
    const onPortalEvt = (e: Event) => {
      const next = (e as CustomEvent<PortalRole | null>).detail;
      setPortalRole(next === 'restaurant' || next === 'admin' ? next : null);
    };
    window.addEventListener('popstate', syncPath);
    window.addEventListener(PORTAL_CHANGE_EVENT, onPortalEvt);
    return () => {
      window.removeEventListener('popstate', syncPath);
      window.removeEventListener(PORTAL_CHANGE_EVENT, onPortalEvt);
    };
  }, []);

  useEffect(() => {
    applyPortalDocumentMeta(portalRole ?? 'portal');
  }, [portalRole]);

  if (portalRole === 'restaurant' || portalRole === 'admin') {
    if (loading) return <DashboardLoader />;
    if (session && session.role !== portalRole) {
      return <AccessDenied onSignOutOther={() => signOut()} />;
    }
    return (
      <Suspense fallback={<DashboardLoader />}>
        {portalRole === 'restaurant' ? <RestaurantDashboard /> : <AdminDashboard />}
      </Suspense>
    );
  }

  return <PortalHub />;
}

export default function PortalEntry() {
  return (
    <StaffAuthProvider>
      <PortalRoot />
    </StaffAuthProvider>
  );
}
