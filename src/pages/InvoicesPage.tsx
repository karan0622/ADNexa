import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  FileText,
  Plus,
  Search,
  Download,
  Eye,
  Edit3,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { INVOICE_STATUSES, formatCurrency, formatDate } from '@/lib/format';
import { generateInvoicePDF } from '@/lib/pdf';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog } from '@/components/ui/Modal';
import { EmptyState, PageLoader } from '@/components/ui/EmptyState';
import { PaginationBar } from '@/components/ui/PaginationBar';
import type { Invoice, PaginationMeta } from '@/types';

export function InvoicesPage() {
  const { settings, toast } = useAuth();
  const navigate = useNavigate();
  const symbol = settings?.currency_symbol || '₹';

  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [summaryTotals, setSummaryTotals] = useState({ total_billed: 0, total_collected: 0, total_outstanding: 0 });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Invoice | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (statusFilter !== 'All') params.set('status', statusFilter);
      if (search) params.set('search', search);
      const data = await api.get<{
        invoices: Invoice[];
        pagination?: PaginationMeta;
        summary?: { total_billed: number; total_collected: number; total_outstanding: number };
      }>(`/api/invoices?${params.toString()}`);
      setInvoices(data.invoices || []);
      setPagination(data.pagination || null);
      if (data.summary) setSummaryTotals(data.summary);
    } catch (err: any) {
      toast(err.message || 'Failed to load invoices', 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, page, limit, toast]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, search]);

  useEffect(() => {
    loadInvoices();
  }, [loadInvoices]);

  const handleQuickPdf = async (inv: Invoice) => {
    try {
      const full = await api.get<{ invoice: Invoice }>(`/api/invoices/${inv.id}`);
      await generateInvoicePDF(full.invoice, settings);
      toast(`Downloaded ${full.invoice.invoice_number}.pdf`, 'success');
    } catch (err: any) {
      toast(err.message || 'PDF export failed', 'error');
    }
  };

  const handleDeleteDraft = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/invoices/${deleteTarget.id}`);
      toast('Draft invoice deleted', 'success');
      setDeleteTarget(null);
      await loadInvoices();
    } catch (err: any) {
      toast(err.message || 'Failed to delete draft', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const totalBilled = summaryTotals.total_billed;
  const totalCollected = summaryTotals.total_collected;
  const totalOutstanding = summaryTotals.total_outstanding;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Invoices</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Sequential FY invoicing, commercial PDF previews, and payment tracking.
          </p>
        </div>
        <Link to="/invoices/new" className="btn-primary">
          <Plus className="w-4 h-4" />
          Create Invoice
        </Link>
      </div>

      {/* Subtle inline summary strip */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--text-secondary)] pb-1 border-b border-[var(--border-subtle)]">
        <span>
          Billed: <strong className="text-[var(--text-primary)] font-mono-num">{formatCurrency(totalBilled, symbol)}</strong>
        </span>
        <span>
          Collected: <strong className="text-positive font-mono-num">{formatCurrency(totalCollected, symbol)}</strong>
        </span>
        <span>
          Outstanding: <strong className="text-[var(--text-primary)] font-mono-num">{formatCurrency(totalOutstanding, symbol)}</strong>
        </span>
      </div>

      {/* Status Tabs & Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 p-0.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
          {['All', ...INVOICE_STATUSES].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                statusFilter === st
                  ? 'bg-[var(--bg-surface-2)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice # or client..."
            className="input-field !pl-10"
          />
        </div>
      </div>

      {loading ? (
        <PageLoader label="Loading invoices..." />
      ) : invoices.length === 0 ? (
        <EmptyState
          icon={<FileText className="w-6 h-6" />}
          title="No invoices found"
          description="Generate your first commercial ADNEXA® invoice with automatic sequential FY numbering and crisp PDF export."
          action={
            <Link to="/invoices/new" className="btn-primary">
              <Plus className="w-4 h-4" />
              Create First Invoice
            </Link>
          }
        />
      ) : (
        <>
          <div className="md:hidden space-y-3">
            {invoices.map((inv) => (
              <div key={inv.id} className="surface-card p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/invoices/${inv.id}`} className="font-mono-num font-semibold text-sm hover:underline">
                    {inv.invoice_number}
                  </Link>
                  <Badge label={inv.status} />
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  {inv.client_company_snapshot || inv.client_name_snapshot}
                </div>
                <div className="flex items-center justify-between text-xs pt-2 border-t border-[var(--border-subtle)]">
                  <span className="text-[var(--text-muted)]">Due {formatDate(inv.due_date)}</span>
                  <div className="flex items-center gap-3">
                    <span className="font-mono-num font-semibold">{formatCurrency(inv.grand_total, symbol)}</span>
                    <button
                      type="button"
                      onClick={() => handleQuickPdf(inv)}
                      className="text-accent-text cursor-pointer"
                      aria-label="Download PDF"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block surface-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-3.5 px-4">Invoice #</th>
                  <th className="py-3.5 px-4">Client & Project</th>
                  <th className="py-3.5 px-4">Issued / Due</th>
                  <th className="py-3.5 px-4 text-right">Grand Total</th>
                  <th className="py-3.5 px-4 text-right">Paid</th>
                  <th className="py-3.5 px-4 text-right">Balance</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="row-hover transition-colors">
                    <td className="py-3.5 px-4">
                      <Link
                        to={`/invoices/${inv.id}`}
                        className="font-mono-num font-medium text-[var(--text-primary)] hover:underline"
                      >
                        {inv.invoice_number}
                      </Link>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium">
                        {inv.client_company_snapshot || inv.client_name_snapshot}
                      </div>
                      {inv.project_name && (
                        <div className="text-[12px] text-[var(--text-muted)]">{inv.project_name}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-[var(--text-secondary)]">
                      <div>{formatDate(inv.issue_date)}</div>
                      <div className="text-[12px] text-[var(--text-muted)]">
                        Due {formatDate(inv.due_date)}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num font-semibold">
                      {formatCurrency(inv.grand_total, symbol)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num text-positive">
                      {formatCurrency(inv.amount_paid, symbol)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-warning">
                      {formatCurrency(inv.balance_due, symbol)}
                    </td>
                    <td className="py-3.5 px-4">
                      <Badge label={inv.status} />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          to={`/invoices/${inv.id}`}
                          title="Preview & Manage"
                          className="p-1.5 rounded-lg hover:bg-[var(--hover-row)] text-[var(--text-secondary)] hover:text-accent-text"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleQuickPdf(inv)}
                          title="Download PDF"
                          className="p-1.5 rounded-lg hover:bg-[var(--hover-row)] text-[var(--text-secondary)] hover:text-positive cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        {inv.status === 'Draft' && (
                          <>
                            <button
                              type="button"
                              onClick={() => navigate(`/invoices/${inv.id}/edit`)}
                              title="Edit Draft"
                              className="p-1.5 rounded-lg hover:bg-[var(--hover-row)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(inv)}
                              title="Delete Draft"
                              className="p-1.5 rounded-lg hover:bg-rose-500/10 text-[var(--text-secondary)] hover:text-negative cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <PaginationBar
          pagination={pagination}
          onPageChange={setPage}
          onLimitChange={(next) => {
            setLimit(next);
            setPage(1);
          }}
        />
        </>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteDraft}
        loading={deleting}
        title="Delete Draft Invoice"
        message={`Delete draft "${deleteTarget?.invoice_number}"? Finalized invoices are never deleted to preserve sequential numbering.`}
      />
    </div>
  );
}
