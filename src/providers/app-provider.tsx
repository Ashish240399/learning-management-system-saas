"use client";

import * as React from "react";
import { getContainer, type ServiceContainer } from "@/core/container";
import type { SessionState } from "@/core/services/auth.service";
import type { ModuleId } from "@/core/domain/types";
import { ModuleCatalog } from "@/core/modules/catalog";
import { KeyValueRepositoryFactory } from "@/core/repositories/key-value-repository";

interface AppContextValue {
  services: ServiceContainer;
  ready: boolean;
  session: SessionState | null;
  refreshSession: () => Promise<void>;
  /** Module is enabled for the institution AND allowed for the user's role. */
  canAccess: (moduleId: ModuleId) => boolean;
  enabledModules: ModuleId[];
}

const AppContext = React.createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const services = React.useMemo(() => getContainer(), []);
  const [ready, setReady] = React.useState(false);
  const [session, setSession] = React.useState<SessionState | null>(null);

  const refreshSession = React.useCallback(async () => {
    setSession(await services.auth.current());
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
    window.addEventListener("storage", onStorage);
    return () => {
      alive = false;
      unsub();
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
    () => ({ services, ready, session, refreshSession, canAccess, enabledModules }),
    [services, ready, session, refreshSession, canAccess, enabledModules],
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
