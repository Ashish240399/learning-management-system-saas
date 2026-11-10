"use client";

import * as React from "react";
import type { CollectionName } from "@/core/domain/types";
import type { RepositoryPage } from "@/core/repositories/http-repository";
import { useApp } from "@/providers/app-provider";

export const DEFAULT_PAGE_SIZE = 10;

export function usePaginatedList<T>(items: readonly T[], pageSize = DEFAULT_PAGE_SIZE, apiPage?: { collection: CollectionName; query?: Record<string, unknown> }) {
  const { services, session, ready } = useApp();
  const collection = apiPage?.collection;
  const queryJson = JSON.stringify(apiPage?.query ?? {});
  const queryKey = collection ? `${collection}:${queryJson}` : "";
  const apiEnabled = !!queryKey && ready && !!session && services.repos.driver === "api";
  const itemsSignature = JSON.stringify(items);
  const [requested, setRequested] = React.useState({ key: queryKey, page: 1 });
  const requestedPage = requested.key === queryKey ? requested.page : 1;
  const [remoteState, setRemoteState] = React.useState<{ key: string; page: number; signature: string | undefined; data?: RepositoryPage<T> } | null>(null);
  const remoteForQuery = remoteState?.key === queryKey && remoteState.signature === itemsSignature ? remoteState : null;
  const total = remoteForQuery?.data?.total ?? items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const localItems = items.slice((page - 1) * pageSize, page * pageSize);
  const remoteItems = remoteForQuery?.page === page ? remoteForQuery.data?.items : undefined;

  React.useEffect(() => {
    if (!apiEnabled || !collection) return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
      q: JSON.stringify({ ...JSON.parse(queryJson), limit: pageSize, offset: 0 }),
    });
    fetch(`/api/v1/${collection}?${params}`, { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load this page");
        return response.json() as Promise<RepositoryPage<T>>;
      })
      .then((data) => setRemoteState({ key: queryKey, page, signature: itemsSignature, data }))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setRemoteState({ key: queryKey, page, signature: itemsSignature });
      });
    return () => controller.abort();
  }, [apiEnabled, collection, page, pageSize, queryJson, queryKey, itemsSignature]);

  return {
    items: remoteItems ?? localItems,
    page,
    pageCount,
    pageSize,
    total,
    loading: apiEnabled && remoteForQuery?.page !== page,
    onPageChange: (nextPage: number) => setRequested({ key: queryKey, page: nextPage }),
  };
}
