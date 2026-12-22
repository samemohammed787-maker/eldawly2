import { Suspense, lazy, useEffect } from 'react';
import { StaffAuthProvider, useStaffAuth } from '@/lib/staff-auth';
import {
  AccessDenied,
  applyPortalDocumentMeta,
  applyStoredTheme,
  DashboardLoader,
} from '@/components/PortalShared';

const CourierDashboard = lazy(() =>
  import('@/screens/CourierDashboard').then((m) => ({ default: m.CourierDashboard }))
);

function CourierRoot() {
  const { session, loading, signOut } = useStaffAuth();

  useEffect(() => {
    applyStoredTheme();
    applyPortalDocumentMeta('courier');
  }, []);

  if (loading) return <DashboardLoader />;
  if (session && session.role !== 'courier') {
    return <AccessDenied onSignOutOther={() => signOut()} />;
  }

  return (
    <Suspense fallback={<DashboardLoader />}>
      <CourierDashboard />
    </Suspense>
  );
}

export default function CourierEntry() {
  return (
    <StaffAuthProvider>
      <CourierRoot />
    </StaffAuthProvider>
  );
}
