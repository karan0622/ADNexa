import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Mail,
  Phone,
  Globe,
  Instagram,
  MapPin,
  FolderKanban,
  FileText,
  CreditCard,
  Plus,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { formatCurrency, formatDate } from '@/lib/format';
import { Badge } from '@/components/ui/Badge';
import { PageLoader } from '@/components/ui/EmptyState';
import type { ActivityLog, Client, Invoice, Payment, Project } from '@/types';

interface ClientDetailResponse {
  client: Client;
  summary: {
    total_projects: number;
    active_projects: number;
    completed_projects: number;
    total_billed: number;
    total_paid: number;
    outstanding_balance: number;
    lifetime_value: number;
  };
  projects: Project[];
  invoices: Invoice[];
  payments: Payment[];
  activity: ActivityLog[];
}

export function ClientDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { settings, toast } = useAuth();
  const symbol = settings?.currency_symbol || '₹';

  const [data, setData] = useState<ClientDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await api.get<ClientDetailResponse>(`/api/clients/${id}`);
      setData(res);
    } catch (err: any) {
      toast(err.message || 'Client not found', 'error');
      navigate('/clients');
    } finally {
      setLoading(false);
    }
  }, [id, navigate, toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading || !data) return <PageLoader label="Loading client dossier..." />;

  const { client, summary, projects, invoices, payments, activity } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/clients"
            className="p-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight">
                {client.company_name || client.full_name}
              </h1>
              <Badge label={client.client_type} />
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {client.full_name} • <span className="font-mono-num">{client.client_code}</span> • Added{' '}
              {formatDate(client.created_at)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(`/projects?action=new&client_id=${client.id}`)}
            className="btn-secondary text-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            New Project
          </button>
          <button
            type="button"
            onClick={() => navigate(`/invoices/new?client_id=${client.id}`)}
            className="btn-primary text-xs"
          >
            <FileText className="w-3.5 h-3.5" />
            Create Invoice
          </button>
        </div>
      </div>

      {/* Financial KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="surface-card p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Total Projects</div>
          <div className="text-xl font-bold font-mono-num mt-1">{summary.total_projects}</div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
            {summary.active_projects} active • {summary.completed_projects} completed
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Total Billed</div>
          <div className="text-xl font-bold font-mono-num mt-1">
            {formatCurrency(summary.total_billed, symbol)}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Total Paid (LTV)</div>
          <div className="text-xl font-bold font-mono-num text-emerald-400 mt-1">
            {formatCurrency(summary.total_paid, symbol)}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Outstanding Balance</div>
          <div className="text-xl font-bold font-mono-num text-amber-400 mt-1">
            {formatCurrency(summary.outstanding_balance, symbol)}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-[11px] text-[var(--text-secondary)]">Invoices Issued</div>
          <div className="text-xl font-bold font-mono-num mt-1">{invoices.length}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left: Client Profile & Notes */}
        <div className="surface-card p-5 space-y-4">
          <h2 className="text-sm font-semibold">Client Information</h2>
          <div className="space-y-2.5 text-xs">
            {client.email && (
              <div className="flex items-center gap-2.5 text-[var(--text-secondary)]">
                <Mail className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                <span>{client.email}</span>
              </div>
            )}
            {client.phone && (
              <div className="flex items-center gap-2.5 text-[var(--text-secondary)]">
                <Phone className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                <span>{client.phone}</span>
              </div>
            )}
            {client.website && (
              <div className="flex items-center gap-2.5 text-[var(--text-secondary)]">
                <Globe className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                <a href={client.website} target="_blank" rel="noreferrer" className="hover:text-violet-400 underline">
                  {client.website}
                </a>
              </div>
            )}
            {client.instagram && (
              <div className="flex items-center gap-2.5 text-[var(--text-secondary)]">
                <Instagram className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                <span>{client.instagram}</span>
              </div>
            )}
            {(client.billing_address || client.state) && (
              <div className="flex items-start gap-2.5 text-[var(--text-secondary)]">
                <MapPin className="w-3.5 h-3.5 text-violet-400 shrink-0 mt-0.5" />
                <span>
                  {[client.billing_address, client.state].filter(Boolean).join(', ')}
                </span>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[var(--border-subtle)]">
            <h3 className="text-xs font-semibold mb-1.5">Communication Notes</h3>
            <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
              {client.notes || 'No notes recorded for this client yet.'}
            </p>
          </div>
        </div>

        {/* Right: Projects + Invoices + Payments */}
        <div className="lg:col-span-2 space-y-5">
          {/* Projects */}
          <div className="surface-card p-5">
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2">
                <FolderKanban className="w-4 h-4 text-violet-400" />
                <h2 className="text-sm font-semibold">Projects ({projects.length})</h2>
              </div>
            </div>
            {projects.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-4">No projects linked to this client yet.</p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {projects.map((p) => (
                  <Link
                    key={p.id}
                    to={`/projects/${p.id}`}
                    className="py-3 flex items-center justify-between gap-3 hover:opacity-85"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">{p.name}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {p.project_code} • {p.category} • Budget {formatCurrency(p.budget, symbol)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-xs font-mono-num text-emerald-400">
                        {formatCurrency(p.amount_received, symbol)} rcvd
                      </span>
                      <Badge label={p.status} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Invoices */}
          <div className="surface-card p-5">
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-violet-400" />
                <h2 className="text-sm font-semibold">Invoices ({invoices.length})</h2>
              </div>
            </div>
            {invoices.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-4">No invoices generated yet.</p>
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
                        {inv.balance_due > 0 && (
                          <div className="text-[10px] text-amber-400 font-mono-num">
                            Due {formatCurrency(inv.balance_due, symbol)}
                          </div>
                        )}
                      </div>
                      <Badge label={inv.status} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Payment History */}
          <div className="surface-card p-5">
            <div className="flex items-center gap-2 mb-3.5">
              <CreditCard className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-semibold">Payment Transactions ({payments.length})</h2>
            </div>
            {payments.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-4">No payments recorded for this client yet.</p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {payments.map((pay) => (
                  <div key={pay.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-mono-num font-medium">
                        {pay.payment_code} • {pay.invoice_number}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {formatDate(pay.payment_date)} • {pay.payment_method}
                        {pay.reference_number ? ` • Ref: ${pay.reference_number}` : ''}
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

          {/* Client History */}
          {activity.length > 0 && (
            <div className="surface-card p-5">
              <h2 className="text-sm font-semibold mb-3">Client Activity History</h2>
              <div className="space-y-2.5">
                {activity.map((act) => (
                  <div key={act.id} className="flex items-start gap-2.5 text-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-violet-400 mt-1.5" />
                    <div>
                      <span>{act.title}</span>
                      <span className="text-[10px] text-[var(--text-muted)] ml-2">
                        {formatDate(act.created_at)}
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
