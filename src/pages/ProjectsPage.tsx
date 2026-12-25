import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  FolderKanban,
  Plus,
  Search,
  LayoutGrid,
  Table2,
  Edit3,
  Trash2,
  ExternalLink,
  Calendar,
  Link2,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import {
  PROJECT_CATEGORIES,
  PROJECT_PRIORITIES,
  PROJECT_STATUSES,
  formatCurrency,
  formatDate,
  todayISO,
} from '@/lib/format';
import { Modal, ConfirmDialog } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Track deliverables, progress, deadlines, and earnings across studio productions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex p-0.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-[var(--bg-surface-2)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              List
            </button>
            <button
              type="button"
              onClick={() => setViewMode('pipeline')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                viewMode === 'pipeline'
                  ? 'bg-[var(--bg-surface-2)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Pipeline
            </button>
          </div>

          <button type="button" onClick={openCreate} className="btn-primary">
            <Plus className="w-4 h-4" />
            Create Project
          </button>
        </div>
      </div>

      {/* Subtle inline summary strip */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--text-secondary)] pb-1 border-b border-[var(--border-subtle)]">
        <span>
          Total: <strong className="text-[var(--text-primary)] font-mono-num">{totalProjectsCount}</strong>
        </span>
        <span>
          Contract Value: <strong className="text-[var(--text-primary)] font-mono-num">{formatCurrency(totalBudget, symbol)}</strong>
        </span>
        <span>
          Collected: <strong className="text-emerald-400 font-mono-num">{formatCurrency(totalReceived, symbol)}</strong>
        </span>
        <span>
          Remaining: <strong className="text-[var(--text-primary)] font-mono-num">{formatCurrency(Math.max(0, totalBudget - totalReceived), symbol)}</strong>
        </span>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects by name, code, client or category..."
            className="input-field !pl-10"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="input-field md:!w-52"
        >
          <option value="All">All Categories</option>
          {PROJECT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="input-field md:!w-44"
        >
          <option value="All">All Statuses</option>
          {PROJECT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <PageLoader label="Loading projects..." />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="w-6 h-6" />}
          title="No projects yet"
          description="Create your first creative production project, link it to a client, and track budgets, milestones, and invoices."
          action={
            <button type="button" onClick={openCreate} className="btn-primary">
              <Plus className="w-4 h-4" />
              Create First Project
            </button>
          }
        />
      ) : viewMode === 'pipeline' ? (
        /* Visual Project Pipeline Board */
        <div className="overflow-x-auto pb-4">
          <div className="grid grid-flow-col auto-cols-[290px] gap-4">
            {PIPELINE_COLUMNS.map((colStatus) => {
              const colProjects = projects.filter((p) => p.status === colStatus);
              const colValue = colProjects.reduce((s, p) => s + Number(p.budget || 0), 0);
              return (
                <div
                  key={colStatus}
                  className="surface-card p-3.5 flex flex-col max-h-[72vh]"
                >
                  <div className="flex items-center justify-between pb-3 mb-3 border-b border-[var(--border-subtle)]">
                    <div className="flex items-center gap-2">
                      <Badge label={colStatus} />
                      <span className="text-xs font-mono-num text-[var(--text-muted)]">
                        {colProjects.length}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono-num text-[var(--text-secondary)]">
                      {formatCurrency(colValue, symbol)}
                    </span>
                  </div>

                  <div className="space-y-3 overflow-y-auto flex-1 pr-0.5">
                    {colProjects.length === 0 ? (
                      <div className="py-8 text-center text-[11px] text-[var(--text-muted)] border border-dashed border-[var(--border-subtle)] rounded-xl">
                        No projects in {colStatus}
                      </div>
                    ) : (
                      colProjects.map((p) => (
                        <div
                          key={p.id}
                          className="p-3.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] hover:border-violet-500/35 transition-all space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <Link
                              to={`/projects/${p.id}`}
                              className="text-xs font-semibold hover:text-violet-400 transition-colors leading-snug"
                            >
                              {p.name}
                            </Link>
                            <Badge label={p.priority} className="!text-[10px] !px-1.5 !py-0" />
                          </div>

                          <div className="text-[11px] text-[var(--text-muted)]">
                            {p.client_company || p.client_name} • {p.category}
                          </div>

                          <div>
                            <div className="flex justify-between text-[10px] text-[var(--text-muted)] mb-1">
                              <span>Progress</span>
                              <span className="font-mono-num">{p.progress}%</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-black/25 overflow-hidden">
                              <div
                                className="h-full rounded-full adnexa-gradient"
                                style={{ width: `${p.progress}%` }}
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-[11px] pt-1">
                            <div>
                              <div className="text-[var(--text-muted)] text-[10px]">Budget</div>
                              <div className="font-mono-num font-semibold">
                                {formatCurrency(p.budget, symbol)}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-[var(--text-muted)] text-[10px]">Received</div>
                              <div className="font-mono-num font-semibold text-emerald-400">
                                {formatCurrency(p.amount_received, symbol)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)] gap-2">
                            <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                              <Calendar className="w-3 h-3" />
                              {p.deadline ? formatDate(p.deadline) : 'No deadline'}
                            </span>
                            <select
                              value={p.status}
                              onChange={(e) => quickStatusChange(p, e.target.value as ProjectStatus)}
                              className="text-[10px] rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-1.5 py-0.5 outline-none cursor-pointer"
                            >
                              {PROJECT_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Desktop Table + Mobile Readable Cards */
        <>
          <div className="md:hidden space-y-3">
            {projects.map((p) => (
              <div key={p.id} className="surface-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/projects/${p.id}`} className="font-medium text-sm hover:text-violet-400">
                    {p.name}
                  </Link>
                  <Badge label={p.status} />
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  {p.client_company || p.client_name} · {p.category}
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex-1 h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${p.progress}%`, backgroundColor: 'var(--accent-bar)' }}
                    />
                  </div>
                  <span className="text-[11px] font-mono-num text-[var(--text-muted)]">{p.progress}%</span>
                </div>
                <div className="flex items-center justify-between text-xs pt-2 border-t border-[var(--border-subtle)]">
                  <span className="text-[var(--text-muted)]">Due {formatDate(p.deadline)}</span>
                  <span className="font-mono-num font-medium">{formatCurrency(p.budget, symbol)}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block surface-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-muted)]">
                    <th className="py-3 px-4">Project</th>
                    <th className="py-3 px-4">Client</th>
                    <th className="py-3 px-4">Progress</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Budget</th>
                    <th className="py-3 px-4 text-right">Received</th>
                    <th className="py-3 px-4">Deadline</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
                  {projects.map((p) => (
                    <tr key={p.id} className="row-hover transition-colors">
                      <td className="py-3.5 px-4">
                        <Link to={`/projects/${p.id}`} className="font-medium hover:underline">
                          {p.name}
                        </Link>
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                          {p.project_code} · {p.category}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-[var(--text-secondary)]">
                        {p.client_company || p.client_name}
                      </td>
                      <td className="py-3.5 px-4 w-32">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${p.progress}%`, backgroundColor: 'var(--accent-bar)' }}
                            />
                          </div>
                          <span className="text-[11px] font-mono-num text-[var(--text-muted)]">{p.progress}%</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge label={p.status} />
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num">
                        {formatCurrency(p.budget, symbol)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num text-emerald-400 font-medium">
                        {formatCurrency(p.amount_received, symbol)}
                      </td>
                      <td className="py-3.5 px-4 text-[var(--text-secondary)]">
                        {formatDate(p.deadline)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Link
                            to={`/projects/${p.id}`}
                            className="p-1.5 rounded-lg hover:bg-white/5 text-[var(--text-secondary)] hover:text-violet-400"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="p-1.5 rounded-lg hover:bg-white/5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            className="p-1.5 rounded-lg hover:bg-rose-500/10 text-[var(--text-secondary)] hover:text-rose-400 cursor-pointer"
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

      {/* Create / Edit Project Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Project (${editing.project_code})` : 'Create New Project'}
        subtitle="Amount received is automatically computed from verified invoice payments."
        maxWidth="max-w-2xl"
      >
        {clients.length === 0 ? (
          <div className="py-6 text-center space-y-3">
            <p className="text-xs text-[var(--text-secondary)]">
              Add at least one client first before creating a project.
            </p>
            <Link to="/clients?action=new" className="btn-primary text-xs">
              Add Client
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Project Name *
                </label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Diwali 3D Product Launch Film"
                  className="input-field"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Client *
                </label>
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
                  {PROJECT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Project Budget ({symbol})
                </label>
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
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Assigned Team Member (Optional)
                </label>
                <input
                  value={form.assigned_to}
                  onChange={(e) => setForm({ ...form, assigned_to: e.target.value })}
                  placeholder="e.g. Creative Director / Motion Team"
                  className="input-field"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Status
                </label>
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
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Priority
                </label>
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
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  value={form.start_date}
                  onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                  className="input-field"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Deadline
                </label>
                <input
                  type="date"
                  value={form.deadline}
                  onChange={(e) => setForm({ ...form, deadline: e.target.value })}
                  className="input-field"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Progress ({form.progress}%)
                </label>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={form.progress}
                  onChange={(e) => setForm({ ...form, progress: e.target.value })}
                  className="w-full accent-violet-600 mt-2"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Completion Date
                </label>
                <input
                  type="date"
                  value={form.completion_date}
                  onChange={(e) => setForm({ ...form, completion_date: e.target.value })}
                  className="input-field"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Project Description & Scope
              </label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Deliverables, aspect ratios, creative brief..."
                className="input-field"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Project Links / Attachments (Figma, Frame.io, Drive)
              </label>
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
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-500/12 border border-violet-500/25 text-[11px] text-violet-300"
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
                        className="hover:text-white cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Internal Notes
              </label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="input-field"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="btn-primary">
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Project'}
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
        title="Delete Project"
        message={`Are you sure you want to delete "${deleteTarget?.name}"? Projects with linked invoices cannot be deleted until invoices are unlinked.`}
      />
    </div>
  );
}
