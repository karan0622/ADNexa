import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  FolderKanban,
  Users,
  ArrowUpRight,
  ArrowRight,
  CreditCard,
  FileText,
  Receipt,
  Activity,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { formatCompactCurrency, formatCurrency, formatDate, humanizeDates } from '@/lib/format';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { PageLoader } from '@/components/ui/EmptyState';
import type { ActivityLog, DashboardData, NotificationItem } from '@/types';

type RevenueMetric = 'collected' | 'billed';
type ChartPeriod = '6m' | '12m' | 'yearly';

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMin = Math.floor((Date.now() - date.getTime()) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

function ActivityIcon({ type }: { type: string }) {
  const cls = 'w-3.5 h-3.5 text-[var(--text-muted)]';
  if (type === 'payment') return <CreditCard className="w-3.5 h-3.5 text-positive" />;
  if (type === 'invoice') return <FileText className={cls} />;
  if (type === 'client') return <Users className={cls} />;
  if (type === 'project') return <FolderKanban className={cls} />;
  if (type === 'expense') return <Receipt className={cls} />;
  return <Activity className={cls} />;
}

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

export function DashboardPage() {
  const { settings, toast } = useAuth();
  const symbol = settings?.currency_symbol || '₹';

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [metric, setMetric] = useState<RevenueMetric>('collected');
  const [period, setPeriod] = useState<ChartPeriod>('12m');
  const [dismissedTip, setDismissedTip] = useState<boolean>(() => {
    try {
      return localStorage.getItem('adnexa_onboarding_dismissed') === 'true';
    } catch {
      return false;
    }
  });
  const [loadingSample, setLoadingSample] = useState(false);

  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [allActivities, setAllActivities] = useState<ActivityLog[]>([]);
  const [loadingActivities, setLoadingActivities] = useState(false);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<DashboardData>('/api/dashboard?range=all_time');
      setData(res);
    } catch (err: any) {
      toast(err.message || 'Failed to load overview', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const [attention, setAttention] = useState<NotificationItem[]>([]);
  const [attentionFailed, setAttentionFailed] = useState(false);

  useEffect(() => {
    api
      .get<{ notifications: NotificationItem[] }>('/api/notifications')
      .then((res) => setAttention(res.notifications || []))
      .catch(() => setAttentionFailed(true));
  }, []);

  const openAllActivity = async () => {
    setActivityModalOpen(true);
    setLoadingActivities(true);
    try {
      const res = await api.get<{ activities: ActivityLog[] }>('/api/activity?limit=80');
      setAllActivities(res.activities || []);
    } catch {
      setAllActivities(data?.activities || []);
    } finally {
      setLoadingActivities(false);
    }
  };

  const handleDismissTip = () => {
    setDismissedTip(true);
    try {
      localStorage.setItem('adnexa_onboarding_dismissed', 'true');
    } catch {}
  };

  const handleLoadSample = async () => {
    setLoadingSample(true);
    try {
      await api.post('/api/sample-data/load');
      toast('Sample records loaded. Remove anytime in Settings.', 'info');
      await fetchDashboard();
    } catch (err: any) {
      toast(err.message || 'Could not load sample data', 'error');
    } finally {
      setLoadingSample(false);
    }
  };

  const chartSeries = useMemo(() => {
    if (!data) return [];
    if (period === '6m') return (data.charts.monthly || []).slice(-6);
    if (period === 'yearly') return data.charts.yearly || [];
    return data.charts.monthly || [];
  }, [data, period]);

  const currentDateLabel = useMemo(
    () =>
      new Date().toLocaleDateString('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    []
  );

  if (loading && !data) return <PageLoader label="Loading overview..." />;
  if (!data) return null;

  const { kpis } = data;
  const isWorkspaceEmpty =
    kpis.total_clients === 0 && kpis.total_projects === 0 && kpis.total_billed === 0;

  const activeProjects = (data.active_projects_list || []).slice(0, 5);
  const recentActivities = (data.activities || []).slice(0, 5);

  const periodTotal = chartSeries.reduce(
    (sum, item) => sum + Number(metric === 'collected' ? item.collected : item.billed),
    0
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl">{greeting()}</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-1.5">{currentDateLabel}</p>
      </div>

      {/* Small Dismissible Onboarding Hint (ONLY when DB is empty) */}
      {isWorkspaceEmpty && !dismissedTip && (
        <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--text-secondary)]">
            <span>Get started by clicking <strong className="text-[var(--text-primary)]">+ New</strong> above to add your first client or project.</span>
            <button
              type="button"
              onClick={handleLoadSample}
              disabled={loadingSample}
              className="text-[var(--text-primary)] underline underline-offset-4 hover:opacity-80 font-medium cursor-pointer"
            >
              {loadingSample ? 'Loading...' : 'Or try with sample data'}
            </button>
          </div>
          <button
            type="button"
            onClick={handleDismissTip}
            aria-label="Dismiss message"
            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-stretch">
        <section className="surface-card p-5 sm:p-7 xl:col-span-2 min-w-0 flex flex-col">
          <h2 className="!text-sm font-medium text-[var(--text-secondary)]">Collected this month</h2>
          <div className="display font-mono-num text-[clamp(2.25rem,6vw,4.25rem)] mt-2 break-words">
            {formatCurrency(kpis.revenue_this_month, symbol)}
          </div>
          <p className="text-sm text-[var(--text-secondary)] mt-2.5">
            {kpis.revenue_prev_month > 0 ? (
              <>
                <span className={`font-semibold ${kpis.revenue_growth_pct >= 0 ? 'text-positive' : 'text-negative'}`}>
                  {kpis.revenue_growth_pct >= 0 ? '+' : ''}
                  {kpis.revenue_growth_pct}%
                </span>{' '}
                against {formatCurrency(kpis.revenue_prev_month, symbol)} last month
              </>
            ) : (
              'Nothing was collected last month'
            )}
          </p>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mt-8 mb-5">
          <div className="text-sm">
            <span className="font-semibold font-mono-num">{formatCurrency(periodTotal, symbol)}</span>{' '}
            <span className="text-[var(--text-muted)]">
              {metric} over {period === '6m' ? '6 months' : period === '12m' ? '12 months' : '4 years'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Collected vs Billed Toggle */}
            <div className="inline-flex p-0.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setMetric('collected')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  metric === 'collected'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Collected
              </button>
              <button
                type="button"
                onClick={() => setMetric('billed')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  metric === 'billed'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Billed
              </button>
            </div>

            {/* Period Filter: 6 Months / 12 Months / Yearly */}
            <div className="inline-flex p-0.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
              {(
                [
                  ['6m', '6 Months'],
                  ['12m', '12 Months'],
                  ['yearly', 'Yearly'],
                ] as Array<[ChartPeriod, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPeriod(key)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    period === key
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex-1 min-h-60 w-full">
          <ResponsiveContainer width="100%" height="100%" minHeight={240}>
            <AreaChart data={chartSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="overviewRevFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                stroke="var(--chart-grid)"
              />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: 'var(--chart-axis)' }}
                dy={8}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: 'var(--chart-axis)' }}
                tickFormatter={(v) => formatCompactCurrency(v, symbol)}
              />
              <Tooltip
                cursor={{ stroke: 'var(--border-strong)', strokeWidth: 1 }}
                contentStyle={{
                  backgroundColor: 'var(--bg-surface-2)',
                  border: '1px solid var(--border-strong)',
                  borderRadius: 8,
                  fontSize: 12,
                  color: 'var(--text-primary)',
                  padding: '8px 12px',
                }}
                labelStyle={{ color: 'var(--text-secondary)', marginBottom: 4, fontSize: 11 }}
                formatter={(val: any) => [
                  formatCurrency(Number(val), symbol),
                  metric === 'collected' ? 'Collected' : 'Billed',
                ]}
              />
              <Area
                type="monotone"
                dataKey={metric}
                stroke="var(--accent)"
                strokeWidth={2.25}
                fill="url(#overviewRevFill)"
                activeDot={{
                  r: 4,
                  fill: 'var(--accent)',
                  stroke: 'var(--bg-surface)',
                  strokeWidth: 2,
                }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        </section>

        <section className="surface-card flex flex-col">
          <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
            <h2 className="font-semibold">Needs attention</h2>
          </div>
          {attentionFailed ? (
            <p className="p-5 text-sm text-[var(--text-secondary)]">Reminders couldn't load. Reload to try again.</p>
          ) : attention.length === 0 ? (
            <p className="p-5 text-sm text-[var(--text-secondary)]">
              Nothing is overdue or due in the next 7 days.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {attention.slice(0, 5).map((n) => {
                const overdueInvoice = n.id.startsWith('inv-ov-');
                return (
                  <li key={n.id}>
                    <Link to={overdueInvoice ? `${n.link}?send=1` : n.link} className="block px-5 py-4 row-hover">
                      <div className={`text-xs font-semibold ${n.severity === 'danger' ? 'text-negative' : 'text-warning'}`}>
                        {n.category}
                      </div>
                      <div className="text-sm font-medium mt-0.5">{humanizeDates(n.title)}</div>
                      <div className="text-xs text-[var(--text-secondary)] mt-0.5">{humanizeDates(n.subtitle)}</div>
                      {overdueInvoice && (
                        <div className="text-xs font-semibold text-accent-text mt-2">Send reminder</div>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {attention.length > 5 && (
            <p className="px-5 py-3 mt-auto border-t border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
              {attention.length - 5} more under the bell at the top of the page
            </p>
          )}
        </section>
      </div>

      <div className="surface-card grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
        {[
          {
            to: '/invoices',
            label: 'Outstanding',
            value: formatCurrency(kpis.outstanding_payments, symbol),
            detail: `${kpis.pending_invoices_count} unpaid invoice${kpis.pending_invoices_count === 1 ? '' : 's'}`,
          },
          {
            to: '/reports',
            label: 'Net profit, all time',
            value: formatCurrency(kpis.net_profit, symbol),
            detail: `${formatCurrency(kpis.total_revenue, symbol)} collected`,
          },
          {
            to: '/projects',
            label: 'Active projects',
            value: String(kpis.active_projects),
            detail: `${kpis.total_projects} in total`,
          },
          {
            to: '/clients',
            label: 'Clients',
            value: String(kpis.total_clients),
            detail: 'View directory',
          },
        ].map((stat, i) => (
          <Link
            key={stat.label}
            to={stat.to}
            className={`p-5 row-hover min-w-0 border-[var(--border-subtle)] ${i % 2 ? 'border-l' : ''} ${i > 1 ? 'border-t lg:border-t-0' : ''} ${i === 2 ? 'lg:border-l' : ''}`}
          >
            <div className="text-sm text-[var(--text-secondary)]">{stat.label}</div>
            <div className="text-xl sm:text-2xl font-semibold font-mono-num mt-1 break-words">{stat.value}</div>
            <div className="text-xs text-[var(--text-muted)] mt-1">{stat.detail}</div>
          </Link>
        ))}
      </div>

      {/* Two-Column Bottom Layout: Active Projects & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* LEFT: Active Projects (Latest 5) */}
        <section className="surface-card flex flex-col">
          <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <h2 className="text-sm font-semibold">Active Projects</h2>
            <Link
              to="/projects"
              className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              View all
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {activeProjects.length === 0 ? (
            <div className="p-10 text-center text-xs text-[var(--text-muted)]">
              No active projects right now.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {activeProjects.map((project) => (
                <Link
                  key={project.id}
                  to={`/projects/${project.id}`}
                  className="block px-5 py-4 row-hover transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                        {project.name}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
                        {project.client_name}
                        {project.deadline ? ` · Due ${formatDate(project.deadline)}` : ''}
                      </div>
                    </div>
                    <Badge label={project.status} />
                  </div>

                  <div className="mt-3 flex items-center gap-3">
                    <div className="flex-1 h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${project.progress}%`,
                          backgroundColor: 'var(--accent)',
                        }}
                      />
                    </div>
                    <span className="text-[12px] font-mono-num text-[var(--text-muted)] w-8 text-right">
                      {project.progress}%
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* RIGHT: Recent Activity (Latest 5) */}
        <section className="surface-card flex flex-col">
          <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <h2 className="text-sm font-semibold">Recent Activity</h2>
            <button
              type="button"
              onClick={openAllActivity}
              className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              View All Activity
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentActivities.length === 0 ? (
            <div className="p-10 text-center text-xs text-[var(--text-muted)]">
              Activity will appear here as you manage projects, invoices, and payments.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {recentActivities.map((act) => (
                <div
                  key={act.id}
                  className="px-5 py-4 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="mt-0.5 w-7 h-7 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0">
                      <ActivityIcon type={act.entity_type} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm text-[var(--text-primary)] leading-snug">
                        {act.title}
                      </p>
                      <p className="text-[12px] text-[var(--text-muted)] capitalize mt-0.5">
                        {act.entity_type} · {act.action}
                      </p>
                    </div>
                  </div>
                  <span className="text-[12px] text-[var(--text-muted)] shrink-0 whitespace-nowrap">
                    {formatRelativeTime(act.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Full Activity History Modal */}
      <Modal
        open={activityModalOpen}
        onClose={() => setActivityModalOpen(false)}
        title="Studio Activity History"
        subtitle="Chronological audit log of payments, invoices, clients, and project updates."
        maxWidth="max-w-xl"
      >
        {loadingActivities ? (
          <PageLoader label="Loading activity log..." />
        ) : allActivities.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] text-center py-8">No activity logged yet.</p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] -mx-2">
            {allActivities.map((act) => (
              <div key={act.id} className="px-2 py-3 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5 w-7 h-7 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0">
                    <ActivityIcon type={act.entity_type} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--text-primary)]">{act.title}</p>
                    <p className="text-[12px] text-[var(--text-muted)] capitalize mt-0.5">
                      {act.entity_type} · {act.action}
                    </p>
                  </div>
                </div>
                <span className="text-[12px] text-[var(--text-muted)] shrink-0">
                  {new Date(act.created_at).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
