/** Bump when SCHEMA changes. Statements must stay safe to run again on a database that has data. */
export const SCHEMA_VERSION = '1';

/** Every table, parents before children, so a backup restores in this order. */
export const TABLES = [
  'profiles', 'business_settings', 'clients', 'projects', 'invoice_sequences', 'invoices',
  'invoice_items', 'payments', 'expenses', 'activity_logs', 'files', 'sessions', 'login_failures', 'app_meta',
];

// Row level security with no policies: Supabase's public API can read nothing, while this
// server connects as the table owner and is unaffected.
const LOCK_DOWN = TABLES.map((t) => `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`).join('\n');

export const SCHEMA = `
CREATE OR REPLACE FUNCTION adnexa_now() RETURNS TEXT LANGUAGE sql VOLATILE AS $$
  SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US')
$$;

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT 'Agency Owner',
  role TEXT NOT NULL DEFAULT 'owner',
  avatar_url TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (adnexa_now()),
  updated_at TEXT NOT NULL DEFAULT (adnexa_now())
);
CREATE INDEX IF NOT EXISTS idx_profiles_agency_id ON profiles(agency_id);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  agency_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (adnexa_now())
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

CREATE TABLE IF NOT EXISTS business_settings (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL UNIQUE,
  business_name TEXT NOT NULL DEFAULT 'ADNEXA®',
  tagline TEXT NOT NULL DEFAULT 'Turning Ideas Into Impactful Ads.',
  logo_url TEXT DEFAULT '',
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  website TEXT DEFAULT '',
  address TEXT DEFAULT '',
  state TEXT DEFAULT '',
  gst_registered INTEGER NOT NULL DEFAULT 0,
  gstin TEXT DEFAULT '',
  default_tax_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
  invoice_prefix TEXT NOT NULL DEFAULT 'ADNEXA',
  invoice_format TEXT NOT NULL DEFAULT '{PREFIX}/{FY}/{SEQ}',
  bank_name TEXT DEFAULT '',
  bank_account_name TEXT DEFAULT '',
  bank_account_number TEXT DEFAULT '',
  bank_ifsc TEXT DEFAULT '',
  upi_id TEXT DEFAULT '',
  payment_terms TEXT NOT NULL DEFAULT 'Payment is due within 14 days of invoice date. Please quote the invoice number as payment reference.',
  currency TEXT NOT NULL DEFAULT 'INR',
  currency_symbol TEXT NOT NULL DEFAULT '₹',
  fy_start_month INTEGER NOT NULL DEFAULT 4,
  updated_at TEXT NOT NULL DEFAULT (adnexa_now())
);

CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  client_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  company_name TEXT NOT NULL DEFAULT '',
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  website TEXT DEFAULT '',
  instagram TEXT DEFAULT '',
  billing_address TEXT DEFAULT '',
  state TEXT DEFAULT '',
  gstin TEXT DEFAULT '',
  client_type TEXT NOT NULL DEFAULT 'Brand',
  notes TEXT DEFAULT '',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (adnexa_now()),
  updated_at TEXT NOT NULL DEFAULT (adnexa_now()),
  UNIQUE(agency_id, client_code)
);
CREATE INDEX IF NOT EXISTS idx_clients_agency_id ON clients(agency_id);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  project_code TEXT NOT NULL,
  name TEXT NOT NULL,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  category TEXT NOT NULL DEFAULT 'Product Advertisement',
  description TEXT DEFAULT '',
  budget DOUBLE PRECISION NOT NULL DEFAULT 0,
  amount_received DOUBLE PRECISION NOT NULL DEFAULT 0,
  start_date TEXT DEFAULT '',
  deadline TEXT DEFAULT '',
  completion_date TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Lead',
  priority TEXT NOT NULL DEFAULT 'Medium',
  assigned_to TEXT DEFAULT '',
  progress INTEGER NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  attachments_json TEXT NOT NULL DEFAULT '[]',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (adnexa_now()),
  updated_at TEXT NOT NULL DEFAULT (adnexa_now()),
  UNIQUE(agency_id, project_code)
);
CREATE INDEX IF NOT EXISTS idx_projects_agency_id ON projects(agency_id);
CREATE INDEX IF NOT EXISTS idx_projects_client_id ON projects(client_id);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(agency_id, status);
CREATE INDEX IF NOT EXISTS idx_projects_deadline ON projects(agency_id, deadline);

CREATE TABLE IF NOT EXISTS invoice_sequences (
  agency_id TEXT NOT NULL,
  fy_label TEXT NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (agency_id, fy_label)
);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  invoice_number TEXT NOT NULL,
  fy_label TEXT NOT NULL,
  sequence_number INTEGER,
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  client_name_snapshot TEXT NOT NULL DEFAULT '',
  client_company_snapshot TEXT DEFAULT '',
  client_email_snapshot TEXT DEFAULT '',
  client_phone_snapshot TEXT DEFAULT '',
  client_address_snapshot TEXT DEFAULT '',
  client_state_snapshot TEXT DEFAULT '',
  client_gstin_snapshot TEXT DEFAULT '',
  business_snapshot_json TEXT NOT NULL DEFAULT '{}',
  subtotal DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount_type TEXT NOT NULL DEFAULT 'flat',
  discount_value DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  tax_enabled INTEGER NOT NULL DEFAULT 0,
  tax_mode TEXT NOT NULL DEFAULT 'NONE',
  tax_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
  cgst_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  sgst_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  igst_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  tax_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  grand_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  amount_paid DOUBLE PRECISION NOT NULL DEFAULT 0,
  balance_due DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Draft',
  payment_terms TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  finalized_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (adnexa_now()),
  updated_at TEXT NOT NULL DEFAULT (adnexa_now()),
  UNIQUE(agency_id, invoice_number)
);
CREATE INDEX IF NOT EXISTS idx_invoices_agency_id ON invoices(agency_id);
CREATE INDEX IF NOT EXISTS idx_invoices_client_id ON invoices(client_id);
CREATE INDEX IF NOT EXISTS idx_invoices_project_id ON invoices(project_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(agency_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_issue_date ON invoices(agency_id, issue_date);

CREATE TABLE IF NOT EXISTS invoice_items (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL DEFAULT 1,
  unit_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  line_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id ON invoice_items(invoice_id);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  payment_code TEXT NOT NULL,
  client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  amount DOUBLE PRECISION NOT NULL,
  payment_date TEXT NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'Bank Transfer',
  reference_number TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  idempotency_key TEXT NOT NULL DEFAULT '',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (adnexa_now()),
  UNIQUE(agency_id, payment_code)
);
CREATE INDEX IF NOT EXISTS idx_payments_agency_id ON payments(agency_id);
CREATE INDEX IF NOT EXISTS idx_payments_client_id ON payments(client_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice_id ON payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_payments_project_id ON payments(project_id);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(agency_id, payment_date);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  expense_code TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Operations',
  amount DOUBLE PRECISION NOT NULL,
  expense_date TEXT NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'UPI',
  vendor TEXT DEFAULT '',
  description TEXT DEFAULT '',
  receipt_url TEXT DEFAULT '',
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  is_recurring INTEGER NOT NULL DEFAULT 0,
  recurring_interval TEXT DEFAULT '',
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (adnexa_now()),
  updated_at TEXT NOT NULL DEFAULT (adnexa_now()),
  UNIQUE(agency_id, expense_code)
);
CREATE INDEX IF NOT EXISTS idx_expenses_agency_id ON expenses(agency_id);
CREATE INDEX IF NOT EXISTS idx_expenses_project_id ON expenses(project_id);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(agency_id, expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(agency_id, category);

CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  user_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT DEFAULT '',
  action TEXT NOT NULL,
  title TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (adnexa_now())
);
CREATE INDEX IF NOT EXISTS idx_activity_logs_agency_created ON activity_logs(agency_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_clients_agency_created ON clients(agency_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_clients_agency_email ON clients(agency_id, lower(email));
CREATE INDEX IF NOT EXISTS idx_projects_agency_client ON projects(agency_id, client_id);
CREATE INDEX IF NOT EXISTS idx_projects_agency_created ON projects(agency_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_agency_client_status ON invoices(agency_id, client_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_agency_project_status ON invoices(agency_id, project_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_agency_due_status ON invoices(agency_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_payments_agency_client ON payments(agency_id, client_id);
CREATE INDEX IF NOT EXISTS idx_payments_agency_invoice ON payments(agency_id, invoice_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_agency_idem
  ON payments(agency_id, idempotency_key)
  WHERE idempotency_key <> '';
CREATE INDEX IF NOT EXISTS idx_expenses_agency_project ON expenses(agency_id, project_id);

CREATE TABLE IF NOT EXISTS files (
  name TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  original_name TEXT NOT NULL DEFAULT '',
  mime TEXT NOT NULL,
  data BYTEA NOT NULL,
  created_at TEXT NOT NULL DEFAULT (adnexa_now())
);

CREATE TABLE IF NOT EXISTS login_failures (
  ip TEXT NOT NULL,
  failed_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_failures_ip ON login_failures(ip, failed_at);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

${LOCK_DOWN}
`;
