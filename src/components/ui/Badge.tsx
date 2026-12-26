import React from 'react';

const DOT_MAP: Record<string, string> = {
  // Invoice statuses
  Paid: 'bg-positive',
  'Partially Paid': 'bg-warning',
  Sent: 'bg-accent',
  Overdue: 'bg-negative',
  Draft: 'bg-zinc-400',
  Cancelled: 'bg-zinc-500',

  // Project statuses
  Lead: 'bg-zinc-400',
  'Proposal Sent': 'bg-slate-400',
  Confirmed: 'bg-accent',
  'In Progress': 'bg-accent',
  'Under Review': 'bg-warning',
  Completed: 'bg-positive',
  'On Hold': 'bg-zinc-500',

  // Priorities
  Low: 'bg-zinc-400',
  Medium: 'bg-slate-400',
  High: 'bg-warning',
  Urgent: 'bg-negative',

  // Methods
  UPI: 'bg-slate-400',
  'Bank Transfer': 'bg-slate-400',
  Cash: 'bg-positive',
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
      className={`inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] whitespace-nowrap ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} />
      {label}
    </span>
  );
}
