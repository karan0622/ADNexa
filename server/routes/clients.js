import crypto from 'node:crypto';
import { db, withTransaction } from '../db.js';
import { generateNextCode, logActivity, refreshOverdueInvoices, round2 } from '../financials.js';
import { paginateList } from '../pagination.js';

export function registerClientRoutes(app, requireAuth) {
  // List all clients with calculated financial aggregates (LTV, billed, paid, outstanding, projects count)
  app.get('/api/clients', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    await refreshOverdueInvoices(agencyId);

    const { search = '', type = '' } = req.query;

    const rows = await db
      .prepare(
        `WITH proj_agg AS (
           SELECT
             client_id,
             COUNT(*) AS total_projects,
             SUM(CASE WHEN status IN ('Confirmed','In Progress','Under Review') THEN 1 ELSE 0 END) AS active_projects,
             SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed_projects
           FROM projects
           WHERE agency_id = ?
           GROUP BY client_id
         ),
         inv_agg AS (
           SELECT
             client_id,
             COALESCE(SUM(grand_total), 0) AS total_billed,
             COALESCE(SUM(balance_due), 0) AS outstanding_balance
           FROM invoices
           WHERE agency_id = ? AND status NOT IN ('Draft','Cancelled')
           GROUP BY client_id
         ),
         pay_agg AS (
           SELECT
             client_id,
             COALESCE(SUM(amount), 0) AS total_paid
           FROM payments
           WHERE agency_id = ?
           GROUP BY client_id
         )
         SELECT c.*,
           COALESCE(pa.total_projects, 0) AS total_projects,
           COALESCE(pa.active_projects, 0) AS active_projects,
           COALESCE(pa.completed_projects, 0) AS completed_projects,
           COALESCE(ia.total_billed, 0) AS total_billed,
           COALESCE(pya.total_paid, 0) AS total_paid,
           COALESCE(ia.outstanding_balance, 0) AS outstanding_balance
         FROM clients c
         LEFT JOIN proj_agg pa ON pa.client_id = c.id
         LEFT JOIN inv_agg ia ON ia.client_id = c.id
         LEFT JOIN pay_agg pya ON pya.client_id = c.id
         WHERE c.agency_id = ?
         ORDER BY c.created_at DESC`
      )
      .all(agencyId, agencyId, agencyId, agencyId);

    const q = String(search || '').trim().toLowerCase();
    const filtered = rows
      .filter((c) => {
        if (type && type !== 'All' && c.client_type !== type) return false;
        if (!q) return true;
        return (
          c.full_name.toLowerCase().includes(q) ||
          c.company_name.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.client_code.toLowerCase().includes(q)
        );
      })
      .map((c) => ({
        ...c,
        is_sample: Boolean(c.is_sample),
        total_billed: round2(c.total_billed),
        total_paid: round2(c.total_paid),
        outstanding_balance: round2(c.outstanding_balance),
      }));

    const totalLtv = round2(filtered.reduce((s, c) => s + c.total_paid, 0));
    const totalOutstanding = round2(filtered.reduce((s, c) => s + c.outstanding_balance, 0));
    const { items: pageClients, pagination } = paginateList(filtered, req.query, { defaultLimit: 25 });
    res.json({
      clients: pageClients,
      summary: { total_clients: filtered.length, total_ltv: totalLtv, total_outstanding: totalOutstanding },
      pagination,
    });
  });

  // Get single client with full history (projects, invoices, payments, activity)
  app.get('/api/clients/:id', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    await refreshOverdueInvoices(agencyId);

    const client = await db
      .prepare('SELECT * FROM clients WHERE id = ? AND agency_id = ?')
      .get(req.params.id, agencyId);

    if (!client) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const projects = await db
      .prepare(
        `SELECT p.*,
           (SELECT COALESCE(SUM(e.amount), 0) FROM expenses e WHERE e.project_id = p.id AND e.agency_id = p.agency_id) AS total_expenses
         FROM projects p
         WHERE p.client_id = ? AND p.agency_id = ?
         ORDER BY p.created_at DESC`
      )
      .all(client.id, agencyId);

    const invoices = await db
      .prepare(
        `SELECT i.*, p.name AS project_name
         FROM invoices i
         LEFT JOIN projects p ON p.id = i.project_id
         WHERE i.client_id = ? AND i.agency_id = ?
         ORDER BY i.issue_date DESC, i.created_at DESC`
      )
      .all(client.id, agencyId);

    const payments = await db
      .prepare(
        `SELECT pay.*, i.invoice_number, p.name AS project_name
         FROM payments pay
         LEFT JOIN invoices i ON i.id = pay.invoice_id
         LEFT JOIN projects p ON p.id = pay.project_id
         WHERE pay.client_id = ? AND pay.agency_id = ?
         ORDER BY pay.payment_date DESC, pay.created_at DESC`
      )
      .all(client.id, agencyId);

    const finalizedInvoices = invoices.filter((i) => i.status !== 'Draft' && i.status !== 'Cancelled');
    const totalBilled = round2(finalizedInvoices.reduce((s, i) => s + Number(i.grand_total), 0));
    const totalPaid = round2(payments.reduce((s, p) => s + Number(p.amount), 0));
    const outstandingBalance = round2(finalizedInvoices.reduce((s, i) => s + Number(i.balance_due), 0));

    const activity = await db
      .prepare(
        `SELECT * FROM activity_logs
         WHERE agency_id = ?
           AND (
             (entity_type = 'client' AND entity_id = ?)
             OR metadata_json ILIKE ?
           )
         ORDER BY created_at DESC
         LIMIT 30`
      )
      .all(agencyId, client.id, `%${client.id}%`);

    res.json({
      client: {
        ...client,
        is_sample: Boolean(client.is_sample),
      },
      summary: {
        total_projects: projects.length,
        active_projects: projects.filter((p) => ['Confirmed', 'In Progress', 'Under Review'].includes(p.status)).length,
        completed_projects: projects.filter((p) => p.status === 'Completed').length,
        total_billed: totalBilled,
        total_paid: totalPaid,
        outstanding_balance: outstandingBalance,
        lifetime_value: totalPaid,
      },
      projects,
      invoices,
      payments,
      activity,
    });
  });

  // Create client with duplicate prevention
  app.post('/api/clients', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const {
      full_name,
      company_name = '',
      email = '',
      phone = '',
      website = '',
      instagram = '',
      billing_address = '',
      state = '',
      gstin = '',
      client_type = 'Brand',
      notes = '',
      force = false,
    } = req.body || {};

    const cleanName = String(full_name || '').trim();
    const cleanCompany = String(company_name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(phone || '').trim();

    if (!cleanName) {
      return res.status(400).json({ error: 'Client full name is required.' });
    }

    // Duplicate prevention checks
    if (cleanEmail) {
      const dupEmail = await db
        .prepare('SELECT id, full_name, company_name FROM clients WHERE agency_id = ? AND lower(email) = ?')
        .get(agencyId, cleanEmail);
      if (dupEmail) {
        return res.status(409).json({
          error: `A client with email "${cleanEmail}" already exists (${dupEmail.company_name || dupEmail.full_name}).`,
          duplicateId: dupEmail.id,
        });
      }
    }

    if (!force && cleanPhone) {
      const digits = cleanPhone.replace(/\D/g, '');
      if (digits.length >= 7) {
        const allClients = await db
          .prepare("SELECT id, full_name, company_name, phone FROM clients WHERE agency_id = ? AND phone <> ''")
          .all(agencyId);
        const dupPhone = allClients.find((c) => c.phone.replace(/\D/g, '') === digits);
        if (dupPhone) {
          return res.status(409).json({
            error: `A client with phone "${cleanPhone}" already exists (${dupPhone.company_name || dupPhone.full_name}).`,
            duplicateId: dupPhone.id,
          });
        }
      }
    }

    if (!force && cleanCompany) {
      const dupNameCompany = await db
        .prepare(
          'SELECT id, full_name, company_name FROM clients WHERE agency_id = ? AND lower(full_name) = ? AND lower(company_name) = ?'
        )
        .get(agencyId, cleanName.toLowerCase(), cleanCompany.toLowerCase());
      if (dupNameCompany) {
        return res.status(409).json({
          error: `Client "${cleanName}" at "${cleanCompany}" already exists.`,
          duplicateId: dupNameCompany.id,
        });
      }
    }

    const id = crypto.randomUUID();
    await withTransaction(async () => {
    const clientCode = await generateNextCode('clients', 'client_code', 'CL', agencyId, 3);

    await db.prepare(
      `INSERT INTO clients (
         id, agency_id, client_code, full_name, company_name, email, phone,
         website, instagram, billing_address, state, gstin, client_type, notes
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      agencyId,
      clientCode,
      cleanName,
      cleanCompany,
      cleanEmail,
      cleanPhone,
      String(website || '').trim(),
      String(instagram || '').trim(),
      String(billing_address || '').trim(),
      String(state || '').trim(),
      String(gstin || '').trim().toUpperCase(),
      client_type || 'Brand',
      String(notes || '').trim()
    );

    await logActivity(agencyId, req.user.id, 'client', id, 'created', `Added client ${cleanCompany || cleanName}`, {
      client_id: id,
      client_code: clientCode,
    });
    });

    const created = await db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
    res.status(201).json({ client: { ...created, is_sample: Boolean(created.is_sample) } });
  });

  // Update client (does NOT mutate historical finalized invoice snapshots!)
  app.put('/api/clients/:id', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const existing = await db
      .prepare('SELECT * FROM clients WHERE id = ? AND agency_id = ?')
      .get(req.params.id, agencyId);

    if (!existing) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const body = req.body || {};
    const fullName = String(body.full_name ?? existing.full_name).trim();
    const cleanEmail = String(body.email ?? existing.email).trim().toLowerCase();

    if (!fullName) {
      return res.status(400).json({ error: 'Client full name is required.' });
    }

    if (cleanEmail) {
      const dup = await db
        .prepare('SELECT id FROM clients WHERE agency_id = ? AND lower(email) = ? AND id <> ?')
        .get(agencyId, cleanEmail, existing.id);
      if (dup) {
        return res.status(409).json({ error: `Another client already uses email "${cleanEmail}".` });
      }
    }

    await db.prepare(
      `UPDATE clients SET
         full_name = ?, company_name = ?, email = ?, phone = ?, website = ?,
         instagram = ?, billing_address = ?, state = ?, gstin = ?, client_type = ?,
         notes = ?, updated_at = adnexa_now()
       WHERE id = ? AND agency_id = ?`
    ).run(
      fullName,
      String(body.company_name ?? existing.company_name).trim(),
      cleanEmail,
      String(body.phone ?? existing.phone).trim(),
      String(body.website ?? existing.website).trim(),
      String(body.instagram ?? existing.instagram).trim(),
      String(body.billing_address ?? existing.billing_address).trim(),
      String(body.state ?? existing.state).trim(),
      String(body.gstin ?? existing.gstin).trim().toUpperCase(),
      body.client_type ?? existing.client_type,
      String(body.notes ?? existing.notes).trim(),
      existing.id,
      agencyId
    );

    await logActivity(agencyId, req.user.id, 'client', existing.id, 'updated', `Updated client ${fullName}`, {
      client_id: existing.id,
    });

    const updated = await db.prepare('SELECT * FROM clients WHERE id = ?').get(existing.id);
    res.json({ client: { ...updated, is_sample: Boolean(updated.is_sample) } });
  });

  // Delete client (blocks deletion if client has linked projects/invoices/payments)
  app.delete('/api/clients/:id', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const existing = await db
      .prepare('SELECT * FROM clients WHERE id = ? AND agency_id = ?')
      .get(req.params.id, agencyId);

    if (!existing) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const invCount = (await db
      .prepare('SELECT COUNT(*) AS cnt FROM invoices WHERE client_id = ? AND agency_id = ?')
      .get(existing.id, agencyId))?.cnt;
    const projCount = (await db
      .prepare('SELECT COUNT(*) AS cnt FROM projects WHERE client_id = ? AND agency_id = ?')
      .get(existing.id, agencyId))?.cnt;

    if (invCount > 0 || projCount > 0) {
      return res.status(409).json({
        error: `Cannot delete client with ${projCount} project(s) and ${invCount} invoice(s). Delete or reassign associated records first to preserve financial history.`,
      });
    }

    await db.prepare('DELETE FROM clients WHERE id = ? AND agency_id = ?').run(existing.id, agencyId);
    await logActivity(agencyId, req.user.id, 'client', existing.id, 'deleted', `Deleted client ${existing.company_name || existing.full_name}`);
    res.json({ ok: true });
  });
}
