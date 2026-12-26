import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PaginationMeta } from '@/types';

interface PaginationBarProps {
  pagination: PaginationMeta | null;
  onPageChange: (page: number) => void;
  onLimitChange: (limit: number) => void;
}

export function PaginationBar({
  pagination,
  onPageChange,
  onLimitChange,
}: PaginationBarProps) {
  if (!pagination || pagination.total <= 15) return null;

  const start = (pagination.page - 1) * pagination.limit + 1;
  const end = Math.min(pagination.total, pagination.page * pagination.limit);

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 text-xs text-[var(--text-secondary)]">
      <div className="flex items-center gap-3">
        <span>
          Showing <strong className="text-[var(--text-primary)] font-mono-num">{start}–{end}</strong> of{' '}
          <strong className="text-[var(--text-primary)] font-mono-num">{pagination.total}</strong>
        </span>
        <select
          aria-label="Rows per page"
          value={pagination.limit}
          onChange={(e) => onLimitChange(Number(e.target.value))}
          className="input-field !w-auto !py-1 !px-2 text-xs"
        >
          {[15, 25, 50, 100].map((size) => (
            <option key={size} value={size}>
              {size} / page
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={!pagination.has_prev}
          onClick={() => onPageChange(pagination.page - 1)}
          className="btn-secondary !py-1 !px-2.5 text-xs disabled:opacity-40"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Prev
        </button>
        <span className="px-2.5 font-mono-num text-[var(--text-muted)]">
          {pagination.page} / {pagination.total_pages}
        </span>
        <button
          type="button"
          disabled={!pagination.has_next}
          onClick={() => onPageChange(pagination.page + 1)}
          className="btn-secondary !py-1 !px-2.5 text-xs disabled:opacity-40"
        >
          Next
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
