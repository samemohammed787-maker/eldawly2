import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  dispatchStaffChangePassword,
  dispatchStaffExchange,
  dispatchStaffLogin,
} from '@/lib/dispatch-api';
import { supabase } from '@/lib/supabase';

export type StaffRole = 'courier' | 'restaurant' | 'admin';

export interface StaffSession {
  role: StaffRole;
  login: string;
  accountId: string | null;
  sessionToken?: string;
  serverToken?: string;
}

interface StaffAuthValue {
  session: StaffSession | null;
  loading: boolean;
  mustChangePassword: boolean;
  signIn: (role: StaffRole, login: string, password: string) => Promise<{ ok: boolean; message?: string; mustChangePassword?: boolean }>;
  setExternalSession: (next: StaffSession) => void;
  issueExternalSession: (next: StaffSession, providerUid: string) => Promise<StaffSession | null>;
  changePassword: (oldPass: string, newPass: string) => Promise<{ ok: boolean; message?: string }>;
  signOut: () => void;
  clearMustChange: () => void;
}

const StaffAuthContext = createContext<StaffAuthValue | null>(null);

const STORAGE_KEY = 'dawly_staff_session';

export function StaffAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<StaffSession | null>(() => {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as StaffSession;
      if (!parsed || typeof parsed.sessionToken !== 'string' || !parsed.sessionToken.trim()) {
        sessionStorage.removeItem(STORAGE_KEY);
        return null;
      }
      if (typeof parsed.serverToken !== 'string' || !parsed.serverToken.startsWith('s1.')) {
        sessionStorage.removeItem(STORAGE_KEY);
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  });
  const [mustChange, setMustChange] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!session) return;
    if (!session.sessionToken) {
      sessionStorage.removeItem(STORAGE_KEY);
      setSession(null);
      return;
    }
    if (session.sessionToken.startsWith('s1.')) {
      return;
    }
    supabase
      .rpc('staff_validate_session', {
        p_session_token: session.sessionToken,
        p_role: session.role,
        p_login: session.login,
      })
      .then(
        ({ data }) => {
          if (!alive) return;
          const res = data as { valid?: boolean } | null;
          if (!res?.valid && !session.serverToken) {
            sessionStorage.removeItem(STORAGE_KEY);
            setSession(null);
          }
        },
        () => {}
      );
    return () => {
      alive = false;
    };
  }, [session?.sessionToken, session?.serverToken, session?.role, session?.login]);

  const signIn = useCallback(async (role: StaffRole, login: string, password: string) => {
    const [srvRes, supaRes] = await Promise.all([
      dispatchStaffLogin(role, login, password),
      supabase.rpc('staff_verify', { p_role: role, p_login: login, p_password: password }),
    ]);

    const res = (supaRes.error ? null : supaRes.data) as {
      ok?: boolean;
      message?: string;
      account_id?: string | null;
      login_name?: string;
      must_change_password?: boolean;
      session_token?: string;
    } | null;

    const localOk = Boolean(res?.ok && res.session_token);
    const serverOk = Boolean(srvRes.ok && srvRes.token);

    if (!localOk && !serverOk) {
      return { ok: false, message: srvRes.message || res?.message || 'بيانات الدخول غلط' };
    }

    const s: StaffSession = {
      role,
      login: srvRes.loginName || res?.login_name || login,
      accountId: srvRes.accountId ?? res?.account_id ?? null,
      sessionToken: res?.session_token || srvRes.token,
      serverToken: srvRes.token,
    };
    const requireChange = Boolean(srvRes.mustChangePassword || res?.must_change_password);
    setSession(s);
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    setMustChange(requireChange);
    return { ok: true, mustChangePassword: requireChange };
  }, []);

  const issueExternalSession = useCallback(async (next: StaffSession, providerUid: string): Promise<StaffSession | null> => {
    if (!providerUid.trim()) return null;
    const [srvRes, supaRes] = await Promise.all([
      dispatchStaffExchange({ role: next.role, accountId: next.accountId }),
      supabase.rpc('staff_issue_external_session', {
        p_role: next.role,
        p_login: next.login,
        p_account_id: next.accountId,
        p_provider_uid: providerUid,
      }),
    ]);

    const res = (supaRes.error ? null : supaRes.data) as {
      ok?: boolean;
      account_id?: string | null;
      login_name?: string;
      session_token?: string;
    } | null;

    const localOk = Boolean(res?.ok && res.session_token);
    const serverOk = Boolean(srvRes.ok && srvRes.token);
    if (!localOk && !serverOk) return null;

    const issued: StaffSession = {
      role: next.role,
      login: srvRes.loginName || res?.login_name || next.login,
      accountId: srvRes.accountId ?? res?.account_id ?? next.accountId,
      sessionToken: res?.session_token || srvRes.token,
      serverToken: srvRes.token,
    };
    setSession(issued);
    setMustChange(false);
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(issued));
    return issued;
  }, []);

  const setExternalSession = useCallback((next: StaffSession) => {
    if (!next.sessionToken) return;
    setSession(next);
    setMustChange(false);
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }, []);

  const changePassword = useCallback(async (oldPass: string, newPass: string) => {
    if (!session || (!session.sessionToken && !session.serverToken)) return { ok: false, message: 'مش مسجل دخول' };
    if (newPass.length < 6) return { ok: false, message: 'الباسورد لازم 6 حروف على الأقل' };
    const [srvOk, localRes] = await Promise.all([
      session.serverToken ? dispatchStaffChangePassword(session.serverToken, oldPass, newPass) : Promise.resolve(false),
      session.sessionToken && !session.sessionToken.startsWith('s1.')
        ? supabase.rpc('staff_change_password', {
            p_login: session.login,
            p_old: oldPass,
            p_new: newPass,
            p_session_token: session.sessionToken,
          })
        : Promise.resolve({ data: false, error: null }),
    ]);
    if (!srvOk && (localRes.error || !localRes.data)) {
      return { ok: false, message: 'الباسورد القديم غلط' };
    }
    setMustChange(false);
    return { ok: true };
  }, [session]);

  const signOut = useCallback(() => {
    setSession(null);
    setMustChange(false);
    sessionStorage.removeItem(STORAGE_KEY);
  }, []);

  const value = useMemo<StaffAuthValue>(
    () => ({
      session,
      loading: false,
      mustChangePassword: mustChange,
      signIn,
      setExternalSession,
      issueExternalSession,
      changePassword,
      signOut,
      clearMustChange: () => setMustChange(false),
    }),
    [session, mustChange, signIn, setExternalSession, issueExternalSession, changePassword, signOut]
  );

  return <StaffAuthContext.Provider value={value}>{children}</StaffAuthContext.Provider>;
}

export function useStaffAuth(): StaffAuthValue {
  const ctx = useContext(StaffAuthContext);
  if (!ctx) throw new Error('useStaffAuth must be used inside StaffAuthProvider');
  return ctx;
}

