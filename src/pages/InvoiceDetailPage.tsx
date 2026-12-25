import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Download,
  Printer,
  CreditCard,
  Send,
  Edit3,
  Ban,
  CheckCircle2,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { PAYMENT_METHODS, formatCurrency, formatDate, todayISO } from '@/lib/format';
import { generateInvoicePDF } from '@/lib/pdf';
import { isOverdue, upiQrDataUrl } from '@/lib/share';
import { SendInvoiceModal } from '@/components/SendInvoiceModal';
import { Badge } from '@/components/ui/Badge';
import { Modal, ConfirmDialog } from '@/components/ui/Modal';
import { PageLoader } from '@/components/ui/EmptyState';
import type { Invoice } from '@/types';

function formatLongUpperDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(dateStr).toUpperCase();
  return `${d.getDate()} ${d.toLocaleString('en-US', { month: 'long' }).toUpperCase()} ${d.getFullYear()}`;
}

export function InvoiceDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { settings, toast } = useAuth();
  const symbol = settings?.currency_symbol || '₹';

  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  const [payModal, setPayModal] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayISO());
  const [payMethod, setPayMethod] = useState<string>('Bank Transfer');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payIdemKey, setPayIdemKey] = useState('');
  const [recordingPay, setRecordingPay] = useState(false);

  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const [searchParams, setSearchParams] = useSearchParams();
  const sendOpen = searchParams.get('send') === '1';
  const setSendOpen = (open: boolean) => setSearchParams(open ? { send: '1' } : {}, { replace: true });
  const [upiQr, setUpiQr] = useState<string | null>(null);

  useEffect(() => {
    if (!invoice) return;
    let active = true;
    upiQrDataUrl(invoice, settings)
      .then((url) => active && setUpiQr(url))
      .catch(() => active && setUpiQr(null));
    return () => {
      active = false;
    };
  }, [invoice, settings]);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await api.get<{ invoice: Invoice }>(`/api/invoices/${id}`);
      setInvoice(res.invoice);
    } catch (err: any) {
      toast(err.message || 'Invoice not found', 'error');
      navigate('/invoices');
    } finally {
      setLoading(false);
    }
  }, [id, navigate, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleDownloadPdf = async () => {
    if (!invoice) return;
    setDownloading(true);
    try {
      await generateInvoicePDF(invoice, settings);
      toast(`Downloaded ${invoice.invoice_number}.pdf`, 'success');
    } catch (err: any) {
      toast(err.message || 'Could not generate PDF', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const handleFinalize = async () => {
    if (!invoice) return;
    setActionBusy(true);
    try {
      const res = await api.post<{ invoice: Invoice }>(`/api/invoices/${invoice.id}/finalize`);
      toast(`Finalized as ${res.invoice.invoice_number}`, 'success');
      await load();
    } catch (err: any) {
      toast(err.message || 'Could not finalize invoice', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelInvoice = async () => {
    if (!invoice) return;
    setActionBusy(true);
    try {
      await api.post(`/api/invoices/${invoice.id}/cancel`);
      toast('Invoice cancelled. Number remains permanently locked.', 'info');
      setConfirmCancel(false);
      await load();
    } catch (err: any) {
      toast(err.message || 'Could not cancel invoice', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteDraft = async () => {
    if (!invoice) return;
    setActionBusy(true);
    try {
      await api.delete(`/api/invoices/${invoice.id}`);
      toast('Draft invoice deleted', 'success');
      navigate('/invoices');
    } catch (err: any) {
      toast(err.message || 'Could not delete draft', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const openPaymentModal = () => {
    if (!invoice) return;
    setPayAmount(String(invoice.balance_due));
    setPayDate(todayISO());
    setPayMethod('Bank Transfer');
    setPayRef('');
    setPayNotes('');
    setPayIdemKey(`invpay-${invoice.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setPayModal(true);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    setRecordingPay(true);
    try {
      await api.post('/api/payments', {
        invoice_id: invoice.id,
        amount: Number(payAmount),
        payment_date: payDate,
        payment_method: payMethod,
        reference_number: payRef,
        notes: payNotes,
        idempotency_key: payIdemKey,
      });
      toast('Payment recorded & ledger updated automatically', 'success');
      setPayModal(false);
      await load();
    } catch (err: any) {
      toast(err.message || 'Failed to record payment', 'error');
    } finally {
      setRecordingPay(false);
    }
  };

  if (loading || !invoice) return <PageLoader label="Loading invoice..." />;

  const biz = {
    business_name: invoice.business_snapshot?.business_name || settings?.business_name || 'ADNEXA®',
    tagline: invoice.business_snapshot?.tagline || settings?.tagline || 'Creative & Advertising Studio',
    email: invoice.business_snapshot?.email || settings?.email || '',
    phone: invoice.business_snapshot?.phone || settings?.phone || '',
    website: invoice.business_snapshot?.website || settings?.website || '',
    address: invoice.business_snapshot?.address || settings?.address || '',
    state: invoice.business_snapshot?.state || settings?.state || '',
    bank_name: invoice.business_snapshot?.bank_name || settings?.bank_name || '',
    bank_account_name: invoice.business_snapshot?.bank_account_name || settings?.bank_account_name || '',
    bank_account_number: invoice.business_snapshot?.bank_account_number || settings?.bank_account_number || '',
    bank_ifsc: invoice.business_snapshot?.bank_ifsc || settings?.bank_ifsc || '',
    upi_id: invoice.business_snapshot?.upi_id || settings?.upi_id || '',
  };

  const canPay = !['Draft', 'Cancelled', 'Paid'].includes(invoice.status) && invoice.balance_due > 0;
  const logoUrl = invoice.business_snapshot?.logo_url || settings?.logo_url;
  const siteDisplay = (biz.website || 'ADNEXA STUDIO').replace(/^https?:\/\//i, '').toUpperCase();

  return (
    <div className="space-y-6">
      {/* Action Header (hidden when printing) */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/invoices"
            className="p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-semibold font-mono-num tracking-tight">
                {invoice.invoice_number}
              </h1>
              <Badge label={invoice.status} />
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {invoice.client_company_snapshot || invoice.client_name_snapshot}
              {invoice.project_name ? ` · ${invoice.project_name}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {invoice.status === 'Draft' && (
            <>
              <button
                type="button"
                onClick={() => navigate(`/invoices/${invoice.id}/edit`)}
                className="btn-secondary text-xs"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit Draft
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleFinalize}
                className="btn-primary text-xs"
              >
                <Send className="w-3.5 h-3.5" />
                Finalize & Issue
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="btn-danger text-xs"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Draft
              </button>
            </>
          )}

          {!['Draft', 'Cancelled'].includes(invoice.status) && (
            <button type="button" onClick={() => setSendOpen(true)} className="btn-primary text-xs">
              <Send className="w-3.5 h-3.5" />
              {isOverdue(invoice) ? 'Send reminder' : 'Send invoice'}
            </button>
          )}

          {canPay && (
            <button type="button" onClick={openPaymentModal} className="btn-secondary text-xs">
              <CreditCard className="w-3.5 h-3.5" />
              Record Payment
            </button>
          )}

          <button
            type="button"
            disabled={downloading}
            onClick={handleDownloadPdf}
            className="btn-secondary text-xs"
          >
            <Download className="w-3.5 h-3.5" />
            {downloading ? 'Generating PDF...' : 'Download PDF'}
          </button>

          <button type="button" onClick={() => window.print()} className="btn-secondary text-xs">
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>

          {invoice.status !== 'Draft' && invoice.status !== 'Cancelled' && invoice.amount_paid === 0 && (
            <button
              type="button"
              onClick={() => setConfirmCancel(true)}
              className="btn-secondary !text-negative text-xs"
            >
              <Ban className="w-3.5 h-3.5" />
              Cancel
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Clean Minimalist White Editorial Invoice Sheet (8 cols) */}
        <div className="xl:col-span-8">
          <div className="print-only-sheet bg-white text-zinc-900 rounded-xl shadow-2xl border border-zinc-200 px-5 sm:px-12 py-8 sm:py-12">
            {logoUrl && (
              <img src={logoUrl} alt={biz.business_name} className="h-12 max-w-48 object-contain object-left mb-6" />
            )}
            {/* Header Row */}
            <div className="flex flex-col sm:flex-row items-start justify-between gap-2 sm:gap-4 pb-6 border-b-[1.5px] border-zinc-800">
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900">
                INVOICE
              </h2>
              <div className="sm:text-right text-xs text-zinc-600 leading-relaxed pt-1">
                <div className="font-mono-num">NO. {invoice.invoice_number}</div>
                <div>DUE {formatLongUpperDate(invoice.due_date)}</div>
              </div>
            </div>

            {/* Sender & Client Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 py-7">
              <div>
                <div className="text-xs font-bold uppercase tracking-wide text-zinc-900">
                  {biz.business_name}
                </div>
                {biz.tagline && (
                  <div className="text-[12px] uppercase tracking-wide text-zinc-500 mt-0.5">
                    {biz.tagline}
                  </div>
                )}
                <div className="text-xs text-zinc-600 mt-3 space-y-0.5 leading-relaxed">
                  {biz.phone && <div>{biz.phone}</div>}
                  {biz.email && <div>{biz.email}</div>}
                  {(biz.address || biz.state) && (
                    <div>{[biz.address, biz.state].filter(Boolean).join(', ')}</div>
                  )}
                </div>
              </div>

              <div className="sm:text-right">
                <div className="text-xs font-bold uppercase tracking-wide text-zinc-900">
                  {invoice.client_company_snapshot || invoice.client_name_snapshot}
                </div>
                {invoice.client_company_snapshot && invoice.client_name_snapshot && (
                  <div className="text-[12px] uppercase tracking-wide text-zinc-500 mt-0.5">
                    {invoice.client_name_snapshot}
                  </div>
                )}
                <div className="text-xs text-zinc-600 mt-3 space-y-0.5 leading-relaxed">
                  {invoice.client_phone_snapshot && <div>{invoice.client_phone_snapshot}</div>}
                  {invoice.client_email_snapshot && <div>{invoice.client_email_snapshot}</div>}
                  {(invoice.client_address_snapshot || invoice.client_state_snapshot) && (
                    <div>
                      {[invoice.client_address_snapshot, invoice.client_state_snapshot]
                        .filter(Boolean)
                        .join(', ')}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Minimalist Line Items Table */}
            <div className="mt-2">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#f4f0ed] border-b-[1.5px] border-zinc-800 text-zinc-900">
                    <th className="py-3 px-2 sm:px-3 font-semibold sm:w-16">Item</th>
                    <th className="py-3 px-2 sm:px-3 font-semibold">Description</th>
                    <th className="py-3 px-2 sm:px-3 font-semibold text-right sm:w-28">Price</th>
                    <th className="py-3 px-2 sm:px-3 font-semibold text-right sm:w-32">Amount</th>
                  </tr>
                </thead>
                <tbody className="border-b-[1.5px] border-zinc-800">
                  {(invoice.items || []).map((item, idx) => (
                    <tr key={item.id || idx}>
                      <td className="py-3.5 px-2 sm:px-3 font-mono-num text-zinc-600">{item.quantity}</td>
                      <td className="py-3.5 px-2 sm:px-3 text-zinc-800">{item.description}</td>
                      <td className="py-3.5 px-2 sm:px-3 text-right font-mono-num text-zinc-600">
                        {formatCurrency(item.unit_price, symbol)}
                      </td>
                      <td className="py-3.5 px-2 sm:px-3 text-right font-mono-num text-zinc-800">
                        {formatCurrency(item.line_total, symbol)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Payment Method & Totals */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 mt-8 items-start">
              <div className="space-y-3 text-xs">
                <div className="font-bold uppercase tracking-wide text-zinc-900">
                  PAYMENT METHOD
                </div>
                {biz.bank_name && (
                  <div>
                    <div className="font-semibold uppercase text-zinc-800">BANK:</div>
                    <div className="text-zinc-600">{biz.bank_name}</div>
                  </div>
                )}
                {biz.bank_account_name && (
                  <div>
                    <div className="font-semibold uppercase text-zinc-800">ACCOUNT NAME:</div>
                    <div className="text-zinc-600">{biz.bank_account_name}</div>
                  </div>
                )}
                {biz.bank_account_number && (
                  <div>
                    <div className="font-semibold uppercase text-zinc-800">ACCOUNT NO:</div>
                    <div className="font-mono-num text-zinc-600">{biz.bank_account_number}</div>
                  </div>
                )}
                {biz.bank_ifsc && (
                  <div>
                    <div className="font-semibold uppercase text-zinc-800">IFSC:</div>
                    <div className="font-mono-num text-zinc-600">{biz.bank_ifsc}</div>
                  </div>
                )}
                {biz.upi_id && (
                  <div>
                    <div className="font-semibold uppercase text-zinc-800">UPI ID:</div>
                    <div className="font-mono-num text-zinc-600">{biz.upi_id}</div>
                  </div>
                )}
                {upiQr && (
                  <div className="flex items-center gap-3 pt-1">
                    <img src={upiQr} alt={`UPI payment QR code for ${formatCurrency(invoice.balance_due, symbol)}`} className="w-28 h-28 -ml-1" />
                    <div className="text-zinc-600 max-w-32">Scan to pay the balance with any UPI app</div>
                  </div>
                )}
                {!biz.bank_name && !biz.bank_account_number && !biz.upi_id && (
                  <div className="text-zinc-500">Bank Transfer / UPI</div>
                )}
              </div>

              <div className="sm:ml-auto w-full sm:max-w-[260px] space-y-2.5 text-xs">
                <div className="flex justify-between px-3">
                  <span className="font-semibold uppercase tracking-wide text-zinc-800">
                    SUBTOTAL
                  </span>
                  <span className="font-mono-num text-zinc-700">
                    {formatCurrency(invoice.subtotal, symbol)}
                  </span>
                </div>

                {invoice.discount_amount > 0 && (
                  <div className="flex justify-between px-3">
                    <span className="font-semibold uppercase tracking-wide text-zinc-800">
                      DISCOUNT
                    </span>
                    <span className="font-mono-num text-zinc-700">
                      -{formatCurrency(invoice.discount_amount, symbol)}
                    </span>
                  </div>
                )}

                <div className="flex justify-between items-center bg-[#ff6a2b] text-[#1a0d06] px-3 py-3 mt-2">
                  <span className="font-bold uppercase tracking-wide">TOTAL</span>
                  <span className="font-mono-num font-bold text-base">
                    {formatCurrency(invoice.grand_total, symbol)}
                  </span>
                </div>

                {invoice.amount_paid > 0 && (
                  <div className="space-y-1.5 px-3 pt-1 text-[12px]">
                    <div className="flex justify-between text-zinc-600">
                      <span className="uppercase">Paid</span>
                      <span className="font-mono-num">{formatCurrency(invoice.amount_paid, symbol)}</span>
                    </div>
                    <div className="flex justify-between font-semibold text-zinc-900">
                      <span className="uppercase">Balance Due</span>
                      <span className="font-mono-num">{formatCurrency(invoice.balance_due, symbol)}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {invoice.notes && (
              <div className="mt-8 text-xs text-zinc-500 leading-relaxed">{invoice.notes}</div>
            )}

            {/* Footer: Signature & Website */}
            <div className="flex items-end justify-between gap-4 mt-14 pt-4">
              <div>
                <div className="w-36 border-b border-zinc-700 mb-2" />
                <div className="text-[12px] font-bold uppercase tracking-widest text-zinc-900">
                  SIGNATURE
                </div>
              </div>
              <div className="text-[12px] uppercase tracking-wider text-zinc-500">
                {siteDisplay}
              </div>
            </div>
          </div>
        </div>

        {/* Right Side Panel: Settlement & Payment History (hidden on print) */}
        <div className="no-print xl:col-span-4 space-y-5">
          <div className="surface-card p-5 space-y-4">
            <h2 className="text-sm font-semibold">Settlement Status</h2>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Total</span>
                <span className="font-mono-num font-medium">
                  {formatCurrency(invoice.grand_total, symbol)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Paid</span>
                <span className="font-mono-num font-medium text-positive">
                  {formatCurrency(invoice.amount_paid, symbol)}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[var(--border-subtle)] text-sm font-semibold">
                <span>Balance Due</span>
                <span className="font-mono-num">{formatCurrency(invoice.balance_due, symbol)}</span>
              </div>
            </div>

            {invoice.grand_total > 0 && (
              <div>
                <div className="h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{
                      width: `${Math.min(100, Math.round((invoice.amount_paid / invoice.grand_total) * 100))}%`,
                    }}
                  />
                </div>
                <div className="text-[12px] text-[var(--text-muted)] mt-1.5 text-right">
                  {Math.min(100, Math.round((invoice.amount_paid / invoice.grand_total) * 100))}% collected
                </div>
              </div>
            )}

            {canPay && (
              <button type="button" onClick={openPaymentModal} className="btn-secondary w-full text-xs">
                <CreditCard className="w-3.5 h-3.5" />
                Record Partial / Full Payment
              </button>
            )}

            {invoice.status === 'Paid' && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs text-positive">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>This invoice is fully paid.</span>
              </div>
            )}
          </div>

          <div className="surface-card p-5">
            <h2 className="text-sm font-semibold mb-3">
              Payment History ({invoice.payments?.length || 0})
            </h2>
            {!invoice.payments || invoice.payments.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-3">
                No payments recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {invoice.payments.map((pay) => (
                  <div key={pay.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-mono-num font-medium">{pay.payment_code}</div>
                      <div className="text-[12px] text-[var(--text-muted)]">
                        {formatDate(pay.payment_date)} · {pay.payment_method}
                        {pay.reference_number ? ` · ${pay.reference_number}` : ''}
                      </div>
                    </div>
                    <span className="font-mono-num font-semibold text-positive">
                      +{formatCurrency(pay.amount, symbol)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <SendInvoiceModal
        invoice={invoice}
        open={sendOpen && !['Draft', 'Cancelled'].includes(invoice.status)}
        onClose={() => setSendOpen(false)}
      />

      {/* Record Payment Modal */}
      <Modal
        open={payModal}
        onClose={() => setPayModal(false)}
        title={`Record Payment — ${invoice.invoice_number}`}
        subtitle={`Remaining balance: ${formatCurrency(invoice.balance_due, symbol)}`}
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Amount Received ({symbol}) *
              </label>
              <input
                type="number"
                required
                min="0.01"
                max={invoice.balance_due}
                step="0.01"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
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
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Payment Method
              </label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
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
                Transaction Reference / UTR
              </label>
              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="e.g. UTR412899012"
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
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <button type="button" onClick={() => setPayModal(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={recordingPay} className="btn-primary">
              {recordingPay ? 'Recording...' : 'Record Payment'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        onConfirm={handleCancelInvoice}
        loading={actionBusy}
        title="Cancel Finalized Invoice"
        confirmLabel="Cancel Invoice"
        message={`Cancel ${invoice.invoice_number}? It will be excluded from Total Billed and Outstanding Balance while keeping its number permanently locked.`}
      />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={handleDeleteDraft}
        loading={actionBusy}
        title="Delete Draft Invoice"
        message="Permanently delete this draft invoice?"
      />
    </div>
  );
}
