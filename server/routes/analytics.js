import { db } from '../db.js';
import {
  getFinancialYearBounds,
  getFinancialYearLabel,
  refreshOverdueInvoices,
  round2,
  todayISO,
} from '../financials.js';

export function registerAnalyticsRoutes(app, requireAuth) {
  app.get('/api/analytics', requireAuth, async (req, res) => {
    const agencyId = req.user.agency_id;
    await refreshOverdueInvoices(agencyId);

    const settings = await db.prepare('SELECT fy_start_month FROM business_settings WHERE agency_id = ?').get(agencyId);
    const fyStartMonth = settings?.fy_start_month || 4;
    const currentFY = getFinancialYearLabel(todayISO(), fyStartMonth);
    const fyParam = String(req.query.fy || currentFY);

    const allPayments = await db
      .prepare(
        `SELECT pay.*, c.full_name AS client_name, c.company_name AS client_company,
                p.name AS project_name, p.category AS project_category
         FROM payments pay
         JOIN clients c ON c.id = pay.client_id
         LEFT JOIN invoices i ON i.id = pay.invoice_id
         LEFT JOIN projects p ON p.id = COALESCE(pay.project_id, i.project_id)
         WHERE pay.agency_id = ?`
      )
      .all(agencyId);

    const allInvoices = await db
      .prepare(
        `SELECT i.*, p.category AS project_category, p.name AS project_name
         FROM invoices i
         LEFT JOIN projects p ON p.id = i.project_id
         WHERE i.agency_id = ?`
      )
      .all(agencyId);

    const allExpenses = await db.prepare('SELECT * FROM expenses WHERE agency_id = ?').all(agencyId);
    const allProjects = await db
      .prepare(
        `SELECT p.*, c.full_name AS client_name, c.company_name AS client_company
         FROM projects p
         JOIN clients c ON c.id = p.client_id
         WHERE p.agency_id = ?`
      )
      .all(agencyId);

    // Collect available FY options from existing data + current & previous FY
    const fySet = new Set([currentFY]);
    const prevStart = parseInt(currentFY.split('-')[0], 10) - 1;
    fySet.add(`${prevStart}-${String((prevStart + 1) % 100).padStart(2, '0')}`);
    for (const p of allPayments) fySet.add(getFinancialYearLabel(p.payment_date, fyStartMonth));
    for (const i of allInvoices) fySet.add(getFinancialYearLabel(i.issue_date, fyStartMonth));
    for (const e of allExpenses) fySet.add(getFinancialYearLabel(e.expense_date, fyStartMonth));
    const available_fys = Array.from(fySet).sort().reverse();

    const isAllTime = fyParam === 'all';
    const bounds = isAllTime ? null : getFinancialYearBounds(fyParam, fyStartMonth);

    const inFY = (dateStr) => {
      if (isAllTime) return true;
      if (!dateStr) return false;
      const d = String(dateStr).slice(0, 10);
      return d >= bounds.startDate && d <= bounds.endDate;
    };

    const payments = allPayments.filter((p) => inFY(p.payment_date));
    const invoices = allInvoices.filter((i) => inFY(i.issue_date));
    const finalizedInvoices = invoices.filter((i) => i.status !== 'Draft' && i.status !== 'Cancelled');
    const expenses = allExpenses.filter((e) => inFY(e.expense_date));
    const projects = allProjects.filter((p) => inFY(p.start_date || p.created_at.slice(0, 10)));

    // Pre-index payments, invoices, expenses by YYYY-MM and project_id for O(N) aggregation
    const payByYM = new Map();
    const invByYM = new Map();
    const expByYM = new Map();
    const payByProject = new Map();
    const expByProject = new Map();

    for (const p of payments) {
      const ym = String(p.payment_date || '').slice(0, 7);
      const amt = Number(p.amount);
      payByYM.set(ym, (payByYM.get(ym) || 0) + amt);
      if (p.project_id) payByProject.set(p.project_id, (payByProject.get(p.project_id) || 0) + amt);
    }
    for (const i of finalizedInvoices) {
      const ym = String(i.issue_date || '').slice(0, 7);
      invByYM.set(ym, (invByYM.get(ym) || 0) + Number(i.grand_total));
    }
    for (const e of expenses) {
      const ym = String(e.expense_date || '').slice(0, 7);
      const amt = Number(e.amount);
      expByYM.set(ym, (expByYM.get(ym) || 0) + amt);
      if (e.project_id) expByProject.set(e.project_id, (expByProject.get(e.project_id) || 0) + amt);
    }

    // 12-month Indian Financial Year array (April -> March)
    const months = [];
    const baseStartYear = isAllTime
      ? parseInt(currentFY.split('-')[0], 10)
      : bounds.startYear;

    for (let offset = 0; offset < 12; offset++) {
      const mIndex = (fyStartMonth - 1 + offset) % 12;
      const year = baseStartYear + Math.floor((fyStartMonth - 1 + offset) / 12);
      const ym = `${year}-${String(mIndex + 1).padStart(2, '0')}`;
      const label = new Date(year, mIndex, 1).toLocaleString('en-IN', { month: 'short', year: '2-digit' });

      const collected = round2(payByYM.get(ym) || 0);
      const billed = round2(invByYM.get(ym) || 0);
      const exp = round2(expByYM.get(ym) || 0);
      months.push({
        ym,
        label,
        collected,
        billed,
        expenses: exp,
        net_profit: round2(collected - exp),
      });
    }

    // Compute growth between consecutive active months (latest non-zero vs prior)
    const totalCollected = round2(payments.reduce((s, p) => s + Number(p.amount), 0));
    const totalBilled = round2(finalizedInvoices.reduce((s, i) => s + Number(i.grand_total), 0));
    const totalExpenses = round2(expenses.reduce((s, e) => s + Number(e.amount), 0));
    const netProfit = round2(totalCollected - totalExpenses);
    const outstandingReceivables = round2(finalizedInvoices.reduce((s, i) => s + Number(i.balance_due), 0));
    const collectionRate = totalBilled > 0 ? round2((totalCollected / totalBilled) * 100) : 0;

    // Best performing month
    const bestMonth = [...months].sort((a, b) => b.collected - a.collected)[0];

    // Revenue & profitability by client
    const projectClientMap = {};
    for (const pr of allProjects) {
      projectClientMap[pr.id] = pr.client_id;
    }

    const clientRevMap = {};
    for (const p of payments) {
      const key = p.client_id;
      if (!clientRevMap[key]) {
        clientRevMap[key] = {
          client_id: p.client_id,
          name: p.client_company || p.client_name,
          collected: 0,
          billed: 0,
          expenses: 0,
          profit: 0,
          margin: 0,
        };
      }
      clientRevMap[key].collected = round2(clientRevMap[key].collected + Number(p.amount));
    }
    for (const inv of finalizedInvoices) {
      const key = inv.client_id;
      if (!clientRevMap[key]) {
        clientRevMap[key] = {
          client_id: inv.client_id,
          name: inv.client_company_snapshot || inv.client_name_snapshot,
          collected: 0,
          billed: 0,
          expenses: 0,
          profit: 0,
          margin: 0,
        };
      }
      clientRevMap[key].billed = round2(clientRevMap[key].billed + Number(inv.grand_total));
    }
    for (const exp of expenses) {
      if (exp.project_id && projectClientMap[exp.project_id]) {
        const key = projectClientMap[exp.project_id];
        if (clientRevMap[key]) {
          clientRevMap[key].expenses = round2(clientRevMap[key].expenses + Number(exp.amount));
        }
      }
    }
    const revenueByClient = Object.values(clientRevMap)
      .map((c) => {
        const profit = round2(c.collected - c.expenses);
        const margin = c.collected > 0 ? round2((profit / c.collected) * 100) : 0;
        return { ...c, profit, margin };
      })
      .sort((a, b) => b.collected - a.collected);
    const highestValueClient = revenueByClient[0] || null;

    // Revenue by service category
    const catMap = {};
    for (const p of payments) {
      const cat = p.project_category || 'General Services';
      catMap[cat] = round2((catMap[cat] || 0) + Number(p.amount));
    }
    const revenueByCategory = Object.entries(catMap)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);

    // Most profitable project (O(N) lookup via pre-indexed maps)
    const projProfitList = allProjects.map((pr) => {
      const prReceived = round2(payByProject.get(pr.id) || 0);
      const prExp = round2(expByProject.get(pr.id) || 0);
      return {
        id: pr.id,
        name: pr.name,
        client: pr.client_company || pr.client_name,
        received: prReceived,
        expenses: prExp,
        profit: round2(prReceived - prExp),
      };
    });
    const mostProfitableProject =
      projProfitList.filter((p) => p.received > 0).sort((a, b) => b.profit - a.profit)[0] || null;

    // Averages
    const avgProjectValue =
      projects.length > 0
        ? round2(projects.reduce((s, p) => s + Number(p.budget), 0) / projects.length)
        : 0;
    const avgInvoiceValue =
      finalizedInvoices.length > 0
        ? round2(totalBilled / finalizedInvoices.length)
        : 0;

    // Payment status breakdown across invoices
    const statusList = ['Paid', 'Partially Paid', 'Sent', 'Overdue', 'Draft', 'Cancelled'];
    const paymentStatusBreakdown = statusList
      .map((st) => {
        const subset = invoices.filter((i) => i.status === st);
        return {
          status: st,
          count: subset.length,
          amount: round2(subset.reduce((s, i) => s + Number(i.grand_total), 0)),
        };
      })
      .filter((s) => s.count > 0);

    // YoY revenue growth vs prior FY
    let revenueGrowthPct = 0;
    if (!isAllTime) {
      const prevYearStart = bounds.startYear - 1;
      const prevFyLabel = `${prevYearStart}-${String((prevYearStart + 1) % 100).padStart(2, '0')}`;
      const prevBounds = getFinancialYearBounds(prevFyLabel, fyStartMonth);
      const prevTotal = round2(
        allPayments
          .filter((p) => p.payment_date >= prevBounds.startDate && p.payment_date <= prevBounds.endDate)
          .reduce((s, p) => s + Number(p.amount), 0)
      );
      if (prevTotal > 0) {
        revenueGrowthPct = round2(((totalCollected - prevTotal) / prevTotal) * 100);
      } else if (totalCollected > 0) {
        revenueGrowthPct = 100;
      }
    }

    const pendingInvoices = finalizedInvoices.filter(
      (i) => ['Sent', 'Partially Paid', 'Overdue'].includes(i.status) && Number(i.balance_due) > 0
    );
    const activeStatuses = ['Confirmed', 'In Progress', 'Under Review'];

    res.json({
      fy: fyParam,
      available_fys,
      summary: {
        total_collected: totalCollected,
        total_billed: totalBilled,
        total_expenses: totalExpenses,
        net_profit: netProfit,
        outstanding_receivables: outstandingReceivables,
        collection_rate: collectionRate,
        revenue_growth_pct: revenueGrowthPct,
        avg_project_value: avgProjectValue,
        avg_invoice_value: avgInvoiceValue,
        total_projects: projects.length,
        completed_projects: projects.filter((p) => p.status === 'Completed').length,
        active_projects: projects.filter((p) => activeStatuses.includes(p.status)).length,
        pending_invoices_count: pendingInvoices.length,
        pending_invoices_amount: round2(pendingInvoices.reduce((s, i) => s + Number(i.balance_due), 0)),
        best_month: bestMonth && bestMonth.collected > 0 ? bestMonth : null,
        highest_value_client: highestValueClient,
        most_profitable_project: mostProfitableProject,
      },
      monthly: months,
      revenue_by_category: revenueByCategory,
      revenue_by_client: revenueByClient.slice(0, 10),
      payment_status_breakdown: paymentStatusBreakdown,
    });
  });
}
