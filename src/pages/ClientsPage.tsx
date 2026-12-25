import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Users,
  Plus,
  Search,
  Building2,
  Mail,
  Phone,
  Edit3,
  Trash2,
  ExternalLink,
  Instagram,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CLIENT_TYPES, INDIAN_STATES, formatCurrency } from '@/lib/format';
import { Modal, ConfirmDialog } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { EmptyState, PageLoader } from '@/components/ui/EmptyState';
import { PaginationBar } from '@/components/ui/PaginationBar';
import type { Client, PaginationMeta } from '@/types';

const EMPTY_FORM = {
  full_name: '',
  company_name: '',
  email: '',
  phone: '',
  website: '',
  instagram: '',
  billing_address: '',
  state: '',
  gstin: '',
  client_type: 'Brand',
  notes: '',
};

export function ClientsPage() {
  const { settings, toast } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const symbol = settings?.currency_symbol || '₹';

  const [clients, setClients] = useState<Client[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [summaryTotals, setSummaryTotals] = useState({ total_clients: 0, total_ltv: 0, total_outstanding: 0 });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<Client | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadClients = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search) params.set('search', search);
      if (typeFilter !== 'All') params.set('type', typeFilter);
      const data = await api.get<{
        clients: Client[];
        pagination?: PaginationMeta;
        summary?: { total_clients: number; total_ltv: number; total_outstanding: number };
      }>(`/api/clients?${params.toString()}`);
      setClients(data.clients || []);
      setPagination(data.pagination || null);
      if (data.summary) setSummaryTotals(data.summary);
    } catch (err: any) {
      toast(err.message || 'Failed to load clients', 'error');
    } finally {
      setLoading(false);
    }
  }, [search, typeFilter, page, limit, toast]);

  useEffect(() => {
    setPage(1);
  }, [search, typeFilter]);

  useEffect(() => {
    loadClients();
  }, [loadClients]);

  useEffect(() => {
    if (searchParams.get('action') === 'new') {
      openCreate();
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (c: Client) => {
    setEditing(c);
    setForm({
      full_name: c.full_name || '',
      company_name: c.company_name || '',
      email: c.email || '',
      phone: c.phone || '',
      website: c.website || '',
      instagram: c.instagram || '',
      billing_address: c.billing_address || '',
      state: c.state || '',
      gstin: c.gstin || '',
      client_type: c.client_type || 'Brand',
      notes: c.notes || '',
    });
    setFormError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      if (editing) {
        await api.put(`/api/clients/${editing.id}`, form);
        toast('Client updated successfully', 'success');
      } else {
        await api.post('/api/clients', form);
        toast('Client added to CRM', 'success');
      }
      setModalOpen(false);
      await loadClients();
    } catch (err: any) {
      setFormError(err.message || 'Failed to save client');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/clients/${deleteTarget.id}`);
      toast('Client deleted', 'success');
      setDeleteTarget(null);
      await loadClients();
    } catch (err: any) {
      toast(err.message || 'Cannot delete client', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const totalLTV = summaryTotals.total_ltv;
  const totalOutstanding = summaryTotals.total_outstanding;
  const totalClientCount = summaryTotals.total_clients || clients.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Clients</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Client directory, contact details, billing records, and lifetime value.
          </p>
        </div>
        <button type="button" onClick={openCreate} className="btn-primary">
          <Plus className="w-4 h-4" />
          Add Client
        </button>
      </div>

      {/* Subtle inline summary strip */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--text-secondary)] pb-1 border-b border-[var(--border-subtle)]">
        <span>
          Clients: <strong className="text-[var(--text-primary)] font-mono-num">{totalClientCount}</strong>
        </span>
        <span>
          Total Paid (LTV): <strong className="text-positive font-mono-num">{formatCurrency(totalLTV, symbol)}</strong>
        </span>
        <span>
          Outstanding: <strong className="text-[var(--text-primary)] font-mono-num">{formatCurrency(totalOutstanding, symbol)}</strong>
        </span>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by client name, brand, email, phone or code..."
            className="input-field !pl-10"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="input-field sm:!w-48"
        >
          <option value="All">All Client Types</option>
          {CLIENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {/* Clients Table */}
      {loading ? (
        <PageLoader label="Loading clients..." />
      ) : clients.length === 0 ? (
        <EmptyState
          icon={<Users className="w-6 h-6" />}
          title="No clients found"
          description="Add your agency clients to link projects, generate sequential invoices, and track lifetime value."
          action={
            <button type="button" onClick={openCreate} className="btn-primary">
              <Plus className="w-4 h-4" />
              Add First Client
            </button>
          }
        />
      ) : (
        <>
          <div className="md:hidden space-y-3">
            {clients.map((c) => (
              <div key={c.id} className="surface-card p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/clients/${c.id}`} className="font-medium text-sm hover:text-accent-text">
                    {c.company_name || c.full_name}
                  </Link>
                  <Badge label={c.client_type} />
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  {c.full_name} {c.email ? `· ${c.email}` : ''}
                </div>
                <div className="flex items-center justify-between text-xs pt-2 border-t border-[var(--border-subtle)]">
                  <span className="text-positive font-mono-num font-medium">
                    Paid {formatCurrency(c.total_paid, symbol)}
                  </span>
                  <span className="text-[var(--text-secondary)] font-mono-num">
                    Due {formatCurrency(c.outstanding_balance, symbol)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block surface-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-3.5 px-4">Client / Brand</th>
                  <th className="py-3.5 px-4">Contact</th>
                  <th className="py-3.5 px-4">Type</th>
                  <th className="py-3.5 px-4 text-right">Projects</th>
                  <th className="py-3.5 px-4 text-right">Total Billed</th>
                  <th className="py-3.5 px-4 text-right">Total Paid</th>
                  <th className="py-3.5 px-4 text-right">Outstanding</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
                {clients.map((c) => (
                  <tr key={c.id} className="row-hover transition-colors">
                    <td className="py-3.5 px-4">
                      <Link to={`/clients/${c.id}`} className="group block">
                        <div className="font-medium text-[var(--text-primary)] group-hover:underline flex items-center gap-2">
                          <span>{c.company_name || c.full_name}</span>
                          {c.is_sample && (
                            <span className="text-[12px] px-1.5 py-0.5 rounded bg-amber-500/15 text-warning border border-amber-500/20">
                              Sample
                            </span>
                          )}
                        </div>
                        <div className="text-[12px] text-[var(--text-muted)] mt-0.5">
                          {c.full_name} • <span className="font-mono-num">{c.client_code}</span>
                        </div>
                      </Link>
                    </td>
                    <td className="py-3.5 px-4 text-[var(--text-secondary)]">
                      {c.email && (
                        <div className="flex items-center gap-1.5">
                          <Mail className="w-3 h-3 text-[var(--text-muted)]" />
                          <span className="truncate max-w-[180px]">{c.email}</span>
                        </div>
                      )}
                      {c.phone && (
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <Phone className="w-3 h-3 text-[var(--text-muted)]" />
                          <span>{c.phone}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <Badge label={c.client_type} />
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num">
                      {c.total_projects || 0}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num font-medium">
                      {formatCurrency(c.total_billed, symbol)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num font-semibold text-positive">
                      {formatCurrency(c.total_paid, symbol)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num font-semibold">
                      <span
                        className={
                          Number(c.outstanding_balance || 0) > 0 ? 'text-warning' : 'text-[var(--text-muted)]'
                        }
                      >
                        {formatCurrency(c.outstanding_balance, symbol)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          to={`/clients/${c.id}`}
                          title="View Client Profile"
                          className="p-1.5 rounded-lg hover:bg-[var(--hover-row)] text-[var(--text-secondary)] hover:text-accent-text"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          title="Edit Client"
                          className="p-1.5 rounded-lg hover:bg-[var(--hover-row)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          title="Delete Client"
                          className="p-1.5 rounded-lg hover:bg-rose-500/10 text-[var(--text-secondary)] hover:text-negative cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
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

      {/* Create / Edit Client Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Client (${editing.client_code})` : 'Add New Client'}
        subtitle="Duplicate email, phone, and company combinations are automatically checked."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/25 text-xs text-negative">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Full Name *
              </label>
              <input
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                placeholder="e.g. Rohan Deshmukh"
                className="input-field"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Brand / Company Name
              </label>
              <div className="relative">
                <Building2 className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={form.company_name}
                  onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                  placeholder="e.g. Aura Botanicals"
                  className="input-field !pl-9"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Email Address
              </label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="rohan@aurabotanicals.in"
                className="input-field"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Phone / WhatsApp
              </label>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+91 98200 12345"
                className="input-field"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Company Website
              </label>
              <input
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                placeholder="https://aurabotanicals.in"
                className="input-field"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Instagram Handle
              </label>
              <div className="relative">
                <Instagram className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={form.instagram}
                  onChange={(e) => setForm({ ...form, instagram: e.target.value })}
                  placeholder="@aurabotanicals"
                  className="input-field !pl-9"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Client Type
              </label>
              <select
                value={form.client_type}
                onChange={(e) => setForm({ ...form, client_type: e.target.value })}
                className="input-field"
              >
                {CLIENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                State
              </label>
              <select
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className="input-field"
              >
                <option value="">Select state (optional)</option>
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Billing Address
            </label>
            <textarea
              rows={2}
              value={form.billing_address}
              onChange={(e) => setForm({ ...form, billing_address: e.target.value })}
              placeholder="Street, City, PIN"
              className="input-field"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Communication & Account Notes
            </label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Preferred billing cycle, creative preferences, key stakeholders..."
              className="input-field"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Client'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Client"
        message={`Are you sure you want to delete "${deleteTarget?.company_name || deleteTarget?.full_name}"? Clients with linked projects or invoices are protected from deletion.`}
      />
    </div>
  );
}
