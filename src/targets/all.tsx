import { Suspense, lazy, useEffect, useState } from 'react';
import { StaffAuthProvider, useStaffAuth } from '@/lib/staff-auth';
import { getPortalRoleFromPath, PORTAL_CHANGE_EVENT, type PortalRole } from '@/lib/portal-nav';
import { CustomerRoot } from '@/components/CustomerRoot';
import {
  AccessDenied,
  applyPortalDocumentMeta,
  DashboardLoader,
} from '@/components/PortalShared';

const CourierDashboard = lazy(() =>
  import('@/screens/CourierDashboard').then((m) => ({ default: m.CourierDashboard }))
);
const RestaurantDashboard = lazy(() =>
  import('@/screens/RestaurantDashboard').then((m) => ({ default: m.RestaurantDashboard }))
);
const AdminDashboard = lazy(() =>
  import('@/screens/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);

function SecretDashboard({ role }: { role: PortalRole }) {
  return (
    <Suspense fallback={<DashboardLoader />}>
      {role === 'courier' ? (
        <CourierDashboard />
      ) : role === 'restaurant' ? (
        <RestaurantDashboard />
      ) : (
        <AdminDashboard />
      )}
    </Suspense>
  );
}

function UnifiedRoot() {
  const { session, loading, signOut } = useStaffAuth();
  const [portalRole, setPortalRole] = useState<PortalRole | null>(() => getPortalRoleFromPath());

  useEffect(() => {
    const syncPath = () => setPortalRole(getPortalRoleFromPath());
    const onPortalEvt = (e: Event) => {
      const next = (e as CustomEvent<PortalRole | null>).detail;
      setPortalRole(next ?? null);
    };
    window.addEventListener('popstate', syncPath);
    window.addEventListener(PORTAL_CHANGE_EVENT, onPortalEvt);
    return () => {
      window.removeEventListener('popstate', syncPath);
      window.removeEventListener(PORTAL_CHANGE_EVENT, onPortalEvt);
    };
  }, []);

  useEffect(() => {
    applyPortalDocumentMeta(portalRole ?? 'customer');
  }, [portalRole]);

  if (portalRole) {
    if (loading) return <DashboardLoader />;
    if (session && session.role !== portalRole) {
      return <AccessDenied onSignOutOther={() => signOut()} />;
    }
    return <SecretDashboard role={portalRole} />;
  }

  return <CustomerRoot />;
}

export default function AllEntry() {
  return (
    <StaffAuthProvider>
      <UnifiedRoot />
    </StaffAuthProvider>
  );
}
