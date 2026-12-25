-- ============================================================================
-- ADNEXA Studio OS — Production Supabase PostgreSQL Schema
-- Complete 9-table relational architecture with Foreign Keys, Indexes,
-- Atomic Financial RPC Transactions, Row Level Security (RLS), & Storage.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. PROFILES
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  agency_id UUID NOT NULL DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL DEFAULT 'Agency Owner',
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'member')),
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_agency_id ON public.profiles(agency_id);

-- Helper for RLS agency scoping
CREATE OR REPLACE FUNCTION public.auth_agency_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT agency_id FROM public.profiles WHERE id = auth.uid() LIMIT 1;
$$;

-- ============================================================================
-- 2. BUSINESS SETTINGS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.business_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL UNIQUE,
  business_name TEXT NOT NULL DEFAULT 'ADNEXA®',
  tagline TEXT NOT NULL DEFAULT 'Turning Ideas Into Impactful Ads.',
  logo_url TEXT,
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  website TEXT DEFAULT '',
  address TEXT DEFAULT '',
  state TEXT DEFAULT '',
  gst_registered BOOLEAN NOT NULL DEFAULT false,
  gstin TEXT DEFAULT '',
  default_tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0.00,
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
  fy_start_month INTEGER NOT NULL DEFAULT 4 CHECK (fy_start_month BETWEEN 1 AND 12),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- 3. CLIENTS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL,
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
  client_type TEXT NOT NULL DEFAULT 'Brand' CHECK (client_type IN ('Brand', 'Startup', 'D2C', 'Agency Partner', 'Enterprise', 'Creator', 'Other')),
  notes TEXT DEFAULT '',
  is_sample BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(agency_id, client_code)
);

CREATE INDEX IF NOT EXISTS idx_clients_agency_id ON public.clients(agency_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_unique_email_per_agency
  ON public.clients(agency_id, lower(email))
  WHERE email IS NOT NULL AND email <> '';

-- ============================================================================
-- 4. PROJECTS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL,
  project_code TEXT NOT NULL,
  name TEXT NOT NULL,
  client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  category TEXT NOT NULL DEFAULT 'Product Advertisement' CHECK (category IN (
    'Product Advertisement', 'UGC Advertisement', '3D Advertisement',
    'Brand Film', 'Startup Commercial', 'Social Media Reels', 'Video Editing', 'Other'
  )),
  description TEXT DEFAULT '',
  budget NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (budget >= 0),
  amount_received NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (amount_received >= 0),
  start_date DATE,
  deadline DATE,
  completion_date DATE,
  status TEXT NOT NULL DEFAULT 'Lead' CHECK (status IN (
    'Lead', 'Proposal Sent', 'Confirmed', 'In Progress',
    'Under Review', 'Completed', 'On Hold', 'Cancelled'
  )),
  priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Urgent')),
  assigned_to TEXT DEFAULT '',
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  notes TEXT DEFAULT '',
  attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_sample BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(agency_id, project_code)
);

CREATE INDEX IF NOT EXISTS idx_projects_agency_id ON public.projects(agency_id);
CREATE INDEX IF NOT EXISTS idx_projects_client_id ON public.projects(client_id);
CREATE INDEX IF NOT EXISTS idx_projects_status ON public.projects(agency_id, status);
CREATE INDEX IF NOT EXISTS idx_projects_deadline ON public.projects(agency_id, deadline);

-- ============================================================================
-- INVOICE SEQUENCE TRACKER (Guarantees strictly monotonic, never-reused numbers)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.invoice_sequences (
  agency_id UUID NOT NULL,
  fy_label TEXT NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (agency_id, fy_label)
);

-- ============================================================================
-- 5. INVOICES
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL,
  invoice_number TEXT NOT NULL,
  fy_label TEXT NOT NULL,
  sequence_number INTEGER,
  issue_date DATE NOT NULL,
  due_date DATE NOT NULL,
  client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  -- Snapshotted historical client & business info (immutable after finalization)
  client_name_snapshot TEXT NOT NULL DEFAULT '',
  client_company_snapshot TEXT DEFAULT '',
  client_email_snapshot TEXT DEFAULT '',
  client_phone_snapshot TEXT DEFAULT '',
  client_address_snapshot TEXT DEFAULT '',
  client_state_snapshot TEXT DEFAULT '',
  client_gstin_snapshot TEXT DEFAULT '',
  business_snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  subtotal NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  discount_type TEXT NOT NULL DEFAULT 'flat' CHECK (discount_type IN ('flat', 'percent')),
  discount_value NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  tax_enabled BOOLEAN NOT NULL DEFAULT false,
  tax_mode TEXT NOT NULL DEFAULT 'NONE' CHECK (tax_mode IN ('NONE', 'CGST_SGST', 'IGST')),
  tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  cgst_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  sgst_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  igst_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  grand_total NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  amount_paid NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  balance_due NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN (
    'Draft', 'Sent', 'Partially Paid', 'Paid', 'Overdue', 'Cancelled'
  )),
  payment_terms TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  finalized_at TIMESTAMPTZ,
  is_sample BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(agency_id, invoice_number)
);

