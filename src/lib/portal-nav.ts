export type PortalRole = 'courier' | 'restaurant' | 'admin';
export type AppTarget = 'all' | 'customer' | 'courier' | 'portal';

export const APP_TARGET: AppTarget =
  typeof __APP_TARGET__ !== 'undefined' ? __APP_TARGET__ : 'all';

const PORTAL_PATHS: Record<string, PortalRole> = {
  '/courier': 'courier',
  '/courier-app-aldawly-tanta-77x9': 'courier',
  '/restaurant': 'restaurant',
  '/restaurant-aldawly-tanta-77x9': 'restaurant',
  '/admin': 'admin',
  '/admin-aldawly-tanta-77x9': 'admin',
};

const CLEAN_PORTAL_URL: Record<PortalRole, string> = {
  courier: '/courier',
  restaurant: '/restaurant',
  admin: '/admin',
};

export const PORTAL_CHANGE_EVENT = 'eldawly-portal-change';

export function getPortalRoleFromPath(pathname = window.location.pathname): PortalRole | null {
  if (APP_TARGET === 'customer') return null;
  if (APP_TARGET === 'courier') return 'courier';
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const role = PORTAL_PATHS[normalized] || null;
  if (APP_TARGET === 'portal') {
    return role === 'restaurant' || role === 'admin' ? role : null;
  }
  return role;
}

export function getPortalVendorFromSearch(search = window.location.search): string | null {
  try {
    const params = new URLSearchParams(search);
    const id = params.get('vendor')?.trim();
    return id || null;
  } catch {
    return null;
  }
}

export function navigateToPortal(role: PortalRole | null, query?: string) {
  if (APP_TARGET === 'customer') return;
  const resolvedRole: PortalRole | null =
    APP_TARGET === 'courier'
      ? 'courier'
      : APP_TARGET === 'portal' && role === 'courier'
        ? null
        : role;
  const base = resolvedRole ? CLEAN_PORTAL_URL[resolvedRole] : '/';
  const target = query ? `${base}?${query}` : base;
  if (`${window.location.pathname}${window.location.search}` !== target) {
    window.history.pushState({}, '', target);
  }
  window.dispatchEvent(new CustomEvent(PORTAL_CHANGE_EVENT, { detail: resolvedRole }));
  window.scrollTo({ top: 0 });
}
