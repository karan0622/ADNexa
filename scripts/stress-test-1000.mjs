import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

const SCALE = parseInt(process.env.ADNEXA_STRESS_SCALE || '1000', 10);
const CONCURRENCY = parseInt(process.env.ADNEXA_STRESS_CONCURRENCY || '15', 10);

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adnexa-stress-'));
process.env.ADNEXA_DATA_DIR = tempDir;
process.env.ADNEXA_DB_PATH = path.join(tempDir, 'stress-adnexa.db');

const { createApp } = await import('../server/index.js');
const { db } = await import('../server/db.js');

const app = createApp();
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

let token = '';

function round2(v) {
  return Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100;
}

function stats(latencies) {
  if (!latencies.length) return { count: 0, min: 0, avg: 0, p50: 0, p95: 0, p99: 0, max: 0 };
  const sorted = [...latencies].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
  return {
    count: sorted.length,
    min: round2(sorted[0]),
    avg: round2(sum / sorted.length),
    p50: round2(pct(50)),
    p95: round2(pct(95)),
    p99: round2(pct(99)),
    max: round2(sorted[sorted.length - 1]),
  };
}

async function req(method, endpoint, body) {
  const t0 = performance.now();
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  const ms = performance.now() - t0;
  return { status: res.status, data, ms };
}

async function runPool(items, worker, concurrency = CONCURRENCY) {
  const results = new Array(items.length);
  let cursor = 0;
  async function runner() {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => runner());
  await Promise.all(workers);
  return results;
}

