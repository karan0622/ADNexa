import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Building2, Edit3, Instagram, Plus, Trash2 } from 'lucide-react';
import { DataList } from '@/components/ui/DataList';
import { MoreDetails, SearchInput } from '@/components/ui/Form';
import { PageHeader } from '@/components/ui/PageHeader';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { CLIENT_TYPES, INDIAN_STATES, formatCurrency } from '@/lib/format';
import { Modal, ConfirmDialog } from '@/components/ui/Modal';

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
    const editId = searchParams.get('action') === 'edit' && searchParams.get('id');
    if (editId) {
      setSearchParams({}, { replace: true });
      api
        .get<{ client: Client }>(`/api/clients/${editId}`)
        .then((r) => openEdit(r.client))
        .catch((err: any) => toast(err.message || 'Could not open it for editing', 'error'));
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

  const totalOutstanding = summaryTotals.total_outstanding;
  const totalClientCount = summaryTotals.total_clients || clients.length;

  const rowActions = (c: Client) => (
    <>
      <button type="button" onClick={() => openEdit(c)} aria-label={`Edit ${c.company_name || c.full_name}`} title="Edit" className="icon-btn">
        <Edit3 className="w-4 h-4" />
      </button>
      <button type="button" onClick={() => setDeleteTarget(c)} aria-label={`Delete ${c.company_name || c.full_name}`} title="Delete" className="icon-btn hover:!text-negative">
        <Trash2 className="w-4 h-4" />
      </button>
    </>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clients"
        summary={
          totalOutstanding > 0
            ? `${totalClientCount} in total. ${formatCurrency(totalOutstanding, symbol)} still to be paid.`
            : `${totalClientCount} in total. Nothing outstanding.`
        }
      >
        <button type="button" onClick={openCreate} className="btn-primary">
          <Plus className="w-4 h-4" />
          Add client
        </button>
      </PageHeader>

      <div className="flex flex-col sm:flex-row gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search clients" />
        <select
          aria-label="Client type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="input-field sm:!w-48"
        >
          <option value="All">All types</option>
          {CLIENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {loading && clients.length === 0 ? (
        <PageLoader label="Loading clients..." />
      ) : clients.length === 0 ? (
        search || typeFilter !== 'All' ? (
          <EmptyState title="No matching clients" description="Try another name or clear the filter." />
        ) : (
          <EmptyState
            title="No clients yet"
            description="Add the first brand you work with. You can then create projects and invoices for them."
            action={
              <button type="button" onClick={openCreate} className="btn-primary">
                <Plus className="w-4 h-4" />
                Add client
              </button>
            }
          />
        )
      ) : (
        <>
          <DataList
            rows={clients}
            actions={rowActions}
            columns={[
              {
                header: 'Client',
                cell: (c) => (
                  <>
                    <Link to={`/clients/${c.id}`} className="font-medium hover:underline">
                      {c.company_name || c.full_name}
                    </Link>
                    {c.company_name && <div className="text-xs text-[var(--text-muted)]">{c.full_name}</div>}
                  </>
                ),
              },
              {
                header: 'Contact',
                cell: (c) => (
                  <div className="text-[var(--text-secondary)]">
                    {c.phone && (
                      <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} className="block hover:underline">
                        {c.phone}
                      </a>
                    )}
                    {c.email && (
                      <a href={`mailto:${c.email}`} className="block hover:underline break-all">
                        {c.email}
                      </a>
                    )}
                  </div>
                ),
              },
              { header: 'Projects', right: true, cell: (c) => c.total_projects || 0 },
              { header: 'Paid so far', right: true, cell: (c) => formatCurrency(c.total_paid, symbol) },
              {
                header: 'Owes you',
                right: true,
                phone: true,
                cell: (c) =>
                  Number(c.outstanding_balance || 0) > 0 ? (
                    <span className="font-semibold text-warning">
                      {formatCurrency(c.outstanding_balance, symbol)}
                      <span className="md:hidden font-normal"> to be paid</span>
                    </span>
                  ) : (
                    <span className="text-[var(--text-muted)]">
                      Nothing<span className="md:hidden"> to be paid</span>
                    </span>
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

      {/* Create / Edit Client Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit client' : 'Add client'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/25 text-xs text-negative">
              {formError}
            </div>
          )}

<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="field-label">
                Contact person *
              </span>
              <input
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                placeholder="e.g. Rohan Deshmukh"
                className="input-field"
              />
            </label>
            <label className="block">
              <span className="field-label">
                Brand or company
              </span>
              <div className="relative">
                <Building2 className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={form.company_name}
                  onChange={(e) => setForm({ ...form, company_name: e.target.value })}
                  placeholder="e.g. Aura Botanicals"
                  className="input-field !pl-9"
                />
              </div>
            </label>
            <label className="block">
              <span className="field-label">
                WhatsApp number
              </span>
              <input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+91 98200 12345"
                className="input-field"
              />
            </label>
            <label className="block">
              <span className="field-label">
                Email
              </span>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="rohan@aurabotanicals.in"
                className="input-field"
              />
            </label>
</div>

<MoreDetails defaultOpen={Boolean(editing)}>
<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="field-label">
                Client type
              </span>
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
            </label>
            <label className="block">
              <span className="field-label">
                Instagram
              </span>
              <div className="relative">
                <Instagram className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={form.instagram}
                  onChange={(e) => setForm({ ...form, instagram: e.target.value })}
                  placeholder="@aurabotanicals"
                  className="input-field !pl-9"
                />
              </div>
            </label>
            <label className="block">
              <span className="field-label">
                Website
              </span>
              <input
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                placeholder="https://aurabotanicals.in"
                className="input-field"
              />
            </label>
            <label className="block">
              <span className="field-label">
                State
              </span>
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
            </label>
          <label className="block sm:col-span-2">
            <span className="field-label">
              Billing address
            </span>
            <textarea
              rows={2}
              value={form.billing_address}
              onChange={(e) => setForm({ ...form, billing_address: e.target.value })}
              placeholder="Street, City, PIN"
              className="input-field"
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="field-label">
              Notes
            </span>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Preferred billing cycle, creative preferences, key stakeholders..."
              className="input-field"
            />
          </label>
</div>
</MoreDetails>

          <div className="flex justify-end gap-2.5 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : editing ? 'Save' : 'Add client'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete this client?"
        message={`"${deleteTarget?.company_name || deleteTarget?.full_name}" will be deleted. A client with projects or invoices cannot be deleted.`}
      />
    </div>
  );
}
