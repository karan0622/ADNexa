export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
  has_next: boolean;
  has_prev: boolean;
}

export interface User {
  id: string;
  agency_id: string;
  email: string;
  full_name: string;
  role: string;
  avatar_url?: string;
}

export interface BusinessSettings {
  id: string;
  agency_id: string;
  business_name: string;
  tagline: string;
  logo_url: string;
  email: string;
  phone: string;
  website: string;
  address: string;
  state: string;
  gst_registered: boolean;
  gstin: string;
  default_tax_rate: number;
  invoice_prefix: string;
  invoice_format: string;
  bank_name: string;
  bank_account_name: string;
  bank_account_number: string;
  bank_ifsc: string;
  upi_id: string;
  payment_terms: string;
  currency: string;
  currency_symbol: string;
  fy_start_month: number;
  updated_at?: string;
}

export interface Client {
  id: string;
  agency_id: string;
  client_code: string;
  full_name: string;
  company_name: string;
  email: string;
  phone: string;
  website: string;
  instagram: string;
  billing_address: string;
  state: string;
  gstin: string;
  client_type: string;
  notes: string;
  is_sample?: boolean;
  created_at: string;
  updated_at?: string;
  total_projects?: number;
  active_projects?: number;
  completed_projects?: number;
  total_billed?: number;
  total_paid?: number;
  outstanding_balance?: number;
}

export interface ProjectAttachment {
  name: string;
  url: string;
}

export interface Project {
  id: string;
  agency_id: string;
  project_code: string;
  name: string;
  client_id: string;
  client_name?: string;
  client_company?: string;
  client_code?: string;
  client_email?: string;
  client_phone?: string;
  category: string;
  description: string;
  budget: number;
  amount_received: number;
  remaining_amount: number;
  total_billed?: number;
  invoice_count?: number;
  total_expenses?: number;
  net_profit?: number;
  profit_margin?: number;
  start_date: string;
  deadline: string;
  completion_date: string;
  status: ProjectStatus;
  priority: ProjectPriority;
  assigned_to: string;
  progress: number;
  notes: string;
  attachments: ProjectAttachment[];
  is_sample?: boolean;
  created_at: string;
  updated_at?: string;
}

export type ProjectStatus =
  | 'Lead'
  | 'Proposal Sent'
  | 'Confirmed'
  | 'In Progress'
  | 'Under Review'
  | 'Completed'
  | 'On Hold'
  | 'Cancelled';

export type ProjectPriority = 'Low' | 'Medium' | 'High' | 'Urgent';

export type InvoiceStatus =
  | 'Draft'
  | 'Sent'
  | 'Partially Paid'
  | 'Paid'
  | 'Overdue'
  | 'Cancelled';

export interface InvoiceItem {
  id?: string;
  invoice_id?: string;
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  sort_order?: number;
}

export interface Invoice {
  id: string;
  agency_id: string;
  invoice_number: string;
  fy_label: string;
  sequence_number?: number | null;
  issue_date: string;
  due_date: string;
  client_id: string;
  client_code?: string;
  project_id?: string | null;
  project_name?: string;
  project_code?: string;
  client_name_snapshot: string;
  client_company_snapshot: string;
  client_email_snapshot: string;
  client_phone_snapshot: string;
  client_address_snapshot: string;
  client_state_snapshot: string;
  client_gstin_snapshot: string;
  business_snapshot: Partial<BusinessSettings>;
  subtotal: number;
  discount_type: 'flat' | 'percent';
  discount_value: number;
  discount_amount: number;
  tax_enabled: boolean;
  tax_mode: 'NONE' | 'CGST_SGST' | 'IGST';
  tax_rate: number;
  cgst_amount: number;
  sgst_amount: number;
  igst_amount: number;
  tax_amount: number;
  grand_total: number;
  amount_paid: number;
  balance_due: number;
  status: InvoiceStatus;
  payment_terms: string;
  notes: string;
  finalized_at?: string | null;
  is_sample?: boolean;
  created_at: string;
  items?: InvoiceItem[];
  payments?: Payment[];
}

