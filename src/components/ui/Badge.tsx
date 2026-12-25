import React from 'react';

const DOT_MAP: Record<string, string> = {
  // Invoice statuses
  Paid: 'bg-emerald-500/90',
  'Partially Paid': 'bg-amber-500/90',
  Sent: 'bg-slate-400',
  Overdue: 'bg-rose-500/90',
  Draft: 'bg-zinc-400',
  Cancelled: 'bg-zinc-500',

  // Project statuses
  Lead: 'bg-zinc-400',
  'Proposal Sent': 'bg-slate-400',
  Confirmed: 'bg-sky-500/80',
  'In Progress': 'bg-indigo-400',
  'Under Review': 'bg-amber-500/85',
  Completed: 'bg-emerald-500/90',
  'On Hold': 'bg-zinc-500',

  // Priorities
  Low: 'bg-zinc-400',
  Medium: 'bg-slate-400',
  High: 'bg-amber-500/85',
  Urgent: 'bg-rose-500/90',

  // Methods
  UPI: 'bg-slate-400',
  'Bank Transfer': 'bg-slate-400',
  Cash: 'bg-emerald-500/80',
  Card: 'bg-slate-400',
};

export function Badge({
  label,
  className = '',
}: {
  label: string;
  className?: string;
}) {
  const dot = DOT_MAP[label] || 'bg-zinc-400';
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-surface-2)] text-[var(--text-secondary)] border border-[var(--border-subtle)] whitespace-nowrap ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} />
      {label}
    </span>
  );
}
