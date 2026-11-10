"use client";

import * as React from "react";
import { PaginationControls } from "@/components/shared/pagination-controls";
import { DEFAULT_PAGE_SIZE, usePaginatedList } from "@/hooks/use-paginated-list";
import type { CollectionName } from "@/core/domain/types";

export function PaginatedItems<T>({ items, getKey, renderItem, className, pageSize = DEFAULT_PAGE_SIZE, paginationClassName, apiPage }: {
  items: readonly T[];
  getKey: (item: T) => string;
  renderItem: (item: T) => React.ReactNode;
  className?: string;
  pageSize?: number;
  paginationClassName?: string;
  apiPage?: { collection: CollectionName; query?: Record<string, unknown> };
}) {
  const page = usePaginatedList(items, pageSize, apiPage);
  return (
    <div className="grid gap-4">
      {page.loading ? (
        <p className="text-muted-foreground py-8 text-center text-sm" role="status">Loading records…</p>
      ) : (
        <>
          <div className={className}>
            {page.items.map((item) => <React.Fragment key={getKey(item)}>{renderItem(item)}</React.Fragment>)}
          </div>
          <PaginationControls {...page} className={paginationClassName} />
        </>
      )}
    </div>
  );
}
