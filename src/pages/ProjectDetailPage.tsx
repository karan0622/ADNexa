import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  FileText,
  CreditCard,
  Receipt,
  Calendar,
  ExternalLink,
  User,
  TrendingUp,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { PROJECT_STATUSES, formatCurrency, formatDate } from '@/lib/format';
import { Badge } from '@/components/ui/Badge';
import { PageLoader } from '@/components/ui/EmptyState';
import type { ActivityLog, Expense, Invoice, Payment, Project, ProjectStatus } from '@/types';

interface ProjectDetailData {
  project: Project;
  invoices: Invoice[];
  payments: Payment[];
  expenses: Expense[];
  activity: ActivityLog[];
}

export function ProjectDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { settings, toast } = useAuth();
  const symbol = settings?.currency_symbol || '₹';

  const [data, setData] = useState<ProjectDetailData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await api.get<ProjectDetailData>(`/api/projects/${id}`);
      setData(res);
    } catch (err: any) {
      toast(err.message || 'Project not found', 'error');
      navigate('/projects');
    } finally {
      setLoading(false);
    }
  }, [id, navigate, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const updateStatus = async (status: ProjectStatus) => {
    if (!data) return;
    try {
      await api.put(`/api/projects/${data.project.id}`, { status });
      toast(`Project marked as ${status}`, 'success');
      await load();
    } catch (err: any) {
      toast(err.message || 'Update failed', 'error');
    }
  };

  if (loading || !data) return <PageLoader label="Loading project details..." />;

  const { project, invoices, payments, expenses, activity } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/projects"
            className="p-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">{project.name}</h1>
              <Badge label={project.status} />
              <Badge label={project.priority} />
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              <span className="font-mono-num">{project.project_code}</span> • {project.category} • Client:{' '}
              <Link to={`/clients/${project.client_id}`} className="text-violet-400 hover:underline">
                {project.client_company || project.client_name}
              </Link>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={project.status}
            onChange={(e) => updateStatus(e.target.value as ProjectStatus)}
            className="input-field !w-auto !py-2 text-xs"
          >
            {PROJECT_STATUSES.map((st) => (
              <option key={st} value={st}>
                Status: {st}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() =>
              navigate(`/invoices/new?client_id=${project.client_id}&project_id=${project.id}`)
            }
            className="btn-primary text-xs"
          >
            <FileText className="w-3.5 h-3.5" />
            Generate Invoice from Project
          </button>
        </div>
      </div>

      {/* Financial & Profitability Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="surface-card p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Project Budget</div>
          <div className="text-xl font-bold font-mono-num mt-1">
            {formatCurrency(project.budget, symbol)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Billed: {formatCurrency(project.total_billed, symbol)}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Amount Received</div>
          <div className="text-xl font-bold font-mono-num text-emerald-400 mt-1">
            {formatCurrency(project.amount_received, symbol)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Auto-synced from payments
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Remaining Amount</div>
          <div className="text-xl font-bold font-mono-num text-amber-400 mt-1">
            {formatCurrency(project.remaining_amount, symbol)}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Project Expenses</div>
          <div className="text-xl font-bold font-mono-num text-rose-400 mt-1">
            {formatCurrency(project.total_expenses, symbol)}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-[var(--text-secondary)]">Net Profitability</span>
            <TrendingUp className="w-3.5 h-3.5 text-violet-400" />
          </div>
          <div
            className={`text-xl font-bold font-mono-num mt-1 ${
              Number(project.net_profit || 0) >= 0 ? 'text-violet-300' : 'text-rose-400'
            }`}
          >
            {formatCurrency(project.net_profit, symbol)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Margin: {project.profit_margin || 0}%
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left column: Scope, Timeline, Progress, Attachments */}
        <div className="surface-card p-5 space-y-5">
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-semibold">Delivery Progress</span>
              <span className="font-mono-num font-bold text-violet-400">{project.progress}%</span>
            </div>
            <div className="h-2 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
              <div
                className="h-full rounded-full adnexa-gradient transition-all"
                style={{ width: `${project.progress}%` }}
              />
            </div>
          </div>

          <div className="space-y-2.5 text-xs pt-2 border-t border-[var(--border-subtle)]">
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-muted)] flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" /> Start Date
              </span>
              <span className="font-medium">{formatDate(project.start_date)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-muted)] flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" /> Deadline
              </span>
              <span className="font-medium">{formatDate(project.deadline)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--text-muted)] flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" /> Completed
              </span>
              <span className="font-medium">{formatDate(project.completion_date)}</span>
            </div>
            {project.assigned_to && (
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)] flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5" /> Assigned To
                </span>
                <span className="font-medium">{project.assigned_to}</span>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[var(--border-subtle)]">
            <h3 className="text-xs font-semibold mb-1.5">Description</h3>
            <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
              {project.description || 'No description provided.'}
            </p>
          </div>

          {project.notes && (
            <div className="pt-3 border-t border-[var(--border-subtle)]">
              <h3 className="text-xs font-semibold mb-1.5">Internal Notes</h3>
              <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                {project.notes}
              </p>
            </div>
          )}

          {project.attachments && project.attachments.length > 0 && (
            <div className="pt-3 border-t border-[var(--border-subtle)]">
              <h3 className="text-xs font-semibold mb-2">Links & Attachments</h3>
              <div className="space-y-1.5">
                {project.attachments.map((att, idx) => (
                  <a
                    key={idx}
                    href={att.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-[var(--bg-surface-2)] text-xs text-violet-300 hover:underline"
                  >
                    <span>{att.name}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right column: Linked Invoices, Payments, Expenses, Activity */}
        <div className="lg:col-span-2 space-y-5">
          <div className="surface-card p-5">
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-violet-400" />
                <h2 className="text-sm font-semibold">Project Invoices ({invoices.length})</h2>
              </div>
              <button
                type="button"
                onClick={() =>
                  navigate(`/invoices/new?client_id=${project.client_id}&project_id=${project.id}`)
                }
                className="text-xs text-violet-400 hover:underline cursor-pointer"
              >
                + New Invoice
              </button>
            </div>
            {invoices.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-4">
                No invoices linked to this project yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {invoices.map((inv) => (
                  <Link
                    key={inv.id}
                    to={`/invoices/${inv.id}`}
                    className="py-3 flex items-center justify-between gap-3 hover:opacity-85"
                  >
                    <div>
                      <div className="text-xs font-semibold font-mono-num">{inv.invoice_number}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Issued {formatDate(inv.issue_date)} • Due {formatDate(inv.due_date)}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <div className="text-xs font-semibold font-mono-num">
                          {formatCurrency(inv.grand_total, symbol)}
                        </div>
                        <div className="text-[10px] text-[var(--text-muted)] font-mono-num">
                          Paid {formatCurrency(inv.amount_paid, symbol)}
                        </div>
                      </div>
                      <Badge label={inv.status} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="surface-card p-5">
            <div className="flex items-center gap-2 mb-3.5">
              <CreditCard className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-semibold">Recorded Payments ({payments.length})</h2>
            </div>
            {payments.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-4">No payments recorded yet.</p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {payments.map((pay) => (
                  <div key={pay.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-mono-num font-medium">
                        {pay.payment_code} • {pay.invoice_number}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {formatDate(pay.payment_date)} • {pay.payment_method}
                        {pay.reference_number ? ` • ${pay.reference_number}` : ''}
                      </div>
                    </div>
                    <span className="font-mono-num font-bold text-emerald-400">
                      +{formatCurrency(pay.amount, symbol)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="surface-card p-5">
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-rose-400" />
                <h2 className="text-sm font-semibold">Direct Project Expenses ({expenses.length})</h2>
              </div>
              <Link to={`/expenses?action=new&project_id=${project.id}`} className="text-xs text-violet-400 hover:underline">
                + Add Expense
              </Link>
            </div>
            {expenses.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-4">No direct expenses tagged to this project.</p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {expenses.map((exp) => (
                  <div key={exp.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-medium">{exp.title}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {exp.category} • {formatDate(exp.expense_date)}
                        {exp.vendor ? ` • ${exp.vendor}` : ''}
                      </div>
                    </div>
                    <span className="font-mono-num font-semibold text-rose-400">
                      -{formatCurrency(exp.amount, symbol)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {activity.length > 0 && (
            <div className="surface-card p-5">
              <h2 className="text-sm font-semibold mb-3">Project History</h2>
              <div className="space-y-2.5">
                {activity.map((a) => (
                  <div key={a.id} className="flex items-start gap-2.5 text-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-violet-400 mt-1.5" />
                    <div>
                      <span>{a.title}</span>
                      <span className="text-[10px] text-[var(--text-muted)] ml-2">
                        {formatDate(a.created_at)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
