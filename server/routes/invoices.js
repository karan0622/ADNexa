import crypto from 'node:crypto';
import { db, withTransaction } from '../db.js';
import {
  allocateNextInvoiceNumber,
  computeInvoiceTotals,
  getFinancialYearLabel,
  isValidISODate,
  logActivity,
  peekNextInvoiceNumber,
  refreshOverdueInvoices,
  round2,
  todayISO,
} from '../financials.js';
import { paginateList } from '../pagination.js';

async function getBusinessSnapshot(agencyId) {
  const s = await db.prepare('SELECT * FROM business_settings WHERE agency_id = ?').get(agencyId);
  if (!s) return {};
  return {
    business_name: s.business_name,
    tagline: s.tagline,
    logo_url: s.logo_url,
    email: s.email,
    phone: s.phone,
    website: s.website,
    address: s.address,
    state: s.state,
    gst_registered: Boolean(s.gst_registered),
    gstin: s.gstin,
    bank_name: s.bank_name,
    bank_account_name: s.bank_account_name,
    bank_account_number: s.bank_account_number,
    bank_ifsc: s.bank_ifsc,
    upi_id: s.upi_id,
    currency: s.currency,
    currency_symbol: s.currency_symbol,
  };
}

function hydrateInvoice(row) {
  if (!row) return null;
  let business_snapshot = {};
  try {
    business_snapshot = JSON.parse(row.business_snapshot_json || '{}');
  } catch {
    business_snapshot = {};
  }
  return {
    ...row,
    tax_enabled: Boolean(row.tax_enabled),
    is_sample: Boolean(row.is_sample),
    subtotal: round2(row.subtotal),
    discount_value: round2(row.discount_value),
    discount_amount: round2(row.discount_amount),
    tax_rate: round2(row.tax_rate),
    cgst_amount: round2(row.cgst_amount),
    sgst_amount: round2(row.sgst_amount),
    igst_amount: round2(row.igst_amount),
    tax_amount: round2(row.tax_amount),
    grand_total: round2(row.grand_total),
    amount_paid: round2(row.amount_paid),
    balance_due: round2(row.balance_due),
    business_snapshot,
  };
}

