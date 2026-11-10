"use client";

import * as React from "react";
import { Pagination, PaginationContent, PaginationEllipsis, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "@/components/ui/pagination";

export function PaginationControls({ page, pageCount, total, pageSize, onPageChange, className }: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  className?: string;
}) {
  if (total <= pageSize) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const pages = new Set<number>([1, pageCount, page - 1, page, page + 1].filter((value) => value >= 1 && value <= pageCount));
  const visiblePages = [...pages].sort((a, b) => a - b);

  return (
    <div className={`flex flex-col items-center justify-between gap-3 sm:flex-row ${className ?? ""}`}>
      <p className="text-muted-foreground text-sm" aria-live="polite">Showing {start}–{end} of {total}</p>
      <Pagination className="mx-0 w-auto justify-end">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious disabled={page <= 1} onClick={() => onPageChange(Math.max(1, page - 1))} />
          </PaginationItem>
          {visiblePages.map((number, index) => {
            const previous = visiblePages[index - 1];
            return (
              <React.Fragment key={number}>
                {previous && number - previous > 1 && <PaginationItem><PaginationEllipsis /></PaginationItem>}
                <PaginationItem>
                  <PaginationLink isActive={number === page} aria-label={`Go to page ${number}`} onClick={() => onPageChange(number)}>
                    {number}
                  </PaginationLink>
                </PaginationItem>
              </React.Fragment>
            );
          })}
          <PaginationItem>
            <PaginationNext disabled={page >= pageCount} onClick={() => onPageChange(Math.min(pageCount, page + 1))} />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  );
}
