import React, { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { formatCompactCurrency, formatCurrency } from '@/lib/format';
import { exportToCSV, exportToExcel } from '@/lib/export';
import { PageHeader } from '@/components/ui/PageHeader';
import { Figures, Row, Section } from '@/components/ui/Records';
import { PageLoader } from '@/components/ui/EmptyState';
import type { AnalyticsData } from '@/types';

export function AnalyticsPage() {
  const { settings, toast } = useAuth();
  const symbol = settings?.currency_symbol || '₹';
  const tooltipStyle = {
    backgroundColor: 'var(--bg-surface)',
    border: '1px solid var(--border-strong)',
    borderRadius: 8,
    fontSize: 13,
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
      toast(err.message || 'Could not load reports', 'error');
    } finally {
      setLoading(false);
    }
  }, [fy, toast]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  if (loading && !data) return <PageLoader label="Loading reports..." />;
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
    toast('Excel report downloaded', 'success');
  };

  const categoryTotal = data.revenue_by_category.reduce((sum, c) => sum + Number(c.value), 0);
  const highlights = [
    summary.best_month && ['Best month', summary.best_month.label, formatCurrency(summary.best_month.collected, symbol)],
    summary.highest_value_client && [
      'Top client',
      summary.highest_value_client.name,
      formatCurrency(summary.highest_value_client.collected, symbol),
    ],
    summary.most_profitable_project && [
      'Most profitable project',
      summary.most_profitable_project.name,
      `${formatCurrency(summary.most_profitable_project.profit, symbol)} profit`,
    ],
    ['Average invoice', formatCurrency(summary.avg_invoice_value, symbol), ''],
    ['Average project', formatCurrency(summary.avg_project_value, symbol), ''],
  ].filter(Boolean) as string[][];

  return (
    <div className="space-y-6">
      <PageHeader title="Reports" summary={data.fy === 'all' ? 'All time' : `Financial year ${data.fy}, April to March`}>
        <select
          aria-label="Financial year"
          value={fy || data.fy}
          onChange={(e) => setFy(e.target.value)}
          className="input-field !w-auto"
        >
          {data.available_fys.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
          <option value="all">All time</option>
        </select>
        <button type="button" onClick={handleExportCSV} className="btn-secondary">
          CSV
        </button>
        <button type="button" onClick={handleExportExcel} className="btn-secondary">
          <Download className="w-4 h-4" />
          Excel
        </button>
      </PageHeader>

      <Figures
        items={[
          {
            label: 'Received',
            value: formatCurrency(summary.total_collected, symbol),
            detail:
              summary.revenue_growth_pct !== null
                ? `${summary.revenue_growth_pct >= 0 ? '+' : ''}${summary.revenue_growth_pct}% on the year before`
                : undefined,
          },
          { label: 'Spent', value: formatCurrency(summary.total_expenses, symbol) },
          {
            label: 'Profit',
            value: formatCurrency(summary.net_profit, symbol),
            detail: 'Received minus spent',
            tone: summary.net_profit < 0 ? 'negative' : undefined,
          },
          {
            label: 'Still to come',
            value: formatCurrency(summary.outstanding_receivables, symbol),
            detail: `${summary.pending_invoices_count ?? 0} unpaid invoices`,
          },
        ]}
      />

      <section className="surface-card p-5">
        <h2 className="mb-4">Received and spent by month</h2>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.monthly} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} />
              <YAxis
                width={56}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12, fill: 'var(--chart-axis)' }}
                tickFormatter={(v) => formatCompactCurrency(v, symbol)}
              />
              <Tooltip
                cursor={{ fill: 'var(--hover-row)' }}
                contentStyle={tooltipStyle}
                itemStyle={{ color: 'var(--text-primary)' }}
                formatter={(v: any) => formatCurrency(Number(v), symbol)}
              />
              <Legend wrapperStyle={{ fontSize: 13 }} formatter={(v) => <span className="text-[var(--text-secondary)]">{v}</span>} />
              <Bar dataKey="collected" name="Received" fill="var(--accent)" radius={[3, 3, 0, 0]} maxBarSize={24} />
              <Bar dataKey="expenses" name="Spent" fill="var(--chart-neutral)" radius={[3, 3, 0, 0]} maxBarSize={24} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="surface-card p-5">
          <h2 className="mb-4">What earns the most</h2>
          {data.revenue_by_category.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)]">Shows up once a project invoice has been paid.</p>
          ) : (
            <ul className="space-y-4 text-sm">
              {data.revenue_by_category.map((c) => (
                <li key={c.name}>
                  <div className="flex justify-between gap-4 mb-1.5">
                    <span>{c.name}</span>
                    <span className="font-mono-num">{formatCurrency(c.value, symbol)}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                    <div
                      className="h-full bg-accent"
                      style={{ width: `${categoryTotal ? (Number(c.value) / categoryTotal) * 100 : 0}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <Section title="Highlights">
          {highlights.map(([label, value, detail]) => (
            <Row key={label} title={value} detail={label} right={detail} />
          ))}
        </Section>
      </div>

      <section className="surface-card overflow-x-auto">
        <h2 className="px-4 pt-4 pb-2">By client</h2>
        {data.revenue_by_client.length === 0 ? (
          <p className="px-4 pb-5 text-sm text-[var(--text-secondary)]">Nothing was billed in this period.</p>
        ) : (
          <MoneyTable
            first="Client"
            symbol={symbol}
            rows={data.revenue_by_client.map((c) => ({
              key: c.client_id,
              name: c.name,
              billed: c.billed,
              received: c.collected,
              spent: c.expenses || 0,
              profit: c.profit ?? c.collected,
            }))}
          />
        )}
      </section>

      <section className="surface-card overflow-x-auto">
        <h2 className="px-4 pt-4 pb-2">By month</h2>
        <MoneyTable
          first="Month"
          symbol={symbol}
          rows={data.monthly.map((m) => ({
            key: m.ym,
            name: m.label,
            billed: m.billed,
            received: m.collected,
            spent: m.expenses,
            profit: m.net_profit,
          }))}
        />
      </section>
    </div>
  );
}

interface MoneyRow {
  key: string;
  name: string;
  billed: number;
  received: number;
  spent: number;
  profit: number;
}

function MoneyTable({ first, rows, symbol }: { first: string; rows: MoneyRow[]; symbol: string }) {
  return (
    <table className="data-table w-full text-left border-collapse">
      <thead>
        <tr className="border-b border-[var(--border-subtle)]">
          <th>{first}</th>
          {['Billed', 'Received', 'Spent', 'Profit'].map((h) => (
            <th key={h} className="text-right">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--border-subtle)]">
        {rows.map((r) => (
          <tr key={r.key}>
            <td className="font-medium">{r.name}</td>
            {[r.billed, r.received, r.spent].map((v, i) => (
              <td key={i} className={`text-right font-mono-num whitespace-nowrap ${Number(v) === 0 ? 'text-[var(--text-muted)]' : ''}`}>
                {formatCurrency(v, symbol)}
              </td>
            ))}
            <td className={`text-right font-mono-num whitespace-nowrap font-medium ${r.profit < 0 ? 'text-negative' : ''}`}>
              {formatCurrency(r.profit, symbol)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