const CATEGORIES = [
  'Product Advertisement',
  'UGC Advertisement',
  '3D Advertisement',
  'Brand Film',
  'Startup Commercial',
  'Social Media Reels',
  'Video Editing',
  'Other',
];
const STATUSES = ['Lead', 'Proposal Sent', 'Confirmed', 'In Progress', 'Under Review', 'Completed', 'On Hold'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const CLIENT_TYPES = ['Brand', 'Startup', 'D2C', 'Agency Partner', 'Enterprise', 'Creator'];
const EXP_CATEGORIES = [
  'Software subscriptions',
  'Advertising',
  'Equipment',
  'Freelancers',
  'Marketing',
  'Travel',
  'Operations',
  'Other',
];
const PAY_METHODS = ['UPI', 'Bank Transfer', 'Cash', 'Card', 'Other'];
const STATES = ['Maharashtra', 'Karnataka', 'Delhi', 'Gujarat', 'Tamil Nadu', 'Telangana', 'Haryana'];

function dateInLast12Months(idx) {
  const now = new Date();
  const monthOffset = idx % 12;
  const day = (idx % 25) + 1;
  const d = new Date(now.getFullYear(), now.getMonth() - monthOffset, day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const report = {
  scale: SCALE,
  concurrency: CONCURRENCY,
  startedAt: new Date().toISOString(),
  phases: {},
  reads: {},
  integrity: {},
  errors: [],
  resources: {},
};

try {
  const totalStart = performance.now();

  // 0. Login with fixed credentials
  const login = await req('POST', '/api/auth/login', {
    username: 'adnexa.studio',
    password: 'startup@1',
  });
  assert.equal(login.status, 200);
  token = login.data.token;

  // 1. Create 1,000 Clients
  const cStart = performance.now();
  const clientInputs = Array.from({ length: SCALE }, (_, i) => ({
    full_name: `Contact ${i + 1}`,
    company_name: `Brand Studio ${String(i + 1).padStart(4, '0')}`,
    email: `client${i + 1}@brand${i + 1}.example.com`,
    phone: `+91 98${String(10000000 + i).slice(0, 8)}`,
    billing_address: `${100 + (i % 900)} Creative Park, Sector ${(i % 50) + 1}`,
    state: STATES[i % STATES.length],
    client_type: CLIENT_TYPES[i % CLIENT_TYPES.length],
    notes: `Simulated client account #${i + 1}`,
  }));
  const clientRes = await runPool(clientInputs, (payload) => req('POST', '/api/clients', payload));
  const cElapsed = performance.now() - cStart;
  const clients = clientRes.filter((r) => r.status === 201).map((r) => r.data.client);
  const clientErrors = clientRes.filter((r) => r.status !== 201);
  if (clientErrors.length) report.errors.push({ phase: 'clients', count: clientErrors.length, sample: clientErrors[0] });
  report.phases.clients = {
    requested: SCALE,
    succeeded: clients.length,
    failed: clientErrors.length,
    totalMs: round2(cElapsed),
    rps: round2((SCALE / cElapsed) * 1000),
    latency: stats(clientRes.map((r) => r.ms)),
  };

  // Duplicate check under load (10 concurrent duplicate attempts)
  const dupRes = await runPool(
    clientInputs.slice(0, 10),
    (payload) => req('POST', '/api/clients', payload),
    10
  );
  const dupBlocked = dupRes.filter((r) => r.status === 409).length;
  report.integrity.duplicateClientsBlocked = `${dupBlocked}/10`;

  // 2. Create 1,000 Projects
  const pStart = performance.now();
  const projInputs = Array.from({ length: SCALE }, (_, i) => {
    const start = dateInLast12Months(i);
    const status = STATUSES[i % STATUSES.length];
    return {
      name: `Campaign Production ${String(i + 1).padStart(4, '0')}`,
      client_id: clients[i % clients.length].id,
      category: CATEGORIES[i % CATEGORIES.length],
      description: `Deliverables package #${i + 1}`,
      budget: 25000 + (i % 20) * 12500,
      start_date: start,
      deadline: addDays(start, 21),
      status,
      priority: PRIORITIES[i % PRIORITIES.length],
      progress: status === 'Completed' ? 100 : (i * 7) % 95,
    };
  });
  const projRes = await runPool(projInputs, (payload) => req('POST', '/api/projects', payload));
  const pElapsed = performance.now() - pStart;
  const projects = projRes.filter((r) => r.status === 201).map((r) => r.data.project);
  const projErrors = projRes.filter((r) => r.status !== 201);
  if (projErrors.length) report.errors.push({ phase: 'projects', count: projErrors.length, sample: projErrors[0] });
  report.phases.projects = {
    requested: SCALE,
    succeeded: projects.length,
    failed: projErrors.length,
    totalMs: round2(pElapsed),
    rps: round2((SCALE / pElapsed) * 1000),
    latency: stats(projRes.map((r) => r.ms)),
  };

  // 3. Create 1,000 Finalized Invoices (+ 50 Drafts)
  const iStart = performance.now();
  const invInputs = Array.from({ length: SCALE }, (_, i) => {
    const proj = projects[i % projects.length];
    const issue = dateInLast12Months(i);
    const itemCount = (i % 3) + 1;
    const baseRate = 15000 + (i % 15) * 5000;
    const items = Array.from({ length: itemCount }, (_, k) => ({
      description: `Creative Deliverable ${k + 1} (${proj.category})`,
      quantity: k === 0 ? 1 : 2,
      unit_price: baseRate + k * 2500,
    }));
    const discountValue = i % 5 === 0 ? 5000 : 0;
    return {
      client_id: proj.client_id,
      project_id: proj.id,
      issue_date: issue,
      due_date: addDays(issue, 14),
      items,
      discount_type: 'flat',
      discount_value: discountValue,
      finalize: true,
    };
  });
  const invRes = await runPool(invInputs, (payload) => req('POST', '/api/invoices', payload));
  const iElapsed = performance.now() - iStart;
  const invoices = invRes.filter((r) => r.status === 201).map((r) => r.data.invoice);
  const invErrors = invRes.filter((r) => r.status !== 201);
  if (invErrors.length) report.errors.push({ phase: 'invoices', count: invErrors.length, sample: invErrors[0] });
  report.phases.invoices = {
    requested: SCALE,
    succeeded: invoices.length,
    failed: invErrors.length,
    totalMs: round2(iElapsed),
    rps: round2((SCALE / iElapsed) * 1000),
    latency: stats(invRes.map((r) => r.ms)),
  };

  // Also create 25 Drafts & cancel 25 finalized unpaid invoices to test exclusion logic
  const draftInputs = invInputs.slice(0, 25).map((x) => ({ ...x, finalize: false }));
  const draftRes = await runPool(draftInputs, (p) => req('POST', '/api/invoices', p), 10);
  const draftsCreated = draftRes.filter((r) => r.status === 201).length;

  const toCancel = invoices.slice(0, 25);
  const cancelRes = await runPool(toCancel, (inv) => req('POST', `/api/invoices/${inv.id}/cancel`), 10);
  const cancelledIds = new Set(cancelRes.filter((r) => r.status === 200).map((r) => r.data.invoice.id));

  // Verify unique invoice numbers across all finalized invoices
  const invNumbers = invoices.map((i) => i.invoice_number);
  const uniqueInvNumbers = new Set(invNumbers);

  // 4. Record 1,000+ Payments (50% full paid, 30% partial paid in 1-2 installments, 20% unpaid)
  const activeInvoices = invoices.filter((inv) => !cancelledIds.has(inv.id));
  const paymentPlans = [];
  let expectedCollected = 0;

  for (let i = 0; i < activeInvoices.length; i++) {
    const inv = activeInvoices[i];
    const mod = i % 10;
    if (mod < 5) {
      // Full payment in 1 transaction
      paymentPlans.push({
        invoice_id: inv.id,
        amount: inv.grand_total,
        payment_date: addDays(inv.issue_date, 3),
        payment_method: PAY_METHODS[i % PAY_METHODS.length],
        reference_number: `UTR-${100000 + i}`,
      });
    } else if (mod < 8) {
      // Two partial payments (40% + 35% = 75% paid, 25% remaining)
      const p1 = round2(inv.grand_total * 0.4);
      const p2 = round2(inv.grand_total * 0.35);
      paymentPlans.push({
        invoice_id: inv.id,
        amount: p1,
        payment_date: addDays(inv.issue_date, 2),
        payment_method: PAY_METHODS[i % PAY_METHODS.length],
        reference_number: `ADV-${100000 + i}`,
      });
      paymentPlans.push({
        invoice_id: inv.id,
        amount: p2,
        payment_date: addDays(inv.issue_date, 10),
        payment_method: PAY_METHODS[(i + 1) % PAY_METHODS.length],
        reference_number: `MID-${100000 + i}`,
      });
    }
    // mod 8..9 remain unpaid
  }

  // Group payments by invoice so two installments on the same invoice run sequentially while different invoices run concurrently
  const byInvoice = new Map();
  for (const plan of paymentPlans) {
    if (!byInvoice.has(plan.invoice_id)) byInvoice.set(plan.invoice_id, []);
    byInvoice.get(plan.invoice_id).push(plan);
  }
  const payStart = performance.now();
  const payLatencies = [];
  let paySucceeded = 0;
  let payFailed = 0;
  await runPool(Array.from(byInvoice.values()), async (plans) => {
    for (const plan of plans) {
      const r = await req('POST', '/api/payments', plan);
      payLatencies.push(r.ms);
      if (r.status === 201) {
        paySucceeded += 1;
        expectedCollected = round2(expectedCollected + plan.amount);
      } else {
        payFailed += 1;
        report.errors.push({ phase: 'payments', status: r.status, error: r.data?.error });
      }
    }
  });
  const payElapsed = performance.now() - payStart;
  report.phases.payments = {
    requested: paymentPlans.length,
    succeeded: paySucceeded,
    failed: payFailed,
    totalMs: round2(payElapsed),
    rps: round2((paymentPlans.length / payElapsed) * 1000),
    latency: stats(payLatencies),
  };

  // 5. Create 1,000 Expenses
  const eStart = performance.now();
  let expectedExpenses = 0;
  const expInputs = Array.from({ length: SCALE }, (_, i) => {
    const amount = 2000 + (i % 25) * 1500;
    return {
      title: `Studio Expense ${String(i + 1).padStart(4, '0')}`,
      category: EXP_CATEGORIES[i % EXP_CATEGORIES.length],
      amount,
      expense_date: dateInLast12Months(i),
      payment_method: PAY_METHODS[i % PAY_METHODS.length],
      vendor: `Vendor ${(i % 80) + 1}`,
      project_id: i % 2 === 0 ? projects[i % projects.length].id : null,
      is_recurring: i % 10 === 0,
      recurring_interval: i % 10 === 0 ? 'Monthly' : '',
    };
  });
  const expRes = await runPool(expInputs, (payload) => req('POST', '/api/expenses', payload));
  const eElapsed = performance.now() - eStart;
  const expensesCreated = expRes.filter((r) => r.status === 201);
  for (const r of expensesCreated) expectedExpenses = round2(expectedExpenses + r.data.expense.amount);
  const expErrors = expRes.filter((r) => r.status !== 201);
  if (expErrors.length) report.errors.push({ phase: 'expenses', count: expErrors.length, sample: expErrors[0] });
  report.phases.expenses = {
    requested: SCALE,
    succeeded: expensesCreated.length,
    failed: expErrors.length,
    totalMs: round2(eElapsed),
    rps: round2((SCALE / eElapsed) * 1000),
    latency: stats(expRes.map((r) => r.ms)),
  };

  // 6. Benchmark Read / Analytics / Search Endpoints at Full 5,000+ Row Scale (20 calls each)
  const readBenchmarks = [
    ['GET /api/dashboard', '/api/dashboard?range=all_time'],
    ['GET /api/analytics (FY)', '/api/analytics'],
    ['GET /api/analytics (All Time)', '/api/analytics?fy=all'],
    ['GET /api/clients (1,000 rows)', '/api/clients'],
    ['GET /api/projects (1,000 rows)', '/api/projects'],
    ['GET /api/invoices (1,025 rows)', '/api/invoices'],
    ['GET /api/payments (1,000+ rows)', '/api/payments'],
    ['GET /api/expenses (1,000 rows)', '/api/expenses'],
    ['GET /api/search?q=Brand', '/api/search?q=Brand'],
    ['GET /api/notifications', '/api/notifications'],
    ['GET /api/activity', '/api/activity?limit=60'],
  ];

  for (const [label, url] of readBenchmarks) {
    const runs = await runPool(Array.from({ length: 15 }, (_, k) => k), () => req('GET', url), 5);
    const failed = runs.filter((r) => r.status !== 200).length;
    report.reads[label] = {
      failed,
      latency: stats(runs.map((r) => r.ms)),
    };
  }

  // 7. Full Accounting Accuracy Verification against Ground Truth
  const expectedBilled = round2(activeInvoices.reduce((s, inv) => s + Number(inv.grand_total), 0));
  const expectedOutstanding = round2(expectedBilled - expectedCollected);
  const expectedNetProfit = round2(expectedCollected - expectedExpenses);

  const dashCheck = await req('GET', '/api/dashboard?range=all_time');
  const k = dashCheck.data.kpis;
  const reportsCheck = await req('GET', '/api/analytics?fy=all');
  const rs = reportsCheck.data.summary;

  const approxEq = (a, b) => Math.abs(Number(a) - Number(b)) <= 0.05;

  report.integrity = {
    ...report.integrity,
    draftsCreated,
    cancelledInvoices: cancelledIds.size,
    uniqueInvoiceNumbers: `${uniqueInvNumbers.size}/${invoices.length}`,
    zeroGstEnforced: invoices.every((i) => !i.tax_enabled && Number(i.tax_amount) === 0),
    expectedBilled,
    actualDashboardBilled: k.total_billed,
    billedExactMatch: approxEq(expectedBilled, k.total_billed) && approxEq(expectedBilled, rs.total_billed),
    expectedCollected,
    actualDashboardCollected: k.total_revenue,
    collectedExactMatch: approxEq(expectedCollected, k.total_revenue) && approxEq(expectedCollected, rs.total_collected),
    expectedOutstanding,
    actualDashboardOutstanding: k.outstanding_payments,
    outstandingExactMatch: approxEq(expectedOutstanding, k.outstanding_payments) && approxEq(expectedOutstanding, rs.outstanding_receivables),
    expectedExpenses,
    actualDashboardExpenses: k.total_expenses,
    expensesExactMatch: approxEq(expectedExpenses, k.total_expenses) && approxEq(expectedExpenses, rs.total_expenses),
    expectedNetProfit,
    actualDashboardNetProfit: k.net_profit,
    netProfitExactMatch: approxEq(expectedNetProfit, k.net_profit) && approxEq(expectedNetProfit, rs.net_profit),
    totalClientsMatch: k.total_clients === clients.length,
    totalProjectsMatch: k.total_projects === projects.length,
  };

  // Resource footprint
  const dbStat = fs.statSync(process.env.ADNEXA_DB_PATH);
  const mem = process.memoryUsage();
  report.resources = {
    totalDurationSec: round2((performance.now() - totalStart) / 1000),
    dbFileSizeMB: round2(dbStat.size / (1024 * 1024)),
    rssMemoryMB: round2(mem.rss / (1024 * 1024)),
    heapUsedMB: round2(mem.heapUsed / (1024 * 1024)),
  };

  console.log(JSON.stringify(report, null, 2));
} finally {
  server.close();
  try {
    db.close();
  } catch {}
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {}
}
