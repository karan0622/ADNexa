import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { PROJECT_STATUSES, formatCurrency, formatDate, todayISO } from '@/lib/format';
import { Figures, History, InvoiceRows, PaymentRows, Row, Section } from '@/components/ui/Records';
import { PageHeader } from '@/components/ui/PageHeader';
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

  if (loading || !data) return <PageLoader label="Loading project..." />;

  const { project, invoices, payments, expenses, activity } = data;

  const newInvoice = `/invoices/new?client_id=${project.client_id}&project_id=${project.id}`;
  const overdue =
    project.deadline && project.deadline < todayISO() && !['Completed', 'Cancelled'].includes(project.status);

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ to: '/projects', label: 'Projects' }}
        title={project.name}
        summary={
          <>
            <Link to={`/clients/${project.client_id}`} className="text-accent-text hover:underline">
              {project.client_company || project.client_name}
            </Link>
            , {project.category}
          </>
        }
      >
        <select
          aria-label="Project status"
          value={project.status}
          onChange={(e) => updateStatus(e.target.value as ProjectStatus)}
          className="input-field !w-auto"
        >
          {PROJECT_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
        <Link to={`/projects?action=edit&id=${project.id}`} className="btn-secondary">
          Edit
        </Link>
        <Link to={newInvoice} className="btn-primary">
          Create invoice
        </Link>
      </PageHeader>

      <Figures
        items={[
          {
            label: 'Budget',
            value: formatCurrency(project.budget, symbol),
            detail: `${formatCurrency(project.total_billed, symbol)} billed`,
          },
          { label: 'Received', value: formatCurrency(project.amount_received, symbol) },
          { label: 'Still to come', value: formatCurrency(project.remaining_amount, symbol) },
          {
            label: 'Profit so far',
            value: formatCurrency(project.net_profit, symbol),
            detail: `After ${formatCurrency(project.total_expenses, symbol)} of expenses`,
            tone: Number(project.net_profit || 0) < 0 ? 'negative' : undefined,
          },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <section className="surface-card p-5 space-y-5 text-sm">
          <div>
            <div className="flex justify-between mb-2">
              <h2>Progress</h2>
              <span className="font-mono-num">{project.progress}%</span>
            </div>
            <div className="h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
              <div className="h-full bg-accent" style={{ width: `${project.progress}%` }} />
            </div>
          </div>

          <dl className="space-y-2.5">
            {(
              [
                ['Started', formatDate(project.start_date)],
                ['Deadline', project.deadline ? formatDate(project.deadline) : 'Not set'],
                ['Finished', project.completion_date ? formatDate(project.completion_date) : 'Not yet'],
                ['Priority', project.priority],
                ['Project code', project.project_code],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4">
                <dt className="text-[var(--text-secondary)]">{label}</dt>
                <dd className={label === 'Deadline' && overdue ? 'text-negative font-medium' : ''}>{value}</dd>
              </div>
            ))}
          </dl>

          {project.description && (
            <div>
              <h2 className="!text-sm mb-1">Brief</h2>
              <p className="text-[var(--text-secondary)] whitespace-pre-wrap">{project.description}</p>
            </div>
          )}
          {project.notes && (
            <div>
              <h2 className="!text-sm mb-1">Private notes</h2>
              <p className="text-[var(--text-secondary)] whitespace-pre-wrap">{project.notes}</p>
            </div>
          )}
          {(project.attachments?.length ?? 0) > 0 && (
            <div>
              <h2 className="!text-sm mb-1">Links</h2>
              <ul className="space-y-1.5">
                {project.attachments!.map((att, idx) => (
                  <li key={idx}>
                    <a href={att.url} target="_blank" rel="noreferrer" className="text-accent-text underline underline-offset-2 break-all">
                      {att.name}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <div className="lg:col-span-2 space-y-6">
          <Section title="Invoices" empty={invoices.length === 0 && 'Nothing billed for this project yet.'}>
            <InvoiceRows invoices={invoices} symbol={symbol} />
          </Section>
          <Section title="Payments" empty={payments.length === 0 && 'No payments received yet.'}>
            <PaymentRows payments={payments} symbol={symbol} />
          </Section>
          <Section
            title="Expenses"
            empty={expenses.length === 0 && 'No expenses on this project.'}
            action={
              <Link to={`/expenses?action=new&project_id=${project.id}`} className="text-sm text-accent-text hover:underline">
                Add expense
              </Link>
            }
          >
            {expenses.map((exp) => (
              <Row
                key={exp.id}
                title={exp.title}
                detail={[exp.vendor, formatDate(exp.expense_date)].filter(Boolean).join(' · ')}
                right={formatCurrency(exp.amount, symbol)}
              />
            ))}
          </Section>
          <History activity={activity} />
        </div>
      </div>
    </div>
  );
}
