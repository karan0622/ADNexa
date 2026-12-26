import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { spawn } from 'node:child_process';
import { jsPDF } from 'jspdf';
import { isolateDatabase } from './test-db.mjs';
import autoTableMod from 'jspdf-autotable';
const autoTable = typeof autoTableMod === 'function' ? autoTableMod : autoTableMod.default;

process.env.ADNEXA_SILENT_LOGS = '1';

const tempDir = isolateDatabase('audit');

const { createApp } = await import('../server/index.js');
const { db, withTransaction } = await import('../server/db.js');
const { createSession, hashPassword, resetLoginRateLimiter } = await import('../server/auth.js');
const { restoreBackup } = await import('../server/backup.js');

const app = createApp();
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

let token = '';
const audit = { timestamp: new Date().toISOString(), areas: {} };

async function req(method, endpoint, body, extraHeaders = {}, authToken = token) {
  const t0 = performance.now();
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers: {
      ...(body !== undefined && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...extraHeaders,
    },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, headers: res.headers, data, ms: Math.round((performance.now() - t0) * 100) / 100 };
}

try {
  // Login as main studio account
  const login = await req('POST', '/api/auth/login', { username: 'adnexa.studio', password: 'startup@1' }, {}, '');
  assert.equal(login.status, 200);
  token = login.data.token;

  // =========================================================================
  // AREA 1: Server-side pagination across all 5 listing APIs
  // =========================================================================
  {
    const createdClients = [];
    for (let i = 1; i <= 35; i++) {
      const c = await req('POST', '/api/clients', {
        full_name: `Audit Client ${i}`,
        company_name: `Audit Brand ${i}`,
        email: `audit${i}@example.com`,
      });
      assert.equal(c.status, 201);
      createdClients.push(c.data.client);
    }
    for (let i = 0; i < 35; i++) {
      const p = await req('POST', '/api/projects', {
        name: `Audit Project ${i + 1}`,
        client_id: createdClients[i].id,
        budget: 50000,
        status: 'In Progress',
      });
      assert.equal(p.status, 201);
      const e = await req('POST', '/api/expenses', {
        title: `Audit Expense ${i + 1}`,
        amount: 2500,
        expense_date: '2026-06-15',
        project_id: p.data.project.id,
      });
      assert.equal(e.status, 201);
    }

    const p1 = await req('GET', '/api/clients?page=1&limit=10');
    const p2 = await req('GET', '/api/clients?page=2&limit=10');
    const p4 = await req('GET', '/api/clients?page=4&limit=10');
    const clamped = await req('GET', '/api/clients?page=1&limit=9999');

    assert.equal(p1.data.clients.length, 10);
    assert.equal(p2.data.clients.length, 10);
    assert.equal(p4.data.clients.length, 5);
    assert.equal(p1.data.pagination.total, 35);
    assert.equal(p1.data.pagination.total_pages, 4);
    assert.equal(p1.data.pagination.has_next, true);
    assert.equal(p4.data.pagination.has_next, false);
    assert.equal(clamped.data.pagination.limit, 200, 'Limit must clamp at 200');

    const ids1 = new Set(p1.data.clients.map((x) => x.id));
    const overlap = p2.data.clients.filter((x) => ids1.has(x.id));
    assert.equal(overlap.length, 0, 'No overlapping rows across pages');

    const prjPage = await req('GET', '/api/projects?page=1&limit=12');
    const expPage = await req('GET', '/api/expenses?page=1&limit=12');
    assert.equal(prjPage.data.projects.length, 12);
    assert.equal(prjPage.data.pagination.total, 35);
    assert.equal(expPage.data.expenses.length, 12);
    assert.equal(expPage.data.pagination.total, 35);

    audit.areas.pagination = {
      pass: true,
      clientsPage1Ms: p1.ms,
      projectsPage1Ms: prjPage.ms,
      expensesPage1Ms: expPage.ms,
      maxLimitClampedTo: clamped.data.pagination.limit,
    };
  }

  // =========================================================================
  // AREA 2: Database indexes & EXPLAIN verification
  // =========================================================================
  {
    const agencyId = login.data.user.agency_id;
    const queries = [
      ['clients_by_agency_created', 'SELECT * FROM clients WHERE agency_id = ? ORDER BY created_at DESC', [agencyId]],
      ['clients_email_lookup', 'SELECT id FROM clients WHERE agency_id = ? AND lower(email) = ?', [agencyId, 'audit1@example.com']],
      ['projects_by_client', 'SELECT * FROM projects WHERE agency_id = ? AND client_id = ?', [agencyId, 'x']],
      ['invoices_overdue_scan', "SELECT id FROM invoices WHERE agency_id = ? AND status = 'Sent' AND due_date < ?", [agencyId, '2026-12-26']],
      ['payments_by_invoice', 'SELECT SUM(amount) FROM payments WHERE agency_id = ? AND invoice_id = ?', [agencyId, 'x']],
      ['payments_idempotency', 'SELECT * FROM payments WHERE agency_id = ? AND idempotency_key = ?', [agencyId, 'k']],
      ['expenses_by_project', 'SELECT SUM(amount) FROM expenses WHERE agency_id = ? AND project_id = ?', [agencyId, 'x']],
      ['sessions_expiry', 'DELETE FROM sessions WHERE expires_at < ?', ['2000-01-01']],
    ];

    const plans = {};
    let allIndexed = true;
    for (const [name, sql, params] of queries) {
      // Test tables are tiny, so ask what the planner would do if a full scan were not cheap
      const rows = await withTransaction(async () => {
        await db.exec('SET LOCAL enable_seqscan = off');
        return db.prepare(`EXPLAIN ${sql}`).all(...params);
      });
      const detail = rows.map((r) => r['QUERY PLAN']).join(' | ');
      const usesIndex = /Index/.test(detail) && !/Seq Scan/.test(detail);
      if (!usesIndex) allIndexed = false;
      plans[name] = { usesIndex, detail };
    }
    assert.equal(allIndexed, true, 'All critical queries must use indexes');
    audit.areas.indexesAndQueryPlans = { pass: allIndexed, verifiedQueries: Object.keys(plans).length, plans };
  }

  // =========================================================================
  // AREA 3: Atomic financial transactions & rollback behavior
  // =========================================================================
  {
    const beforeClients = (await db.prepare('SELECT COUNT(*) AS c FROM clients').get()).c;
    let rolledBack = false;
    try {
      await withTransaction(async () => {
        await db.prepare(
          "INSERT INTO clients (id, agency_id, client_code, full_name) VALUES (?, ?, 'CL-RB1', 'Rollback Test')"
        ).run(crypto.randomUUID(), login.data.user.agency_id);
        throw new Error('Simulated crash mid-transaction');
      });
    } catch {
      rolledBack = true;
    }
    const afterClients = (await db.prepare('SELECT COUNT(*) AS c FROM clients').get()).c;
    assert.equal(rolledBack, true);
    assert.equal(afterClients, beforeClients, 'Failed transaction must completely roll back');
    audit.areas.atomicRollback = { pass: true, rowsBefore: beforeClients, rowsAfter: afterClients };
  }

  // =========================================================================
  // AREA 4: Concurrent invoice numbering across 3 Indian Financial Years (60 concurrent)
  // =========================================================================
  {
    const cList = (await req('GET', '/api/clients?page=1&limit=5')).data.clients;
    const clientId = cList[0].id;

    const fyDates = [
      { fy: '2024-25', issue: '2025-03-31', due: '2025-04-14' },
      { fy: '2025-26', issue: '2025-04-01', due: '2025-04-15' },
      { fy: '2026-27', issue: '2026-04-01', due: '2026-04-15' },
    ];

    const jobs = [];
    for (let i = 0; i < 60; i++) {
      const target = fyDates[i % 3];
      jobs.push(
        req('POST', '/api/invoices', {
          client_id: clientId,
          issue_date: target.issue,
          due_date: target.due,
          items: [{ description: `Concurrent Job ${i + 1}`, quantity: 1, unit_price: 10000 }],
          finalize: true,
        })
      );
    }

    const t0 = performance.now();
    const results = await Promise.all(jobs);
    const elapsedMs = Math.round((performance.now() - t0) * 100) / 100;
    assert.equal(results.filter((r) => r.status === 201).length, 60);

    const byFy = { '2024-25': [], '2025-26': [], '2026-27': [] };
    for (const r of results) {
      byFy[r.data.invoice.fy_label].push(r.data.invoice.sequence_number);
    }
    for (const fy of Object.keys(byFy)) {
      const sorted = byFy[fy].sort((a, b) => a - b);
      assert.equal(sorted.length, 20);
      assert.deepEqual(sorted, Array.from({ length: 20 }, (_, k) => k + 1), `Strictly contiguous 1..20 for FY ${fy}`);
    }

    // Verify pagination on invoices too
    const invPage = await req('GET', '/api/invoices?page=2&limit=15');
    assert.equal(invPage.data.invoices.length, 15);
    assert.equal(invPage.data.pagination.total, 60);

    audit.areas.concurrentInvoiceNumbering = {
      pass: true,
      concurrentRequests: 60,
      financialYearsTested: 3,
      contiguousSequencesPerFY: '1..20 each (0 collisions, 0 gaps)',
      totalMs: elapsedMs,
    };
  }

  // =========================================================================
  // AREA 5: Duplicate payment prevention & Idempotency-Key
  // =========================================================================
  {
    const invRes = await req('GET', '/api/invoices?page=1&limit=1');
    const targetInv = invRes.data.invoices[0]; // grand_total = 10,000

    const idemKey = `idem-test-${Date.now()}`;
    const burst = await Promise.all(
      Array.from({ length: 5 }, () =>
        req(
          'POST',
          '/api/payments',
          {
            invoice_id: targetInv.id,
            amount: 4000,
            payment_date: targetInv.issue_date,
            payment_method: 'UPI',
            reference_number: 'UTR-UNIQUE-777',
          },
          { 'Idempotency-Key': idemKey }
        )
      )
    );

    const createdCount = burst.filter((r) => r.status === 201).length;
    const replayCount = burst.filter((r) => r.status === 200 && r.data.idempotent_replay).length;
    assert.equal(createdCount, 1, 'Exactly one payment should be created for identical idempotency key');
    assert.equal(replayCount, 4, 'Other 4 concurrent retries should return idempotent replay');

    const uniquePayIds = new Set(burst.map((r) => r.data.payment.id));
    assert.equal(uniquePayIds.size, 1);

    // Duplicate UTR reference with different idempotency key -> 409 Conflict
    const dupRefRes = await req(
      'POST',
      '/api/payments',
      {
        invoice_id: targetInv.id,
        amount: 2000,
        payment_date: targetInv.issue_date,
        payment_method: 'UPI',
        reference_number: 'utr-unique-777',
      },
      { 'Idempotency-Key': `idem-other-${Date.now()}` }
    );
    assert.equal(dupRefRes.status, 409, 'Duplicate reference_number on same invoice must be blocked');

    const invAfter = await req('GET', `/api/invoices/${targetInv.id}`);
    assert.equal(invAfter.data.invoice.amount_paid, 4000);
    assert.equal(invAfter.data.invoice.balance_due, 6000);

    audit.areas.paymentIdempotency = {
      pass: true,
      concurrentSameKeySent: 5,
      dbRowsCreated: 1,
      replaysReturned: replayCount,
      duplicateReferenceBlocked: dupRefRes.status === 409,
    };
  }

  // =========================================================================
  // AREA 6: Automated DB backup & restoration test
  // =========================================================================
  {
    const { data: backup, status } = await req('GET', '/api/backup');
    assert.equal(status, 200);
    assert.equal(backup.tables.clients.length, 35);
    assert.equal(backup.tables.invoices.length, 60);
    assert.equal(backup.tables.sessions, undefined, 'Sign-in tokens must not leave in a backup');

    const invoicesBefore = (await req('GET', '/api/invoices?limit=200')).data;
    const nextBefore = (await req('GET', '/api/invoices/next-number?issue_date=2026-05-01')).data;

    // Lose everything that matters, then bring it back
    await db.prepare('DELETE FROM payments').run();
    await db.prepare('DELETE FROM invoices').run();
    await db.prepare('DELETE FROM invoice_sequences').run();
    const counts = await restoreBackup(JSON.parse(JSON.stringify(backup)));
    assert.equal(counts.invoices, 60);

    // Restoring replaces the profile, which signs everyone out
    const again = await req('POST', '/api/auth/login', { username: 'adnexa.studio', password: 'startup@1' }, {}, '');
    token = again.data.token;
    assert.deepEqual((await req('GET', '/api/invoices?limit=200')).data, invoicesBefore);
    assert.deepEqual((await req('GET', '/api/invoices/next-number?issue_date=2026-05-01')).data, nextBefore);

    // A damaged backup must change nothing
    const broken = structuredClone(backup);
    broken.tables.payments.push({ ...broken.tables.payments[0], id: 'x', payment_code: 'X', invoice_id: 'missing' });
    await assert.rejects(restoreBackup(broken));
    assert.equal((await req('GET', '/api/invoices?limit=200')).data.pagination.total, 60);

    audit.areas.backupAndRestore = { pass: true, restoredCounts: counts, damagedBackupRejected: true };
  }

  // =========================================================================
  // AREA 7: Auth, Security Headers, Upload Validation, Cross-Agency Isolation & Rate Limit
  // =========================================================================
  {
    // Unauthenticated access blocked across API & /uploads
    const unauthClients = await req('GET', '/api/clients', undefined, {}, '');
    const unauthBackups = await req('GET', '/api/backup', undefined, {}, '');
    const unauthUpload = await req('GET', '/uploads/nonexistent.png', undefined, {}, '');
    assert.equal(unauthClients.status, 401);
    assert.equal(unauthBackups.status, 401);
    assert.equal(unauthUpload.status, 401);

    // Security headers check
    const health = await req('GET', '/api/health', undefined, {}, '');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('x-powered-by'), null);
    assert.ok(health.headers.get('x-request-id'));

    // Upload allowlist check: reject .html, accept .png, require auth to download
    const badForm = new FormData();
    badForm.append('file', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'evil.html');
    const badUp = await req('POST', '/api/uploads', badForm);
    assert.equal(badUp.status, 400, 'HTML file upload must be rejected');

    const pngBytes = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const goodForm = new FormData();
    goodForm.append('file', new Blob([pngBytes], { type: 'image/png' }), 'receipt.png');
    const goodUp = await req('POST', '/api/uploads', goodForm);
    assert.equal(goodUp.status, 201);
    const unauthFileGet = await req('GET', goodUp.data.url, undefined, {}, '');
    const authFileGet = await req('GET', goodUp.data.url, undefined, {}, token);
    assert.equal(unauthFileGet.status, 401, 'Uploaded file must require authentication');
    assert.equal(authFileGet.status, 200, 'Authenticated user can fetch uploaded file');
    assert.equal(authFileGet.headers.get('content-type'), 'image/png');

    // Cross-agency data isolation
    const agencyBId = crypto.randomUUID();
    const userBId = crypto.randomUUID();
    await db.prepare(
      "INSERT INTO profiles (id, agency_id, email, password_hash, full_name, role) VALUES (?, ?, 'agency.b@test', ?, 'Agency B', 'owner')"
    ).run(userBId, agencyBId, hashPassword('otherpass'));
    const sessionB = await createSession(userBId, agencyBId);

    const bClients = await req('GET', '/api/clients', undefined, {}, sessionB.token);
    const bInvoices = await req('GET', '/api/invoices', undefined, {}, sessionB.token);
    const aInvoiceId = (await req('GET', '/api/invoices?page=1&limit=1')).data.invoices[0].id;
    const bCrossInv = await req('GET', `/api/invoices/${aInvoiceId}`, undefined, {}, sessionB.token);
    const bCrossPay = await req(
      'POST',
      '/api/payments',
      { invoice_id: aInvoiceId, amount: 100, payment_date: '2026-06-01' },
      {},
      sessionB.token
    );
    const bFile = await req('GET', goodUp.data.url, undefined, {}, sessionB.token);
    assert.equal(bFile.status, 404);
    assert.equal(bClients.data.clients.length, 0);
    assert.equal(bInvoices.data.invoices.length, 0);
    assert.equal(bCrossInv.status, 404);
    assert.equal(bCrossPay.status, 404);

    // Brute-force login rate limiter check
    await resetLoginRateLimiter();
    let got429 = false;
    for (let i = 0; i < 17; i++) {
      const r = await req('POST', '/api/auth/login', { username: 'adnexa.studio', password: 'wrong' }, {}, '');
      if (r.status === 429) {
        got429 = true;
        assert.ok(r.headers.get('retry-after'));
        break;
      }
    }
    assert.equal(got429, true, 'Login rate limiter must return 429 after repeated failures');
    await resetLoginRateLimiter();

    audit.areas.authAndSecurity = {
      pass: true,
      unauthenticatedBlocked: true,
      securityHeadersPresent: true,
      uploadAllowlistEnforced: true,
      uploadsRequireAuth: true,
      crossAgencyIsolationVerified: true,
      loginRateLimitEnforced429: got429,
    };
  }

  // =========================================================================
  // AREA 8 & 9: Input Validation, SQL Injection & Error Handling
  // =========================================================================
  {
    const sqliPayloads = [
      "' OR '1'='1",
      '"; DROP TABLE clients; --',
      "' UNION SELECT password_hash FROM profiles --",
    ];
    for (const payload of sqliPayloads) {
      const sr = await req('GET', `/api/search?q=${encodeURIComponent(payload)}`);
      assert.equal(sr.status, 200);
      assert.equal(sr.data.clients.length, 0);
    }
    // Verify clients table completely intact
    assert.equal((await db.prepare('SELECT COUNT(*) AS c FROM clients').get()).c, 35);

    const badPayAmt = await req('POST', '/api/payments', { invoice_id: 'x', amount: -100 });
    const nanExp = await req('POST', '/api/expenses', { title: 'Bad', amount: 'NaN' });
    const badDate = await req('POST', '/api/expenses', { title: 'BadDate', amount: 100, expense_date: '99/99/9999' });
    const unknownApi = await req('GET', '/api/does-not-exist');

    // Malformed JSON body -> 400
    const rawBadJson = await fetch(`${baseUrl}/api/clients`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: '{"full_name": broken}',
    });

    assert.equal(badPayAmt.status, 400);
    assert.equal(nanExp.status, 400);
    assert.equal(badDate.status, 400);
    assert.equal(unknownApi.status, 404);
    assert.equal(rawBadJson.status, 400);

    audit.areas.validationSqliAndErrors = {
      pass: true,
      sqliPayloadsNeutralized: sqliPayloads.length,
      invalidNumbersRejected400: true,
      invalidDatesRejected400: true,
      malformedJsonRejected400: true,
      unknownApiReturns404Json: true,
    };
  }

  // =========================================================================
  // AREA 11: Indian Financial Year Reporting (Apr 1 – Mar 31 boundaries)
  // =========================================================================
  {
    // We already created 20 invoices of ₹10,000 (= ₹2,00,000) in EACH of FY 2024-25, 2025-26, 2026-27!
    const fy24 = await req('GET', '/api/analytics?fy=2024-25');
    const fy25 = await req('GET', '/api/analytics?fy=2025-26');
    const fy26 = await req('GET', '/api/analytics?fy=2026-27');

    assert.equal(fy24.data.summary.total_billed, 200000);
    assert.equal(fy25.data.summary.total_billed, 200000);
    assert.equal(fy26.data.summary.total_billed, 200000);
    // Month labels must start with Apr and end with Mar
    assert.match(fy25.data.monthly[0].label, /^Apr/i);
    assert.match(fy25.data.monthly[11].label, /^Mar/i);

    audit.areas.indianFinancialYears = {
      pass: true,
      fy2024_25_billed: fy24.data.summary.total_billed,
      fy2025_26_billed: fy25.data.summary.total_billed,
      fy2026_27_billed: fy26.data.summary.total_billed,
      monthOrderVerified: `${fy25.data.monthly[0].label} -> ${fy25.data.monthly[11].label}`,
    };
  }

  // =========================================================================
  // AREA 12: Large-Dataset PDF Invoice Generation (3, 50, 150 line items)
  // =========================================================================
  {
    function benchPdf(itemCount) {
      const t0 = performance.now();
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const items = Array.from({ length: itemCount }, (_, i) => [
        String((i % 5) + 1),
        `Creative Production Deliverable #${i + 1} — 4K Commercial Cutdown, Motion Graphics & Sound Mastering`,
        `Rs. ${(25000 + i * 1000).toLocaleString('en-IN')}.00`,
        `Rs. ${(((i % 5) + 1) * (25000 + i * 1000)).toLocaleString('en-IN')}.00`,
      ]);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(26);
      doc.text('INVOICE', 18, 26);
      autoTable(doc, {
        startY: 50,
        margin: { left: 18, right: 18 },
        head: [['Item', 'Description', 'Price', 'Amount']],
        body: items,
        theme: 'plain',
        headStyles: { fillColor: [238, 243, 246], textColor: [24, 24, 27], fontStyle: 'bold' },
      });
      const out = doc.output('arraybuffer');
      const ms = Math.round((performance.now() - t0) * 100) / 100;
      const buf = Buffer.from(out);
      const header = buf.subarray(0, 5).toString('ascii');
      const textDump = buf.toString('latin1');
      assert.equal(header, '%PDF-');
      assert.equal(textDump.includes('GSTIN'), false, 'No GSTIN in PDF');
      return {
        items: itemCount,
        pages: doc.getNumberOfPages(),
        sizeKB: Math.round((buf.length / 1024) * 100) / 100,
        durationMs: ms,
      };
    }

    const pdf3 = benchPdf(3);
    const pdf50 = benchPdf(50);
    const pdf150 = benchPdf(150);
    assert.ok(pdf50.pages >= 2, '50-item invoice must paginate across multiple pages');
    assert.ok(pdf150.pages >= 5, '150-item invoice must paginate cleanly');

    audit.areas.largePdfGeneration = { pass: true, benchmarks: [pdf3, pdf50, pdf150] };
  }

  // =========================================================================
  // AREA 10: Interrupted Writes & Hard Server Restart Recovery (real child process)
  // =========================================================================
  {
    const restartDir = path.join(tempDir, 'restart-test');
    fs.mkdirSync(restartDir, { recursive: true });
    const restartPort = 4198;

    const spawnServer = () =>
      new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ['server/index.js'], {
          env: {
            ...process.env,
            PORT: String(restartPort),
            ADNEXA_DATA_DIR: restartDir,
            DATABASE_URL: '',
            ADNEXA_SILENT_LOGS: '1',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        const timer = setTimeout(() => reject(new Error('Child server failed to boot in time')), 10000);
        const poll = setInterval(async () => {
          try {
            const h = await fetch(`http://127.0.0.1:${restartPort}/api/health`);
            if (h.ok) {
              clearTimeout(timer);
              clearInterval(poll);
              resolve(child);
            }
          } catch {}
        }, 120);
      });

    // Boot Process #1
    const proc1 = await spawnServer();
    const rLogin = await (
      await fetch(`http://127.0.0.1:${restartPort}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'adnexa.studio', password: 'startup@1' }),
      })
    ).json();
    const rToken = rLogin.token;

    const rClient = await (
      await fetch(`http://127.0.0.1:${restartPort}/api/clients`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${rToken}` },
        body: JSON.stringify({ full_name: 'Crash Recovery Client', company_name: 'Phoenix Media' }),
      })
    ).json();

    const rInv1 = await (
      await fetch(`http://127.0.0.1:${restartPort}/api/invoices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${rToken}` },
        body: JSON.stringify({
          client_id: rClient.client.id,
          issue_date: '2026-07-10',
          due_date: '2026-07-24',
          items: [{ description: 'Pre-crash Campaign', quantity: 1, unit_price: 80000 }],
          finalize: true,
        }),
      })
    ).json();
    assert.match(rInv1.invoice.invoice_number, /\/001$/);

    // Abruptly kill Process #1 (simulating sudden power loss / crash)
    proc1.kill('SIGKILL');
    await new Promise((r) => proc1.once('exit', r));

    // Boot Process #2 against exact same database
    const proc2 = await spawnServer();
    try {
      // Previous session token must still work!
      const meRes = await fetch(`http://127.0.0.1:${restartPort}/api/auth/me`, {
        headers: { Authorization: `Bearer ${rToken}` },
      });
      assert.equal(meRes.status, 200, 'Session must survive hard server restart');

      // Next invoice must continue strictly at 002
      const rInv2 = await (
        await fetch(`http://127.0.0.1:${restartPort}/api/invoices`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${rToken}` },
          body: JSON.stringify({
            client_id: rClient.client.id,
            issue_date: '2026-07-11',
            due_date: '2026-07-25',
            items: [{ description: 'Post-crash Campaign', quantity: 1, unit_price: 40000 }],
            finalize: true,
          }),
        })
      ).json();
      assert.match(rInv2.invoice.invoice_number, /\/002$/);

      const dashAfter = await (
        await fetch(`http://127.0.0.1:${restartPort}/api/dashboard`, {
          headers: { Authorization: `Bearer ${rToken}` },
        })
      ).json();
      assert.equal(dashAfter.kpis.total_billed, 120000);
    } finally {
      proc2.kill('SIGKILL');
      await new Promise((r) => proc2.once('exit', r));
    }

    audit.areas.crashAndRestartRecovery = {
      pass: true,
      sessionSurvivedRestart: true,
      sequenceResumedCleanly: '001 -> SIGKILL -> 002',
    };
  }

  console.log(JSON.stringify(audit, null, 2));
} finally {
  server.close();
  try {
    await db.close();
  } catch {}
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {}
}