export function registerInvoiceRoutes(app, requireAuth) {
  // Peek next sequential invoice number
  app.get('/api/invoices/next-number', requireAuth, async (req, res) => {
    const issueDate = String(req.query.issue_date || todayISO());
    const info = await peekNextInvoiceNumber(req.user.agency_id, issueDate);
    res.json(info);
  });

  // List invoices
  app.get('/api/invoices', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    await refreshOverdueInvoices(agencyId);

    const { status = '', client_id = '', project_id = '', search = '' } = req.query;

    const rows = await db
      .prepare(
        `SELECT i.*,
           p.name AS project_name,
           p.project_code,
           c.client_code
         FROM invoices i
         LEFT JOIN projects p ON p.id = i.project_id
         LEFT JOIN clients c ON c.id = i.client_id
         WHERE i.agency_id = ?
         ORDER BY i.issue_date DESC, i.created_at DESC`
      )
      .all(agencyId);

    const q = String(search || '').trim().toLowerCase();
    const invoices = rows
      .map(hydrateInvoice)
      .filter((inv) => {
        if (status && status !== 'All' && inv.status !== status) return false;
        if (client_id && inv.client_id !== client_id) return false;
        if (project_id && inv.project_id !== project_id) return false;
        if (!q) return true;
        return (
          inv.invoice_number.toLowerCase().includes(q) ||
          inv.client_name_snapshot.toLowerCase().includes(q) ||
          (inv.client_company_snapshot || '').toLowerCase().includes(q) ||
          (inv.project_name || '').toLowerCase().includes(q)
        );
      });

    const finalized = invoices.filter((i) => i.status !== 'Draft' && i.status !== 'Cancelled');
    const summary = {
      total_billed: round2(finalized.reduce((s, i) => s + i.grand_total, 0)),
      total_collected: round2(finalized.reduce((s, i) => s + i.amount_paid, 0)),
      total_outstanding: round2(finalized.reduce((s, i) => s + i.balance_due, 0)),
    };
    const { items: pageInvoices, pagination } = paginateList(invoices, req.query, { defaultLimit: 25 });
    res.json({ invoices: pageInvoices, summary, pagination });
  });

  // Get single invoice with line items & payments
  app.get('/api/invoices/:id', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    await refreshOverdueInvoices(agencyId);

    const row = await db
      .prepare(
        `SELECT i.*, p.name AS project_name, p.project_code, c.client_code
         FROM invoices i
         LEFT JOIN projects p ON p.id = i.project_id
         LEFT JOIN clients c ON c.id = i.client_id
         WHERE i.id = ? AND i.agency_id = ?`
      )
      .get(req.params.id, agencyId);

    if (!row) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    const items = await db
      .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order ASC')
      .all(row.id);

    const payments = await db
      .prepare('SELECT * FROM payments WHERE invoice_id = ? AND agency_id = ? ORDER BY payment_date DESC, created_at DESC')
      .all(row.id, agencyId);

    res.json({
      invoice: {
        ...hydrateInvoice(row),
        items,
        payments,
      },
    });
  });

  // Create invoice (Draft OR Finalize immediately as Sent — NEVER auto-Paid!)
  app.post('/api/invoices', requireAuth, async (req, res) => {
    try {
      const agencyId = req.user.agency_id;
      const body = req.body || {};
      const {
        client_id,
        project_id = null,
        issue_date = todayISO(),
        due_date = '',
        items = [],
        discount_type = 'flat',
        discount_value = 0,
        tax_enabled = false,
        tax_rate = 0,
        tax_mode = 'AUTO',
        payment_terms = '',
        notes = '',
        finalize = false,
      } = body;

      if (!client_id) {
        return res.status(400).json({ error: 'Please select a client.' });
      }
      if (issue_date && !isValidISODate(String(issue_date))) {
        return res.status(400).json({ error: 'Invoice date must be in YYYY-MM-DD format.' });
      }
      if (due_date && !isValidISODate(String(due_date))) {
        return res.status(400).json({ error: 'Due date must be in YYYY-MM-DD format.' });
      }
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Add at least one line item to the invoice.' });
      }
      const validItems = items.filter((i) => String(i.description || '').trim().length > 0);
      if (validItems.length === 0) {
        return res.status(400).json({ error: 'Line item descriptions cannot be empty.' });
      }

      const client = await db
        .prepare('SELECT * FROM clients WHERE id = ? AND agency_id = ?')
        .get(client_id, agencyId);
      if (!client) {
        return res.status(404).json({ error: 'Selected client not found.' });
      }

      if (project_id) {
        const proj = await db
          .prepare('SELECT id FROM projects WHERE id = ? AND agency_id = ?')
          .get(project_id, agencyId);
        if (!proj) {
          return res.status(404).json({ error: 'Selected project not found.' });
        }
      }

      const settings = await db
        .prepare('SELECT * FROM business_settings WHERE agency_id = ?')
        .get(agencyId);

      // GST disabled across studio OS (no GST registration)
      const totals = computeInvoiceTotals({
        items: validItems,
        discountType: discount_type,
        discountValue: discount_value,
        taxEnabled: false,
        taxRate: 0,
        taxMode: 'NONE',
        businessState: settings?.state || '',
        clientState: body.client_state_override ?? client.state ?? '',
      });

      const resolvedIssue = issue_date || todayISO();
      const resolvedDue =
        due_date ||
        (() => {
          const d = new Date(`${resolvedIssue}T00:00:00Z`);
          d.setUTCDate(d.getUTCDate() + 14);
          return d.toISOString().slice(0, 10);
        })();

      const created = await withTransaction(async () => {
        const id = crypto.randomUUID();
        const businessSnap = await getBusinessSnapshot(agencyId);

        let invoiceNumber;
        let fyLabel;
        let seqNum = null;
        let status = 'Draft';
        let finalizedAt = null;

        if (finalize) {
          const allocated = await allocateNextInvoiceNumber(agencyId, resolvedIssue);
          invoiceNumber = allocated.invoiceNumber;
          fyLabel = allocated.fyLabel;
          seqNum = allocated.sequenceNumber;
          status = resolvedDue < todayISO() ? 'Overdue' : 'Sent';
          finalizedAt = new Date().toISOString();
        } else {
          fyLabel = getFinancialYearLabel(resolvedIssue, settings?.fy_start_month || 4);
          invoiceNumber = `DRAFT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        }

        await db.prepare(
          `INSERT INTO invoices (
             id, agency_id, invoice_number, fy_label, sequence_number,
             issue_date, due_date, client_id, project_id,
             client_name_snapshot, client_company_snapshot, client_email_snapshot,
             client_phone_snapshot, client_address_snapshot, client_state_snapshot,
             client_gstin_snapshot, business_snapshot_json,
             subtotal, discount_type, discount_value, discount_amount,
             tax_enabled, tax_mode, tax_rate, cgst_amount, sgst_amount, igst_amount, tax_amount,
             grand_total, amount_paid, balance_due, status, payment_terms, notes, finalized_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
        ).run(
          id,
          agencyId,
          invoiceNumber,
          fyLabel,
          seqNum,
          resolvedIssue,
          resolvedDue,
          client.id,
          project_id || null,
          client.full_name,
          client.company_name || '',
          client.email || '',
          client.phone || '',
          body.client_address_override ?? client.billing_address ?? '',
          body.client_state_override ?? client.state ?? '',
          body.client_gstin_override ?? client.gstin ?? '',
          JSON.stringify(businessSnap),
          totals.subtotal,
          totals.discount_type,
          totals.discount_value,
          totals.discount_amount,
          totals.tax_enabled,
          totals.tax_mode,
          totals.tax_rate,
          totals.cgst_amount,
          totals.sgst_amount,
          totals.igst_amount,
          totals.tax_amount,
          totals.grand_total,
          totals.grand_total, // balance_due = grand_total (NEVER auto-paid on creation!)
          status,
          payment_terms || settings?.payment_terms || '',
          String(notes || '').trim(),
          finalizedAt
        );

        const insertItem = db.prepare(
          `INSERT INTO invoice_items (id, invoice_id, description, quantity, unit_price, line_total, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        );
        for (const item of totals.items) {
          await insertItem.run(
            crypto.randomUUID(),
            id,
            item.description,
            item.quantity,
            item.unit_price,
            item.line_total,
            item.sort_order
          );
        }

        await logActivity(
          agencyId,
          req.user.id,
          'invoice',
          id,
          finalize ? 'issued' : 'drafted',
          finalize ? `Issued invoice ${invoiceNumber} for ${client.company_name || client.full_name}` : `Saved draft invoice for ${client.company_name || client.full_name}`,
          { invoice_id: id, client_id: client.id, project_id, grand_total: totals.grand_total }
        );

        return id;
      });

      const row = await db
        .prepare(
          `SELECT i.*, p.name AS project_name, p.project_code, c.client_code
           FROM invoices i
           LEFT JOIN projects p ON p.id = i.project_id
           LEFT JOIN clients c ON c.id = i.client_id
           WHERE i.id = ?`
        )
        .get(created);
      const savedItems = await db
        .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order ASC')
        .all(created);

      res.status(201).json({ invoice: { ...hydrateInvoice(row), items: savedItems, payments: [] } });
    } catch (err) {
      console.error('Create invoice error:', err);
      res.status(500).json({ error: err.message || 'Failed to create invoice.' });
    }
  });

  // Update DRAFT invoice only (finalized invoices are locked to protect sequential numbers & financial history)
  app.put('/api/invoices/:id', requireAuth, async (req, res) => {
    try {
      const agencyId = req.user.agency_id;
      const existing = await db
        .prepare('SELECT * FROM invoices WHERE id = ? AND agency_id = ?')
        .get(req.params.id, agencyId);

      if (!existing) {
        return res.status(404).json({ error: 'Invoice not found' });
      }
      if (existing.status !== 'Draft') {
        return res.status(409).json({
          error: 'Finalized invoices cannot be edited directly. Their number and line items are locked for accounting integrity.',
        });
      }

      const body = req.body || {};
      const clientId = body.client_id || existing.client_id;
      const client = await db
        .prepare('SELECT * FROM clients WHERE id = ? AND agency_id = ?')
        .get(clientId, agencyId);
      if (!client) {
        return res.status(404).json({ error: 'Client not found' });
      }

      const items = Array.isArray(body.items)
        ? body.items.filter((i) => String(i.description || '').trim().length > 0)
        : await db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order ASC').all(existing.id);

      if (items.length === 0) {
        return res.status(400).json({ error: 'Invoice must have at least one line item.' });
      }

      const settings = await db
        .prepare('SELECT * FROM business_settings WHERE agency_id = ?')
        .get(agencyId);

      const totals = computeInvoiceTotals({
        items,
        discountType: body.discount_type ?? existing.discount_type,
        discountValue: body.discount_value ?? existing.discount_value,
        taxEnabled: false,
        taxRate: 0,
        taxMode: 'NONE',
        businessState: settings?.state || '',
        clientState: body.client_state_override ?? client.state ?? '',
      });

      const resolvedIssue = body.issue_date ?? existing.issue_date;
      const resolvedDue = body.due_date ?? existing.due_date;
      const shouldFinalize = Boolean(body.finalize);

      await withTransaction(async () => {
        let invoiceNumber = existing.invoice_number;
        let fyLabel = existing.fy_label;
        let seqNum = existing.sequence_number;
        let status = 'Draft';
        let finalizedAt = null;

        if (shouldFinalize) {
          const allocated = await allocateNextInvoiceNumber(agencyId, resolvedIssue);
          invoiceNumber = allocated.invoiceNumber;
          fyLabel = allocated.fyLabel;
          seqNum = allocated.sequenceNumber;
          status = resolvedDue < todayISO() ? 'Overdue' : 'Sent';
          finalizedAt = new Date().toISOString();
        }

        const businessSnap = await getBusinessSnapshot(agencyId);

        await db.prepare(
          `UPDATE invoices SET
             invoice_number = ?, fy_label = ?, sequence_number = ?,
             issue_date = ?, due_date = ?, client_id = ?, project_id = ?,
             client_name_snapshot = ?, client_company_snapshot = ?, client_email_snapshot = ?,
             client_phone_snapshot = ?, client_address_snapshot = ?, client_state_snapshot = ?,
             client_gstin_snapshot = ?, business_snapshot_json = ?,
             subtotal = ?, discount_type = ?, discount_value = ?, discount_amount = ?,
             tax_enabled = ?, tax_mode = ?, tax_rate = ?, cgst_amount = ?, sgst_amount = ?, igst_amount = ?, tax_amount = ?,
             grand_total = ?, balance_due = ?, status = ?, payment_terms = ?, notes = ?,
             finalized_at = ?, updated_at = adnexa_now()
           WHERE id = ? AND agency_id = ?`
        ).run(
          invoiceNumber,
          fyLabel,
          seqNum,
          resolvedIssue,
          resolvedDue,
          client.id,
          body.project_id !== undefined ? body.project_id || null : existing.project_id,
          client.full_name,
          client.company_name || '',
          client.email || '',
          client.phone || '',
          body.client_address_override ?? client.billing_address ?? '',
          body.client_state_override ?? client.state ?? '',
          body.client_gstin_override ?? client.gstin ?? '',
          JSON.stringify(businessSnap),
          totals.subtotal,
          totals.discount_type,
          totals.discount_value,
          totals.discount_amount,
          totals.tax_enabled,
          totals.tax_mode,
          totals.tax_rate,
          totals.cgst_amount,
          totals.sgst_amount,
          totals.igst_amount,
          totals.tax_amount,
          totals.grand_total,
          totals.grand_total,
          status,
          body.payment_terms ?? existing.payment_terms,
          String(body.notes ?? existing.notes).trim(),
          finalizedAt,
          existing.id,
          agencyId
        );

        await db.prepare('DELETE FROM invoice_items WHERE invoice_id = ?').run(existing.id);
        const insertItem = db.prepare(
          `INSERT INTO invoice_items (id, invoice_id, description, quantity, unit_price, line_total, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        );
        for (const item of totals.items) {
          await insertItem.run(
            crypto.randomUUID(),
            existing.id,
            item.description,
            item.quantity,
            item.unit_price,
            item.line_total,
            item.sort_order
          );
        }

        await logActivity(
          agencyId,
          req.user.id,
          'invoice',
          existing.id,
          shouldFinalize ? 'issued' : 'updated',
          shouldFinalize ? `Finalized invoice ${invoiceNumber}` : `Updated draft invoice`,
          { invoice_id: existing.id, client_id: client.id }
        );
      });

      const updated = await db
        .prepare(
          `SELECT i.*, p.name AS project_name, p.project_code, c.client_code
           FROM invoices i
           LEFT JOIN projects p ON p.id = i.project_id
           LEFT JOIN clients c ON c.id = i.client_id
           WHERE i.id = ?`
        )
        .get(existing.id);
      const savedItems = await db
        .prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order ASC')
        .all(existing.id);

      res.json({ invoice: { ...hydrateInvoice(updated), items: savedItems } });
    } catch (err) {
      console.error('Update invoice error:', err);
      res.status(500).json({ error: err.message || 'Failed to update invoice.' });
    }
  });

  // Finalize a Draft invoice (locks sequential invoice number and snapshots client/business info)
  app.post('/api/invoices/:id/finalize', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const existing = await db
      .prepare('SELECT * FROM invoices WHERE id = ? AND agency_id = ?')
      .get(req.params.id, agencyId);
    if (!existing) return res.status(404).json({ error: 'Invoice not found' });
    if (existing.status !== 'Draft') {
      return res.status(409).json({ error: 'Invoice is already finalized.' });
    }

    const updated = await withTransaction(async () => {
      const allocated = await allocateNextInvoiceNumber(agencyId, existing.issue_date);
      const client = await db.prepare('SELECT * FROM clients WHERE id = ?').get(existing.client_id);
      const businessSnap = await getBusinessSnapshot(agencyId);
      const nextStatus = existing.due_date < todayISO() ? 'Overdue' : 'Sent';

      await db.prepare(
        `UPDATE invoices SET
           invoice_number = ?, fy_label = ?, sequence_number = ?,
           status = ?, finalized_at = adnexa_now(),
           client_name_snapshot = COALESCE(NULLIF(client_name_snapshot, ''), ?),
           business_snapshot_json = ?,
           updated_at = adnexa_now()
         WHERE id = ? AND agency_id = ?`
      ).run(
        allocated.invoiceNumber,
        allocated.fyLabel,
        allocated.sequenceNumber,
        nextStatus,
        client?.full_name || '',
        JSON.stringify(businessSnap),
        existing.id,
        agencyId
      );

      await logActivity(
        agencyId,
        req.user.id,
        'invoice',
        existing.id,
        'issued',
        `Finalized & issued invoice ${allocated.invoiceNumber}`,
        { invoice_id: existing.id, client_id: existing.client_id, project_id: existing.project_id }
      );

      return await db.prepare('SELECT * FROM invoices WHERE id = ?').get(existing.id);
    });

    res.json({ invoice: hydrateInvoice(updated) });
  });

  // Cancel an invoice (preserves locked invoice number forever so it is NEVER reused!)
  app.post('/api/invoices/:id/cancel', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const existing = await db
      .prepare('SELECT * FROM invoices WHERE id = ? AND agency_id = ?')
      .get(req.params.id, agencyId);
    if (!existing) return res.status(404).json({ error: 'Invoice not found' });
    if (existing.status === 'Cancelled') {
      return res.status(409).json({ error: 'Invoice is already cancelled.' });
    }
    if (Number(existing.amount_paid) > 0) {
      return res.status(409).json({
        error: 'Cannot cancel an invoice that already has recorded payments. Remove or refund payments first.',
      });
    }

    await db.prepare(
      `UPDATE invoices SET status = 'Cancelled', balance_due = 0, updated_at = adnexa_now()
       WHERE id = ? AND agency_id = ?`
    ).run(existing.id, agencyId);

    await logActivity(
      agencyId,
      req.user.id,
      'invoice',
      existing.id,
      'cancelled',
      `Cancelled invoice ${existing.invoice_number}`,
      { invoice_id: existing.id, client_id: existing.client_id }
    );

    const updated = await db.prepare('SELECT * FROM invoices WHERE id = ?').get(existing.id);
    res.json({ invoice: hydrateInvoice(updated) });
  });

  // Delete invoice: ONLY Draft invoices can be deleted (finalized numbers are locked & never reused)
  app.delete('/api/invoices/:id', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const existing = await db
      .prepare('SELECT * FROM invoices WHERE id = ? AND agency_id = ?')
      .get(req.params.id, agencyId);
    if (!existing) return res.status(404).json({ error: 'Invoice not found' });
    if (existing.status !== 'Draft') {
      return res.status(409).json({
        error: 'Finalized invoices cannot be deleted to preserve sequential numbering and audit history. Use Cancel instead.',
      });
    }

    await db.prepare('DELETE FROM invoices WHERE id = ? AND agency_id = ?').run(existing.id, agencyId);
    await logActivity(agencyId, req.user.id, 'invoice', existing.id, 'deleted', `Deleted draft invoice ${existing.invoice_number}`);
    res.json({ ok: true });
  });
}
