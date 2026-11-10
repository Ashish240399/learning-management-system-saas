"use client";

import * as React from "react";
import {
  clearQuickDemoSession,
  activateQuickDemoSession,
  getActiveContainer,
  getContainer,
  getQuickDemoContainer,
  type ServiceContainer,
} from "@/core/container";
import type { SessionState } from "@/core/services/auth.service";
import type { ModuleId } from "@/core/domain/types";
import { ModuleCatalog } from "@/core/modules/catalog";
import { KeyValueRepositoryFactory } from "@/core/repositories/key-value-repository";

interface AppContextValue {
  services: ServiceContainer;
  ready: boolean;
  session: SessionState | null;
  refreshSession: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<SessionState>;
  signInToQuickDemo: (email: string, password?: string) => Promise<SessionState>;
  signOut: () => Promise<void>;
  /** Module is enabled for the institution AND allowed for the user's role. */
  canAccess: (moduleId: ModuleId) => boolean;
  enabledModules: ModuleId[];
}

const AppContext = React.createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [services, setServices] = React.useState<ServiceContainer>(() => getActiveContainer());
  const activeServices = React.useRef(services);
  const [ready, setReady] = React.useState(false);
  const [session, setSession] = React.useState<SessionState | null>(null);

  const refreshSession = React.useCallback(async () => {
    const expectedServices = services;
    const current = await expectedServices.auth.current();
    if (activeServices.current === expectedServices) setSession(current);
  }, [services]);

  const signIn = React.useCallback(async (email: string, password: string) => {
    const primaryServices = getContainer();
    await primaryServices.bootstrap();
    let authenticatedServices = primaryServices;
    let current: SessionState;
    try {
      current = await primaryServices.auth.login(email, password);
    } catch (error) {
      // In development, accounts created from the Quick Demo workspace live
      // in its isolated local store rather than the API database. Let those
      // accounts use the regular email/password form too.
      if (process.env.NODE_ENV === "production" || !(error instanceof Error) || error.message !== "Invalid email or password") {
        throw error;
      }
      const demoServices = getQuickDemoContainer();
      await demoServices.bootstrap();
      const demoAccount = await demoServices.repos.get("users").findOne({ email: email.trim().toLowerCase() });
      if (!demoAccount) throw error;
      current = await demoServices.auth.login(email, password);
      authenticatedServices = demoServices;
      activateQuickDemoSession();
    }
    if (authenticatedServices === primaryServices && services.isEphemeralDemo) clearQuickDemoSession();
    activeServices.current = authenticatedServices;
    setServices(authenticatedServices);
    setSession(current);
    setReady(true);
    return current;
  }, [services]);

  const signInToQuickDemo = React.useCallback(async (email: string, password?: string) => {
    if (process.env.NODE_ENV === "production") throw new Error("Quick demo sign-in is disabled in production");
    const demoServices = getQuickDemoContainer();
    await demoServices.bootstrap();
    const normalizedEmail = email.trim().toLowerCase();
    const demoAccount = password === undefined
      ? await demoServices.repos.get("users").findOne({ email: normalizedEmail })
      : null;
    const currentPassword = password ?? (typeof demoAccount?.password === "string" ? demoAccount.password : "demo123");
    const current = await demoServices.auth.login(normalizedEmail, currentPassword);
    activateQuickDemoSession();
    activeServices.current = demoServices;
    setServices(demoServices);
    setSession(current);
    setReady(true);
    return current;
  }, []);

  const signOut = React.useCallback(async () => {
    await services.auth.logout();
    if (services.isEphemeralDemo) {
      clearQuickDemoSession();
      const primaryServices = getContainer();
      activeServices.current = primaryServices;
      setServices(primaryServices);
    }
    setSession(null);
  }, [services]);

  React.useEffect(() => {
    let alive = true;
    (async () => {
      await services.bootstrap();
      const s = await services.auth.current();
      if (alive) {
        setSession(s);
        setReady(true);
      }
    })().catch((e) => {
      console.error(e);
      if (alive) setReady(true);
    });
    const unsub = services.events.subscribe((e) => {
      if (e.collection === "session" || e.collection === "institutions" || e.collection === "users") void refreshSession();
    });
    // Keep several browser tabs in sync when the local driver is used.
    const onStorage = (ev: StorageEvent) => {
      if (!ev.key?.startsWith("lms:")) return;
      if (services.repos instanceof KeyValueRepositoryFactory) services.repos.invalidateAll();
      services.events.emit({ collection: ev.key === "lms:session" ? "session" : "institutions", type: "changed" });
    };
    const cleanupTimer = services.repos.driver === "api"
      ? undefined
      : window.setInterval(() => {
          void services.demos.cleanupExpired().catch((error) => console.error("Demo organization cleanup failed", error));
        }, 60_000);
    window.addEventListener("storage", onStorage);
    return () => {
      alive = false;
      unsub();
      if (cleanupTimer !== undefined) window.clearInterval(cleanupTimer);
      window.removeEventListener("storage", onStorage);
    };
  }, [services, refreshSession]);

  const enabledModules = React.useMemo(() => session?.institution?.enabledModules ?? [], [session]);
  const canAccess = React.useCallback(
    (id: ModuleId) => {
      if (!session) return false;
      const def = ModuleCatalog.get(id);
      if (!def) return false;
      return enabledModules.includes(id) && def.roles.includes(session.user.role);
    },
    [session, enabledModules],
  );

  const value = React.useMemo(
    () => ({ services, ready, session, refreshSession, signIn, signInToQuickDemo, signOut, canAccess, enabledModules }),
    [services, ready, session, refreshSession, signIn, signInToQuickDemo, signOut, canAccess, enabledModules],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = React.useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside <AppProvider>");
  return ctx;
}

export function useServices() {
  return useApp().services;
}

/** Session that is guaranteed to exist (use inside guarded layouts only). */
export function useSession() {
  const { session } = useApp();
  if (!session) throw new Error("No active session");
  return session;
}
