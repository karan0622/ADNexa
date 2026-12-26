import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Edit3, LayoutGrid, Link2, Plus, Table2, Trash2, X } from 'lucide-react';
import { DataList } from '@/components/ui/DataList';
import { MoreDetails, SearchInput } from '@/components/ui/Form';
import { PageHeader } from '@/components/ui/PageHeader';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { PROJECT_CATEGORIES, PROJECT_PRIORITIES, PROJECT_STATUSES, formatCurrency, formatDate, todayISO } from '@/lib/format';
import { Modal, ConfirmDialog } from '@/components/ui/Modal';

import { EmptyState, PageLoader } from '@/components/ui/EmptyState';
import { PaginationBar } from '@/components/ui/PaginationBar';
import type { Client, PaginationMeta, Project, ProjectAttachment, ProjectPriority, ProjectStatus } from '@/types';

const PIPELINE_COLUMNS: ProjectStatus[] = [
  'Lead',
  'Proposal Sent',
  'Confirmed',
  'In Progress',
  'Under Review',
  'Completed',
];

const EMPTY_FORM = {
  name: '',
  client_id: '',
  category: 'Product Advertisement',
  description: '',
  budget: '',
  start_date: todayISO(),
  deadline: '',
  completion_date: '',
  status: 'Lead' as ProjectStatus,
  priority: 'Medium' as ProjectPriority,
  assigned_to: '',
  progress: '0',
  notes: '',
  attachments: [] as ProjectAttachment[],
};

