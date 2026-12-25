import React from 'react';
import { Loader2 } from 'lucide-react';

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-6 surface-card">
      <div className="w-11 h-11 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-muted)] flex items-center justify-center mb-4">
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>
      <p className="text-xs text-[var(--text-secondary)] max-w-sm mt-1.5 leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PageLoader({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-24 gap-3 text-[var(--text-muted)]">
      <Loader2 className="w-5 h-5 animate-spin" />
      <span className="text-xs">{label}</span>
    </div>
  );
}