CREATE INDEX IF NOT EXISTS idx_invoices_agency_id ON public.invoices(agency_id);
CREATE INDEX IF NOT EXISTS idx_invoices_client_id ON public.invoices(client_id);
CREATE INDEX IF NOT EXISTS idx_invoices_project_id ON public.invoices(project_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON public.invoices(agency_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_issue_date ON public.invoices(agency_id, issue_date);

-- ============================================================================
-- 6. INVOICE ITEMS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  quantity NUMERIC(12,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (unit_price >= 0),
  line_total NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id ON public.invoice_items(invoice_id);

-- ============================================================================
-- 7. PAYMENTS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL,
  payment_code TEXT NOT NULL,
  client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  payment_date DATE NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'Bank Transfer' CHECK (payment_method IN (
    'UPI', 'Bank Transfer', 'Cash', 'Card', 'Other'
  )),
  reference_number TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  is_sample BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(agency_id, payment_code)
);

CREATE INDEX IF NOT EXISTS idx_payments_agency_id ON public.payments(agency_id);
CREATE INDEX IF NOT EXISTS idx_payments_client_id ON public.payments(client_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice_id ON public.payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_payments_project_id ON public.payments(project_id);
CREATE INDEX IF NOT EXISTS idx_payments_date ON public.payments(agency_id, payment_date);

-- ============================================================================
-- 8. EXPENSES
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL,
  expense_code TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Operations' CHECK (category IN (
    'Software subscriptions', 'Advertising', 'Equipment', 'Freelancers',
    'Marketing', 'Travel', 'Operations', 'Other'
  )),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  expense_date DATE NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'UPI' CHECK (payment_method IN (
    'UPI', 'Bank Transfer', 'Cash', 'Card', 'Other'
  )),
  vendor TEXT DEFAULT '',
  description TEXT DEFAULT '',
  receipt_url TEXT DEFAULT '',
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  is_recurring BOOLEAN NOT NULL DEFAULT false,
  recurring_interval TEXT CHECK (recurring_interval IS NULL OR recurring_interval IN ('Monthly', 'Quarterly', 'Yearly')),
  is_sample BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(agency_id, expense_code)
);

