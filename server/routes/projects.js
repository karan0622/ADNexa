import crypto from 'node:crypto';
import { db, withTransaction } from '../db.js';
import { generateNextCode, logActivity, recalculateProjectReceived, round2, todayISO } from '../financials.js';
import { paginateList } from '../pagination.js';

export function registerProjectRoutes(app, requireAuth) {
  // List all projects with client info and financial breakdown
  app.get('/api/projects', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const { search = '', status = '', category = '', priority = '', client_id = '' } = req.query;

    const rows = await db
      .prepare(
        `WITH inv_agg AS (
           SELECT
             project_id,
             COALESCE(SUM(CASE WHEN status NOT IN ('Draft','Cancelled') THEN grand_total ELSE 0 END), 0) AS total_billed,
             COUNT(*) AS invoice_count
           FROM invoices
           WHERE agency_id = ? AND project_id IS NOT NULL
           GROUP BY project_id
         ),
         exp_agg AS (
           SELECT
             project_id,
             COALESCE(SUM(amount), 0) AS total_expenses
           FROM expenses
           WHERE agency_id = ? AND project_id IS NOT NULL
           GROUP BY project_id
         )
         SELECT p.*,
           c.full_name AS client_name,
           c.company_name AS client_company,
           c.client_code,
           COALESCE(ia.total_billed, 0) AS total_billed,
           COALESCE(ia.invoice_count, 0) AS invoice_count,
           COALESCE(ea.total_expenses, 0) AS total_expenses
         FROM projects p
         JOIN clients c ON c.id = p.client_id
         LEFT JOIN inv_agg ia ON ia.project_id = p.id
         LEFT JOIN exp_agg ea ON ea.project_id = p.id
         WHERE p.agency_id = ?
         ORDER BY p.created_at DESC`
      )
      .all(agencyId, agencyId, agencyId);

    const q = String(search || '').trim().toLowerCase();
    const filtered = rows
      .filter((p) => {
        if (status && status !== 'All' && p.status !== status) return false;
        if (category && category !== 'All' && p.category !== category) return false;
        if (priority && priority !== 'All' && p.priority !== priority) return false;
        if (client_id && p.client_id !== client_id) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.project_code.toLowerCase().includes(q) ||
          p.client_name.toLowerCase().includes(q) ||
          p.client_company.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      })
      .map((p) => {
        let attachments = [];
        try {
          attachments = JSON.parse(p.attachments_json || '[]');
        } catch {
          attachments = [];
        }
        const budget = round2(p.budget);
        const received = round2(p.amount_received);
        const remaining = round2(Math.max(0, budget - received));
        const expenses = round2(p.total_expenses);
        return {
          ...p,
          is_sample: Boolean(p.is_sample),
          budget,
          amount_received: received,
          remaining_amount: remaining,
          total_billed: round2(p.total_billed),
          total_expenses: expenses,
          net_profit: round2(received - expenses),
          attachments,
        };
      });

    const totalBudget = round2(filtered.reduce((s, p) => s + p.budget, 0));
    const totalReceived = round2(filtered.reduce((s, p) => s + p.amount_received, 0));
    const { items: pageProjects, pagination } = paginateList(filtered, req.query, { defaultLimit: 25 });
    res.json({
      projects: pageProjects,
      summary: { total_projects: filtered.length, total_budget: totalBudget, total_received: totalReceived },
      pagination,
    });
  });

  // Get single project detail with full financial & activity history
  app.get('/api/projects/:id', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const project = await db
      .prepare(
        `SELECT p.*, c.full_name AS client_name, c.company_name AS client_company,
                c.email AS client_email, c.phone AS client_phone, c.client_code
         FROM projects p
         JOIN clients c ON c.id = p.client_id
         WHERE p.id = ? AND p.agency_id = ?`
      )
      .get(req.params.id, agencyId);

    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    // Ensure amount_received is strictly in sync
    const received = await recalculateProjectReceived(agencyId, project.id);

    const invoices = await db
      .prepare(
        `SELECT * FROM invoices
         WHERE project_id = ? AND agency_id = ?
         ORDER BY issue_date DESC, created_at DESC`
      )
      .all(project.id, agencyId);

    const payments = await db
      .prepare(
        `SELECT DISTINCT pay.*, i.invoice_number
         FROM payments pay
         LEFT JOIN invoices i ON i.id = pay.invoice_id
         WHERE pay.agency_id = ? AND (pay.project_id = ? OR i.project_id = ?)
         ORDER BY pay.payment_date DESC, pay.created_at DESC`
      )
      .all(agencyId, project.id, project.id);

    const expenses = await db
      .prepare(
        `SELECT * FROM expenses
         WHERE project_id = ? AND agency_id = ?
         ORDER BY expense_date DESC, created_at DESC`
      )
      .all(project.id, agencyId);

    const activity = await db
      .prepare(
        `SELECT * FROM activity_logs
         WHERE agency_id = ?
           AND (
             (entity_type = 'project' AND entity_id = ?)
             OR metadata_json ILIKE ?
           )
         ORDER BY created_at DESC
         LIMIT 30`
      )
      .all(agencyId, project.id, `%${project.id}%`);

    let attachments = [];
    try {
      attachments = JSON.parse(project.attachments_json || '[]');
    } catch {
      attachments = [];
    }

    const totalBilled = round2(
      invoices
        .filter((i) => i.status !== 'Draft' && i.status !== 'Cancelled')
        .reduce((s, i) => s + Number(i.grand_total), 0)
    );
    const totalExpenses = round2(expenses.reduce((s, e) => s + Number(e.amount), 0));
    const budget = round2(project.budget);
    const remaining = round2(Math.max(0, budget - received));

    res.json({
      project: {
        ...project,
        is_sample: Boolean(project.is_sample),
        budget,
        amount_received: received,
        remaining_amount: remaining,
        total_billed: totalBilled,
        total_expenses: totalExpenses,
        net_profit: round2(received - totalExpenses),
        profit_margin: received > 0 ? round2(((received - totalExpenses) / received) * 100) : 0,
        attachments,
      },
      invoices,
      payments,
      expenses,
      activity,
    });
  });

  // Create project
  app.post('/api/projects', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const {
      name,
      client_id,
      category = 'Product Advertisement',
      description = '',
      budget = 0,
      start_date = '',
      deadline = '',
      completion_date = '',
      status = 'Lead',
      priority = 'Medium',
      assigned_to = '',
      progress = 0,
      notes = '',
      attachments = [],
    } = req.body || {};

    const cleanName = String(name || '').trim();
    if (!cleanName) {
      return res.status(400).json({ error: 'Project name is required.' });
    }
    if (!client_id) {
      return res.status(400).json({ error: 'Please select a client for this project.' });
    }

    const client = await db
      .prepare('SELECT id, full_name, company_name FROM clients WHERE id = ? AND agency_id = ?')
      .get(client_id, agencyId);
    if (!client) {
      return res.status(404).json({ error: 'Selected client not found.' });
    }

    const id = crypto.randomUUID();
    const numBudget = Math.max(0, round2(budget));
    const numProgress = status === 'Completed' ? 100 : Math.max(0, Math.min(100, parseInt(progress || 0, 10) || 0));
    const resolvedCompletion = status === 'Completed' ? completion_date || todayISO() : completion_date || '';

    await withTransaction(async () => {
    const projectCode = await generateNextCode('projects', 'project_code', 'PRJ', agencyId, 3);
    await db.prepare(
      `INSERT INTO projects (
         id, agency_id, project_code, name, client_id, category, description,
         budget, amount_received, start_date, deadline, completion_date,
         status, priority, assigned_to, progress, notes, attachments_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      agencyId,
      projectCode,
      cleanName,
      client_id,
      category,
      String(description || '').trim(),
      numBudget,
      start_date || '',
      deadline || '',
      resolvedCompletion,
      status,
      priority,
      String(assigned_to || '').trim(),
      numProgress,
      String(notes || '').trim(),
      JSON.stringify(Array.isArray(attachments) ? attachments : [])
    );

    await logActivity(agencyId, req.user.id, 'project', id, 'created', `Created project "${cleanName}" (${projectCode})`, {
      project_id: id,
      client_id,
    });
    });

    const created = await db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    res.status(201).json({
      project: {
        ...created,
        remaining_amount: round2(created.budget - created.amount_received),
        attachments: JSON.parse(created.attachments_json || '[]'),
      },
    });
  });

  // Update project
  app.put('/api/projects/:id', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const existing = await db
      .prepare('SELECT * FROM projects WHERE id = ? AND agency_id = ?')
      .get(req.params.id, agencyId);
    if (!existing) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const body = req.body || {};
    const nextStatus = body.status ?? existing.status;
    let nextProgress =
      body.progress !== undefined ? Math.max(0, Math.min(100, parseInt(body.progress, 10) || 0)) : existing.progress;
    let nextCompletion = body.completion_date ?? existing.completion_date;

    if (nextStatus === 'Completed') {
      nextProgress = 100;
      if (!nextCompletion) nextCompletion = todayISO();
    } else if (body.status && body.status !== 'Completed' && existing.status === 'Completed' && !body.completion_date) {
      nextCompletion = '';
    }

    const nextBudget = body.budget !== undefined ? Math.max(0, round2(body.budget)) : existing.budget;
    const attachmentsJson =
      body.attachments !== undefined
        ? JSON.stringify(Array.isArray(body.attachments) ? body.attachments : [])
        : existing.attachments_json;

    await db.prepare(
      `UPDATE projects SET
         name = ?, client_id = ?, category = ?, description = ?, budget = ?,
         start_date = ?, deadline = ?, completion_date = ?, status = ?,
         priority = ?, assigned_to = ?, progress = ?, notes = ?, attachments_json = ?,
         updated_at = adnexa_now()
       WHERE id = ? AND agency_id = ?`
    ).run(
      String(body.name ?? existing.name).trim(),
      body.client_id ?? existing.client_id,
      body.category ?? existing.category,
      String(body.description ?? existing.description).trim(),
      nextBudget,
      body.start_date ?? existing.start_date,
      body.deadline ?? existing.deadline,
      nextCompletion,
      nextStatus,
      body.priority ?? existing.priority,
      String(body.assigned_to ?? existing.assigned_to).trim(),
      nextProgress,
      String(body.notes ?? existing.notes).trim(),
      attachmentsJson,
      existing.id,
      agencyId
    );

    await logActivity(agencyId, req.user.id, 'project', existing.id, 'updated', `Updated project "${body.name ?? existing.name}" (${nextStatus})`, {
      project_id: existing.id,
      client_id: body.client_id ?? existing.client_id,
    });

    const updated = await db.prepare('SELECT * FROM projects WHERE id = ?').get(existing.id);
    res.json({
      project: {
        ...updated,
        remaining_amount: round2(Math.max(0, updated.budget - updated.amount_received)),
        attachments: JSON.parse(updated.attachments_json || '[]'),
      },
    });
  });

  // Delete project
  app.delete('/api/projects/:id', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const existing = await db
      .prepare('SELECT * FROM projects WHERE id = ? AND agency_id = ?')
      .get(req.params.id, agencyId);
    if (!existing) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const invCount = (await db
      .prepare('SELECT COUNT(*) AS cnt FROM invoices WHERE project_id = ? AND agency_id = ?')
      .get(existing.id, agencyId))?.cnt;

    if (invCount > 0) {
      return res.status(409).json({
        error: `This project has ${invCount} linked invoice(s). Unlink or cancel drafts before deleting to protect invoice history.`,
      });
    }

    await db.prepare('DELETE FROM projects WHERE id = ? AND agency_id = ?').run(existing.id, agencyId);
    await logActivity(agencyId, req.user.id, 'project', existing.id, 'deleted', `Deleted project "${existing.name}"`);
    res.json({ ok: true });
  });
}
