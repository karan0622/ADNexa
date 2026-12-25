import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CreditCard, Plus, Search, Download, Trash2, FileSpreadsheet } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { PAYMENT_METHODS, formatCurrency, formatDate, todayISO } from '@/lib/format';
import { exportToCSV, exportToExcel } from '@/lib/export';
import { Modal, ConfirmDialog } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { EmptyState, PageLoader } from '@/components/ui/EmptyState';
import { PaginationBar } from '@/components/ui/PaginationBar';
import type { Invoice, PaginationMeta, Payment } from '@/types';

export function PaymentsPage() {
  const { settings, toast } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const symbol = settings?.currency_symbol || '₹';

  const [payments, setPayments] = useState<Payment[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [totalCollected, setTotalCollected] = useState(0);
  const [openInvoices, setOpenInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitIdemKey, setSubmitIdemKey] = useState('');

  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [invoiceId, setInvoiceId] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [method, setMethod] = useState('Bank Transfer');
  const [refNum, setRefNum] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Payment | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search) params.set('search', search);
      if (methodFilter !== 'All') params.set('method', methodFilter);

      const [payRes, invRes] = await Promise.all([
        api.get<{ payments: Payment[]; total_collected: number; pagination?: PaginationMeta }>(
          `/api/payments?${params.toString()}`
        ),
        api.get<{ invoices: Invoice[] }>('/api/invoices?limit=all'),
      ]);
      setPayments(payRes.payments || []);
      setPagination(payRes.pagination || null);
      setTotalCollected(payRes.total_collected || 0);
      setOpenInvoices(
        (invRes.invoices || []).filter(
          (i) => !['Draft', 'Cancelled', 'Paid'].includes(i.status) && i.balance_due > 0
        )
      );
    } catch (err: any) {
      toast(err.message || 'Failed to load payments', 'error');
    } finally {
      setLoading(false);
    }
  }, [search, methodFilter, page, limit, toast]);

  useEffect(() => {
    setPage(1);
  }, [search, methodFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (searchParams.get('action') === 'new') {
      setModalOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const selectedInvoice = useMemo(
    () => openInvoices.find((i) => i.id === invoiceId) || null,
    [openInvoices, invoiceId]
  );

  const handleSelectInvoice = (id: string) => {
    setInvoiceId(id);
    const inv = openInvoices.find((i) => i.id === id);
    if (inv) setAmount(String(inv.balance_due));
  };

  const handleRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const key = submitIdemKey || `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setSubmitIdemKey(key);
    try {
      await api.post('/api/payments', {
        invoice_id: invoiceId,
        amount: Number(amount),
        payment_date: paymentDate,
        payment_method: method,
        reference_number: refNum,
        notes,
        idempotency_key: key,
      });
      toast('Payment recorded & invoice/project balances updated', 'success');
      setModalOpen(false);
      setSubmitIdemKey('');
      setInvoiceId('');
      setAmount('');
      setRefNum('');
      setNotes('');
      await loadData();
    } catch (err: any) {
      toast(err.message || 'Failed to record payment', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/payments/${deleteTarget.id}`);
      toast('Payment removed & invoice balance recalculated', 'info');
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      toast(err.message || 'Failed to delete payment', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const exportRows = () =>
    payments.map((p) => ({
      'Payment ID': p.payment_code,
      Date: p.payment_date,
      Client: p.client_company || p.client_name,
      Invoice: p.invoice_number,
      Project: p.project_name || '',
      Method: p.payment_method,
      Reference: p.reference_number || '',
      Amount: p.amount,
      Notes: p.notes || '',
    }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Payments</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Transaction history, payment records, and outstanding collections.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {payments.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => exportToCSV('adnexa-payments', exportRows())}
                className="btn-secondary text-xs"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportToExcel('adnexa-payments', [{ name: 'Payments', rows: exportRows() }])
                }
                className="btn-secondary text-xs"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setPaymentDate(todayISO());
              if (openInvoices.length > 0 && !invoiceId) {
                handleSelectInvoice(openInvoices[0].id);
              }
              setModalOpen(true);
            }}
            className="btn-primary"
          >
            <Plus className="w-4 h-4" />
            Record Payment
          </button>
        </div>
      </div>

      {/* Subtle inline summary strip */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--text-secondary)] pb-1 border-b border-[var(--border-subtle)]">
        <span>
          Collected: <strong className="text-emerald-400 font-mono-num">{formatCurrency(totalCollected, symbol)}</strong>
        </span>
        <span>
          Transactions: <strong className="text-[var(--text-primary)] font-mono-num">{payments.length}</strong>
        </span>
        <span>
          Open Unpaid Invoices:{' '}
          <strong className="text-[var(--text-primary)] font-mono-num">
            {openInvoices.length} (
            {formatCurrency(
              openInvoices.reduce((s, i) => s + Number(i.balance_due || 0), 0),
              symbol
            )}
            )
          </strong>
        </span>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by payment ID, invoice #, client, project, or UTR reference..."
            className="input-field !pl-10"
          />
        </div>
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="input-field sm:!w-48"
        >
          <option value="All">All Payment Methods</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <PageLoader label="Loading payment transactions..." />
      ) : payments.length === 0 ? (
        <EmptyState
          icon={<CreditCard className="w-6 h-6" />}
          title="No payments recorded yet"
          description="Log client payments (full or partial) against finalized invoices to update revenue and balances."
          action={
            <button type="button" onClick={() => setModalOpen(true)} className="btn-primary">
              <Plus className="w-4 h-4" />
              Record First Payment
            </button>
          }
        />
      ) : (
        <>
          <div className="md:hidden space-y-3">
            {payments.map((pay) => (
              <div key={pay.id} className="surface-card p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium">{pay.client_company || pay.client_name}</div>
                    <div className="text-xs text-[var(--text-muted)] font-mono-num">
                      {pay.payment_code} · {pay.invoice_number}
                    </div>
                  </div>
                  <span className="font-mono-num text-sm font-semibold text-emerald-400">
                    +{formatCurrency(pay.amount, symbol)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs pt-2 border-t border-[var(--border-subtle)]">
                  <span className="text-[var(--text-muted)]">{formatDate(pay.payment_date)}</span>
                  <Badge label={pay.payment_method} />
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block surface-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-3.5 px-4">Payment ID</th>
                  <th className="py-3.5 px-4">Date</th>
                  <th className="py-3.5 px-4">Client</th>
                  <th className="py-3.5 px-4">Invoice / Project</th>
                  <th className="py-3.5 px-4">Method & Ref</th>
                  <th className="py-3.5 px-4 text-right">Amount</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
                {payments.map((pay) => (
                  <tr key={pay.id} className="row-hover transition-colors">
                    <td className="py-3.5 px-4 font-mono-num font-medium">{pay.payment_code}</td>
                    <td className="py-3.5 px-4 text-[var(--text-secondary)]">
                      {formatDate(pay.payment_date)}
                    </td>
                    <td className="py-3.5 px-4">
                      <Link
                        to={`/clients/${pay.client_id}`}
                        className="font-medium hover:underline"
                      >
                        {pay.client_company || pay.client_name}
                      </Link>
                    </td>
                    <td className="py-3.5 px-4">
                      <Link
                        to={`/invoices/${pay.invoice_id}`}
                        className="font-mono-num text-[var(--text-primary)] hover:underline"
                      >
                        {pay.invoice_number}
                      </Link>
                      {pay.project_name && (
                        <div className="text-[11px] text-[var(--text-muted)]">{pay.project_name}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <Badge label={pay.payment_method} />
                      {pay.reference_number && (
                        <div className="text-[10px] font-mono-num text-[var(--text-muted)] mt-1">
                          Ref: {pay.reference_number}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num font-bold text-emerald-400">
                      +{formatCurrency(pay.amount, symbol)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(pay)}
                        title="Delete Payment"
                        className="p-1.5 rounded-lg hover:bg-rose-500/10 text-[var(--text-secondary)] hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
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

      {/* Record Payment Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Record Payment"
        subtitle="Supports partial payments and multiple installments against one invoice."
      >
        {openInvoices.length === 0 ? (
          <div className="py-6 text-center space-y-3">
            <p className="text-xs text-[var(--text-secondary)]">
              No finalized unpaid invoices available. Create and finalize an invoice first.
            </p>
            <Link to="/invoices/new" className="btn-primary text-xs">
              Create Invoice
            </Link>
          </div>
        ) : (
          <form onSubmit={handleRecord} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Select Invoice *
              </label>
              <select
                required
                value={invoiceId}
                onChange={(e) => handleSelectInvoice(e.target.value)}
                className="input-field"
              >
                <option value="">Choose unpaid invoice...</option>
                {openInvoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoice_number} — {inv.client_company_snapshot || inv.client_name_snapshot} (Due{' '}
                    {formatCurrency(inv.balance_due, symbol)})
                  </option>
                ))}
              </select>
            </div>

            {selectedInvoice && (
              <div className="p-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-[10px] text-[var(--text-muted)]">Invoice Total</div>
                  <div className="font-mono-num font-semibold">
                    {formatCurrency(selectedInvoice.grand_total, symbol)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)]">Already Paid</div>
                  <div className="font-mono-num font-semibold text-emerald-400">
                    {formatCurrency(selectedInvoice.amount_paid, symbol)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-muted)]">Remaining Due</div>
                  <div className="font-mono-num font-bold text-amber-400">
                    {formatCurrency(selectedInvoice.balance_due, symbol)}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Amount Received ({symbol}) *
                </label>
                <input
                  type="number"
                  required
                  min="0.01"
                  max={selectedInvoice ? selectedInvoice.balance_due : undefined}
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="input-field font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Payment Date *
                </label>
                <input
                  type="date"
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Payment Method
                </label>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                  className="input-field"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Transaction Reference
                </label>
                <input
                  value={refNum}
                  onChange={(e) => setRefNum(e.target.value)}
                  placeholder="UTR / UPI Ref / Cheque #"
                  className="input-field font-mono-num"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Notes
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="input-field"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? 'Recording...' : 'Confirm Payment'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Payment Record"
        message={`Remove payment ${deleteTarget?.payment_code} (${formatCurrency(deleteTarget?.amount, symbol)})? The linked invoice balance, status, and project received totals will automatically recalculate.`}
      />
    </div>
  );
}
