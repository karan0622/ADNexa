import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, Plus, Trash2 } from 'lucide-react';
import { DataList } from '@/components/ui/DataList';
import { SearchInput } from '@/components/ui/Form';
import { InvoiceTabs, PageHeader } from '@/components/ui/PageHeader';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { PAYMENT_METHODS, formatCurrency, formatDate, todayISO } from '@/lib/format';
import { exportToExcel } from '@/lib/export';
import { Modal, ConfirmDialog } from '@/components/ui/Modal';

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

  const outstanding = openInvoices.reduce((s, i) => s + Number(i.balance_due || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Invoices"
        summary={`${formatCurrency(totalCollected, symbol)} received. ${formatCurrency(outstanding, symbol)} still to come.`}
      >
        {payments.length > 0 && (
          <button
            type="button"
            onClick={() => exportToExcel('adnexa-payments', [{ name: 'Payments', rows: exportRows() }])}
            className="btn-secondary"
          >
            <Download className="w-4 h-4" />
            Excel
          </button>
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
          Record payment
        </button>
      </PageHeader>

      <InvoiceTabs />

      <div className="flex flex-col sm:flex-row gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search payments" />
        <select
          aria-label="Payment method"
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="input-field sm:!w-48"
        >
          <option value="All">Any method</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {loading && payments.length === 0 ? (
        <PageLoader label="Loading payments..." />
      ) : payments.length === 0 ? (
        <EmptyState
          title={search || methodFilter !== 'All' ? 'No matching payments' : 'No payments yet'}
          description={
            search || methodFilter !== 'All'
              ? 'Try another search or clear the filter.'
              : 'When a client pays, record it here and the invoice updates itself.'
          }
        />
      ) : (
        <>
          <DataList
            rows={payments}
            actions={(pay) => (
              <button
                type="button"
                onClick={() => setDeleteTarget(pay)}
                aria-label={`Delete payment ${pay.payment_code}`}
                title="Delete"
                className="icon-btn hover:!text-negative"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            columns={[
              {
                header: 'Client',
                cell: (pay) => (
                  <Link to={`/clients/${pay.client_id}`} className="font-medium hover:underline">
                    {pay.client_company || pay.client_name}
                  </Link>
                ),
              },
              {
                header: 'Amount',
                right: true,
                phone: true,
                cell: (pay) => <span className="font-semibold font-mono-num text-positive">{formatCurrency(pay.amount, symbol)}</span>,
              },
              {
                header: 'Date',
                phone: true,
                cell: (pay) => <span className="text-[var(--text-secondary)]">{formatDate(pay.payment_date)}</span>,
              },
              {
                header: 'For invoice',
                phone: true,
                cell: (pay) => (
                  <Link to={`/invoices/${pay.invoice_id}`} className="font-mono-num text-accent-text hover:underline">
                    {pay.invoice_number}
                  </Link>
                ),
              },
              {
                header: 'Paid by',
                cell: (pay) => (
                  <>
                    {pay.payment_method}
                    {pay.reference_number && (
                      <div className="text-xs text-[var(--text-muted)] font-mono-num">{pay.reference_number}</div>
                    )}
                  </>
                ),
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

      {/* Record Payment Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Record payment"
        subtitle="Part payments are fine. The invoice keeps track of what is left."
      >
        {openInvoices.length === 0 ? (
          <div className="py-6 text-center space-y-3">
            <p className="text-xs text-[var(--text-secondary)]">
              No invoice is waiting to be paid.
            </p>
            <Link to="/invoices/new" className="btn-primary text-xs">
              Create invoice
            </Link>
          </div>
        ) : (
          <form onSubmit={handleRecord} className="space-y-4">
            <label className="block">
              <span className="field-label">
                Invoice *
              </span>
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
            </label>

            {selectedInvoice && (
              <div className="p-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-[12px] text-[var(--text-muted)]">Total</div>
                  <div className="font-mono-num font-semibold">
                    {formatCurrency(selectedInvoice.grand_total, symbol)}
                  </div>
                </div>
                <div>
                  <div className="text-[12px] text-[var(--text-muted)]">Paid</div>
                  <div className="font-mono-num font-semibold text-positive">
                    {formatCurrency(selectedInvoice.amount_paid, symbol)}
                  </div>
                </div>
                <div>
                  <div className="text-[12px] text-[var(--text-muted)]">Still due</div>
                  <div className="font-mono-num font-bold text-warning">
                    {formatCurrency(selectedInvoice.balance_due, symbol)}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="field-label">
                  Amount ({symbol}) *
                </span>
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
              </label>
              <label className="block">
                <span className="field-label">
                  Date *
                </span>
                <input
                  type="date"
                  required
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="input-field"
                />
              </label>
              <label className="block">
                <span className="field-label">
                  Paid by
                </span>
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
              </label>
              <label className="block">
                <span className="field-label">
                  Reference number (optional)
                </span>
                <input
                  value={refNum}
                  onChange={(e) => setRefNum(e.target.value)}
                  placeholder="UTR / UPI Ref / Cheque #"
                  className="input-field font-mono-num"
                />
              </label>
            </div>

            <label className="block">
              <span className="field-label">
                Notes (optional)
              </span>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="input-field"
              />
            </label>

            <div className="flex justify-end gap-2.5 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? 'Recording...' : 'Record payment'}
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
        title="Delete this payment?"
        message={`${formatCurrency(deleteTarget?.amount, symbol)} from ${deleteTarget?.client_company || deleteTarget?.client_name} will be removed, and the invoice will show it as unpaid again.`}
      />
    </div>
  );
}
