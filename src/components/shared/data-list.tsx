"use client";

import * as React from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { EmptyState } from "./empty-state";
import { PaginationControls } from "./pagination-controls";
import { DEFAULT_PAGE_SIZE, usePaginatedList } from "@/hooks/use-paginated-list";
import type { CollectionName } from "@/core/domain/types";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  className?: string;
  /** Title of the mobile card. */
  primary?: boolean;
  /** Hide from mobile card details. */
  hideOnMobile?: boolean;
  align?: "left" | "right";
}

/**
 * Responsive list: a table on ≥ md screens, stacked cards on phones.
 */
export function DataList<T>({ rows, columns, getKey, onRowClick, actions, empty, className, apiPage }: {
  rows: T[];
  columns: Column<T>[];
  getKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  actions?: (row: T) => React.ReactNode;
  empty?: React.ReactNode;
  className?: string;
  apiPage?: { collection: CollectionName; query?: Record<string, unknown> };
}) {
  const page = usePaginatedList(rows, DEFAULT_PAGE_SIZE, apiPage);

  if (page.loading) return <p className="text-muted-foreground py-8 text-center text-sm" role="status">Loading records…</p>;
  if (!page.total) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>;
  const primary = columns.find((c) => c.primary) ?? columns[0];
  const rest = columns.filter((c) => c !== primary && !c.hideOnMobile);
  const visibleRows = page.items;
  return (
    <div className={className}>
      <Card className="hidden gap-0 overflow-hidden py-0 md:flex">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              {columns.map((c) => (
                <TableHead key={c.key} className={cn(c.align === "right" && "text-right", c.className)}>
                  {c.header}
                </TableHead>
              ))}
              {actions && <TableHead className="w-12" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleRows.map((row) => (
              <TableRow key={getKey(row)} className={cn(onRowClick && "cursor-pointer")} onClick={() => onRowClick?.(row)}>
                {columns.map((c) => (
                  <TableCell key={c.key} className={cn(c.align === "right" && "text-right", c.className)}>
                    {c.cell(row)}
                  </TableCell>
                ))}
                {actions && (
                  <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                    {actions(row)}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <div className="grid gap-2 md:hidden">
        {visibleRows.map((row) => (
          <Card key={getKey(row)} className={cn("gap-3 p-4", onRowClick && "active:bg-muted/60 cursor-pointer")} onClick={() => onRowClick?.(row)}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1 font-medium">{primary.cell(row)}</div>
              {actions && <div onClick={(e) => e.stopPropagation()}>{actions(row)}</div>}
            </div>
            {rest.length > 0 && (
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                {rest.map((c) => (
                  <div key={c.key} className="min-w-0">
                    <dt className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">{c.header}</dt>
                    <dd className="mt-0.5 truncate">{c.cell(row)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </Card>
        ))}
      </div>
      <PaginationControls {...page} className="mt-4" />
    </div>
  );
}
