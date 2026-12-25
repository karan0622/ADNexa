import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Receipt,
  Plus,
  Search,
  Edit3,
  Trash2,
  Upload,
  Repeat,
  Download,
  FileSpreadsheet,
  ExternalLink,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { EXPENSE_CATEGORIES, PAYMENT_METHODS, formatCurrency, formatDate, todayISO } from '@/lib/format';
import { exportToCSV, exportToExcel } from '@/lib/export';
import { Modal, ConfirmDialog } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Expenses</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Recorded business expenses, categories, recurring software, and receipts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {expenses.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => exportToCSV('adnexa-expenses', exportRows())}
                className="btn-secondary text-xs"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportToExcel('adnexa-expenses', [{ name: 'Expenses', rows: exportRows() }])
                }
                className="btn-secondary text-xs"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
              </button>
            </>
          )}
          <button type="button" onClick={openCreate} className="btn-primary">
            <Plus className="w-4 h-4" />
            Add Expense
          </button>
        </div>
      </div>

      {/* Subtle inline summary strip */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--text-secondary)] pb-1 border-b border-[var(--border-subtle)]">
        <span>
          Total Expenses: <strong className="text-[var(--text-primary)] font-mono-num">{formatCurrency(summary.total_expenses, symbol)}</strong>
        </span>
        <span>
          Est. Monthly Recurring: <strong className="text-[var(--text-primary)] font-mono-num">{formatCurrency(summary.recurring_monthly_estimate, symbol)}/mo</strong>
        </span>
        {summary.by_category[0] && (
          <span>
            Top Category: <strong className="text-[var(--text-primary)]">{summary.by_category[0].name}</strong>
          </span>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, vendor, code, or project..."
            className="input-field !pl-10"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="input-field sm:!w-52"
        >
          <option value="All">All Categories</option>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <PageLoader label="Loading expenses..." />
      ) : expenses.length === 0 ? (
        <EmptyState
          icon={<Receipt className="w-6 h-6" />}
          title="No expenses recorded"
          description="Log software subscriptions, freelancers, gear rentals, and ad spend to measure real studio profitability."
          action={
            <button type="button" onClick={openCreate} className="btn-primary">
              <Plus className="w-4 h-4" />
              Add First Expense
            </button>
          }
        />
      ) : (
        <>
          <div className="md:hidden space-y-3">
            {expenses.map((exp) => (
              <div key={exp.id} className="surface-card p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium">{exp.title}</div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {exp.vendor || exp.expense_code} · {formatDate(exp.expense_date)}
                    </div>
                  </div>
                  <span className="font-mono-num text-sm font-semibold">
                    {formatCurrency(exp.amount, symbol)}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
                  <Badge label={exp.category} />
                  <span className="text-xs text-[var(--text-muted)]">{exp.payment_method}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block surface-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-3.5 px-4">Expense</th>
                  <th className="py-3.5 px-4">Category</th>
                  <th className="py-3.5 px-4">Date</th>
                  <th className="py-3.5 px-4">Vendor & Project</th>
                  <th className="py-3.5 px-4">Method</th>
                  <th className="py-3.5 px-4 text-right">Amount</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
                {expenses.map((exp) => (
                  <tr key={exp.id} className="row-hover transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="font-medium flex items-center gap-2">
                        <span>{exp.title}</span>
                        {exp.is_recurring && (
                          <span className="inline-flex items-center gap-1 text-[12px] px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                            <Repeat className="w-2.5 h-2.5" /> {exp.recurring_interval}
                          </span>
                        )}
                      </div>
                      <div className="text-[12px] text-[var(--text-muted)] font-mono-num">
                        {exp.expense_code}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <Badge label={exp.category} />
                    </td>
                    <td className="py-3.5 px-4 text-[var(--text-secondary)]">
                      {formatDate(exp.expense_date)}
                    </td>
                    <td className="py-3.5 px-4 text-[var(--text-secondary)]">
                      <div>{exp.vendor || '—'}</div>
                      {exp.project_name && (
                        <div className="text-[12px] text-accent-text">{exp.project_name}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-[var(--text-secondary)]">
                      {exp.payment_method}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num font-bold text-negative">
                      -{formatCurrency(exp.amount, symbol)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        {exp.receipt_url && (
                          <a
                            href={exp.receipt_url}
                            target="_blank"
                            rel="noreferrer"
                            title="View Receipt"
                            className="p-1.5 rounded-lg hover:bg-[var(--hover-row)] text-accent-text"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(exp)}
                          className="p-1.5 rounded-lg hover:bg-[var(--hover-row)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(exp)}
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

      {/* Create / Edit Expense Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Expense (${editing.expense_code})` : 'Add Business Expense'}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Expense Title *
              </label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Cinema 4D & Redshift License"
                className="input-field"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Category
              </label>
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
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Amount ({symbol}) *
              </label>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className="input-field font-mono-num"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Date *
              </label>
              <input
                type="date"
                required
                value={form.expense_date}
                onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
                className="input-field"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Payment Method
              </label>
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
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Vendor
              </label>
              <input
                value={form.vendor}
                onChange={(e) => setForm({ ...form, vendor: e.target.value })}
                placeholder="e.g. Adobe / Freelancer Name"
                className="input-field"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Related Project (Optional)
              </label>
              <select
                value={form.project_id}
                onChange={(e) => setForm({ ...form, project_id: e.target.value })}
                className="input-field"
              >
                <option value="">General Studio Expense</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.project_code} — {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 p-3 rounded-xl bg-[var(--bg-surface-2)]">
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_recurring}
                onChange={(e) => setForm({ ...form, is_recurring: e.target.checked })}
                className="accent-accent"
              />
              <span>Recurring Expense</span>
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

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Receipt Attachment
            </label>
            <div className="flex items-center gap-3">
              <label className="btn-secondary text-xs cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Uploading...' : 'Upload Receipt'}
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

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Description
            </label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="input-field"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Expense'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Delete Expense"
        message={`Delete expense "${deleteTarget?.title}" (${formatCurrency(deleteTarget?.amount, symbol)})?`}
      />
    </div>
  );
}
