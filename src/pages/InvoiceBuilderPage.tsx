import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { addDaysISO, formatCurrency, INDIAN_STATES, todayISO } from '@/lib/format';
import { MoreDetails } from '@/components/ui/Form';
import { PageHeader } from '@/components/ui/PageHeader';
import { PageLoader } from '@/components/ui/EmptyState';
import type { Client, Invoice, Project } from '@/types';

interface LineItemDraft {
  description: string;
  quantity: string;
  unit_price: string;
}

function formatLongUpperDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(dateStr).toUpperCase();
  return `${d.getDate()} ${d.toLocaleString('en-US', { month: 'long' }).toUpperCase()} ${d.getFullYear()}`;
}

export function InvoiceBuilderPage() {
  const { id } = useParams();
  const isEditing = Boolean(id);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { settings, toast } = useAuth();
  const symbol = settings?.currency_symbol || '₹';

  const [clients, setClients] = useState<Client[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [nextNumberPreview, setNextNumberPreview] = useState('ADNEXA/2026-27/001');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [clientId, setClientId] = useState(searchParams.get('client_id') || '');
  const [projectId, setProjectId] = useState(searchParams.get('project_id') || '');
  const [issueDate, setIssueDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState(addDaysISO(todayISO(), 14));
  const [clientAddress, setClientAddress] = useState('');
  const [clientState, setClientState] = useState('');

  const [items, setItems] = useState<LineItemDraft[]>([
    { description: '', quantity: '1', unit_price: '0' },
  ]);
  const [discountType, setDiscountType] = useState<'flat' | 'percent'>('flat');
  const [discountValue, setDiscountValue] = useState('0');
  const [paymentTerms, setPaymentTerms] = useState(
    settings?.payment_terms ||
      'Payment is due within 14 days of invoice date. Please quote the invoice number as payment reference.'
  );
  const [notes, setNotes] = useState('');

  useEffect(() => {
    let active = true;
    async function init() {
      setLoading(true);
      try {
        const [cRes, pRes, numRes] = await Promise.all([
          api.get<{ clients: Client[] }>('/api/clients'),
          api.get<{ projects: Project[] }>('/api/projects'),
          api.get<{ invoiceNumber: string }>(`/api/invoices/next-number?issue_date=${issueDate}`),
        ]);
        if (!active) return;
        setClients(cRes.clients || []);
        setProjects(pRes.projects || []);
        setNextNumberPreview(numRes.invoiceNumber);

        const copyId = isEditing ? null : searchParams.get('copy');
        if (id || copyId) {
          const invRes = await api.get<{ invoice: Invoice }>(`/api/invoices/${id || copyId}`);
          const inv = invRes.invoice;
          if (!copyId && inv.status !== 'Draft') {
            toast('Only draft invoices can be edited.', 'error');
            navigate(`/invoices/${inv.id}`);
            return;
          }
          setClientId(inv.client_id);
          setProjectId(inv.project_id || '');
          // A duplicate is a new invoice, so it keeps today's dates.
          if (!copyId) {
            setIssueDate(inv.issue_date);
            setDueDate(inv.due_date);
          }
          setClientAddress(inv.client_address_snapshot || '');
          setClientState(inv.client_state_snapshot || '');
          setItems(
            (inv.items || []).map((it) => ({
              description: it.description,
              quantity: String(it.quantity),
              unit_price: String(it.unit_price),
            }))
          );
          setDiscountType(inv.discount_type || 'flat');
          setDiscountValue(String(inv.discount_value || 0));
          setPaymentTerms(inv.payment_terms || '');
          setNotes(inv.notes || '');
        } else {
          const preClientId = searchParams.get('client_id') || '';
          const preProjectId = searchParams.get('project_id') || '';
          if (preClientId) {
            const c = (cRes.clients || []).find((x) => x.id === preClientId);
            if (c) {
              setClientAddress(c.billing_address || '');
              setClientState(c.state || '');
            }
          }
          if (preProjectId) {
            const p = (pRes.projects || []).find((x) => x.id === preProjectId);
            if (p) {
              setClientId(p.client_id);
              const c = (cRes.clients || []).find((x) => x.id === p.client_id);
              if (c) {
                setClientAddress(c.billing_address || '');
                setClientState(c.state || '');
              }
              setItems([
                {
                  description: `${p.name} — ${p.category}`,
                  quantity: '1',
                  unit_price: String(p.budget || 0),
                },
              ]);
            }
          }
        }
      } catch (err: any) {
        toast(err.message || 'Could not load the invoice form', 'error');
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [id, isEditing]);

  useEffect(() => {
    api
      .get<{ invoiceNumber: string }>(`/api/invoices/next-number?issue_date=${issueDate}`)
      .then((res) => setNextNumberPreview(res.invoiceNumber))
      .catch(() => {});
  }, [issueDate]);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === clientId) || null,
    [clients, clientId]
  );

  const clientProjects = useMemo(
    () => (clientId ? projects.filter((p) => p.client_id === clientId) : projects),
    [projects, clientId]
  );

  const handleSelectClient = (newClientId: string) => {
    setClientId(newClientId);
    const c = clients.find((x) => x.id === newClientId);
    if (c) {
      setClientAddress(c.billing_address || '');
      setClientState(c.state || '');
    }
    if (projectId) {
      const p = projects.find((x) => x.id === projectId);
      if (p && p.client_id !== newClientId) setProjectId('');
    }
  };

  const handleSelectProject = (newProjectId: string) => {
    setProjectId(newProjectId);
    const p = projects.find((x) => x.id === newProjectId);
    if (p) {
      if (!clientId) handleSelectClient(p.client_id);
      if (items.length === 1 && !items[0].description.trim() && Number(items[0].unit_price) === 0) {
        setItems([
          {
            description: `${p.name} — ${p.category}`,
            quantity: '1',
            unit_price: String(p.budget || 0),
          },
        ]);
      }
    }
  };

  // Pure Subtotal - Discount = Total (No GST)
  const calc = useMemo(() => {
    const subtotal = items.reduce((s, it) => {
      const q = Math.max(0, Number(it.quantity || 0));
      const p = Math.max(0, Number(it.unit_price || 0));
      return s + q * p;
    }, 0);
    const discVal = Math.max(0, Number(discountValue || 0));
    const discountAmount =
      discountType === 'percent'
        ? Math.min(subtotal, (subtotal * Math.min(100, discVal)) / 100)
        : Math.min(subtotal, discVal);
    const grandTotal = Math.max(0, subtotal - discountAmount);
    return { subtotal, discountAmount, grandTotal };
  }, [items, discountType, discountValue]);

  const handleSubmit = async (finalize: boolean) => {
    if (!clientId) {
      toast('Choose a client first.', 'error');
      return;
    }
    const cleanItems = items
      .filter((it) => it.description.trim().length > 0)
      .map((it) => ({
        description: it.description.trim(),
        quantity: Math.max(0.01, Number(it.quantity || 1)),
        unit_price: Math.max(0, Number(it.unit_price || 0)),
      }));
    if (cleanItems.length === 0) {
      toast('Describe what you are billing for.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        client_id: clientId,
        project_id: projectId || null,
        issue_date: issueDate,
        due_date: dueDate,
        client_address_override: clientAddress,
        client_state_override: clientState,
        client_gstin_override: '',
        items: cleanItems,
        discount_type: discountType,
        discount_value: Number(discountValue || 0),
        tax_enabled: false,
        tax_rate: 0,
        tax_mode: 'NONE',
        payment_terms: paymentTerms,
        notes,
        finalize,
      };

      const res = isEditing
        ? await api.put<{ invoice: Invoice }>(`/api/invoices/${id}`, payload)
        : await api.post<{ invoice: Invoice }>('/api/invoices', payload);

      toast(
        finalize
          ? `Invoice ${res.invoice.invoice_number} issued.`
          : 'Draft saved',
        'success'
      );
      navigate(`/invoices/${res.invoice.id}`);
    } catch (err: any) {
      toast(err.message || 'Failed to save invoice', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <PageLoader label="Loading..." />;

  const siteDisplay = (settings?.website || 'ADNEXA STUDIO')
    .replace(/^https?:\/\//i, '')
    .toUpperCase();

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ to: '/invoices', label: 'Invoices' }}
        title={isEditing ? 'Edit draft invoice' : 'New invoice'}
        summary={`This will be number ${nextNumberPreview}`}
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Form (7 cols) */}
        <div className="xl:col-span-7 space-y-5">
<section className="surface-card p-5 space-y-4">
<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="field-label">
                  Client *
                </span>
                <select
                  value={clientId}
                  onChange={(e) => handleSelectClient(e.target.value)}
                  className="input-field"
                >
                  <option value="">Select client...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.company_name ? `${c.company_name} (${c.full_name})` : c.full_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="field-label">
                  Project (optional)
                </span>
                <select
                  value={projectId}
                  onChange={(e) => handleSelectProject(e.target.value)}
                  className="input-field"
                >
                  <option value="">No project</option>
                  {clientProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.project_code} — {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="field-label">
                  Invoice date
                </span>
                <input
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="input-field"
                />
              </label>
              <label className="block">
                <span className="field-label">
                  Due date
                </span>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="input-field"
                />
              </label>
</div>
{clients.length === 0 && (
  <p className="text-sm text-[var(--text-secondary)]">
    You have no clients yet.{' '}
    <Link to="/clients?action=new" className="text-accent-text underline underline-offset-2">
      Add one first
    </Link>
  </p>
)}
</section>

<section className="surface-card p-5 space-y-4">
<h2>What are you billing for?</h2>
            <div className="space-y-2.5">
              {items.map((item, idx) => {
                const lineTotal =
                  Math.max(0, Number(item.quantity || 0)) * Math.max(0, Number(item.unit_price || 0));
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2.5 items-center pb-4 border-b border-[var(--border-subtle)]"
                  >
                    <div className="col-span-12 sm:col-span-6">
                      <input
                        value={item.description}
                        onChange={(e) => {
                          const next = [...items];
                          next[idx] = { ...next[idx], description: e.target.value };
                          setItems(next);
                        }}
                        placeholder="What you did, e.g. 30-second product film"
                        className="input-field"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={item.quantity}
                        onChange={(e) => {
                          const next = [...items];
                          next[idx] = { ...next[idx], quantity: e.target.value };
                          setItems(next);
                        }}
                        placeholder="Qty"
                        aria-label="Quantity"
                        className="input-field font-mono-num text-right"
                      />
                    </div>
                    <div className="col-span-5 sm:col-span-3">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.unit_price}
                        onChange={(e) => {
                          const next = [...items];
                          next[idx] = { ...next[idx], unit_price: e.target.value };
                          setItems(next);
                        }}
                        placeholder="Price"
                        aria-label="Price"
                        className="input-field font-mono-num text-right"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        disabled={items.length === 1}
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label="Remove item"
                        className="icon-btn hover:!text-negative disabled:opacity-30"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    {items.length > 1 && (
                    <div className="col-span-12 text-right text-sm font-mono-num text-[var(--text-muted)]">
                      Amount:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {formatCurrency(lineTotal, symbol)}
                      </strong>
                    </div>
                    )}
                  </div>
                );
              })}
            </div>

<div className="flex items-center justify-between gap-4">
  <button
    type="button"
    onClick={() => setItems((prev) => [...prev, { description: '', quantity: '1', unit_price: '0' }])}
    className="btn-secondary"
  >
    <Plus className="w-4 h-4" /> Add another
  </button>
  <div className="text-right">
    <div className="text-sm text-[var(--text-secondary)]">Total</div>
    <div className="text-xl font-semibold font-mono-num">{formatCurrency(calc.grandTotal, symbol)}</div>
  </div>
</div>

<MoreDetails label="Discount, notes and address (optional)" defaultOpen={isEditing}>
<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="max-w-xs">
              <div className="field-label">
                Discount
              </div>
              <div className="flex gap-2">
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as 'flat' | 'percent')}
                  className="input-field !w-24"
                >
                  <option value="flat">{symbol}</option>
                  <option value="percent">%</option>
                </select>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  className="input-field font-mono-num"
                />
              </div>
            </div>
              <label className="block">
                <span className="field-label">
                  State
                </span>
                <select
                  value={clientState}
                  onChange={(e) => setClientState(e.target.value)}
                  className="input-field"
                >
                  <option value="">Select state (optional)</option>
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>
</div>
              <label className="block">
                <span className="field-label">
                  Billing address
                </span>
                <input
                  value={clientAddress}
                  onChange={(e) => setClientAddress(e.target.value)}
                  placeholder="Street, City, PIN"
                  className="input-field"
                />
              </label>
            <label className="block">
              <span className="field-label">
                Note to client
              </span>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Thank you for working with ADNEXA®."
                className="input-field"
              />
            </label>
</MoreDetails>
</section>

<div className="flex flex-col sm:flex-row sm:justify-end gap-2.5">
  <button type="button" disabled={submitting} onClick={() => handleSubmit(false)} className="btn-secondary !py-2.5">
    Save as draft
  </button>
  <button type="button" disabled={submitting} onClick={() => handleSubmit(true)} className="btn-primary !py-2.5">
    {submitting ? 'Saving...' : 'Issue invoice'}
  </button>
</div>
<p className="text-sm text-[var(--text-secondary)] sm:text-right">
  Once issued, an invoice can be cancelled but not edited.
</p>
        </div>

        {/* Right Live Preview Matching Exact Uploaded Template (5 cols) */}
        <div className="xl:col-span-5 xl:sticky xl:top-24">
          <div className="bg-white text-zinc-900 rounded-xl border border-zinc-200 px-6 py-7">
            {settings?.logo_url && (
              <img src={settings.logo_url} alt="" className="h-9 max-w-36 object-contain object-left mb-4" />
            )}
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-zinc-800">
              <div className="text-2xl font-bold tracking-tight">INVOICE</div>
              <div className="text-right text-[10px] text-zinc-600 leading-relaxed">
                <div className="font-mono-num">NO. {nextNumberPreview}</div>
                <div>DUE {formatLongUpperDate(dueDate)}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 py-5 text-[10px]">
              <div>
                <div className="font-bold uppercase text-zinc-900">
                  {settings?.business_name || 'ADNEXA®'}
                </div>
                <div className="uppercase text-zinc-500">
                  {settings?.tagline || 'Creative & Advertising Studio'}
                </div>
                <div className="text-zinc-600 mt-2 space-y-0.5">
                  {settings?.phone && <div>{settings.phone}</div>}
                  {settings?.address && <div>{settings.address}</div>}
                </div>
              </div>
              <div className="text-right">
                <div className="font-bold uppercase text-zinc-900">
                  {selectedClient
                    ? selectedClient.company_name || selectedClient.full_name
                    : 'CLIENT NAME'}
                </div>
                {selectedClient?.company_name && (
                  <div className="uppercase text-zinc-500">{selectedClient.full_name}</div>
                )}
                <div className="text-zinc-600 mt-2 space-y-0.5">
                  {selectedClient?.phone && <div>{selectedClient.phone}</div>}
                  {clientAddress && <div>{clientAddress}</div>}
                </div>
              </div>
            </div>

            <table className="w-full text-left border-collapse text-[10px]">
              <thead>
                <tr className="bg-[#f4f0ed] border-b border-zinc-800 text-zinc-900">
                  <th className="py-2 px-2 font-semibold w-10">Item</th>
                  <th className="py-2 px-2 font-semibold">Description</th>
                  <th className="py-2 px-2 font-semibold text-right">Price</th>
                  <th className="py-2 px-2 font-semibold text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="border-b border-zinc-800">
                {items.map((it, i) => (
                  <tr key={i}>
                    <td className="py-2.5 px-2 font-mono-num text-zinc-600">{it.quantity}</td>
                    <td className="py-2.5 px-2 text-zinc-800">
                      {it.description || <span className="text-zinc-400 italic">Service item</span>}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono-num text-zinc-600">
                      {formatCurrency(Number(it.unit_price || 0), symbol)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono-num text-zinc-800">
                      {formatCurrency(
                        Math.max(0, Number(it.quantity || 0)) * Math.max(0, Number(it.unit_price || 0)),
                        symbol
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="grid grid-cols-2 gap-4 mt-5 text-[10px]">
              <div className="space-y-1.5">
                <div className="font-bold uppercase text-zinc-900">PAYMENT METHOD</div>
                {settings?.bank_name && (
                  <div>
                    <div className="font-semibold uppercase text-zinc-700">BANK:</div>
                    <div className="text-zinc-600">{settings.bank_name}</div>
                  </div>
                )}
                {settings?.bank_account_number && (
                  <div>
                    <div className="font-semibold uppercase text-zinc-700">ACCOUNT NO:</div>
                    <div className="font-mono-num text-zinc-600">{settings.bank_account_number}</div>
                  </div>
                )}
                {settings?.upi_id && (
                  <div>
                    <div className="font-semibold uppercase text-zinc-700">UPI:</div>
                    <div className="font-mono-num text-zinc-600">{settings.upi_id}</div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between px-2">
                  <span className="font-semibold uppercase text-zinc-800">SUBTOTAL</span>
                  <span className="font-mono-num">{formatCurrency(calc.subtotal, symbol)}</span>
                </div>
                {calc.discountAmount > 0 && (
                  <div className="flex justify-between px-2">
                    <span className="font-semibold uppercase text-zinc-800">DISCOUNT</span>
                    <span className="font-mono-num">-{formatCurrency(calc.discountAmount, symbol)}</span>
                  </div>
                )}
                <div className="flex justify-between bg-[#ff6a2b] text-[#1a0d06] px-2 py-2 font-bold">
                  <span>TOTAL</span>
                  <span className="font-mono-num">{formatCurrency(calc.grandTotal, symbol)}</span>
                </div>
              </div>
            </div>

            <div className="flex items-end justify-between mt-10 text-[9px]">
              <div>
                <div className="w-24 border-b border-zinc-700 mb-1" />
                <div className="font-bold uppercase tracking-widest text-zinc-900">SIGNATURE</div>
              </div>
              <div className="uppercase tracking-wider text-zinc-500">{siteDisplay}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
