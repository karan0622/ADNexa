import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { formatCompactCurrency, formatCurrency, formatDate, humanizeDates, todayISO } from '@/lib/format';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { PageLoader } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Figures, Row, Section } from '@/components/ui/Records';
import type { ActivityLog, DashboardData, NotificationItem } from '@/types';

const SHOWN = 5;

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

export function DashboardPage() {
  const { settings, toast } = useAuth();
  const symbol = settings?.currency_symbol || '₹';

  const [data, setData] = useState<DashboardData | null>(null);
  const [failed, setFailed] = useState(false);
  const [todo, setTodo] = useState<NotificationItem[]>([]);
  const [todoFailed, setTodoFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [activities, setActivities] = useState<ActivityLog[] | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    setTodoFailed(false);
    await Promise.all([
      api
        .get<DashboardData>('/api/dashboard?range=all_time')
        .then(setData)
        .catch(() => setFailed(true)),
      api
        .get<{ notifications: NotificationItem[] }>('/api/notifications')
        .then((res) => setTodo(res.notifications || []))
        .catch(() => setTodoFailed(true)),
    ]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openActivity = async () => {
    setActivityOpen(true);
    try {
      const res = await api.get<{ activities: ActivityLog[] }>('/api/activity?limit=80');
      setActivities(res.activities || []);
    } catch {
      setActivities(data?.activities || []);
    }
  };

  const loadSample = async () => {
    setLoadingSample(true);
    try {
      await api.post('/api/sample-data/load');
      toast('Sample data loaded. You can remove it in Settings.', 'info');
      await load();
    } catch (err: any) {
      toast(err.message || 'Could not load sample data', 'error');
    } finally {
      setLoadingSample(false);
    }
  };

  if (failed && !data) {
    return (
      <div className="surface-card p-6 text-sm">
        <h1>Home didn't load</h1>
        <p className="text-[var(--text-secondary)] mt-1 mb-4">Check your connection and try again.</p>
        <button type="button" onClick={load} className="btn-primary">
          Try again
        </button>
      </div>
    );
  }
  if (!data) return <PageLoader />;

  const { kpis } = data;
  const months = (data.charts.monthly || []).slice(-6);
  const thisMonth = months[months.length - 1];
  const activeProjects = (data.active_projects_list || []).slice(0, SHOWN);
  const today = todayISO();
  const isNew = kpis.total_clients === 0 && kpis.total_projects === 0 && kpis.total_billed === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={greeting()}
        summary={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
      >
        <Link to="/payments?action=new" className="btn-secondary">
          Record payment
        </Link>
        <Link to="/invoices/new" className="btn-primary">
          Create invoice
        </Link>
      </PageHeader>

      {isNew ? (
        <section className="surface-card p-6">
          <h2>Set up in three steps</h2>
          <ol className="mt-4 space-y-3 text-sm list-decimal pl-5 marker:text-[var(--text-muted)]">
            <li>
              <Link to="/settings" className="text-accent-text underline underline-offset-2">
                Add your logo, bank account and UPI ID
              </Link>{' '}
              so they appear on invoices.
            </li>
            <li>
              <Link to="/clients?action=new" className="text-accent-text underline underline-offset-2">
                Add your first client
              </Link>
              .
            </li>
            <li>
              <Link to="/invoices/new" className="text-accent-text underline underline-offset-2">
                Create an invoice
              </Link>{' '}
              and send it on WhatsApp.
            </li>
          </ol>
          <button type="button" onClick={loadSample} disabled={loadingSample} className="btn-secondary mt-5">
            {loadingSample ? 'Loading...' : 'Look around with sample data'}
          </button>
        </section>
      ) : (
        <>
          <Figures
            items={[
              {
                label: 'Received this month',
                value: formatCurrency(kpis.revenue_this_month, symbol),
                detail: `${formatCurrency(kpis.revenue_prev_month, symbol)} last month`,
              },
              {
                label: 'Clients owe you',
                value: formatCurrency(kpis.outstanding_payments, symbol),
                detail: `${kpis.pending_invoices_count} unpaid invoice${kpis.pending_invoices_count === 1 ? '' : 's'}`,
              },
              { label: 'Spent this month', value: formatCurrency(thisMonth?.expenses || 0, symbol) },
              {
                label: 'Profit this month',
                value: formatCurrency(thisMonth?.net_profit || 0, symbol),
                detail: 'Received minus spent',
                tone: (thisMonth?.net_profit || 0) < 0 ? 'negative' : undefined,
              },
            ]}
          />

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
            <div className="lg:col-span-3 space-y-6">
              <Section
                title="Needs attention"
                empty={
                  todoFailed
                    ? "Reminders didn't load. Reload the page to try again."
                    : todo.length === 0 && 'All clear. Nothing is overdue or due in the next 7 days.'
                }
              >
                {todo.slice(0, showAll ? undefined : SHOWN).map((n) => {
                  const isInvoice = n.link.startsWith('/invoices/');
                  const late = n.severity === 'danger';
                  return (
                    <div key={n.id} className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm">
                      <Link to={n.link} className="min-w-0 hover:underline">
                        <span className="block font-medium">{humanizeDates(isInvoice ? n.subtitle : n.title)}</span>
                        <span className={`block text-xs mt-0.5 ${late ? 'text-negative' : 'text-[var(--text-muted)]'}`}>
                          {humanizeDates(isInvoice ? n.title : n.subtitle)}
                        </span>
                      </Link>
                      {isInvoice && late && (
                        <Link to={`${n.link}?send=1`} className="btn-secondary shrink-0">
                          Remind
                        </Link>
                      )}
                    </div>
                  );
                })}
                {todo.length > SHOWN && (
                  <button
                    type="button"
                    onClick={() => setShowAll((v) => !v)}
                    className="w-full px-5 py-3 text-left text-sm text-accent-text row-hover cursor-pointer"
                  >
                    {showAll ? 'Show fewer' : `Show ${todo.length - SHOWN} more`}
                  </button>
                )}
              </Section>

              <Section
                title="Active projects"
                empty={activeProjects.length === 0 && 'No active projects right now.'}
                action={
                  <Link to="/projects" className="text-sm text-accent-text hover:underline">
                    All projects
                  </Link>
                }
              >
                {activeProjects.map((p) => (
                  <Row
                    key={p.id}
                    to={`/projects/${p.id}`}
                    title={p.name}
                    detail={p.client_name}
                    right={
                      <span className={p.deadline && p.deadline < today ? 'text-negative' : 'text-[var(--text-secondary)]'}>
                        {p.deadline ? formatDate(p.deadline) : 'No deadline'}
                      </span>
                    }
                    rightDetail={<Badge label={p.status} />}
                  />
                ))}
              </Section>
            </div>

            <div className="lg:col-span-2 space-y-4">
              <section className="surface-card p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2>Money received</h2>
                  <Link to="/reports" className="text-sm text-accent-text hover:underline">
                    Reports
                  </Link>
                </div>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={months} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                      <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} />
                      <YAxis
                        width={52}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 12, fill: 'var(--chart-axis)' }}
                        tickFormatter={(v) => formatCompactCurrency(v, symbol)}
                      />
                      <Tooltip
                        cursor={{ fill: 'var(--hover-row)' }}
                        contentStyle={{
                          backgroundColor: 'var(--bg-surface)',
                          border: '1px solid var(--border-strong)',
                          borderRadius: 8,
                          fontSize: 13,
                          color: 'var(--text-primary)',
                        }}
                        itemStyle={{ color: 'var(--text-primary)' }}
                        formatter={(v: any) => [formatCurrency(Number(v), symbol), 'Received']}
                      />
                      <Bar dataKey="collected" fill="var(--accent)" radius={[3, 3, 0, 0]} maxBarSize={32} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>
              <button type="button" onClick={openActivity} className="px-1 text-sm text-[var(--text-secondary)] hover:underline cursor-pointer">
                See recent activity
              </button>
            </div>
          </div>
        </>
      )}

      <Modal open={activityOpen} onClose={() => setActivityOpen(false)} title="Recent activity">
        {!activities ? (
          <PageLoader />
        ) : activities.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">Nothing yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)] text-sm">
            {activities.map((a) => (
              <li key={a.id} className="py-3 flex justify-between gap-4">
                <span>{a.title}</span>
                <span className="shrink-0 text-xs text-[var(--text-muted)]">
                  {new Date(a.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}
