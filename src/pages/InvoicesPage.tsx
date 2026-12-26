import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Edit3, Plus, Send, Trash2 } from 'lucide-react';
import { DataList } from '@/components/ui/DataList';
import { SearchInput } from '@/components/ui/Form';
import { InvoiceTabs, PageHeader } from '@/components/ui/PageHeader';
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
      <PageHeader
        title="Invoices"
        summary={`${formatCurrency(totalCollected, symbol)} received of ${formatCurrency(totalBilled, symbol)} billed. ${formatCurrency(totalOutstanding, symbol)} still to come.`}
      >
        <Link to="/invoices/new" className="btn-primary">
          <Plus className="w-4 h-4" />
          Create invoice
        </Link>
      </PageHeader>

      <InvoiceTabs />

      <div className="flex flex-col sm:flex-row gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by number or client" />
        <select
          aria-label="Status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="input-field sm:!w-48"
        >
          <option value="All">Any status</option>
          {INVOICE_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      {loading && invoices.length === 0 ? (
        <PageLoader label="Loading invoices..." />
      ) : invoices.length === 0 ? (
        search || statusFilter !== 'All' ? (
          <EmptyState title="No matching invoices" description="Try another search or clear the filter." />
        ) : (
          <EmptyState
            title="No invoices yet"
            description="Create one and send it to your client on WhatsApp or email. Numbering is automatic."
            action={
              <Link to="/invoices/new" className="btn-primary">
                <Plus className="w-4 h-4" />
                Create invoice
              </Link>
            }
          />
        )
      ) : (
        <>
          <DataList
            rows={invoices}
            actions={(inv) => (
              <>
                {inv.status === 'Draft' ? (
                  <>
                    <Link to={`/invoices/${inv.id}/edit`} aria-label="Edit draft" title="Edit draft" className="icon-btn">
                      <Edit3 className="w-4 h-4" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(inv)}
                      aria-label="Delete draft"
                      title="Delete draft"
                      className="icon-btn hover:!text-negative"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                ) : (
                  <>
                    {inv.balance_due > 0 && inv.status !== 'Cancelled' && (
                      <Link
                        to={`/invoices/${inv.id}?send=1`}
                        aria-label={`Send ${inv.invoice_number}`}
                        title={inv.status === 'Overdue' ? 'Send reminder' : 'Send to client'}
                        className="icon-btn"
                      >
                        <Send className="w-4 h-4" />
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => handleQuickPdf(inv)}
                      aria-label={`Download PDF of ${inv.invoice_number}`}
                      title="Download PDF"
                      className="icon-btn"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  </>
                )}
              </>
            )}
            columns={[
              {
                header: 'Client',
                cell: (inv) => (
                  <>
                    <Link to={`/invoices/${inv.id}`} className="font-medium hover:underline">
                      {inv.client_company_snapshot || inv.client_name_snapshot}
                    </Link>
                    <div className="text-xs text-[var(--text-muted)] font-mono-num">{inv.invoice_number}</div>
                  </>
                ),
              },
              { header: 'Status', phone: true, cell: (inv) => <Badge label={inv.status} /> },
              {
                header: 'Due',
                phone: true,
                cell: (inv) => (
                  <span className={`whitespace-nowrap ${inv.status === 'Overdue' ? 'text-negative font-medium' : 'text-[var(--text-secondary)]'}`}>
                    <span className="md:hidden">Due </span>
                    {formatDate(inv.due_date)}
                  </span>
                ),
              },
              {
                header: 'Total',
                right: true,
                phone: true,
                cell: (inv) => <span className="font-semibold font-mono-num">{formatCurrency(inv.grand_total, symbol)}</span>,
              },
              {
                header: 'Still due',
                right: true,
                cell: (inv) => (inv.balance_due > 0 ? formatCurrency(inv.balance_due, symbol) : <span className="text-[var(--text-muted)]">Nothing</span>),
              },
            ]}
          />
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
        title="Delete this draft?"
        message={`The draft for ${deleteTarget?.client_company_snapshot || deleteTarget?.client_name_snapshot} will be deleted.`}
      />
    </div>
  );
}
