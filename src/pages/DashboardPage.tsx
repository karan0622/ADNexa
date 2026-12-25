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
  IndianRupee,
  Clock,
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
import { formatCompactCurrency, formatCurrency, formatDate } from '@/lib/format';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { PageLoader } from '@/components/ui/EmptyState';
import type { ActivityLog, DashboardData } from '@/types';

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
  if (type === 'payment') return <CreditCard className="w-3.5 h-3.5 text-emerald-500/80" />;
  if (type === 'invoice') return <FileText className={cls} />;
  if (type === 'client') return <Users className={cls} />;
  if (type === 'project') return <FolderKanban className={cls} />;
  if (type === 'expense') return <Receipt className={cls} />;
  return <Activity className={cls} />;
}

export function DashboardPage() {
  const { settings, theme, toast } = useAuth();
  const symbol = settings?.currency_symbol || '₹';
  const isDark = theme === 'dark';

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
      {/* Minimal Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Welcome back.</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Here's what's happening at ADNEXA.
          </p>
        </div>
        <div className="text-xs text-[var(--text-muted)] font-medium">{currentDateLabel}</div>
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

      {/* ONLY FOUR Main KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. Total Revenue */}
        <div className="surface-card surface-card-hover p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Total Revenue</span>
            <IndianRupee className="w-4 h-4 text-[var(--text-muted)]" />
          </div>
          <div className="mt-3 text-2xl font-semibold tracking-tight font-mono-num">
            {formatCurrency(kpis.total_revenue, symbol)}
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-xs">
            <span
              className={
                kpis.revenue_growth_pct >= 0
                  ? 'text-emerald-400 font-medium'
                  : 'text-rose-400 font-medium'
              }
            >
              {kpis.revenue_growth_pct >= 0 ? '+' : ''}
              {kpis.revenue_growth_pct}%
            </span>
            <span className="text-[var(--text-muted)]">vs previous month</span>
          </div>
        </div>

        {/* 2. Outstanding */}
        <Link to="/invoices" className="surface-card surface-card-hover p-5 block">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Outstanding</span>
            <Clock className="w-4 h-4 text-[var(--text-muted)]" />
          </div>
          <div className="mt-3 text-2xl font-semibold tracking-tight font-mono-num">
            {formatCurrency(kpis.outstanding_payments, symbol)}
          </div>
          <div className="mt-2 text-xs text-[var(--text-muted)]">
            {kpis.pending_invoices_count === 0
              ? 'All invoices settled'
              : `${kpis.pending_invoices_count} unpaid invoice${kpis.pending_invoices_count === 1 ? '' : 's'}`}
          </div>
        </Link>

        {/* 3. Active Projects */}
        <Link to="/projects" className="surface-card surface-card-hover p-5 block">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Active Projects</span>
            <FolderKanban className="w-4 h-4 text-[var(--text-muted)]" />
          </div>
          <div className="mt-3 text-2xl font-semibold tracking-tight font-mono-num">
            {kpis.active_projects}
          </div>
          <div className="mt-2 text-xs text-[var(--text-muted)]">
            {kpis.total_projects} total in studio
          </div>
        </Link>

        {/* 4. Total Clients */}
        <Link to="/clients" className="surface-card surface-card-hover p-5 block">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Total Clients</span>
            <Users className="w-4 h-4 text-[var(--text-muted)]" />
          </div>
          <div className="mt-3 text-2xl font-semibold tracking-tight font-mono-num">
            {kpis.total_clients}
          </div>
          <div className="mt-2 text-xs text-[var(--text-muted)]">Registered accounts</div>
        </Link>
      </div>

      {/* ONE Large Spacious Revenue Chart */}
      <section className="surface-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-sm font-semibold tracking-tight">Revenue Overview</h2>
            <div className="mt-1 flex items-baseline gap-2.5">
              <span className="text-xl font-semibold font-mono-num">
                {formatCurrency(periodTotal, symbol)}
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                {metric === 'collected' ? 'Collected payments' : 'Billed invoices'} ·{' '}
                {period === '6m' ? 'Last 6 months' : period === '12m' ? 'Last 12 months' : 'Yearly'}
              </span>
            </div>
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

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="overviewRevFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={isDark ? '#cbd5e1' : '#334155'} stopOpacity={0.14} />
                  <stop offset="100%" stopColor={isDark ? '#cbd5e1' : '#334155'} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                strokeDasharray="3 3"
                stroke={isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.07)'}
              />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: '#6b7280' }}
                dy={8}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: '#6b7280' }}
                tickFormatter={(v) => formatCompactCurrency(v, symbol)}
              />
              <Tooltip
                cursor={{ stroke: isDark ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.2)', strokeWidth: 1 }}
                contentStyle={{
                  backgroundColor: isDark ? '#16181d' : '#ffffff',
                  border: isDark ? '1px solid rgba(255,255,255,0.1)' : '1px solid rgba(15,23,42,0.1)',
                  borderRadius: 8,
                  fontSize: 12,
                  color: isDark ? '#f3f4f6' : '#111827',
                  padding: '8px 12px',
                }}
                labelStyle={{ color: '#6b7280', marginBottom: 4, fontSize: 11 }}
                formatter={(val: any) => [
                  formatCurrency(Number(val), symbol),
                  metric === 'collected' ? 'Collected' : 'Billed',
                ]}
              />
              <Area
                type="monotone"
                dataKey={metric}
                stroke={isDark ? '#e2e8f0' : '#1e293b'}
                strokeWidth={1.85}
                fill="url(#overviewRevFill)"
                activeDot={{
                  r: 4,
                  fill: isDark ? '#f4f4f5' : '#18181b',
                  stroke: isDark ? '#0b0c0e' : '#ffffff',
                  strokeWidth: 2,
                }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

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
                      <div className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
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
                          backgroundColor: 'var(--accent-bar)',
                        }}
                      />
                    </div>
                    <span className="text-[11px] font-mono-num text-[var(--text-muted)] w-8 text-right">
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
                      <p className="text-[13px] text-[var(--text-primary)] leading-snug">
                        {act.title}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] capitalize mt-0.5">
                        {act.entity_type} · {act.action}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)] shrink-0 whitespace-nowrap">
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
                    <p className="text-[11px] text-[var(--text-muted)] capitalize mt-0.5">
                      {act.entity_type} · {act.action}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] text-[var(--text-muted)] shrink-0">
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