export interface Payment {
  id: string;
  agency_id: string;
  payment_code: string;
  client_id: string;
  client_name?: string;
  client_company?: string;
  client_code?: string;
  invoice_id: string;
  invoice_number?: string;
  invoice_total?: number;
  invoice_status?: InvoiceStatus;
  project_id?: string | null;
  project_name?: string;
  project_code?: string;
  amount: number;
  payment_date: string;
  payment_method: 'UPI' | 'Bank Transfer' | 'Cash' | 'Card' | 'Other';
  reference_number: string;
  notes: string;
  is_sample?: boolean;
  created_at: string;
}

export interface Expense {
  id: string;
  agency_id: string;
  expense_code: string;
  title: string;
  category: string;
  amount: number;
  expense_date: string;
  payment_method: string;
  vendor: string;
  description: string;
  receipt_url: string;
  project_id?: string | null;
  project_name?: string;
  project_code?: string;
  is_recurring: boolean;
  recurring_interval: string;
  is_sample?: boolean;
  created_at: string;
}

export interface ActivityLog {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  title: string;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  severity: 'danger' | 'warning' | 'info';
  category: string;
  title: string;
  subtitle: string;
  link: string;
}

export interface DashboardData {
  filter: { range: string; startDate: string | null; endDate: string | null };
  kpis: {
    total_revenue: number;
    total_billed: number;
    revenue_this_month: number;
    billing_this_month: number;
    revenue_prev_month: number;
    revenue_growth_pct: number;
    outstanding_payments: number;
    total_projects: number;
    completed_projects: number;
    active_projects: number;
    total_clients: number;
    total_expenses: number;
    net_profit: number;
    pending_invoices_count: number;
    pending_invoices_amount: number;
  };
  charts: {
    monthly: Array<{
      month: string;
      label: string;
      collected: number;
      billed: number;
      expenses: number;
      net_profit: number;
    }>;
    yearly?: Array<{
      month: string;
      label: string;
      collected: number;
      billed: number;
      expenses: number;
      net_profit: number;
    }>;
    project_status: Array<{ status: string; count: number }>;
  };
  active_projects_list?: Array<{
    id: string;
    project_code: string;
    name: string;
    client_name: string;
    deadline: string;
    progress: number;
    status: ProjectStatus;
    category: string;
  }>;
  recent_transactions: Payment[];
  recent_invoices: Invoice[];
  recent_clients: Client[];
  upcoming_deadlines: Array<{
    id: string;
    project_code: string;
    name: string;
    client_name: string;
    deadline: string;
    status: ProjectStatus;
    priority: ProjectPriority;
    progress: number;
    days_remaining: number;
  }>;
  pending_payments: Invoice[];
  activities: ActivityLog[];
  insights: Array<{
    type: 'positive' | 'warning' | 'danger' | 'info' | 'neutral';
    title: string;
    detail: string;
  }>;
}

export interface AnalyticsData {
  fy: string;
  available_fys: string[];
  summary: {
    total_collected: number;
    total_billed: number;
    total_expenses: number;
    net_profit: number;
    outstanding_receivables: number;
    collection_rate: number;
    revenue_growth_pct: number | null;
    avg_project_value: number;
    avg_invoice_value: number;
    total_projects?: number;
    completed_projects?: number;
    active_projects?: number;
    pending_invoices_count?: number;
    pending_invoices_amount?: number;
    best_month: { ym: string; label: string; collected: number } | null;
    highest_value_client: { client_id: string; name: string; collected: number; billed: number } | null;
    most_profitable_project: {
      id: string;
      name: string;
      client: string;
      received: number;
      expenses: number;
      profit: number;
    } | null;
  };
  monthly: Array<{
    ym: string;
    label: string;
    collected: number;
    billed: number;
    expenses: number;
    net_profit: number;
  }>;
  revenue_by_category: Array<{ name: string; value: number }>;
  revenue_by_client: Array<{
    client_id: string;
    name: string;
    collected: number;
    billed: number;
    expenses?: number;
    profit?: number;
    margin?: number;
  }>;
  payment_status_breakdown: Array<{ status: string; count: number; amount: number }>;
}
