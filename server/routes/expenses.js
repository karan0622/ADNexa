import crypto from 'node:crypto';
import { db, withTransaction } from '../db.js';
import { generateNextCode, isValidISODate, logActivity, round2, todayISO } from '../financials.js';
import { paginateList } from '../pagination.js';

export function registerExpenseRoutes(app, requireAuth) {
  app.get('/api/expenses', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const { search = '', category = '', method = '', project_id = '', start_date = '', end_date = '', recurring = '' } = req.query;

    const rows = await db
      .prepare(
        `SELECT e.*, p.name AS project_name, p.project_code
         FROM expenses e
         LEFT JOIN projects p ON p.id = e.project_id
         WHERE e.agency_id = ?
         ORDER BY e.expense_date DESC, e.created_at DESC`
      )
      .all(agencyId);

    const q = String(search || '').trim().toLowerCase();
    const expenses = rows
      .filter((e) => {
        if (category && category !== 'All' && e.category !== category) return false;
        if (method && method !== 'All' && e.payment_method !== method) return false;
        if (project_id && e.project_id !== project_id) return false;
        if (recurring === 'true' && !e.is_recurring) return false;
        if (start_date && e.expense_date < start_date) return false;
        if (end_date && e.expense_date > end_date) return false;
        if (!q) return true;
        return (
          e.title.toLowerCase().includes(q) ||
          e.expense_code.toLowerCase().includes(q) ||
          (e.vendor || '').toLowerCase().includes(q) ||
          (e.category || '').toLowerCase().includes(q) ||
          (e.project_name || '').toLowerCase().includes(q)
        );
      })
      .map((e) => ({
        ...e,
        is_recurring: Boolean(e.is_recurring),
        is_sample: Boolean(e.is_sample),
        amount: round2(e.amount),
      }));

    const totalExpenses = round2(expenses.reduce((s, e) => s + e.amount, 0));
    const recurringMonthlyEst = round2(
      expenses
        .filter((e) => e.is_recurring)
        .reduce((s, e) => {
          if (e.recurring_interval === 'Yearly') return s + e.amount / 12;
          if (e.recurring_interval === 'Quarterly') return s + e.amount / 3;
          return s + e.amount;
        }, 0)
    );

    // Category summary
    const byCategoryMap = {};
    for (const e of expenses) {
      byCategoryMap[e.category] = round2((byCategoryMap[e.category] || 0) + e.amount);
    }
    const by_category = Object.entries(byCategoryMap)
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount);

    const { items: pageExpenses, pagination } = paginateList(expenses, req.query, { defaultLimit: 25 });
    res.json({
      expenses: pageExpenses,
      summary: {
        total_expenses: totalExpenses,
        recurring_monthly_estimate: recurringMonthlyEst,
        count: expenses.length,
        by_category,
      },
      pagination,
    });
  });

  app.post('/api/expenses', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const {
      title,
      category = 'Operations',
      amount,
      expense_date = todayISO(),
      payment_method = 'UPI',
      vendor = '',
      description = '',
      receipt_url = '',
      project_id = null,
      is_recurring = false,
      recurring_interval = '',
    } = req.body || {};

    const cleanTitle = String(title || '').trim();
    const rawAmt = Number(amount);
    const numAmount = round2(rawAmt);

    if (!cleanTitle) {
      return res.status(400).json({ error: 'Expense title is required.' });
    }
    if (!Number.isFinite(rawAmt) || numAmount <= 0 || numAmount > 1e10) {
      return res.status(400).json({ error: 'Expense amount must be a valid positive number.' });
    }
    if (expense_date && !isValidISODate(String(expense_date))) {
      return res.status(400).json({ error: 'Expense date must be in YYYY-MM-DD format.' });
    }

    const id = crypto.randomUUID();
    await withTransaction(async () => {
    const expenseCode = await generateNextCode('expenses', 'expense_code', 'EXP', agencyId, 4);

    await db.prepare(
      `INSERT INTO expenses (
         id, agency_id, expense_code, title, category, amount, expense_date,
         payment_method, vendor, description, receipt_url, project_id,
         is_recurring, recurring_interval
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      agencyId,
      expenseCode,
      cleanTitle,
      category,
      numAmount,
      expense_date || todayISO(),
      payment_method || 'UPI',
      String(vendor || '').trim(),
      String(description || '').trim(),
      String(receipt_url || '').trim(),
      project_id || null,
      is_recurring ? 1 : 0,
      is_recurring ? recurring_interval || 'Monthly' : ''
    );

    await logActivity(
      agencyId,
      req.user.id,
      'expense',
      id,
      'created',
      `Added expense "${cleanTitle}" (₹${numAmount.toLocaleString('en-IN')})`,
      { expense_id: id, project_id, category, amount: numAmount }
    );
    });

    const created = await db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
    res.status(201).json({
      expense: { ...created, is_recurring: Boolean(created.is_recurring), amount: round2(created.amount) },
    });
  });

  app.put('/api/expenses/:id', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const existing = await db
      .prepare('SELECT * FROM expenses WHERE id = ? AND agency_id = ?')
      .get(req.params.id, agencyId);
    if (!existing) {
      return res.status(404).json({ error: 'Expense not found' });
    }

    const body = req.body || {};
    const title = String(body.title ?? existing.title).trim();
    const amount = round2(body.amount ?? existing.amount);
    if (!title || amount <= 0) {
      return res.status(400).json({ error: 'Valid expense title and amount > 0 are required.' });
    }

    const isRec = body.is_recurring !== undefined ? (body.is_recurring ? 1 : 0) : existing.is_recurring;

    await db.prepare(
      `UPDATE expenses SET
         title = ?, category = ?, amount = ?, expense_date = ?, payment_method = ?,
         vendor = ?, description = ?, receipt_url = ?, project_id = ?,
         is_recurring = ?, recurring_interval = ?, updated_at = adnexa_now()
       WHERE id = ? AND agency_id = ?`
    ).run(
      title,
      body.category ?? existing.category,
      amount,
      body.expense_date ?? existing.expense_date,
      body.payment_method ?? existing.payment_method,
      String(body.vendor ?? existing.vendor).trim(),
      String(body.description ?? existing.description).trim(),
      String(body.receipt_url ?? existing.receipt_url).trim(),
      body.project_id !== undefined ? body.project_id || null : existing.project_id,
      isRec,
      isRec ? body.recurring_interval || existing.recurring_interval || 'Monthly' : '',
      existing.id,
      agencyId
    );

    const updated = await db.prepare('SELECT * FROM expenses WHERE id = ?').get(existing.id);
    res.json({
      expense: { ...updated, is_recurring: Boolean(updated.is_recurring), amount: round2(updated.amount) },
    });
  });

  app.delete('/api/expenses/:id', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const existing = await db
      .prepare('SELECT * FROM expenses WHERE id = ? AND agency_id = ?')
      .get(req.params.id, agencyId);
    if (!existing) {
      return res.status(404).json({ error: 'Expense not found' });
    }
    await db.prepare('DELETE FROM expenses WHERE id = ? AND agency_id = ?').run(existing.id, agencyId);
    await logActivity(agencyId, req.user.id, 'expense', existing.id, 'deleted', `Deleted expense "${existing.title}"`);
    res.json({ ok: true });
  });
}
