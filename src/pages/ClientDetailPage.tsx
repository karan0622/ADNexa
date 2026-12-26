import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { formatCurrency, formatDate } from '@/lib/format';
import { whatsappNumber } from '@/lib/share';
import { Badge } from '@/components/ui/Badge';
import { Figures, History, InvoiceRows, PaymentRows, Row, Section } from '@/components/ui/Records';
import { PageHeader } from '@/components/ui/PageHeader';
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

  if (loading || !data) return <PageLoader label="Loading client..." />;

  const { client, summary, projects, invoices, payments, activity } = data;

  const phone = whatsappNumber(client.phone);
  const website = client.website && (/^https?:\/\//i.test(client.website) ? client.website : `https://${client.website}`);
  const contact: Array<[string, React.ReactNode]> = [
    ['Contact', client.company_name ? client.full_name : ''],
    ['Phone', client.phone && <a href={`tel:${client.phone.replace(/[^\d+]/g, '')}`} className="hover:underline">{client.phone}</a>],
    ['Email', client.email && <a href={`mailto:${client.email}`} className="hover:underline break-all">{client.email}</a>],
    ['Website', website && <a href={website} target="_blank" rel="noreferrer" className="hover:underline break-all">{client.website}</a>],
    ['Instagram', client.instagram],
    ['Address', [client.billing_address, client.state].filter(Boolean).join(', ')],
    ['Type', client.client_type],
    ['Client since', formatDate(client.created_at)],
  ];

  return (
    <div className="space-y-6">
      <PageHeader back={{ to: '/clients', label: 'Clients' }} title={client.company_name || client.full_name}>
        {phone && (
          <a href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer" className="btn-secondary">
            WhatsApp
          </a>
        )}
        <Link to={`/clients?action=edit&id=${client.id}`} className="btn-secondary">
          Edit
        </Link>
        <Link to={`/projects?action=new&client_id=${client.id}`} className="btn-secondary">
          Add project
        </Link>
        <Link to={`/invoices/new?client_id=${client.id}`} className="btn-primary">
          Create invoice
        </Link>
      </PageHeader>

      <Figures
        items={[
          { label: 'Billed', value: formatCurrency(summary.total_billed, symbol) },
          { label: 'Paid', value: formatCurrency(summary.total_paid, symbol) },
          {
            label: 'Owes you',
            value: formatCurrency(summary.outstanding_balance, symbol),
            tone: summary.outstanding_balance > 0 ? 'warning' : undefined,
          },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <section className="surface-card p-5 text-sm">
          <h2 className="mb-3">Details</h2>
          <dl className="space-y-3">
            {contact
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-[var(--text-muted)]">{label}</dt>
                  <dd className="mt-0.5">{value}</dd>
                </div>
              ))}
          </dl>
          {client.notes && (
            <div className="mt-5">
              <h2 className="!text-sm mb-1">Notes</h2>
              <p className="text-[var(--text-secondary)] whitespace-pre-wrap">{client.notes}</p>
            </div>
          )}
        </section>

        <div className="lg:col-span-2 space-y-6">
          <Section title="Projects" empty={projects.length === 0 && 'No projects with this client yet.'}>
            {projects.map((p) => (
              <Row
                key={p.id}
                to={`/projects/${p.id}`}
                title={p.name}
                detail={p.deadline ? `Deadline ${formatDate(p.deadline)}` : 'No deadline'}
                right={formatCurrency(p.budget, symbol)}
                rightDetail={<Badge label={p.status} />}
              />
            ))}
          </Section>
          <Section title="Invoices" empty={invoices.length === 0 && 'No invoices yet.'}>
            <InvoiceRows invoices={invoices} symbol={symbol} />
          </Section>
          <Section title="Payments" empty={payments.length === 0 && 'No payments received yet.'}>
            <PaymentRows payments={payments} symbol={symbol} />
          </Section>
          <History activity={activity} />
        </div>
      </div>
    </div>
  );
}
