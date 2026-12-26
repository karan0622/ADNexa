import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Edit3, Paperclip, Plus, Trash2, Upload } from 'lucide-react';
import { DataList } from '@/components/ui/DataList';
import { MoreDetails, SearchInput } from '@/components/ui/Form';
import { PageHeader } from '@/components/ui/PageHeader';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { EXPENSE_CATEGORIES, PAYMENT_METHODS, formatCurrency, formatDate, todayISO } from '@/lib/format';
import { exportToExcel } from '@/lib/export';
import { Modal, ConfirmDialog } from '@/components/ui/Modal';

import { EmptyState, PageLoader } from '@/components/ui/EmptyState';
import { PaginationBar } from '@/components/ui/PaginationBar';
import type { Expense, PaginationMeta, Project } from '@/types';

const EMPTY_FORM = {
  title: '',
  category: 'Operations',
  amount: '',
  expense_date: todayISO(),
  payment_method: 'UPI',
  vendor: '',
  description: '',
  receipt_url: '',
  project_id: '',
  is_recurring: false,
  recurring_interval: 'Monthly',
};

export function ExpensesPage() {
  const { settings, toast } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const symbol = settings?.currency_symbol || '₹';

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [summary, setSummary] = useState({
    total_expenses: 0,
    recurring_monthly_estimate: 0,
    count: 0,
    by_category: [] as Array<{ name: string; amount: number }>,
  });
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search) params.set('search', search);
      if (categoryFilter !== 'All') params.set('category', categoryFilter);

      const [expRes, projRes] = await Promise.all([
        api.get<{ expenses: Expense[]; summary: typeof summary; pagination?: PaginationMeta }>(
          `/api/expenses?${params.toString()}`
        ),
        api.get<{ projects: Project[] }>('/api/projects?limit=all'),
      ]);
      setExpenses(expRes.expenses || []);
      setPagination(expRes.pagination || null);
      setSummary(expRes.summary);
      setProjects(projRes.projects || []);
    } catch (err: any) {
      toast(err.message || 'Failed to load expenses', 'error');
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, page, limit, toast]);

  useEffect(() => {
    setPage(1);
  }, [search, categoryFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (searchParams.get('action') === 'new') {
      const preProject = searchParams.get('project_id') || '';
      setEditing(null);
      setForm({ ...EMPTY_FORM, project_id: preProject });
      setModalOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (e: Expense) => {
    setEditing(e);
    setForm({
      title: e.title,
      category: e.category,
      amount: String(e.amount),
      expense_date: e.expense_date,
      payment_method: e.payment_method,
      vendor: e.vendor || '',
      description: e.description || '',
      receipt_url: e.receipt_url || '',
      project_id: e.project_id || '',
      is_recurring: e.is_recurring,
      recurring_interval: e.recurring_interval || 'Monthly',
    });
    setModalOpen(true);
  };

  const handleReceiptUpload = async (file: File) => {
    setUploading(true);
    try {
      const res = await api.upload(file);
      setForm((prev) => ({ ...prev, receipt_url: res.url }));
      toast('Receipt attached', 'success');
    } catch (err: any) {
      toast(err.message || 'Receipt upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        amount: Number(form.amount),
        project_id: form.project_id || null,
      };
      if (editing) {
        await api.put(`/api/expenses/${editing.id}`, payload);
        toast('Expense updated', 'success');
      } else {
        await api.post('/api/expenses', payload);
        toast('Expense recorded & net profit updated', 'success');
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      toast(err.message || 'Failed to save expense', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/expenses/${deleteTarget.id}`);
      toast('Expense deleted', 'success');
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      toast(err.message || 'Failed to delete expense', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const exportRows = () =>
    expenses.map((e) => ({
      'Expense ID': e.expense_code,
      Date: e.expense_date,
      Title: e.title,
      Category: e.category,
      Vendor: e.vendor || '',
      Method: e.payment_method,
      Project: e.project_name || '',
      Recurring: e.is_recurring ? e.recurring_interval : 'No',
      Amount: e.amount,
    }));

  const rowActions = (exp: Expense) => (
    <>
      {exp.receipt_url && (
        <a href={exp.receipt_url} target="_blank" rel="noreferrer" aria-label={`Receipt for ${exp.title}`} title="Open receipt" className="icon-btn">
          <Paperclip className="w-4 h-4" />
        </a>
      )}
      <button type="button" onClick={() => openEdit(exp)} aria-label={`Edit ${exp.title}`} title="Edit" className="icon-btn">
        <Edit3 className="w-4 h-4" />
      </button>
      <button type="button" onClick={() => setDeleteTarget(exp)} aria-label={`Delete ${exp.title}`} title="Delete" className="icon-btn hover:!text-negative">
        <Trash2 className="w-4 h-4" />
      </button>
    </>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Expenses"
        summary={`${formatCurrency(summary.total_expenses, symbol)} spent in total.${
          summary.recurring_monthly_estimate > 0
            ? ` Subscriptions and other repeating costs are about ${formatCurrency(summary.recurring_monthly_estimate, symbol)} a month.`
            : ''
        }`}
      >
        {expenses.length > 0 && (
          <button
            type="button"
            onClick={() => exportToExcel('adnexa-expenses', [{ name: 'Expenses', rows: exportRows() }])}
            className="btn-secondary"
          >
            <Download className="w-4 h-4" />
            Excel
          </button>
        )}
        <button type="button" onClick={openCreate} className="btn-primary">
          <Plus className="w-4 h-4" />
          Add expense
        </button>
      </PageHeader>

      <div className="flex flex-col sm:flex-row gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search expenses" />
        <select
          aria-label="Category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="input-field sm:!w-52"
        >
          <option value="All">Any category</option>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {loading && expenses.length === 0 ? (
        <PageLoader label="Loading expenses..." />
      ) : expenses.length === 0 ? (
        <EmptyState
          title={search || categoryFilter !== 'All' ? 'No matching expenses' : 'No expenses yet'}
          description={
            search || categoryFilter !== 'All'
              ? 'Try another search or clear the filter.'
              : 'Add software, freelancers, travel and ad spend here to see your real profit.'
          }
        />
      ) : (
        <>
          <DataList
            rows={expenses}
            actions={rowActions}
            columns={[
              {
                header: 'Expense',
                cell: (exp) => (
                  <>
                    <span className="font-medium">{exp.title}</span>
                    <div className="text-xs text-[var(--text-muted)]">
                      {[exp.vendor, exp.project_name, exp.is_recurring && `Repeats ${exp.recurring_interval?.toLowerCase()}`]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </>
                ),
              },
              {
                header: 'Amount',
                right: true,
                phone: true,
                cell: (exp) => <span className="font-semibold font-mono-num">{formatCurrency(exp.amount, symbol)}</span>,
              },
              {
                header: 'Date',
                phone: true,
                cell: (exp) => <span className="text-[var(--text-secondary)]">{formatDate(exp.expense_date)}</span>,
              },
              { header: 'Category', cell: (exp) => exp.category },
              { header: 'Paid by', cell: (exp) => <span className="text-[var(--text-secondary)]">{exp.payment_method}</span> },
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

      {/* Create / Edit Expense Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit expense' : 'Add expense'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block sm:col-span-2">
              <span className="field-label">
                What was it for? *
              </span>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Cinema 4D & Redshift License"
                className="input-field"
              />
            </label>
            <label className="block">
              <span className="field-label">
                Amount ({symbol}) *
              </span>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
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
                value={form.expense_date}
                onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
                className="input-field"
              />
            </label>
            <label className="block">
              <span className="field-label">
                Category
              </span>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="input-field"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
</div>

<MoreDetails defaultOpen={Boolean(editing)}>
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_recurring}
                onChange={(e) => setForm({ ...form, is_recurring: e.target.checked })}
                className="accent-accent"
              />
              <span>This repeats</span>
            </label>
            {form.is_recurring && (
              <select
                value={form.recurring_interval}
                onChange={(e) => setForm({ ...form, recurring_interval: e.target.value })}
                className="input-field !w-36 !py-1 text-xs"
              >
                <option value="Monthly">Monthly</option>
                <option value="Quarterly">Quarterly</option>
                <option value="Yearly">Yearly</option>
              </select>
            )}
          </div>

<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block">
              <span className="field-label">
                Paid by
              </span>
              <select
                value={form.payment_method}
                onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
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
                Paid to
              </span>
              <input
                value={form.vendor}
                onChange={(e) => setForm({ ...form, vendor: e.target.value })}
                placeholder="e.g. Adobe / Freelancer Name"
                className="input-field"
              />
            </label>
            <label className="block">
              <span className="field-label">
                Project
              </span>
              <select
                value={form.project_id}
                onChange={(e) => setForm({ ...form, project_id: e.target.value })}
                className="input-field"
              >
                <option value="">Not for a specific project</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.project_code} — {p.name}
                  </option>
                ))}
              </select>
            </label>
          <div className="sm:col-span-2">
            <div className="field-label">
              Receipt
            </div>
            <div className="flex items-center gap-3">
              <label className="btn-secondary text-xs cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Uploading...' : 'Attach photo or PDF'}
                <input
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleReceiptUpload(file);
                  }}
                />
              </label>
              {form.receipt_url && (
                <a
                  href={form.receipt_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-accent-text underline truncate"
                >
                  Receipt attached
                </a>
              )}
            </div>
          </div>
          <label className="block sm:col-span-2">
            <span className="field-label">
              Notes
            </span>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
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
              {saving ? 'Saving...' : editing ? 'Save' : 'Add expense'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete this expense?"
        message={`"${deleteTarget?.title}" (${formatCurrency(deleteTarget?.amount, symbol)}) will be deleted.`}
      />
    </div>
  );
}
