import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isolateDatabase } from './test-db.mjs';

// Isolate E2E verification database in a temporary directory
const tempDir = isolateDatabase('e2e');

const { createApp } = await import('../server/index.js');
const { db } = await import('../server/db.js');

const app = createApp();
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

let token = '';

async function req(method, endpoint, body) {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

try {
  console.log('=== ADNEXA Studio OS — Full End-to-End Verification ===');

  // 0. Verify signup is disabled and fixed login works
  const blockedReg = await req('POST', '/api/auth/register', {
    email: 'random@example.com',
    password: 'password123',
  });
  assert.equal(blockedReg.status, 403, 'Public signup must be disabled');

  const wrongLogin = await req('POST', '/api/auth/login', {
    username: 'adnexa.studio',
    password: 'wrong',
  });
  assert.equal(wrongLogin.status, 401, 'Invalid password must be rejected');

  const loginRes = await req('POST', '/api/auth/login', {
    username: 'adnexa.studio',
    password: 'startup@1',
  });
  assert.equal(loginRes.status, 200, 'Fixed studio login should succeed');
  token = loginRes.data.token;
  assert.ok(token, 'Auth token returned');
  console.log('✓ 0. Verified signup disabled & fixed login (adnexa.studio) works');

  // 1. Create a new client + verify duplicate prevention
  const clientRes = await req('POST', '/api/clients', {
    full_name: 'Ananya Rao',
    company_name: 'Velvet Labs',
    email: 'ananya@velvetlabs.in',
    phone: '+91 98200 55443',
    billing_address: 'Lower Parel, Mumbai 400013',
    state: 'Maharashtra',
    client_type: 'D2C',
  });
  assert.equal(clientRes.status, 201);
  const client = clientRes.data.client;
  assert.equal(client.client_code, 'CL-001');

  const dupClient = await req('POST', '/api/clients', {
    full_name: 'Ananya Rao Duplicate',
    company_name: 'Velvet Labs',
    email: 'ANANYA@velvetlabs.in',
  });
  assert.equal(dupClient.status, 409, 'Duplicate client email must be blocked');
  console.log('✓ 1. Created client CL-001 & verified duplicate client prevention');

  // 2. Create a project for that client
  const projRes = await req('POST', '/api/projects', {
    name: 'Velvet Serum 3D Hero Ad',
    client_id: client.id,
    category: '3D Advertisement',
    budget: 150000,
    start_date: todayISO(),
    deadline: todayISO(),
    status: 'In Progress',
    priority: 'High',
    progress: 40,
  });
  assert.equal(projRes.status, 201);
  const project = projRes.data.project;
  assert.equal(project.project_code, 'PRJ-001');
  assert.equal(project.amount_received, 0);
  console.log('✓ 2. Created project PRJ-001 linked to Velvet Labs');

  // 3. Generate & finalize an invoice from that project (ZERO GST, NOT auto-paid)
  const invRes = await req('POST', '/api/invoices', {
    client_id: client.id,
    project_id: project.id,
    issue_date: todayISO(),
    due_date: todayISO(),
    items: [
      { description: '3D Hero Product Film (30s)', quantity: 1, unit_price: 120000 },
      { description: 'Meta & Reels Cutdowns (3x)', quantity: 3, unit_price: 10000 },
    ],
    finalize: true,
  });
  assert.equal(invRes.status, 201);
  const invoice = invRes.data.invoice;
  assert.match(invoice.invoice_number, /^ADNEXA\/\d{4}-\d{2}\/001$/);
  assert.equal(invoice.tax_enabled, false, 'GST/tax must be disabled');
  assert.equal(invoice.tax_amount, 0, 'Tax amount must be 0');
  assert.equal(invoice.grand_total, 150000);
  assert.equal(invoice.amount_paid, 0, 'Invoice must NEVER be auto-marked Paid on creation');
  assert.equal(invoice.balance_due, 150000);
  assert.equal(invoice.status, 'Sent');
  console.log(`✓ 3. Generated & finalized zero-GST invoice ${invoice.invoice_number} (₹1,50,000, status=Sent)`);

  // Verify historical snapshot preservation when client details are edited later
  await req('PUT', `/api/clients/${client.id}`, {
    company_name: 'Velvet Labs Global Pvt Ltd',
  });
  const invSnapCheck = await req('GET', `/api/invoices/${invoice.id}`);
  assert.equal(
    invSnapCheck.data.invoice.client_company_snapshot,
    'Velvet Labs',
    'Finalized invoice must preserve original historical client snapshot'
  );
  console.log('✓ 4. Verified invoice snapshot immutability');

  // 5 & 6. Record a partial payment (₹60,000) and verify balance & overpayment protection
  const overPay = await req('POST', '/api/payments', {
    invoice_id: invoice.id,
    amount: 200000,
    payment_date: todayISO(),
    payment_method: 'Bank Transfer',
  });
  assert.equal(overPay.status, 400, 'Overpayment beyond balance_due must be rejected');

  const pay1 = await req('POST', '/api/payments', {
    invoice_id: invoice.id,
    amount: 60000,
    payment_date: todayISO(),
    payment_method: 'Bank Transfer',
    reference_number: 'NEFT-ADV-001',
  });
  assert.equal(pay1.status, 201);
  assert.equal(pay1.data.invoice.amount_paid, 60000);
  assert.equal(pay1.data.invoice.balance_due, 90000);
  assert.equal(pay1.data.invoice.status, 'Partially Paid');
  console.log('✓ 5-6. Recorded partial payment ₹60,000 -> balance ₹90,000, status=Partially Paid');

  // 7 & 8. Record remaining payment (₹90,000) and verify invoice becomes Paid
  const pay2 = await req('POST', '/api/payments', {
    invoice_id: invoice.id,
    amount: 90000,
    payment_date: todayISO(),
    payment_method: 'UPI',
    reference_number: 'UPI-FIN-002',
  });
  assert.equal(pay2.status, 201);
  assert.equal(pay2.data.invoice.amount_paid, 150000);
  assert.equal(pay2.data.invoice.balance_due, 0);
  assert.equal(pay2.data.invoice.status, 'Paid');
  console.log('✓ 7-8. Recorded remaining ₹90,000 -> balance ₹0, status=Paid');

  // 9 & 10. Add an expense (₹35,000) and verify monthly collected revenue & Net Cash Profit
  const expRes = await req('POST', '/api/expenses', {
    title: 'Freelance 3D Lighting Artist',
    category: 'Freelancers',
    amount: 35000,
    expense_date: todayISO(),
    payment_method: 'Bank Transfer',
    vendor: 'Arjun CGI',
    project_id: project.id,
  });
  assert.equal(expRes.status, 201);

  const dash = await req('GET', '/api/dashboard?range=this_month');
  assert.equal(dash.status, 200);
  assert.equal(dash.data.kpis.total_billed, 150000);
  assert.equal(dash.data.kpis.total_revenue, 150000);
  assert.equal(dash.data.kpis.revenue_this_month, 150000);
  assert.equal(dash.data.kpis.outstanding_payments, 0);
  assert.equal(dash.data.kpis.total_expenses, 35000);
  assert.equal(dash.data.kpis.net_profit, 115000);
  console.log('✓ 9-10. Verified monthly revenue ₹1,50,000, expenses ₹35,000, Net Cash Profit ₹1,15,000');

  // 11. Verify Client & Project financial histories updated automatically
  const clientDetail = await req('GET', `/api/clients/${client.id}`);
  assert.equal(clientDetail.data.summary.total_billed, 150000);
  assert.equal(clientDetail.data.summary.total_paid, 150000);
  assert.equal(clientDetail.data.summary.outstanding_balance, 0);
  assert.equal(clientDetail.data.payments.length, 2);

  const projDetail = await req('GET', `/api/projects/${project.id}`);
  assert.equal(projDetail.data.project.amount_received, 150000);
  assert.equal(projDetail.data.project.remaining_amount, 0);
  assert.equal(projDetail.data.project.total_expenses, 35000);
  assert.equal(projDetail.data.project.net_profit, 115000);
  console.log('✓ 11. Verified client & project financial histories and project profitability');

  // 12. Verify never-reused monotonic invoice numbers & zero GST even if tax flags passed
  const inv2Res = await req('POST', '/api/invoices', {
    client_id: client.id,
    issue_date: todayISO(),
    due_date: todayISO(),
    items: [{ description: 'Retainer Shoot', quantity: 1, unit_price: 100000 }],
    tax_enabled: true,
    tax_rate: 18,
    finalize: true,
  });
  assert.match(inv2Res.data.invoice.invoice_number, /\/002$/);
  assert.equal(inv2Res.data.invoice.tax_amount, 0, 'GST must stay 0 even if client payload sends tax');
  assert.equal(inv2Res.data.invoice.grand_total, 100000);

  const cancelRes = await req('POST', `/api/invoices/${inv2Res.data.invoice.id}/cancel`);
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.data.invoice.status, 'Cancelled');

  const inv3Res = await req('POST', '/api/invoices', {
    client_id: client.id,
    issue_date: todayISO(),
    due_date: todayISO(),
    items: [{ description: 'Campaign Package', quantity: 1, unit_price: 50000 }],
    finalize: true,
  });
  assert.match(inv3Res.data.invoice.invoice_number, /\/003$/, 'Cancelled invoice number must never be reused');
  assert.equal(inv3Res.data.invoice.grand_total, 50000);
  console.log('✓ 12. Verified zero-GST enforcement & monotonic non-reused numbering (001 -> 002 cancelled -> 003)');

  // 13. Reports / Analytics check
  const analytics = await req('GET', '/api/analytics');
  assert.equal(analytics.status, 200);
  assert.equal(analytics.data.monthly.length, 12);
  assert.equal(analytics.data.summary.total_collected, 150000);
  assert.equal(analytics.data.summary.total_billed, 200000); // 150000 + 50000 (cancelled 002 excluded)
  assert.equal(analytics.data.summary.outstanding_receivables, 50000);
  console.log('✓ 13. Verified 12-month Reports analytics');

  // 14. Sample data sits beside real records and leaves no trace when removed
  const nextBefore = (await req('GET', '/api/invoices/next-number')).data.invoiceNumber;
  assert.equal((await req('POST', '/api/sample-data/load')).status, 200);
  assert.equal((await req('GET', '/api/invoices')).data.invoices.length, 6);
  assert.equal((await req('DELETE', '/api/sample-data')).status, 200);
  assert.equal((await req('GET', '/api/invoices')).data.invoices.length, 3);
  assert.equal((await req('GET', '/api/invoices/next-number')).data.invoiceNumber, nextBefore);
  console.log('✓ 14. Verified sample data loads, clears and gives back its invoice numbers');

  console.log('\nALL 14 END-TO-END TESTS PASSED!');
} finally {
  server.close();
  try {
    await db.close();
  } catch {}
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {}
}