export function ProjectsPage() {
  const { settings, toast } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const symbol = settings?.currency_symbol || '₹';

  const [projects, setProjects] = useState<Project[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [summaryTotals, setSummaryTotals] = useState({ total_projects: 0, total_budget: 0, total_received: 0 });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'table' | 'pipeline'>('table');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [newAttName, setNewAttName] = useState('');
  const [newAttUrl, setNewAttUrl] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (viewMode === 'table') {
        params.set('page', String(page));
        params.set('limit', String(limit));
      } else {
        params.set('limit', 'all');
      }
      if (search) params.set('search', search);
      if (statusFilter !== 'All') params.set('status', statusFilter);
      if (categoryFilter !== 'All') params.set('category', categoryFilter);

      const [projRes, clientRes] = await Promise.all([
        api.get<{
          projects: Project[];
          pagination?: PaginationMeta;
          summary?: { total_projects: number; total_budget: number; total_received: number };
        }>(`/api/projects?${params.toString()}`),
        api.get<{ clients: Client[] }>('/api/clients?limit=all'),
      ]);
      setProjects(projRes.projects || []);
      setPagination(projRes.pagination || null);
      if (projRes.summary) setSummaryTotals(projRes.summary);
      setClients(clientRes.clients || []);
    } catch (err: any) {
      toast(err.message || 'Failed to load projects', 'error');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, categoryFilter, viewMode, page, limit, toast]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, categoryFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (searchParams.get('action') === 'new') {
      const preClient = searchParams.get('client_id') || '';
      setEditing(null);
      setForm({ ...EMPTY_FORM, client_id: preClient });
      setModalOpen(true);
      setSearchParams({}, { replace: true });
    }
    const editId = searchParams.get('action') === 'edit' && searchParams.get('id');
    if (editId) {
      setSearchParams({}, { replace: true });
      api
        .get<{ project: Project }>(`/api/projects/${editId}`)
        .then((r) => openEdit(r.project))
        .catch((err: any) => toast(err.message || 'Could not open it for editing', 'error'));
    }
  }, [searchParams, setSearchParams]);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, client_id: clients[0]?.id || '' });
    setModalOpen(true);
  };

  const openEdit = (p: Project) => {
    setEditing(p);
    setForm({
      name: p.name,
      client_id: p.client_id,
      category: p.category,
      description: p.description || '',
      budget: String(p.budget),
      start_date: p.start_date || '',
      deadline: p.deadline || '',
      completion_date: p.completion_date || '',
      status: p.status,
      priority: p.priority,
      assigned_to: p.assigned_to || '',
      progress: String(p.progress || 0),
      notes: p.notes || '',
      attachments: p.attachments || [],
    });
    setModalOpen(true);
  };

  const addAttachment = () => {
    if (!newAttName.trim() || !newAttUrl.trim()) return;
    setForm((prev) => ({
      ...prev,
      attachments: [...prev.attachments, { name: newAttName.trim(), url: newAttUrl.trim() }],
    }));
    setNewAttName('');
    setNewAttUrl('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        budget: Number(form.budget || 0),
        progress: Number(form.progress || 0),
      };
      if (editing) {
        await api.put(`/api/projects/${editing.id}`, payload);
        toast('Project updated', 'success');
      } else {
        await api.post('/api/projects', payload);
        toast('Project created successfully', 'success');
      }
      setModalOpen(false);
      await loadData();
    } catch (err: any) {
      toast(err.message || 'Failed to save project', 'error');
    } finally {
      setSaving(false);
    }
  };

  const quickStatusChange = async (project: Project, nextStatus: ProjectStatus) => {
    try {
      await api.put(`/api/projects/${project.id}`, { status: nextStatus });
      toast(`Moved "${project.name}" to ${nextStatus}`, 'info');
      await loadData();
    } catch (err: any) {
      toast(err.message || 'Could not update status', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/projects/${deleteTarget.id}`);
      toast('Project deleted', 'success');
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      toast(err.message || 'Failed to delete project', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const totalBudget = summaryTotals.total_budget;
  const totalReceived = summaryTotals.total_received;
  const totalProjectsCount = summaryTotals.total_projects || projects.length;

  const rowActions = (p: Project) => (
    <>
      <button type="button" onClick={() => openEdit(p)} aria-label={`Edit ${p.name}`} title="Edit" className="icon-btn">
        <Edit3 className="w-4 h-4" />
      </button>
      <button type="button" onClick={() => setDeleteTarget(p)} aria-label={`Delete ${p.name}`} title="Delete" className="icon-btn hover:!text-negative">
        <Trash2 className="w-4 h-4" />
      </button>
    </>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        summary={`${totalProjectsCount} worth ${formatCurrency(totalBudget, symbol)}. ${formatCurrency(totalReceived, symbol)} received so far.`}
      >
        <button type="button" onClick={openCreate} className="btn-primary">
          <Plus className="w-4 h-4" />
          Add project
        </button>
      </PageHeader>

      <div className="flex flex-col md:flex-row gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search projects" />
        <div className="flex gap-3">
          <select
            aria-label="Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="input-field md:!w-40"
          >
            <option value="All">Any status</option>
            {PROJECT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            aria-label="Category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="input-field md:!w-44"
          >
            <option value="All">Any category</option>
            {PROJECT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-pressed={viewMode === 'pipeline'}
            onClick={() => setViewMode(viewMode === 'table' ? 'pipeline' : 'table')}
            className="btn-secondary shrink-0 !hidden md:!inline-flex"
          >
            {viewMode === 'table' ? <LayoutGrid className="w-4 h-4" /> : <Table2 className="w-4 h-4" />}
            {viewMode === 'table' ? 'Board view' : 'List view'}
          </button>
        </div>
      </div>

      {loading && projects.length === 0 ? (
        <PageLoader label="Loading projects..." />
      ) : projects.length === 0 ? (
        search || statusFilter !== 'All' || categoryFilter !== 'All' ? (
          <EmptyState title="No matching projects" description="Try another name or clear the filters." />
        ) : (
          <EmptyState
            title="No projects yet"
            description="Add a project to keep track of its deadline, budget and payments."
            action={
              <button type="button" onClick={openCreate} className="btn-primary">
                <Plus className="w-4 h-4" />
                Add project
              </button>
            }
          />
        )
      ) : viewMode === 'pipeline' ? (
        <div className="overflow-x-auto pb-4">
          <div className="grid grid-flow-col auto-cols-[250px] gap-4">
            {PROJECT_STATUSES.map((status) => {
              const inStatus = projects.filter((p) => p.status === status);
              if (inStatus.length === 0 && !PIPELINE_COLUMNS.includes(status)) return null;
              return (
                <section key={status}>
                  <h2 className="!text-sm mb-3">
                    {status} <span className="font-normal text-[var(--text-muted)]">{inStatus.length}</span>
                  </h2>
                  <div className="space-y-3">
                    {inStatus.map((p) => (
                      <div key={p.id} className="surface-card p-4 text-sm space-y-2.5">
                        <div>
                          <Link to={`/projects/${p.id}`} className="font-medium hover:underline">
                            {p.name}
                          </Link>
                          <div className="text-xs text-[var(--text-muted)] mt-0.5">{p.client_company || p.client_name}</div>
                        </div>
                        <div className="flex justify-between gap-2 text-xs">
                          <span className={p.deadline && p.deadline < todayISO() && !['Completed', 'Cancelled'].includes(p.status) ? 'text-negative font-medium' : 'text-[var(--text-secondary)]'}>
                    {p.deadline ? formatDate(p.deadline) : 'No deadline'}
                  </span>
                          <span className="font-mono-num">{formatCurrency(p.budget, symbol)}</span>
                        </div>
                        <select
                    aria-label={`Status of ${p.name}`}
                    value={p.status}
                    onChange={(e) => quickStatusChange(p, e.target.value as ProjectStatus)}
                    className="input-field  !py-1.5 !px-2 !text-sm"
                  >
                    {PROJECT_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <>
          <DataList
            rows={projects}
            actions={rowActions}
            columns={[
              {
                header: 'Project',
                cell: (p) => (
                  <>
                    <Link to={`/projects/${p.id}`} className="font-medium hover:underline">
                      {p.name}
                    </Link>
                    <div className="text-xs text-[var(--text-muted)]">{p.client_company || p.client_name}</div>
                  </>
                ),
              },
              {
                header: 'Status',
                phone: true,
                cell: (p) => (
                  <select
                    aria-label={`Status of ${p.name}`}
                    value={p.status}
                    onChange={(e) => quickStatusChange(p, e.target.value as ProjectStatus)}
                    className="input-field !w-auto !py-1.5 !px-2 !text-sm"
                  >
                    {PROJECT_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                ),
              },
              {
                header: 'Deadline',
                phone: true,
                cell: (p) => (
                  <span className={p.deadline && p.deadline < todayISO() && !['Completed', 'Cancelled'].includes(p.status) ? 'text-negative font-medium' : 'text-[var(--text-secondary)]'}>
                    {p.deadline ? formatDate(p.deadline) : 'No deadline'}
                  </span>
                ),
              },
              { header: 'Budget', right: true, cell: (p) => formatCurrency(p.budget, symbol) },
              { header: 'Received', right: true, cell: (p) => formatCurrency(p.amount_received, symbol) },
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

      {/* Create / Edit Project Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit project' : 'Add project'}
        maxWidth="max-w-2xl"
      >
        {clients.length === 0 ? (
          <div className="py-6 text-center space-y-3">
            <p className="text-sm text-[var(--text-secondary)]">
              A project belongs to a client, so add the client first.
            </p>
            <Link to="/clients?action=new" className="btn-primary text-xs">
              Add client
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block sm:col-span-2">
                <span className="field-label">
                  Project name *
                </span>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Diwali 3D Product Launch Film"
                  className="input-field"
                />
              </label>
              <label className="block">
                <span className="field-label">
                  Client *
                </span>
                <select
                  required
                  value={form.client_id}
                  onChange={(e) => setForm({ ...form, client_id: e.target.value })}
                  className="input-field"
                >
                  <option value="">Select client</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.company_name ? `${c.company_name} (${c.full_name})` : c.full_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="field-label">
                  Budget ({symbol})
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={form.budget}
                  onChange={(e) => setForm({ ...form, budget: e.target.value })}
                  placeholder="150000"
                  className="input-field font-mono-num"
                />
              </label>
              <label className="block">
                <span className="field-label">
                  Deadline
                </span>
                <input
                  type="date"
                  value={form.deadline}
                  onChange={(e) => setForm({ ...form, deadline: e.target.value })}
                  className="input-field"
                />
              </label>
              <label className="block">
                <span className="field-label">
                  Status
                </span>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as ProjectStatus })}
                  className="input-field"
                >
                  {PROJECT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
</div>

<MoreDetails defaultOpen={Boolean(editing)}>
<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="field-label">
                  Category
                </span>
                <select
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  className="input-field"
                >
                  {PROJECT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="field-label">
                  Priority
                </span>
                <select
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: e.target.value as ProjectPriority })}
                  className="input-field"
                >
                  {PROJECT_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="field-label">
                  Start date
                </span>
                <input
                  type="date"
                  value={form.start_date}
                  onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                  className="input-field"
                />
              </label>
              <label className="block">
                <span className="field-label">
                  Finished on
                </span>
                <input
                  type="date"
                  value={form.completion_date}
                  onChange={(e) => setForm({ ...form, completion_date: e.target.value })}
                  className="input-field"
                />
              </label>
              <label className="block">
                <span className="field-label">
                  Progress ({form.progress}%)
                </span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={form.progress}
                  onChange={(e) => setForm({ ...form, progress: e.target.value })}
                  className="w-full accent-accent mt-2"
                />
              </label>
            <label className="block sm:col-span-2">
              <span className="field-label">
                Brief
              </span>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Deliverables, aspect ratios, creative brief..."
                className="input-field"
              />
            </label>
            <div className="sm:col-span-2">
              <div className="field-label">
                Links (Drive, Figma, Frame.io)
              </div>
              <div className="flex gap-2">
                <input
                  value={newAttName}
                  onChange={(e) => setNewAttName(e.target.value)}
                  placeholder="Label (e.g. Storyboard)"
                  className="input-field !w-40"
                />
                <input
                  value={newAttUrl}
                  onChange={(e) => setNewAttUrl(e.target.value)}
                  placeholder="https://..."
                  className="input-field flex-1"
                />
                <button type="button" onClick={addAttachment} className="btn-secondary shrink-0">
                  <Link2 className="w-3.5 h-3.5" /> Add
                </button>
              </div>
              {form.attachments.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {form.attachments.map((att, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-accent/12 border border-accent/25 text-[12px] text-accent-text"
                    >
                      {att.name}
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            attachments: prev.attachments.filter((_, i) => i !== idx),
                          }))
                        }
                        className="cursor-pointer" aria-label="Remove link"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
            <label className="block sm:col-span-2">
              <span className="field-label">
                Private notes
              </span>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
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
                {saving ? 'Saving...' : editing ? 'Save' : 'Add project'}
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
        title="Delete this project?"
        message={`"${deleteTarget?.name}" will be deleted. A project with invoices cannot be deleted.`}
      />
    </div>
  );
}
