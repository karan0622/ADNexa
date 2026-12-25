import React, { useCallback, useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { Download, FileSpreadsheet } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { formatCompactCurrency, formatCurrency } from '@/lib/format';
import { exportToCSV, exportToExcel } from '@/lib/export';
import { PageLoader } from '@/components/ui/EmptyState';
import type { AnalyticsData } from '@/types';

const CHART_PALETTE = ['#ff6a2b', '#3f8fd6', '#e0b13a', '#2f9e74', '#b678d6', '#9a8c82'];

export function AnalyticsPage() {
  const { settings, toast } = useAuth();
  const symbol = settings?.currency_symbol || '₹';
  const tooltipStyle = {
    backgroundColor: 'var(--bg-surface-2)',
    border: '1px solid var(--border-strong)',
    borderRadius: 8,
    fontSize: 12,
    color: 'var(--text-primary)',
  };

  const [fy, setFy] = useState<string>('');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const qs = fy ? `?fy=${encodeURIComponent(fy)}` : '';
      const res = await api.get<AnalyticsData>(`/api/analytics${qs}`);
      setData(res);
      if (!fy) setFy(res.fy);
    } catch (err: any) {
      toast(err.message || 'Failed to load financial reports', 'error');
    } finally {
      setLoading(false);
    }
  }, [fy, toast]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  if (loading && !data) return <PageLoader label="Loading financial reports..." />;
  if (!data) return null;

  const { summary } = data;

  const handleExportCSV = () => {
    exportToCSV(
      `adnexa-report-FY-${data.fy}`,
      data.monthly.map((m) => ({
        Month: m.label,
        'Billed Invoices': m.billed,
        'Collected Revenue': m.collected,
        Expenses: m.expenses,
        'Net Cash Profit': m.net_profit,
      }))
    );
    toast('CSV report downloaded', 'success');
  };

  const handleExportExcel = () => {
    exportToExcel(`adnexa-financial-report-FY-${data.fy}`, [
      {
        name: 'Monthly Summary',
        rows: data.monthly.map((m) => ({
          Month: m.label,
          'Billed Invoices': m.billed,
          'Collected Revenue': m.collected,
          Expenses: m.expenses,
          'Net Cash Profit': m.net_profit,
        })),
      },
      {
        name: 'Client Profitability',
        rows: data.revenue_by_client.map((c) => ({
          Client: c.name,
          Billed: c.billed,
          Collected: c.collected,
          'Direct Expenses': c.expenses || 0,
          'Net Profit': c.profit ?? c.collected,
          'Margin %': c.margin ?? 100,
        })),
      },
      {
        name: 'Service Categories',
        rows: data.revenue_by_category.map((c) => ({
          Category: c.name,
          'Collected Revenue': c.value,
        })),
      },
      {
        name: 'Invoice Status',
        rows: data.payment_status_breakdown.map((s) => ({
          Status: s.status,
          Count: s.count,
          Amount: s.amount,
        })),
      },
    ]);
    toast('Excel multi-sheet report downloaded', 'success');
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Financial Reports</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Revenue, expenses and profit by financial year.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={fy || data.fy}
            onChange={(e) => setFy(e.target.value)}
            className="input-field !w-auto text-xs font-medium"
          >
            {data.available_fys.map((f) => (
              <option key={f} value={f}>
                FY {f} (Apr – Mar)
              </option>
            ))}
            <option value="all">All Time</option>
          </select>

          <button type="button" onClick={handleExportCSV} className="btn-secondary text-xs">
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button type="button" onClick={handleExportExcel} className="btn-primary text-xs">
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel
          </button>
        </div>
      </div>

      {/* Primary Financial Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="surface-card p-5">
          <div className="text-xs text-[var(--text-secondary)]">Total Collected Revenue</div>
          <div className="text-2xl font-semibold font-mono-num mt-2">
            {formatCurrency(summary.total_collected, symbol)}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1.5">
            YoY: {summary.revenue_growth_pct >= 0 ? '+' : ''}
            {summary.revenue_growth_pct}%
          </div>
        </div>

        <div className="surface-card p-5">
          <div className="text-xs text-[var(--text-secondary)]">Total Billed</div>
          <div className="text-2xl font-semibold font-mono-num mt-2">
            {formatCurrency(summary.total_billed, symbol)}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1.5">
            Collection rate: {summary.collection_rate}%
          </div>
        </div>

        <div className="surface-card p-5">
          <div className="text-xs text-[var(--text-secondary)]">Total Expenses</div>
          <div className="text-2xl font-semibold font-mono-num mt-2">
            {formatCurrency(summary.total_expenses, symbol)}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1.5">
            Recorded operating & project costs
          </div>
        </div>

        <div className="surface-card p-5">
          <div className="text-xs text-[var(--text-secondary)]">Net Cash Profit</div>
          <div
            className={`text-2xl font-semibold font-mono-num mt-2 ${
              summary.net_profit >= 0 ? 'text-positive' : 'text-negative'
            }`}
          >
            {formatCurrency(summary.net_profit, symbol)}
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1.5">
            Collected revenue minus expenses
          </div>
        </div>
      </div>

      {/* Supporting figures, one quiet panel instead of eight more cards */}
      <dl className="surface-card p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-5">
        {[
          ['Outstanding', formatCurrency(summary.outstanding_receivables, symbol), `${summary.pending_invoices_count ?? 0} unpaid invoices`],
          ['Projects completed', `${summary.completed_projects ?? 0} of ${summary.total_projects ?? 0}`, ''],
          ['Average project', formatCurrency(summary.avg_project_value, symbol), ''],
          ['Average invoice', formatCurrency(summary.avg_invoice_value, symbol), ''],
          ['Best month', summary.best_month?.label || '—', summary.best_month ? formatCurrency(summary.best_month.collected, symbol) : ''],
          ['Top client', summary.highest_value_client?.name || '—', summary.highest_value_client ? formatCurrency(summary.highest_value_client.collected, symbol) : ''],
          ['Most profitable project', summary.most_profitable_project?.name || '—', summary.most_profitable_project ? `${formatCurrency(summary.most_profitable_project.profit, symbol)} net profit` : ''],
        ].map(([label, value, detail]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-[var(--text-muted)]">{label}</dt>
            <dd className="mt-0.5">
              <span className="block text-base font-semibold font-mono-num truncate" title={value}>{value}</span>
              {detail && <span className="block text-xs font-mono-num text-[var(--text-secondary)]">{detail}</span>}
            </dd>
          </div>
        ))}
      </dl>

      {/* Charts: Revenue vs Expenses & Monthly Collected vs Billed */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="surface-card p-6">
          <h2 className="text-sm font-semibold">Revenue vs Expenses</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 mb-5">
            Monthly collected cash, operating expenses, and net profit
          </p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.monthly}>
                <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'var(--chart-axis)' }} />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: 'var(--chart-axis)' }}
                  tickFormatter={(v) => formatCompactCurrency(v, symbol)}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: any) => formatCurrency(Number(v), symbol)}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="collected" name="Collected" stroke="var(--accent)" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="expenses" name="Expenses" stroke="var(--chart-axis)" strokeDasharray="5 4" strokeWidth={1.6} dot={false} />
                <Line type="monotone" dataKey="net_profit" name="Net Profit" stroke="var(--positive)" strokeWidth={1.8} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="surface-card p-6">
          <h2 className="text-sm font-semibold">Monthly Revenue (Collected vs Billed)</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 mb-5">
            12-month comparison across FY {data.fy}
          </p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.monthly}>
                <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'var(--chart-axis)' }} />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: 'var(--chart-axis)' }}
                  tickFormatter={(v) => formatCompactCurrency(v, symbol)}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(v: any) => formatCurrency(Number(v), symbol)}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="collected" name="Collected" fill="var(--accent)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="billed" name="Billed" fill="var(--chart-neutral)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Client Profitability & Service Category Performance */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 surface-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
            <h2 className="text-sm font-semibold">Client Profitability</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Collected revenue against direct project expenses per client
            </p>
          </div>
          {data.revenue_by_client.length === 0 ? (
            <div className="p-10 text-center text-xs text-[var(--text-muted)]">
              No client billing records in this financial year.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[12px] text-[var(--text-muted)]">
                    <th className="py-3 px-5 font-medium">Client</th>
                    <th className="py-3 px-4 text-right font-medium">Billed</th>
                    <th className="py-3 px-4 text-right font-medium">Collected</th>
                    <th className="py-3 px-4 text-right font-medium">Expenses</th>
                    <th className="py-3 px-5 text-right font-medium">Net Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {data.revenue_by_client.map((c) => (
                    <tr key={c.client_id} className="hover:bg-[var(--hover-row)]">
                      <td className="py-3 px-5 font-medium">{c.name}</td>
                      <td className="py-3 px-4 text-right font-mono-num text-[var(--text-secondary)]">
                        {formatCurrency(c.billed, symbol)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num">
                        {formatCurrency(c.collected, symbol)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-[var(--text-muted)]">
                        {formatCurrency(c.expenses || 0, symbol)}
                      </td>
                      <td className="py-3 px-5 text-right font-mono-num font-medium text-positive">
                        {formatCurrency(c.profit ?? c.collected, symbol)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="xl:col-span-5 surface-card p-6">
          <h2 className="text-sm font-semibold">Service Category Performance</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 mb-4">
            Share of collected revenue by creative format
          </p>
          {data.revenue_by_category.length === 0 ? (
            <div className="py-16 text-center text-xs text-[var(--text-muted)]">
              Record payments on project invoices to view service mix.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.revenue_by_category}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={54}
                    outerRadius={86}
                    paddingAngle={2}
                  >
                    {data.revenue_by_category.map((_, idx) => (
                      <Cell key={idx} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(v: any) => formatCurrency(Number(v), symbol)}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* 12-Month Financial Year Ledger Table */}
      <div className="surface-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">Monthly Financial Breakdown (FY {data.fy})</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              April to March financial statement
            </p>
          </div>
          {data.payment_status_breakdown.length > 0 && (
            <div className="hidden sm:flex items-center gap-3 text-xs text-[var(--text-muted)]">
              {data.payment_status_breakdown.slice(0, 4).map((s) => (
                <span key={s.status}>
                  {s.status}: <strong className="text-[var(--text-primary)]">{s.count}</strong>
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[12px] text-[var(--text-muted)]">
                <th className="py-3 px-5 font-medium">Month</th>
                <th className="py-3 px-4 text-right font-medium">Billed</th>
                <th className="py-3 px-4 text-right font-medium">Collected</th>
                <th className="py-3 px-4 text-right font-medium">Expenses</th>
                <th className="py-3 px-5 text-right font-medium">Net Cash Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {data.monthly.map((m) => (
                <tr key={m.ym} className="hover:bg-[var(--hover-row)]">
                  <td className="py-3 px-5 font-medium">{m.label}</td>
                  <td className="py-3 px-4 text-right font-mono-num text-[var(--text-secondary)]">
                    {formatCurrency(m.billed, symbol)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num font-medium">
                    {formatCurrency(m.collected, symbol)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-[var(--text-muted)]">
                    {formatCurrency(m.expenses, symbol)}
                  </td>
                  <td
                    className={`py-3 px-5 text-right font-mono-num font-medium ${
                      m.net_profit >= 0 ? 'text-positive' : 'text-negative'
                    }`}
                  >
                    {formatCurrency(m.net_profit, symbol)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
