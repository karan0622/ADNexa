import React from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { formatCurrency, formatDate } from '@/lib/format';
import type { ActivityLog, Invoice, Payment } from '@/types';

export interface Figure {
  label: string;
  value: React.ReactNode;
  detail?: React.ReactNode;
  tone?: 'positive' | 'negative' | 'warning';
}

const TONES = { positive: 'text-positive', negative: 'text-negative', warning: 'text-warning' };
const WIDE = { 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4' } as const;

/** A single calm row of key numbers. */
export function Figures({ items }: { items: Figure[] }) {
  return (
    <dl className={`surface-card p-5 grid grid-cols-2 ${WIDE[items.length as 3 | 4]} gap-x-6 gap-y-5`}>
      {items.map((f) => (
        <div key={f.label} className="min-w-0">
          <dt className="text-sm text-[var(--text-secondary)]">{f.label}</dt>
          <dd className="mt-1">
            <span className={`block text-lg sm:text-xl font-semibold font-mono-num break-words ${f.tone ? TONES[f.tone] : ''}`}>
              {f.value}
            </span>
            {f.detail && <span className="block text-xs text-[var(--text-muted)] mt-0.5">{f.detail}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Section({
  title,
  action,
  empty,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  /** Shown in place of the content when set. */
  empty?: string | false;
  children?: React.ReactNode;
}) {
  return (
    <section className="surface-card">
      <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
        <h2>{title}</h2>
        {action}
      </div>
      {empty ? (
        <p className="px-5 pb-5 text-sm text-[var(--text-secondary)]">{empty}</p>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">{children}</div>
      )}
    </section>
  );
}

export function Row({
  to,
  title,
  detail,
  right,
  rightDetail,
}: {
  to?: string;
  title: React.ReactNode;
  detail?: React.ReactNode;
  right?: React.ReactNode;
  rightDetail?: React.ReactNode;
}) {
  const body = (
    <>
      <div className="min-w-0">
        <div className="font-medium break-words">{title}</div>
        {detail && <div className="text-xs text-[var(--text-muted)] mt-0.5">{detail}</div>}
      </div>
      <div className="shrink-0 text-right">
        <div className="font-mono-num">{right}</div>
        {rightDetail && <div className="mt-0.5">{rightDetail}</div>}
      </div>
    </>
  );
  const cls = 'flex items-start justify-between gap-4 px-5 py-3.5 text-sm';
  return to ? (
    <Link to={to} className={`${cls} row-hover`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function InvoiceRows({ invoices, symbol }: { invoices: Invoice[]; symbol: string }) {
  return invoices.map((inv) => (
    <Row
      key={inv.id}
      to={`/invoices/${inv.id}`}
      title={<span className="font-mono-num">{inv.invoice_number}</span>}
      detail={`Due ${formatDate(inv.due_date)}`}
      right={formatCurrency(inv.grand_total, symbol)}
      rightDetail={<Badge label={inv.status} />}
    />
  ));
}

export function PaymentRows({ payments, symbol }: { payments: Payment[]; symbol: string }) {
  return payments.map((pay) => (
    <Row
      key={pay.id}
      to={`/invoices/${pay.invoice_id}`}
      title={formatDate(pay.payment_date)}
      detail={[pay.payment_method, pay.reference_number, pay.invoice_number].filter(Boolean).join(' · ')}
      right={<span className="font-medium text-positive">{formatCurrency(pay.amount, symbol)}</span>}
    />
  ));
}

export function History({ activity }: { activity: ActivityLog[] }) {
  if (activity.length === 0) return null;
  return (
    <details className="surface-card px-5 py-4 text-sm">
      <summary className="font-medium cursor-pointer">History</summary>
      <ul className="mt-3 space-y-2">
        {activity.map((a) => (
          <li key={a.id} className="flex justify-between gap-4">
            <span>{a.title}</span>
            <span className="shrink-0 text-[var(--text-muted)]">{formatDate(a.created_at)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