CREATE INDEX IF NOT EXISTS idx_expenses_agency_id ON public.expenses(agency_id);
CREATE INDEX IF NOT EXISTS idx_expenses_project_id ON public.expenses(project_id);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON public.expenses(agency_id, expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON public.expenses(agency_id, category);

-- ============================================================================
-- 9. ACTIVITY LOGS
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agency_id UUID NOT NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  action TEXT NOT NULL,
  title TEXT NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_agency_created ON public.activity_logs(agency_id, created_at DESC);

-- ============================================================================
-- ATOMIC TRANSACTION RPC: RECORD PAYMENT & RECALCULATE INVOICE + PROJECT
-- ============================================================================
CREATE OR REPLACE FUNCTION public.record_payment_tx(
  p_invoice_id UUID,
  p_amount NUMERIC,
  p_payment_date DATE,
  p_payment_method TEXT,
  p_reference_number TEXT DEFAULT '',
  p_notes TEXT DEFAULT ''
)
RETURNS public.payments
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_agency_id UUID := public.auth_agency_id();
  v_inv public.invoices%ROWTYPE;
  v_paid NUMERIC(14,2);
  v_balance NUMERIC(14,2);
  v_new_status TEXT;
  v_pay_count INTEGER;
  v_pay_code TEXT;
  v_payment public.payments%ROWTYPE;
  v_proj_paid NUMERIC(14,2);
BEGIN
  IF p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id AND agency_id = v_agency_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found';
  END IF;

  IF v_inv.status IN ('Draft', 'Cancelled') THEN
    RAISE EXCEPTION 'Cannot record payment on a % invoice', v_inv.status;
  END IF;

  IF p_amount > v_inv.balance_due + 0.01 THEN
    RAISE EXCEPTION 'Payment amount exceeds remaining balance of %', v_inv.balance_due;
  END IF;

  SELECT COUNT(*) + 1 INTO v_pay_count FROM public.payments WHERE agency_id = v_agency_id;
  v_pay_code := 'PAY-' || lpad(v_pay_count::text, 4, '0');

  INSERT INTO public.payments (
    agency_id, payment_code, client_id, invoice_id, project_id,
    amount, payment_date, payment_method, reference_number, notes
  ) VALUES (
    v_agency_id, v_pay_code, v_inv.client_id, v_inv.id, v_inv.project_id,
    round(p_amount, 2), p_payment_date, p_payment_method, COALESCE(p_reference_number, ''), COALESCE(p_notes, '')
  ) RETURNING * INTO v_payment;

  SELECT COALESCE(SUM(amount), 0) INTO v_paid
  FROM public.payments
  WHERE invoice_id = v_inv.id AND agency_id = v_agency_id;

  v_balance := GREATEST(0, round(v_inv.grand_total - v_paid, 2));
  IF v_balance <= 0.005 THEN
    v_balance := 0;
    v_new_status := 'Paid';
  ELSIF v_paid > 0 THEN
    v_new_status := 'Partially Paid';
  ELSIF v_inv.due_date < CURRENT_DATE THEN
    v_new_status := 'Overdue';
  ELSE
    v_new_status := 'Sent';
  END IF;

  UPDATE public.invoices
  SET amount_paid = v_paid,
      balance_due = v_balance,
      status = v_new_status,
      updated_at = now()
  WHERE id = v_inv.id;

  IF v_inv.project_id IS NOT NULL THEN
    SELECT COALESCE(SUM(p.amount), 0) INTO v_proj_paid
    FROM (
      SELECT DISTINCT pay.id, pay.amount
      FROM public.payments pay
      LEFT JOIN public.invoices inv ON inv.id = pay.invoice_id
      WHERE pay.agency_id = v_agency_id
        AND (pay.project_id = v_inv.project_id OR inv.project_id = v_inv.project_id)
    ) p;

    UPDATE public.projects
    SET amount_received = v_proj_paid, updated_at = now()
    WHERE id = v_inv.project_id;
  END IF;

  INSERT INTO public.activity_logs (agency_id, user_id, entity_type, entity_id, action, title, metadata_json)
  VALUES (
    v_agency_id, auth.uid(), 'payment', v_payment.id::text, 'recorded',
    'Recorded payment ' || v_pay_code || ' for ' || v_inv.invoice_number,
    jsonb_build_object('amount', p_amount, 'invoice_number', v_inv.invoice_number)
  );

  RETURN v_payment;
END;
$$;

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Profiles: users view own agency" ON public.profiles
  FOR ALL USING (agency_id = public.auth_agency_id() OR id = auth.uid());

CREATE POLICY "Settings: agency access" ON public.business_settings
  FOR ALL USING (agency_id = public.auth_agency_id())
  WITH CHECK (agency_id = public.auth_agency_id());

CREATE POLICY "Clients: agency access" ON public.clients
  FOR ALL USING (agency_id = public.auth_agency_id())
  WITH CHECK (agency_id = public.auth_agency_id());

CREATE POLICY "Projects: agency access" ON public.projects
  FOR ALL USING (agency_id = public.auth_agency_id())
  WITH CHECK (agency_id = public.auth_agency_id());

CREATE POLICY "Invoice sequences: agency access" ON public.invoice_sequences
  FOR ALL USING (agency_id = public.auth_agency_id())
  WITH CHECK (agency_id = public.auth_agency_id());

CREATE POLICY "Invoices: agency access" ON public.invoices
  FOR ALL USING (agency_id = public.auth_agency_id())
  WITH CHECK (agency_id = public.auth_agency_id());

CREATE POLICY "Invoice items: agency access" ON public.invoice_items
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.invoices inv
      WHERE inv.id = invoice_items.invoice_id
        AND inv.agency_id = public.auth_agency_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.invoices inv
      WHERE inv.id = invoice_items.invoice_id
        AND inv.agency_id = public.auth_agency_id()
    )
  );

CREATE POLICY "Payments: agency access" ON public.payments
  FOR ALL USING (agency_id = public.auth_agency_id())
  WITH CHECK (agency_id = public.auth_agency_id());

CREATE POLICY "Expenses: agency access" ON public.expenses
  FOR ALL USING (agency_id = public.auth_agency_id())
  WITH CHECK (agency_id = public.auth_agency_id());

CREATE POLICY "Activity logs: agency access" ON public.activity_logs
  FOR ALL USING (agency_id = public.auth_agency_id())
  WITH CHECK (agency_id = public.auth_agency_id());

-- ============================================================================
-- SUPABASE STORAGE BUCKET (Logos, Project Attachments, Receipts, Invoice PDFs)
-- ============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('adnexa-assets', 'adnexa-assets', false)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Agency assets upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'adnexa-assets'
    AND (storage.foldername(name))[1] = public.auth_agency_id()::text
  );

CREATE POLICY "Agency assets read" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'adnexa-assets'
    AND (storage.foldername(name))[1] = public.auth_agency_id()::text
  );

CREATE POLICY "Agency assets delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'adnexa-assets'
    AND (storage.foldername(name))[1] = public.auth_agency_id()::text
  );
