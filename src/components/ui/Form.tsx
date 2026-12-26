import React from 'react';
import { ChevronRight, Search } from 'lucide-react';

/** Keeps optional fields out of the way until they are wanted. */
export function MoreDetails({
  label = 'More details (optional)',
  defaultOpen = false,
  children,
}: {
  label?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details open={defaultOpen} className="group border-t border-[var(--border-subtle)] pt-4">
      <summary className="flex items-center gap-1.5 text-sm font-medium text-accent-text cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <ChevronRight className="w-4 h-4 transition-transform group-open:rotate-90" />
        {label}
      </summary>
      <div className="space-y-4 pt-4">{children}</div>
    </details>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative flex-1 min-w-0">
      <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        type="search"
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="input-field !pl-9"
      />
    </div>
  );
}
