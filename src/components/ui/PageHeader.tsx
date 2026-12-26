import React from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

export function PageHeader({
  title,
  summary,
  back,
  children,
}: {
  title: React.ReactNode;
  summary?: React.ReactNode;
  back?: { to: string; label: string };
  children?: React.ReactNode;
}) {
  return (
    <div>
      {back && (
        <Link
          to={back.to}
          className="no-print inline-flex items-center gap-1.5 mb-3 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="w-4 h-4" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="min-w-0">
          <h1>{title}</h1>
          {summary && <div className="text-sm text-[var(--text-secondary)] mt-1">{summary}</div>}
        </div>
        {children && <div className="no-print flex flex-wrap items-center gap-2 shrink-0">{children}</div>}
      </div>
    </div>
  );
}

/** Invoices and the payments made against them share one place in the menu. */
export function InvoiceTabs() {
  return (
    <nav aria-label="Invoices and payments" className="flex gap-6 border-b border-[var(--border-subtle)]">
      {[
        ['/invoices', 'Invoices'],
        ['/payments', 'Payments received'],
      ].map(([to, label]) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            `-mb-px pb-2.5 border-b-2 text-sm font-medium ${
              isActive
                ? 'border-accent text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`
          }
        >
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
