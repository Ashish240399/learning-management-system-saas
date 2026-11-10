"use client";

import * as React from "react";
import type { ServiceContainer } from "@/core/container";
import { useApp } from "@/providers/app-provider";

interface LiveQueryState<T> {
  data: T | undefined;
  loading: boolean;
  error: Error | null;
}

/**
 * Runs an async query against the service container and re-runs it whenever
 * any service reports a data change. Works the same for every storage driver.
 */
export function useLiveQuery<T>(fetcher: (s: ServiceContainer) => Promise<T>, deps: React.DependencyList = []) {
  const { services, ready, session } = useApp();
  const scopeKey = session ? `${session.user.id}:${session.institution?.id ?? "platform"}` : null;
  const queryReady = ready && scopeKey !== null &&
    (!session?.institution || services.tenant.current === session.institution.id);
  const [version, setVersion] = React.useState(0);
  const [state, setState] = React.useState<LiveQueryState<T>>({ data: undefined, loading: true, error: null });
  const fetcherRef = React.useRef(fetcher);
  React.useEffect(() => {
    fetcherRef.current = fetcher;
  });

  React.useEffect(() => services.events.subscribe(() => setVersion((v) => v + 1)), [services]);

  React.useEffect(() => {
    let cancelled = false;
    if (!queryReady) return;
    Promise.resolve()
      .then(() => fetcherRef.current(services))
      .then(
        (data) => !cancelled && setState({ data, loading: false, error: null }),
        (error: Error) => !cancelled && setState((s) => ({ ...s, loading: false, error })),
      );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services, version, ready, session, scopeKey, queryReady, ...deps]);

  const reload = React.useCallback(() => setVersion((v) => v + 1), []);
  return { ...(queryReady ? state : { data: undefined, loading: true, error: null }), reload };
}
