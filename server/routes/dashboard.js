import { db } from '../db.js';
import { refreshOverdueInvoices, resolveDateFilter, round2, todayISO } from '../financials.js';

function inRange(dateStr, startDate, endDate) {
  if (!startDate && !endDate) return true;
  if (!dateStr) return false;
  const d = String(dateStr).slice(0, 10);
  if (startDate && d < startDate) return false;
  if (endDate && d > endDate) return false;
  return true;
}

export function registerDashboardRoutes(app, requireAuth) {
  app.get('/api/dashboard', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    await refreshOverdueInvoices(agencyId);

    const { range = 'all_time', start_date = '', end_date = '' } = req.query;
    const { startDate, endDate } = resolveDateFilter(String(range), String(start_date), String(end_date));

    const clients = await db.prepare('SELECT * FROM clients WHERE agency_id = ? ORDER BY created_at DESC').all(agencyId);
    const projects = await db
      .prepare(
        `SELECT p.*, c.full_name AS client_name, c.company_name AS client_company
         FROM projects p
         JOIN clients c ON c.id = p.client_id
         WHERE p.agency_id = ?
         ORDER BY p.created_at DESC`
      )
      .all(agencyId);
    const invoices = await db
      .prepare(
        `SELECT i.*, p.name AS project_name
         FROM invoices i
         LEFT JOIN projects p ON p.id = i.project_id
         WHERE i.agency_id = ?
         ORDER BY i.issue_date DESC, i.created_at DESC`
      )
      .all(agencyId);
    const payments = await db
      .prepare(
        `SELECT pay.*, c.full_name AS client_name, c.company_name AS client_company,
                i.invoice_number, p.name AS project_name
         FROM payments pay
         JOIN clients c ON c.id = pay.client_id
         JOIN invoices i ON i.id = pay.invoice_id
         LEFT JOIN projects p ON p.id = COALESCE(pay.project_id, i.project_id)
         WHERE pay.agency_id = ?
         ORDER BY pay.payment_date DESC, pay.created_at DESC`
      )
      .all(agencyId);
    const expenses = await db
      .prepare('SELECT * FROM expenses WHERE agency_id = ? ORDER BY expense_date DESC')
      .all(agencyId);
    const activities = await db
      .prepare('SELECT * FROM activity_logs WHERE agency_id = ? ORDER BY created_at DESC LIMIT 15')
      .all(agencyId);

    // Filtered collections
    const filteredPayments = payments.filter((p) => inRange(p.payment_date, startDate, endDate));
    const filteredExpenses = expenses.filter((e) => inRange(e.expense_date, startDate, endDate));
    const filteredFinalizedInvoices = invoices.filter(
      (i) => i.status !== 'Draft' && i.status !== 'Cancelled' && inRange(i.issue_date, startDate, endDate)
    );
    const filteredProjects = projects.filter((p) =>
      inRange(p.start_date || p.created_at.slice(0, 10), startDate, endDate)
    );
    const filteredClients = clients.filter((c) => inRange(c.created_at.slice(0, 10), startDate, endDate));

    // Current month vs previous month (calendar months) for Revenue This Month & Growth %
    const now = new Date();
    const thisMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonthPrefix = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;

    const revenueThisMonth = round2(
      payments.filter((p) => p.payment_date.startsWith(thisMonthPrefix)).reduce((s, p) => s + Number(p.amount), 0)
    );
    const revenuePrevMonth = round2(
      payments.filter((p) => p.payment_date.startsWith(prevMonthPrefix)).reduce((s, p) => s + Number(p.amount), 0)
    );
    const billingThisMonth = round2(
      invoices
        .filter((i) => i.status !== 'Draft' && i.status !== 'Cancelled' && i.issue_date.startsWith(thisMonthPrefix))
        .reduce((s, i) => s + Number(i.grand_total), 0)
    );

    let revenueGrowthPct = 0;
    if (revenuePrevMonth > 0) {
      revenueGrowthPct = round2(((revenueThisMonth - revenuePrevMonth) / revenuePrevMonth) * 100);
    } else if (revenueThisMonth > 0) {
      revenueGrowthPct = 100;
    }

    // Core accounting formulas (period-filtered)
    const totalCollectedRevenue = round2(filteredPayments.reduce((s, p) => s + Number(p.amount), 0));
    const totalBilled = round2(filteredFinalizedInvoices.reduce((s, i) => s + Number(i.grand_total), 0));
    const outstandingPayments = round2(filteredFinalizedInvoices.reduce((s, i) => s + Number(i.balance_due), 0));
    const totalExpenses = round2(filteredExpenses.reduce((s, e) => s + Number(e.amount), 0));
    const netCashProfit = round2(totalCollectedRevenue - totalExpenses);

    const pendingInvoicesList = filteredFinalizedInvoices.filter((i) =>
      ['Sent', 'Partially Paid', 'Overdue'].includes(i.status) && Number(i.balance_due) > 0
    );

    const activeStatuses = ['Confirmed', 'In Progress', 'Under Review'];
    const totalProjects = filteredProjects.length;
    const completedProjects = filteredProjects.filter((p) => p.status === 'Completed').length;
    const activeProjects = filteredProjects.filter((p) => activeStatuses.includes(p.status)).length;
    const totalClients = range === 'all_time' ? clients.length : filteredClients.length;

    // Pre-index payments, invoices, expenses by YYYY-MM and YYYY in O(N)
    const payByYM = new Map();
    const invByYM = new Map();
    const expByYM = new Map();
    const payByYear = new Map();
    const invByYear = new Map();
    const expByYear = new Map();

    for (const p of filteredPayments) {
      const ym = String(p.payment_date || '').slice(0, 7);
      payByYM.set(ym, (payByYM.get(ym) || 0) + Number(p.amount));
    }
    for (const inv of filteredFinalizedInvoices) {
      const ym = String(inv.issue_date || '').slice(0, 7);
      invByYM.set(ym, (invByYM.get(ym) || 0) + Number(inv.grand_total));
    }
    for (const e of filteredExpenses) {
      const ym = String(e.expense_date || '').slice(0, 7);
      expByYM.set(ym, (expByYM.get(ym) || 0) + Number(e.amount));
    }
    for (const p of payments) {
      const yr = String(p.payment_date || '').slice(0, 4);
      payByYear.set(yr, (payByYear.get(yr) || 0) + Number(p.amount));
    }
    for (const inv of invoices) {
      if (inv.status !== 'Draft' && inv.status !== 'Cancelled') {
        const yr = String(inv.issue_date || '').slice(0, 4);
        invByYear.set(yr, (invByYear.get(yr) || 0) + Number(inv.grand_total));
      }
    }
    for (const e of expenses) {
      const yr = String(e.expense_date || '').slice(0, 4);
      expByYear.set(yr, (expByYear.get(yr) || 0) + Number(e.amount));
    }

    // Monthly series (last 12 months)
    const monthBuckets = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('en-IN', { month: 'short', year: '2-digit' });
      const collected = round2(payByYM.get(ym) || 0);
      const billed = round2(invByYM.get(ym) || 0);
      const exp = round2(expByYM.get(ym) || 0);
      monthBuckets.push({
        month: ym,
        label,
        collected,
        billed,
        expenses: exp,
        net_profit: round2(collected - exp),
      });
    }

    // Yearly series (last 4 calendar years for Overview Yearly view)
    const yearlyBuckets = [];
    const currentYear = now.getFullYear();
    for (let y = currentYear - 3; y <= currentYear; y++) {
      const yStr = String(y);
      const collected = round2(payByYear.get(yStr) || 0);
      const billed = round2(invByYear.get(yStr) || 0);
      const exp = round2(expByYear.get(yStr) || 0);
      yearlyBuckets.push({
        month: yStr,
        label: yStr,
        collected,
        billed,
        expenses: exp,
        net_profit: round2(collected - exp),
      });
    }

    // Latest 5 Active Projects (prioritizing In Progress / Under Review / Confirmed)
    const activeProjectsList = projects
      .filter((p) => activeStatuses.includes(p.status))
      .slice(0, 5)
      .map((p) => ({
        id: p.id,
        project_code: p.project_code,
        name: p.name,
        client_name: p.client_company || p.client_name,
        deadline: p.deadline,
        progress: p.progress,
        status: p.status,
        category: p.category,
      }));

    // Project completion statistics by status
    const statusOrder = ['Lead', 'Proposal Sent', 'Confirmed', 'In Progress', 'Under Review', 'Completed', 'On Hold', 'Cancelled'];
    const projectStatusStats = statusOrder.map((st) => ({
      status: st,
      count: filteredProjects.filter((p) => p.status === st).length,
    }));

    // Upcoming project deadlines (next 30 days or overdue non-completed)
    const today = todayISO();
    const upcomingDeadlines = projects
      .filter((p) => p.deadline && !['Completed', 'Cancelled'].includes(p.status))
      .sort((a, b) => a.deadline.localeCompare(b.deadline))
      .slice(0, 6)
      .map((p) => {
        const diffDays = Math.ceil((new Date(`${p.deadline}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000);
        return {
          id: p.id,
          project_code: p.project_code,
          name: p.name,
          client_name: p.client_company || p.client_name,
          deadline: p.deadline,
          status: p.status,
          priority: p.priority,
          progress: p.progress,
          days_remaining: diffDays,
        };
      });

    // Business Insights Engine
    const insights = [];
    if (revenueThisMonth > revenuePrevMonth && revenuePrevMonth > 0) {
      insights.push({
        type: 'positive',
        title: 'Revenue momentum up',
        detail: `Collected revenue is up ${revenueGrowthPct}% vs last month (₹${revenueThisMonth.toLocaleString('en-IN')} vs ₹${revenuePrevMonth.toLocaleString('en-IN')}).`,
      });
    } else if (revenuePrevMonth > 0 && revenueThisMonth < revenuePrevMonth) {
      insights.push({
        type: 'warning',
        title: 'Revenue pacing below last month',
        detail: `Collected revenue this month (₹${revenueThisMonth.toLocaleString('en-IN')}) is ${Math.abs(revenueGrowthPct)}% below last month.`,
      });
    }

    const overdueInvoices = invoices.filter((i) => i.status === 'Overdue' || (['Sent', 'Partially Paid'].includes(i.status) && i.due_date < today && Number(i.balance_due) > 0));
    if (overdueInvoices.length > 0) {
      const overdueSum = round2(overdueInvoices.reduce((s, i) => s + Number(i.balance_due), 0));
      insights.push({
        type: 'danger',
        title: `${overdueInvoices.length} overdue invoice${overdueInvoices.length > 1 ? 's' : ''}`,
        detail: `₹${overdueSum.toLocaleString('en-IN')} is past due across ${overdueInvoices.length} invoice(s). Follow up to accelerate cash flow.`,
      });
    }

    // Top service category by collected revenue (O(N) via Map)
    const projectCategoryMap = new Map(projects.map((pr) => [pr.id, pr.category]));
    const categoryRev = {};
    for (const pay of payments) {
      const cat = projectCategoryMap.get(pay.project_id) || 'General Services';
      categoryRev[cat] = round2((categoryRev[cat] || 0) + Number(pay.amount));
    }
    const topCategory = Object.entries(categoryRev).sort((a, b) => b[1] - a[1])[0];
    if (topCategory && topCategory[1] > 0) {
      insights.push({
        type: 'info',
        title: `Top earning service: ${topCategory[0]}`,
        detail: `Generated ₹${topCategory[1].toLocaleString('en-IN')} in collected revenue.`,
      });
    }

    // Highest expense month
    const expByMonth = {};
    for (const e of expenses) {
      const ym = e.expense_date.slice(0, 7);
      expByMonth[ym] = round2((expByMonth[ym] || 0) + Number(e.amount));
    }
    const peakExpMonth = Object.entries(expByMonth).sort((a, b) => b[1] - a[1])[0];
    if (peakExpMonth && peakExpMonth[1] > 0) {
      insights.push({
        type: 'neutral',
        title: `Peak expense month: ${peakExpMonth[0]}`,
        detail: `Recorded ₹${peakExpMonth[1].toLocaleString('en-IN')} in expenses during ${peakExpMonth[0]}.`,
      });
    }

    const urgentDeadlines = upcomingDeadlines.filter((d) => d.days_remaining <= 7);
    if (urgentDeadlines.length > 0) {
      insights.push({
        type: 'warning',
        title: `${urgentDeadlines.length} project deadline${urgentDeadlines.length > 1 ? 's' : ''} within 7 days`,
        detail: `Next due: "${urgentDeadlines[0].name}" (${urgentDeadlines[0].days_remaining < 0 ? `${Math.abs(urgentDeadlines[0].days_remaining)}d overdue` : `in ${urgentDeadlines[0].days_remaining}d`}).`,
      });
    }

    res.json({
      filter: { range, startDate, endDate },
      kpis: {
        total_revenue: totalCollectedRevenue,
        total_billed: totalBilled,
        revenue_this_month: revenueThisMonth,
        billing_this_month: billingThisMonth,
        revenue_prev_month: revenuePrevMonth,
        revenue_growth_pct: revenueGrowthPct,
        outstanding_payments: outstandingPayments,
        total_projects: totalProjects,
        completed_projects: completedProjects,
        active_projects: activeProjects,
        total_clients: totalClients,
        total_expenses: totalExpenses,
        net_profit: netCashProfit,
        pending_invoices_count: pendingInvoicesList.length,
        pending_invoices_amount: round2(pendingInvoicesList.reduce((s, i) => s + Number(i.balance_due), 0)),
      },
      charts: {
        monthly: monthBuckets,
        yearly: yearlyBuckets,
        project_status: projectStatusStats,
      },
      active_projects_list: activeProjectsList,
      recent_transactions: filteredPayments.slice(0, 6),
      recent_invoices: invoices.filter((i) => inRange(i.issue_date, startDate, endDate)).slice(0, 6),
      recent_clients: clients.slice(0, 6),
      upcoming_deadlines: upcomingDeadlines,
      pending_payments: pendingInvoicesList.slice(0, 8),
      activities,
      insights,
    });
  });

  // Notifications endpoint (overdue invoices, due soon, upcoming deadlines)
  app.get('/api/notifications', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    await refreshOverdueInvoices(agencyId);
    const today = todayISO();
    const soon = todayISO(7);

    const overdueInvoices = await db
      .prepare(
        `SELECT id, invoice_number, client_name_snapshot, client_company_snapshot, balance_due, due_date
         FROM invoices
         WHERE agency_id = ? AND status IN ('Overdue','Sent','Partially Paid') AND balance_due > 0 AND due_date < ?
         ORDER BY due_date ASC`
      )
      .all(agencyId, today);

    const dueSoonInvoices = await db
      .prepare(
        `SELECT id, invoice_number, client_name_snapshot, client_company_snapshot, balance_due, due_date
         FROM invoices
         WHERE agency_id = ? AND status IN ('Sent','Partially Paid') AND balance_due > 0 AND due_date >= ? AND due_date <= ?
         ORDER BY due_date ASC`
      )
      .all(agencyId, today, soon);

    const dueProjects = await db
      .prepare(
        `SELECT id, project_code, name, deadline, status
         FROM projects
         WHERE agency_id = ? AND status NOT IN ('Completed','Cancelled') AND deadline <> '' AND deadline <= ?
         ORDER BY deadline ASC`
      )
      .all(agencyId, soon);

    const notifications = [
      ...overdueInvoices.map((i) => ({
        id: `inv-ov-${i.id}`,
        severity: 'danger',
        category: 'Overdue Invoice',
        title: `${i.invoice_number} is overdue`,
        subtitle: `${i.client_company_snapshot || i.client_name_snapshot} owes ₹${round2(i.balance_due).toLocaleString('en-IN')} (due ${i.due_date})`,
        link: `/invoices/${i.id}`,
      })),
      ...dueSoonInvoices.map((i) => ({
        id: `inv-due-${i.id}`,
        severity: 'warning',
        category: 'Payment Due Soon',
        title: `${i.invoice_number} due ${i.due_date}`,
        subtitle: `₹${round2(i.balance_due).toLocaleString('en-IN')} remaining from ${i.client_company_snapshot || i.client_name_snapshot}`,
        link: `/invoices/${i.id}`,
      })),
      ...dueProjects.map((p) => ({
        id: `prj-due-${p.id}`,
        severity: p.deadline < today ? 'danger' : 'info',
        category: 'Project Deadline',
        title: `${p.name} (${p.project_code})`,
        subtitle: p.deadline < today ? `Deadline passed on ${p.deadline}` : `Deadline approaching on ${p.deadline}`,
        link: `/projects/${p.id}`,
      })),
    ];

    res.json({ notifications });
  });

  // Global search across Clients, Projects, Invoices, Payments, Expenses
  app.get('/api/search', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const q = String(req.query.q || '').trim();
    if (!q) {
      return res.json({ clients: [], projects: [], invoices: [], payments: [], expenses: [] });
    }
    const like = `%${q}%`;

    const clients = await db
      .prepare(
        `SELECT id, client_code, full_name, company_name, email FROM clients
         WHERE agency_id = ? AND (full_name ILIKE ? OR company_name ILIKE ? OR email ILIKE ? OR client_code ILIKE ?)
         LIMIT 5`
      )
      .all(agencyId, like, like, like, like);

    const projects = await db
      .prepare(
        `SELECT id, project_code, name, status, category FROM projects
         WHERE agency_id = ? AND (name ILIKE ? OR project_code ILIKE ? OR category ILIKE ?)
         LIMIT 5`
      )
      .all(agencyId, like, like, like);

    const invoices = await db
      .prepare(
        `SELECT id, invoice_number, client_name_snapshot, client_company_snapshot, grand_total, status FROM invoices
         WHERE agency_id = ? AND (invoice_number ILIKE ? OR client_name_snapshot ILIKE ? OR client_company_snapshot ILIKE ?)
         LIMIT 5`
      )
      .all(agencyId, like, like, like);

    const payments = await db
      .prepare(
        `SELECT id, payment_code, amount, payment_date, payment_method, reference_number FROM payments
         WHERE agency_id = ? AND (payment_code ILIKE ? OR reference_number ILIKE ?)
         LIMIT 5`
      )
      .all(agencyId, like, like);

    const expenses = await db
      .prepare(
        `SELECT id, expense_code, title, category, amount, expense_date FROM expenses
         WHERE agency_id = ? AND (title ILIKE ? OR vendor ILIKE ? OR expense_code ILIKE ?)
         LIMIT 5`
      )
      .all(agencyId, like, like, like);

    res.json({ clients, projects, invoices, payments, expenses });
  });

  // Full activity history endpoint for "View All Activity"
  app.get('/api/activity', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    const limit = Math.min(200, Math.max(10, parseInt(String(req.query.limit || '60'), 10) || 60));
    const activities = await db
      .prepare('SELECT * FROM activity_logs WHERE agency_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(agencyId, limit);
    res.json({ activities });
  });
}
